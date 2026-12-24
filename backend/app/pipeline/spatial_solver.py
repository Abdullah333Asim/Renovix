"""
Deterministic 6-Pass Architectural Spatial Solver.

Translates a validated TopologicalRoomPlan into exact metric 3D coordinates
matching Three.js right-handed room geometry (X width, Y height, Z length):
  - Back wall:  z = -L/2, inward normal +Z (rot_y = 0)
  - Front wall: z = +L/2, inward normal -Z (rot_y = pi)
  - Left wall:  x = -W/2, inward normal +X (rot_y = +pi/2)
  - Right wall: x = +W/2, inward normal -X (rot_y = -pi/2)

Passes:
  1. Door resolution & door clearance zone (width + 0.2m × 0.9m deep)
  2. Primary floor anchors & wall-snapped items (0.04m wall clearance)
  3. Relative floor items (left_of, right_of, in_front_of, underneath)
  4. Wall-mounted items (flush depth/2 + 0.01m, avoiding door cutout & siblings)
  5. Stackable surface items (parent_id + Y = parent.height, multi-item offset)
  6. Iterative 2D OBB de-overlap, door-clearance avoidance, room clamping & child sync
"""
from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from typing import Literal, Optional

from app.pipeline.catalog_registry import (
    CATALOG_TEMPLATES,
    CatalogTemplateSpec,
    MATERIAL_PRESETS,
    get_material_type,
    normalize_hex,
    resolve_material_preset,
    resolve_template_id,
)
from app.pipeline.spatial_planner import TopologicalFurnitureItem, TopologicalRoomPlan
from app.schemas import DoorConfig, FurnitureItem

logger = logging.getLogger(__name__)

SAMPLE_GLB_URL = (
    "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models"
    "/main/2.0/BoxTextured/glTF-Binary/BoxTextured.glb"
)

WALL_SNAP_CLEARANCE_M = 0.04
ROOM_BOUNDARY_MARGIN_M = 0.03
SOLID_FURNITURE_GAP_M = 0.03
SIDE_BY_SIDE_GAP_M = 0.12
WALL_MOUNT_FLUSH_OFFSET_M = 0.01
WALL_ITEM_GAP_M = 0.06
WALL_EDGE_MARGIN_M = 0.05
DOOR_CORNER_MARGIN_M = 0.15
DOOR_CLEARANCE_EXTRA_W_M = 0.20
DOOR_CLEARANCE_DEPTH_M = 0.90
SURFACE_EDGE_MARGIN_M = 0.025


# ─── Wall Geometry & 2D OBB Math ──────────────────────────────────────────────

@dataclass(frozen=True)
class WallSpec:
    name: Literal["back", "front", "left", "right"]
    mid_x: float
    mid_z: float
    tx: float        # Unit horizontal tangent (left -> right when facing wall from inside)
    tz: float
    ix: float        # Unit inward normal (pointing into room)
    iz: float
    length: float    # Span along wall tangent
    perp_span: float # Room span perpendicular to wall
    inward_rot: float


@dataclass(frozen=True)
class OBB2D:
    cx: float
    cz: float
    hw: float  # Half width (local X)
    hd: float  # Half depth (local Z)
    ux_x: float
    ux_z: float
    uz_x: float
    uz_z: float


@dataclass(frozen=True)
class WallRect2D:
    wall: Literal["back", "front", "left", "right"]
    u: float
    y: float
    w: float
    h: float


def get_wall_specs(width_m: float, length_m: float) -> dict[str, WallSpec]:
    half_w = width_m / 2.0
    half_l = length_m / 2.0
    return {
        "back": WallSpec(
            name="back",
            mid_x=0.0,
            mid_z=-half_l,
            tx=1.0,
            tz=0.0,
            ix=0.0,
            iz=1.0,
            length=width_m,
            perp_span=length_m,
            inward_rot=0.0,
        ),
        "front": WallSpec(
            name="front",
            mid_x=0.0,
            mid_z=half_l,
            tx=-1.0,
            tz=0.0,
            ix=0.0,
            iz=-1.0,
            length=width_m,
            perp_span=length_m,
            inward_rot=math.pi,
        ),
        "left": WallSpec(
            name="left",
            mid_x=-half_w,
            mid_z=0.0,
            tx=0.0,
            tz=-1.0,
            ix=1.0,
            iz=0.0,
            length=length_m,
            perp_span=width_m,
            inward_rot=math.pi / 2.0,
        ),
        "right": WallSpec(
            name="right",
            mid_x=half_w,
            mid_z=0.0,
            tx=0.0,
            tz=1.0,
            ix=-1.0,
            iz=0.0,
            length=length_m,
            perp_span=width_m,
            inward_rot=-math.pi / 2.0,
        ),
    }


def normalize_angle(rad: float) -> float:
    """Wrap angle to (-pi, pi]."""
    a = (rad + math.pi) % (2.0 * math.pi) - math.pi
    if abs(a + math.pi) < 1e-6:
        return math.pi
    return a


def create_obb(cx: float, cz: float, width: float, depth: float, rot_y: float) -> OBB2D:
    c = math.cos(rot_y)
    s = math.sin(rot_y)
    return OBB2D(
        cx=cx,
        cz=cz,
        hw=max(0.03, width / 2.0),
        hd=max(0.03, depth / 2.0),
        ux_x=c,
        ux_z=-s,
        uz_x=s,
        uz_z=c,
    )


def rotated_half_extents(width: float, depth: float, rot_y: float) -> tuple[float, float]:
    c = abs(math.cos(rot_y))
    s = abs(math.sin(rot_y))
    hw = width / 2.0
    hd = depth / 2.0
    return hw * c + hd * s, hw * s + hd * c


def obb_corners(obb: OBB2D) -> list[tuple[float, float]]:
    wx, wz = obb.ux_x * obb.hw, obb.ux_z * obb.hw
    dx, dz = obb.uz_x * obb.hd, obb.uz_z * obb.hd
    return [
        (obb.cx - wx - dx, obb.cz - wz - dz),
        (obb.cx + wx - dx, obb.cz + wz - dz),
        (obb.cx + wx + dx, obb.cz + wz + dz),
        (obb.cx - wx + dx, obb.cz - wz + dz),
    ]


def obb_overlap_mtv(
    a: OBB2D,
    b: OBB2D,
    gap: float = SOLID_FURNITURE_GAP_M,
) -> Optional[tuple[float, float]]:
    """
    Separating Axis Theorem (SAT) overlap test for two 2D OBBs.
    Returns Minimum Translation Vector (dx, dz) to push `a` away from `b`,
    or None if separated by at least `gap`.
    """
    dx = a.cx - b.cx
    dz = a.cz - b.cz

    r_a = math.hypot(a.hw, a.hd)
    r_b = math.hypot(b.hw, b.hd)
    if dx * dx + dz * dz > (r_a + r_b + gap + 0.02) ** 2:
        return None

    axes = (
        (a.ux_x, a.ux_z),
        (a.uz_x, a.uz_z),
        (b.ux_x, b.ux_z),
        (b.uz_x, b.uz_z),
    )

    min_overlap = float("inf")
    best_ax = 0.0
    best_az = 0.0

    for ax, az in axes:
        proj_a = (
            abs(a.ux_x * ax + a.ux_z * az) * a.hw
            + abs(a.uz_x * ax + a.uz_z * az) * a.hd
        )
        proj_b = (
            abs(b.ux_x * ax + b.ux_z * az) * b.hw
            + abs(b.uz_x * ax + b.uz_z * az) * b.hd
        )
        center_proj = dx * ax + dz * az
        overlap = proj_a + proj_b + gap - abs(center_proj)
        if overlap <= 1e-6:
            return None
        if overlap < min_overlap:
            min_overlap = overlap
            sign = 1.0 if center_proj >= 0.0 else -1.0
            best_ax = ax * sign
            best_az = az * sign

    return best_ax * min_overlap, best_az * min_overlap


def clamp_to_room(
    cx: float,
    cz: float,
    width: float,
    depth: float,
    rot_y: float,
    room_w: float,
    room_l: float,
    margin: float = ROOM_BOUNDARY_MARGIN_M,
) -> tuple[float, float]:
    hx, hz = rotated_half_extents(width, depth, rot_y)
    max_x = max(0.0, room_w / 2.0 - hx - margin)
    max_z = max(0.0, room_l / 2.0 - hz - margin)
    return max(-max_x, min(max_x, cx)), max(-max_z, min(max_z, cz))


def is_obb_in_room(
    obb: OBB2D,
    room_w: float,
    room_l: float,
    margin: float = ROOM_BOUNDARY_MARGIN_M - 1e-3,
) -> bool:
    half_w = room_w / 2.0 - margin
    half_l = room_l / 2.0 - margin
    for x, z in obb_corners(obb):
        if abs(x) > half_w + 1e-4 or abs(z) > half_l + 1e-4:
            return False
    return True


def _projected_half_extents_on_wall(
    width: float,
    depth: float,
    rot_y: float,
    wall: WallSpec,
) -> tuple[float, float]:
    """Return (half_extent_along_wall_tangent, half_extent_along_wall_inward_normal)."""
    c = math.cos(rot_y)
    s = math.sin(rot_y)
    ux_x, ux_z = c, -s
    uz_x, uz_z = s, c
    hw, hd = width / 2.0, depth / 2.0
    half_u = abs(ux_x * wall.tx + ux_z * wall.tz) * hw + abs(uz_x * wall.tx + uz_z * wall.tz) * hd
    half_n = abs(ux_x * wall.ix + ux_z * wall.iz) * hw + abs(uz_x * wall.ix + uz_z * wall.iz) * hd
    return half_u, half_n


def _resolve_facing_rotation(
    wall_anchor: str,
    facing: str,
    walls: dict[str, WallSpec],
) -> float:
    facing_map = {
        "towards_front": 0.0,
        "towards_back": math.pi,
        "towards_right": math.pi / 2.0,
        "towards_left": -math.pi / 2.0,
    }
    if facing in facing_map:
        return facing_map[facing]
    if wall_anchor in walls:
        return walls[wall_anchor].inward_rot
    return 0.0


def _wall_rects_overlap(
    u: float,
    y: float,
    w: float,
    h: float,
    obs: WallRect2D,
    gap: float = WALL_ITEM_GAP_M,
) -> bool:
    return (
        abs(u - obs.u) < (w + obs.w) / 2.0 + gap
        and abs(y - obs.y) < (h + obs.h) / 2.0 + gap
    )


# ─── Internal Mutable Placement State ─────────────────────────────────────────

@dataclass
class _PlacedRecord:
    plan_item: TopologicalFurnitureItem
    template: CatalogTemplateSpec
    dims: tuple[float, float, float]
    x: float
    y: float
    z: float
    rot_y: float
    wall: Optional[str]          # Effective wall anchor ("back"|"front"|"left"|"right"|"center")
    attached_wall: Optional[Literal["front", "back", "left", "right"]]
    parent_id: Optional[str]
    local_offset: tuple[float, float] = (0.0, 0.0)  # Local (lx, lz) on parent tabletop
    underneath_target_id: Optional[str] = None
    is_primary: bool = True

    def obb(self) -> OBB2D:
        return create_obb(self.x, self.z, self.dims[0], self.dims[2], self.rot_y)

    def is_solid_floor(self) -> bool:
        if self.template.placement_type == "wall":
            return False
        if self.template.is_rug:
            return False
        if self.parent_id is not None:
            return False
        return True


# ─── Pass 1: Door Resolution ──────────────────────────────────────────────────

def resolve_door_and_clearance(
    plan: TopologicalRoomPlan,
    room_w: float,
    room_l: float,
    room_h: float,
    detect_door: bool,
    fallback_door: Optional[DoorConfig],
    walls: dict[str, WallSpec],
) -> tuple[DoorConfig, OBB2D, WallRect2D]:
    """
    Pass 1: Resolve exact metric DoorConfig, 2D floor clearance OBB
    (width + 0.2m × 0.9m deep into room), and 2D wall cutout rect for Pass 4.
    """
    door_h_default = round(min(2.10, max(1.80, room_h - 0.15)), 2)

    if detect_door and plan.door.detected:
        wall_name = plan.door.wall if plan.door.wall in walls else "front"
        spec = walls[wall_name]
        max_door_w = max(0.70, min(1.50, spec.length - 2.0 * DOOR_CORNER_MARGIN_M))
        door_w = round(max(0.70, min(max_door_w, plan.door.width_m)), 2)
        max_off = max(0.0, spec.length / 2.0 - door_w / 2.0 - DOOR_CORNER_MARGIN_M)
        u_raw = (plan.door.position_ratio - 0.5) * spec.length
        u_clamped = max(-max_off, min(max_off, u_raw))
        swing: Literal["inward", "outward"] = (
            "outward" if plan.door.swing == "outward" else "inward"
        )
        door_wx = spec.mid_x + spec.tx * u_clamped
        door_wz = spec.mid_z + spec.tz * u_clamped
        metric_pos = round(door_wx if wall_name in ("front", "back") else door_wz, 3)

        door_cfg = DoorConfig(
            wall=wall_name,
            position=metric_pos,
            width_m=door_w,
            height_m=door_h_default,
            swing=swing,
            segment_index=0,
        )
    elif not detect_door and fallback_door is not None:
        wall_name = fallback_door.wall if fallback_door.wall in walls else "front"
        spec = walls[wall_name]
        max_door_w = max(0.70, min(1.50, spec.length - 2.0 * DOOR_CORNER_MARGIN_M))
        door_w = round(max(0.70, min(max_door_w, fallback_door.widthM)), 2)
        max_off = max(0.0, spec.length / 2.0 - door_w / 2.0 - DOOR_CORNER_MARGIN_M)
        metric_pos = round(max(-max_off, min(max_off, float(fallback_door.position))), 3)
        if wall_name in ("front", "back"):
            door_wx, door_wz = metric_pos, spec.mid_z
        else:
            door_wx, door_wz = spec.mid_x, metric_pos
        u_clamped = (door_wx - spec.mid_x) * spec.tx + (door_wz - spec.mid_z) * spec.tz
        door_h_default = round(min(fallback_door.heightM, max(1.80, room_h - 0.15)), 2)
        door_cfg = DoorConfig(
            wall=wall_name,
            position=metric_pos,
            width_m=door_w,
            height_m=door_h_default,
            swing=fallback_door.swing,
            segment_index=fallback_door.segmentIndex or 0,
        )
    else:
        # No door visible in any photo -> default cleanly to front wall center (0.0)
        wall_name = "front"
        spec = walls[wall_name]
        door_w = round(min(0.90, max(0.70, spec.length - 2.0 * DOOR_CORNER_MARGIN_M)), 2)
        u_clamped = 0.0
        door_wx, door_wz = spec.mid_x, spec.mid_z
        door_cfg = DoorConfig(
            wall="front",
            position=0.0,
            width_m=door_w,
            height_m=door_h_default,
            swing="inward",
            segment_index=0,
        )

    clearance_w = door_cfg.widthM + DOOR_CLEARANCE_EXTRA_W_M
    clearance_d = DOOR_CLEARANCE_DEPTH_M
    clear_cx = door_wx + spec.ix * (clearance_d / 2.0)
    clear_cz = door_wz + spec.iz * (clearance_d / 2.0)
    door_obb = create_obb(clear_cx, clear_cz, clearance_w, clearance_d, spec.inward_rot)

    door_wall_rect = WallRect2D(
        wall=spec.name,
        u=u_clamped,
        y=door_cfg.heightM / 2.0,
        w=door_cfg.widthM + 0.16,
        h=door_cfg.heightM + 0.10,
    )
    return door_cfg, door_obb, door_wall_rect


# ─── Anchor Placement Helper (Pass 2 & Fallback) ──────────────────────────────

def _place_wall_or_center_item(
    item: TopologicalFurnitureItem,
    tpl: CatalogTemplateSpec,
    room_w: float,
    room_l: float,
    walls: dict[str, WallSpec],
    door_obb: OBB2D,
    existing_solids: list[_PlacedRecord],
) -> tuple[float, float, float, str]:
    w, _, d = tpl.default_dimensions
    anchor = item.wall_anchor

    if anchor not in walls:
        rot_y = _resolve_facing_rotation("center", item.facing, walls)
        offset_x = (item.wall_position_ratio - 0.5) * (room_w * 0.45)
        cx, cz = clamp_to_room(offset_x, 0.0, w, d, rot_y, room_w, room_l)
        return cx, cz, rot_y, "center"

    spec = walls[anchor]
    rot_y = _resolve_facing_rotation(anchor, item.facing, walls)
    half_u, half_n = _projected_half_extents_on_wall(w, d, rot_y, spec)

    max_u = max(0.0, spec.length / 2.0 - half_u - WALL_SNAP_CLEARANCE_M)
    u_pref = max(-max_u, min(max_u, (item.wall_position_ratio - 0.5) * spec.length))

    if item.depth_zone == "center":
        dist_from_wall = spec.perp_span / 2.0
    elif item.depth_zone == "near_wall":
        dist_from_wall = half_n + min(0.45, max(0.25, spec.perp_span * 0.12))
    else:  # against_wall
        dist_from_wall = half_n + WALL_SNAP_CLEARANCE_M

    def _u_to_world(u_val: float) -> tuple[float, float]:
        wx = spec.mid_x + spec.tx * u_val + spec.ix * dist_from_wall
        wz = spec.mid_z + spec.tz * u_val + spec.iz * dist_from_wall
        return clamp_to_room(wx, wz, w, d, rot_y, room_w, room_l)

    cx, cz = _u_to_world(u_pref)

    # For solid floor items, if the preferred wall spot overlaps the door clearance
    # or an already-placed anchor on that wall, slide smoothly along the wall tangent.
    if not tpl.is_rug:
        def _blocked(px: float, pz: float) -> bool:
            cand = create_obb(px, pz, w, d, rot_y)
            if obb_overlap_mtv(cand, door_obb, gap=0.02) is not None:
                return True
            for rec in existing_solids:
                if obb_overlap_mtv(cand, rec.obb(), gap=SOLID_FURNITURE_GAP_M) is not None:
                    return True
            return False

        if _blocked(cx, cz):
            best_pos: Optional[tuple[float, float]] = None
            if max_u > 0.0:
                step = 0.08
                max_search = spec.length
                dist = step
                while dist <= max_search:
                    for sign in (1.0, -1.0):
                        cand_u = u_pref + sign * dist
                        if -max_u - 1e-4 <= cand_u <= max_u + 1e-4:
                            cu = max(-max_u, min(max_u, cand_u))
                            px, pz = _u_to_world(cu)
                            if not _blocked(px, pz):
                                best_pos = (px, pz)
                                break
                    if best_pos is not None:
                        break
                    dist += step

            # If the entire wall line is full, search outward in rings so we don't
            # dump this item on top of an already-placed primary anchor (e.g. bed/sofa).
            if best_pos is None:
                max_r = math.hypot(room_w, room_l)
                r = 0.20
                while r <= max_r and best_pos is None:
                    best_ring: Optional[tuple[float, float]] = None
                    best_d_sq = float("inf")
                    for a_idx in range(24):
                        theta = (a_idx / 24.0) * 2.0 * math.pi
                        px, pz = clamp_to_room(
                            cx + math.cos(theta) * r,
                            cz + math.sin(theta) * r,
                            w,
                            d,
                            rot_y,
                            room_w,
                            room_l,
                        )
                        if not _blocked(px, pz):
                            d_sq = (px - cx) ** 2 + (pz - cz) ** 2
                            if d_sq < best_d_sq:
                                best_d_sq = d_sq
                                best_ring = (px, pz)
                    if best_ring is not None:
                        best_pos = best_ring
                    r += 0.20

            if best_pos is not None:
                cx, cz = best_pos

    return cx, cz, rot_y, anchor


# ─── Pass 6: Spiral Escape Search for Stubborn Overlaps ───────────────────────

def _find_nearest_open_spot(
    rec: _PlacedRecord,
    others: list[_PlacedRecord],
    door_obb: OBB2D,
    room_w: float,
    room_l: float,
) -> Optional[tuple[float, float]]:
    w, _, d = rec.dims
    rot_y = rec.rot_y
    start_x, start_z = clamp_to_room(rec.x, rec.z, w, d, rot_y, room_w, room_l)

    def _is_clear(px: float, pz: float) -> bool:
        cand = create_obb(px, pz, w, d, rot_y)
        if not is_obb_in_room(cand, room_w, room_l):
            return False
        if obb_overlap_mtv(cand, door_obb, gap=0.02) is not None:
            return False
        for o in others:
            if obb_overlap_mtv(cand, o.obb(), gap=SOLID_FURNITURE_GAP_M) is not None:
                return False
        return True

    if _is_clear(start_x, start_z):
        return start_x, start_z

    max_r = math.hypot(room_w, room_l)
    r = 0.10
    while r <= max_r:
        best: Optional[tuple[float, float]] = None
        best_dist_sq = float("inf")
        for a_idx in range(24):
            theta = (a_idx / 24.0) * 2.0 * math.pi
            px, pz = clamp_to_room(
                start_x + math.cos(theta) * r,
                start_z + math.sin(theta) * r,
                w,
                d,
                rot_y,
                room_w,
                room_l,
            )
            if _is_clear(px, pz):
                d_sq = (px - start_x) ** 2 + (pz - start_z) ** 2
                if d_sq < best_dist_sq:
                    best_dist_sq = d_sq
                    best = (px, pz)
        if best is not None:
            return best
        r += 0.12

    # Fine grid sweep across the whole room floor
    hx, hz = rotated_half_extents(w, d, rot_y)
    max_x = max(0.0, room_w / 2.0 - hx - ROOM_BOUNDARY_MARGIN_M)
    max_z = max(0.0, room_l / 2.0 - hz - ROOM_BOUNDARY_MARGIN_M)
    best_grid: Optional[tuple[float, float]] = None
    best_grid_dist = float("inf")

    steps_x = max(1, int((2.0 * max_x) / 0.15) + 1)
    steps_z = max(1, int((2.0 * max_z) / 0.15) + 1)
    for ix in range(steps_x + 1):
        px = -max_x + (2.0 * max_x * ix / steps_x) if steps_x > 0 else 0.0
        for iz in range(steps_z + 1):
            pz = -max_z + (2.0 * max_z * iz / steps_z) if steps_z > 0 else 0.0
            if _is_clear(px, pz):
                d_sq = (px - start_x) ** 2 + (pz - start_z) ** 2
                if d_sq < best_grid_dist:
                    best_grid_dist = d_sq
                    best_grid = (px, pz)
    return best_grid


# ─── Public 6-Pass Spatial Solver ─────────────────────────────────────────────

def solve_spatial_layout(
    plan: TopologicalRoomPlan,
    room_width_m: float,
    room_length_m: float,
    room_height_m: float,
    detect_door: bool = True,
    fallback_door: Optional[DoorConfig] = None,
) -> tuple[list[FurnitureItem], DoorConfig]:
    """
    Execute the deterministic 6-pass architectural spatial solver.

    Returns:
        (furniture_items, resolved_door_config)
    """
    walls = get_wall_specs(room_width_m, room_length_m)

    # ── PASS 1: Door Resolution & Clearance Rectangle ────────────────────────
    resolved_door, door_obb, door_wall_rect = resolve_door_and_clearance(
        plan=plan,
        room_w=room_width_m,
        room_l=room_length_m,
        room_h=room_height_m,
        detect_door=detect_door,
        fallback_door=fallback_door,
        walls=walls,
    )

    # Pre-resolve catalog templates for every planned item
    entries: list[tuple[TopologicalFurnitureItem, CatalogTemplateSpec]] = []
    for item in plan.furniture:
        tpl = resolve_template_id(
            template_id=item.template_id,
            label=item.label,
            placement_type=item.placement_type,
        )
        entries.append((item, tpl))

    floor_ids = {it.id for it, tpl in entries if tpl.placement_type == "floor"}
    placed: dict[str, _PlacedRecord] = {}

    # ── PASS 2: Primary Floor Anchors & Wall-Snapped Items ───────────────────
    primary_floor: list[tuple[TopologicalFurnitureItem, CatalogTemplateSpec]] = []
    relative_floor: list[tuple[TopologicalFurnitureItem, CatalogTemplateSpec]] = []
    wall_entries: list[tuple[TopologicalFurnitureItem, CatalogTemplateSpec]] = []
    surface_entries: list[tuple[TopologicalFurnitureItem, CatalogTemplateSpec]] = []

    for it, tpl in entries:
        if tpl.placement_type == "wall":
            wall_entries.append((it, tpl))
        elif tpl.placement_type == "surface":
            surface_entries.append((it, tpl))
        else:
            has_valid_floor_rel = (
                it.relative_to is not None
                and it.relative_to.target_id in floor_ids
                and it.relative_to.target_id != it.id
                and it.relative_to.relation in ("left_of", "right_of", "in_front_of", "underneath")
            )
            if has_valid_floor_rel:
                relative_floor.append((it, tpl))
            else:
                primary_floor.append((it, tpl))

    # Place standalone rugs first, then solid anchors ordered largest footprint first
    primary_rugs = [(it, tpl) for it, tpl in primary_floor if tpl.is_rug]
    primary_solids = [(it, tpl) for it, tpl in primary_floor if not tpl.is_rug]
    primary_solids.sort(
        key=lambda pair: pair[1].default_dimensions[0] * pair[1].default_dimensions[2],
        reverse=True,
    )

    for it, tpl in primary_rugs + primary_solids:
        existing_solids = [r for r in placed.values() if r.is_solid_floor()]
        cx, cz, rot_y, eff_wall = _place_wall_or_center_item(
            item=it,
            tpl=tpl,
            room_w=room_width_m,
            room_l=room_length_m,
            walls=walls,
            door_obb=door_obb,
            existing_solids=existing_solids,
        )
        placed[it.id] = _PlacedRecord(
            plan_item=it,
            template=tpl,
            dims=tpl.default_dimensions,
            x=cx,
            y=0.0,
            z=cz,
            rot_y=rot_y,
            wall=eff_wall,
            attached_wall=None,
            parent_id=None,
            is_primary=True,
        )

    # ── PASS 3: Relative Floor Items (left_of, right_of, in_front_of, underneath)
    pending_rel = list(relative_floor)
    max_sweeps = len(pending_rel) + 1
    for _ in range(max_sweeps):
        if not pending_rel:
            break
        still_pending: list[tuple[TopologicalFurnitureItem, CatalogTemplateSpec]] = []
        progress = False

        for it, tpl in pending_rel:
            rel = it.relative_to
            assert rel is not None
            target = placed.get(rel.target_id)
            if target is None:
                still_pending.append((it, tpl))
                continue

            w, _, d = tpl.default_dimensions
            tw, _, td = target.dims
            t_rot = target.rot_y
            t_right_x, t_right_z = math.cos(t_rot), -math.sin(t_rot)
            t_fwd_x, t_fwd_z = math.sin(t_rot), math.cos(t_rot)
            underneath_tid: Optional[str] = None
            eff_wall = target.wall or it.wall_anchor

            if rel.relation in ("left_of", "right_of"):
                side = -1.0 if rel.relation == "left_of" else 1.0
                rot_y = (
                    t_rot
                    if it.facing == "into_room"
                    else _resolve_facing_rotation(eff_wall, it.facing, walls)
                )
                # Project both footprints onto target's local right axis
                c_i, s_i = math.cos(rot_y), math.sin(rot_y)
                i_ux_x, i_ux_z = c_i, -s_i
                i_uz_x, i_uz_z = s_i, c_i
                i_half_right = (
                    abs(i_ux_x * t_right_x + i_ux_z * t_right_z) * (w / 2.0)
                    + abs(i_uz_x * t_right_x + i_uz_z * t_right_z) * (d / 2.0)
                )
                i_half_fwd = (
                    abs(i_ux_x * t_fwd_x + i_ux_z * t_fwd_z) * (w / 2.0)
                    + abs(i_uz_x * t_fwd_x + i_uz_z * t_fwd_z) * (d / 2.0)
                )
                t_half_right = tw / 2.0
                t_half_fwd = td / 2.0

                shift_side = side * (t_half_right + i_half_right + SIDE_BY_SIDE_GAP_M)
                cx = target.x + t_right_x * shift_side
                cz = target.z + t_right_z * shift_side

                # Snap flush to target's wall if target is against a wall (so a nightstand
                # aligns with the bed headboard against the wall instead of bed midpoint).
                if target.wall in walls and target.plan_item.depth_zone == "against_wall":
                    spec = walls[target.wall]
                    _, i_half_n = _projected_half_extents_on_wall(w, d, rot_y, spec)
                    dist_w = i_half_n + WALL_SNAP_CLEARANCE_M
                    u_along = (cx - spec.mid_x) * spec.tx + (cz - spec.mid_z) * spec.tz
                    cx = spec.mid_x + spec.tx * u_along + spec.ix * dist_w
                    cz = spec.mid_z + spec.tz * u_along + spec.iz * dist_w
                else:
                    # Align back edges along target's forward axis
                    back_align = -(t_half_fwd - i_half_fwd)
                    cx += t_fwd_x * back_align
                    cz += t_fwd_z * back_align

                cx, cz = clamp_to_room(cx, cz, w, d, rot_y, room_width_m, room_length_m)

            elif rel.relation == "in_front_of":
                t_cat = target.template.category
                i_cat = tpl.category
                is_chair_for_desk = (
                    i_cat in ("chair", "armchair", "pouf")
                    and t_cat in ("desk", "table")
                )
                is_coffee_for_seating = (
                    i_cat in ("table", "pouf")
                    and t_cat in ("sofa", "armchair", "bed")
                )

                if it.facing != "into_room":
                    rot_y = _resolve_facing_rotation(eff_wall, it.facing, walls)
                elif is_chair_for_desk:
                    # Chair faces the desk/table directly
                    rot_y = normalize_angle(t_rot + math.pi)
                elif is_coffee_for_seating:
                    # Coffee table runs parallel to sofa
                    rot_y = t_rot
                elif i_cat in ("chair", "armchair", "sofa") and t_cat in ("storage", "table"):
                    # Seating faces TV console / table
                    rot_y = normalize_angle(t_rot + math.pi)
                else:
                    rot_y = t_rot

                c_i, s_i = math.cos(rot_y), math.sin(rot_y)
                i_ux_x, i_ux_z = c_i, -s_i
                i_uz_x, i_uz_z = s_i, c_i
                i_half_fwd = (
                    abs(i_ux_x * t_fwd_x + i_ux_z * t_fwd_z) * (w / 2.0)
                    + abs(i_uz_x * t_fwd_x + i_uz_z * t_fwd_z) * (d / 2.0)
                )
                t_half_fwd = td / 2.0

                if is_chair_for_desk:
                    # Tucked ~0.35m from desk edge to chair center, strictly non-overlapping
                    offset = max(t_half_fwd + i_half_fwd + 0.06, t_half_fwd + 0.35)
                else:
                    # Coffee table / foreground piece ~0.55m clear in front of sofa/target
                    offset = t_half_fwd + i_half_fwd + 0.55

                cx = target.x + t_fwd_x * offset
                cz = target.z + t_fwd_z * offset
                cx, cz = clamp_to_room(cx, cz, w, d, rot_y, room_width_m, room_length_m)
                eff_wall = "center"

            else:  # underneath (rugs)
                # Align rug with target orientation if it fits cleanly inside room
                rot_y = t_rot
                hx, hz = rotated_half_extents(w, d, rot_y)
                if hx * 2.0 > room_width_m - 0.06 or hz * 2.0 > room_length_m - 0.06:
                    alt_rot = normalize_angle(t_rot + math.pi / 2.0)
                    ahx, ahz = rotated_half_extents(w, d, alt_rot)
                    if ahx * 2.0 <= room_width_m - 0.06 and ahz * 2.0 <= room_length_m - 0.06:
                        rot_y = alt_rot
                cx, cz = clamp_to_room(target.x, target.z, w, d, rot_y, room_width_m, room_length_m)
                underneath_tid = target.plan_item.id
                eff_wall = "center"

            placed[it.id] = _PlacedRecord(
                plan_item=it,
                template=tpl,
                dims=tpl.default_dimensions,
                x=cx,
                y=0.0,
                z=cz,
                rot_y=rot_y,
                wall=eff_wall,
                attached_wall=None,
                parent_id=None,
                underneath_target_id=underneath_tid,
                is_primary=False,
            )
            progress = True

        pending_rel = still_pending
        if not progress:
            break

    # Any cyclic/unresolvable relative floor items fall back cleanly to Pass 2 placement
    for it, tpl in pending_rel:
        existing_solids = [r for r in placed.values() if r.is_solid_floor()]
        cx, cz, rot_y, eff_wall = _place_wall_or_center_item(
            item=it,
            tpl=tpl,
            room_w=room_width_m,
            room_l=room_length_m,
            walls=walls,
            door_obb=door_obb,
            existing_solids=existing_solids,
        )
        placed[it.id] = _PlacedRecord(
            plan_item=it,
            template=tpl,
            dims=tpl.default_dimensions,
            x=cx,
            y=0.0,
            z=cz,
            rot_y=rot_y,
            wall=eff_wall,
            attached_wall=None,
            parent_id=None,
            is_primary=False,
        )

    # ── PASS 4: Wall-Mounted Items (placement_type == "wall") ────────────────
    wall_obstacles_by_wall: dict[str, list[WallRect2D]] = {
        "back": [],
        "front": [],
        "left": [],
        "right": [],
    }
    wall_obstacles_by_wall[door_wall_rect.wall].append(door_wall_rect)

    for it, tpl in wall_entries:
        wall_name: Literal["back", "front", "left", "right"] = (
            it.wall_anchor if it.wall_anchor in walls else "back"  # type: ignore[assignment]
        )
        spec = walls[wall_name]
        w, h, d = tpl.default_dimensions

        min_y = max(0.45, h / 2.0 + 0.10)
        max_y = max(min_y, room_height_m - h / 2.0 - 0.10)
        default_mh = tpl.default_mount_height if tpl.default_mount_height is not None else 1.45
        raw_mh = it.mount_height_m if it.mount_height_m is not None else default_mh
        mount_y = max(min_y, min(max_y, float(raw_mh)))

        max_u = max(0.0, spec.length / 2.0 - w / 2.0 - WALL_EDGE_MARGIN_M)
        u_pref = max(-max_u, min(max_u, (it.wall_position_ratio - 0.5) * spec.length))

        # If wall item references a placed floor item on the same wall, center over it
        if it.relative_to is not None and it.relative_to.target_id in placed:
            ref_target = placed[it.relative_to.target_id]
            if ref_target.wall == wall_name:
                u_proj = (ref_target.x - spec.mid_x) * spec.tx + (ref_target.z - spec.mid_z) * spec.tz
                u_pref = max(-max_u, min(max_u, u_proj))

        obs_list = wall_obstacles_by_wall[wall_name]

        def _wall_blocked(cu: float, cy: float) -> bool:
            return any(_wall_rects_overlap(cu, cy, w, h, o) for o in obs_list)

        chosen_u, chosen_y = u_pref, mount_y
        if _wall_blocked(chosen_u, chosen_y):
            found = False
            # 1. Search horizontally outward along the same wall
            step = 0.05
            dist = step
            while dist <= spec.length and not found:
                for sign in (1.0, -1.0):
                    cand_u = u_pref + sign * dist
                    if -max_u - 1e-4 <= cand_u <= max_u + 1e-4:
                        cu = max(-max_u, min(max_u, cand_u))
                        if not _wall_blocked(cu, mount_y):
                            chosen_u, chosen_y = cu, mount_y
                            found = True
                            break
                dist += step

            # 2. Fallback: vertical + horizontal search on the same wall
            if not found:
                for dy in (0.25, -0.25, 0.45, -0.45):
                    cy = max(min_y, min(max_y, mount_y + dy))
                    for steps in range(int(spec.length / 0.10) + 1):
                        for sign in (1.0, -1.0):
                            cand_u = u_pref + sign * steps * 0.10
                            if -max_u - 1e-4 <= cand_u <= max_u + 1e-4:
                                cu = max(-max_u, min(max_u, cand_u))
                                if not _wall_blocked(cu, cy):
                                    chosen_u, chosen_y = cu, cy
                                    found = True
                                    break
                        if found:
                            break
                    if found:
                        break

        flush = d / 2.0 + WALL_MOUNT_FLUSH_OFFSET_M
        wx = spec.mid_x + spec.tx * chosen_u + spec.ix * flush
        wz = spec.mid_z + spec.tz * chosen_u + spec.iz * flush

        wall_obstacles_by_wall[wall_name].append(
            WallRect2D(wall=wall_name, u=chosen_u, y=chosen_y, w=w, h=h)
        )
        placed[it.id] = _PlacedRecord(
            plan_item=it,
            template=tpl,
            dims=tpl.default_dimensions,
            x=wx,
            y=chosen_y,
            z=wz,
            rot_y=spec.inward_rot,
            wall=wall_name,
            attached_wall=wall_name,
            parent_id=None,
            is_primary=False,
        )

    # ── PASS 5: Stackable Surface Items (placement_type == "surface") ────────
    stacked_by_parent: dict[str, list[tuple[TopologicalFurnitureItem, CatalogTemplateSpec]]] = {}
    unstacked_surface: list[tuple[TopologicalFurnitureItem, CatalogTemplateSpec]] = []

    for it, tpl in surface_entries:
        if (
            it.relative_to is not None
            and it.relative_to.relation == "on_top_of"
            and it.relative_to.target_id in placed
            and placed[it.relative_to.target_id].template.supports_stacking
        ):
            stacked_by_parent.setdefault(it.relative_to.target_id, []).append((it, tpl))
        else:
            unstacked_surface.append((it, tpl))

    for parent_id, children in stacked_by_parent.items():
        parent = placed[parent_id]
        pw, ph, pd = parent.dims
        n = len(children)

        for idx, (it, tpl) in enumerate(children):
            cw, _, cd = tpl.default_dimensions
            max_lx = max(0.0, pw / 2.0 - cw / 2.0 - SURFACE_EDGE_MARGIN_M)
            max_lz = max(0.0, pd / 2.0 - cd / 2.0 - SURFACE_EDGE_MARGIN_M)

            if n == 1:
                lx, lz = 0.0, 0.0
            else:
                # Spread evenly across parent's local X axis within tabletop bounds
                frac = -1.0 + (2.0 * idx / (n - 1))
                lx = max(-max_lx, min(max_lx, frac * max(max_lx * 0.85, min(max_lx, cw * 0.65))))
                # Add subtle Z stagger if tabletop is tight horizontally
                if pw < n * cw + 0.04 and max_lz > 0.01:
                    lz = (1.0 if idx % 2 == 0 else -1.0) * (max_lz * 0.65)
                else:
                    lz = 0.0

            c_p, s_p = math.cos(parent.rot_y), math.sin(parent.rot_y)
            wx = parent.x + c_p * lx + s_p * lz
            wz = parent.z - s_p * lx + c_p * lz

            placed[it.id] = _PlacedRecord(
                plan_item=it,
                template=tpl,
                dims=tpl.default_dimensions,
                x=wx,
                y=parent.y + ph,
                z=wz,
                rot_y=parent.rot_y,
                wall=parent.wall,
                attached_wall=None,
                parent_id=parent_id,
                local_offset=(lx, lz),
                is_primary=False,
            )

    # Surface items without a valid stackable parent rest safely on the floor (Y = 0)
    for it, tpl in unstacked_surface:
        existing_solids = [r for r in placed.values() if r.is_solid_floor()]
        cx, cz, rot_y, eff_wall = _place_wall_or_center_item(
            item=it,
            tpl=tpl,
            room_w=room_width_m,
            room_l=room_length_m,
            walls=walls,
            door_obb=door_obb,
            existing_solids=existing_solids,
        )
        placed[it.id] = _PlacedRecord(
            plan_item=it,
            template=tpl,
            dims=tpl.default_dimensions,
            x=cx,
            y=0.0,
            z=cz,
            rot_y=rot_y,
            wall=eff_wall,
            attached_wall=None,
            parent_id=None,
            is_primary=False,
        )

    # ── PASS 6: Iterative 2D OBB De-Overlap, Door Clearance & Room Clamping ──
    solids = [rec for rec in placed.values() if rec.is_solid_floor()]

    def _stability_weight(rec: _PlacedRecord) -> float:
        area = max(0.15, rec.dims[0] * rec.dims[2])
        return area * (2.5 if rec.is_primary else 1.0)

    for _iteration in range(40):
        moved = False

        # 6a. Push clear of doorway clearance rectangle
        for rec in solids:
            mtv = obb_overlap_mtv(rec.obb(), door_obb, gap=0.02)
            if mtv is not None:
                moved = True
                rec.x, rec.z = clamp_to_room(
                    rec.x + mtv[0] * 1.05,
                    rec.z + mtv[1] * 1.05,
                    rec.dims[0],
                    rec.dims[2],
                    rec.rot_y,
                    room_width_m,
                    room_length_m,
                )

        # 6b. Push apart overlapping solid floor pairs
        n_solids = len(solids)
        for i in range(n_solids):
            for j in range(i + 1, n_solids):
                a, b = solids[i], solids[j]
                mtv = obb_overlap_mtv(a.obb(), b.obb(), gap=SOLID_FURNITURE_GAP_M)
                if mtv is None:
                    continue
                moved = True
                wa, wb = _stability_weight(a), _stability_weight(b)
                total = wa + wb
                share_a = wb / total
                share_b = wa / total

                a.x, a.z = clamp_to_room(
                    a.x + mtv[0] * share_a * 1.05,
                    a.z + mtv[1] * share_a * 1.05,
                    a.dims[0],
                    a.dims[2],
                    a.rot_y,
                    room_width_m,
                    room_length_m,
                )
                b.x, b.z = clamp_to_room(
                    b.x - mtv[0] * share_b * 1.05,
                    b.z - mtv[1] * share_b * 1.05,
                    b.dims[0],
                    b.dims[2],
                    b.rot_y,
                    room_width_m,
                    room_length_m,
                )

        if not moved:
            break

    # 6c. Deterministic spiral fallback for any stubborn overlap (e.g. crowded corner)
    solids_by_yield = sorted(solids, key=_stability_weight)
    for rec in solids_by_yield:
        others = [o for o in solids if o is not rec]
        still_hit = obb_overlap_mtv(rec.obb(), door_obb, gap=0.015) is not None or any(
            obb_overlap_mtv(rec.obb(), o.obb(), gap=SOLID_FURNITURE_GAP_M - 0.005) is not None
            for o in others
        )
        if still_hit:
            spot = _find_nearest_open_spot(rec, others, door_obb, room_width_m, room_length_m)
            if spot is not None:
                rec.x, rec.z = spot

    # 6d. Final room clamping & parent-child sync
    for rec in placed.values():
        if rec.template.placement_type == "floor" and rec.underneath_target_id:
            target = placed.get(rec.underneath_target_id)
            if target is not None:
                rec.x, rec.z = clamp_to_room(
                    target.x,
                    target.z,
                    rec.dims[0],
                    rec.dims[2],
                    rec.rot_y,
                    room_width_m,
                    room_length_m,
                )

    for rec in placed.values():
        if rec.parent_id is not None:
            parent = placed.get(rec.parent_id)
            if parent is not None:
                lx, lz = rec.local_offset
                c_p, s_p = math.cos(parent.rot_y), math.sin(parent.rot_y)
                rec.x = parent.x + c_p * lx + s_p * lz
                rec.y = parent.y + parent.dims[1]
                rec.z = parent.z - s_p * lx + c_p * lz
                rec.rot_y = parent.rot_y

    # ── Assemble Output FurnitureItem List (preserving plan order) ───────────
    result: list[FurnitureItem] = []
    for it, tpl in entries:
        rec = placed[it.id]
        preset = resolve_material_preset(it.material_preset, tpl, it.color_hex)
        color_hex = normalize_hex(it.color_hex) or MATERIAL_PRESETS[preset].color
        mat_type = get_material_type(preset, tpl)
        legacy_placement = "wall" if tpl.placement_type == "wall" else "floor"

        result.append(
            FurnitureItem(
                id=it.id,
                label=it.label or tpl.name,
                glb_url=SAMPLE_GLB_URL,
                dimensions=[round(v, 3) for v in rec.dims],
                position=[round(rec.x, 3), round(rec.y, 3), round(rec.z, 3)],
                rotation_y=round(rec.rot_y, 4),
                dominant_color=color_hex,
                material_type=mat_type,
                template_id=tpl.template_id,
                color_tint=color_hex,
                material_preset=preset,
                placement=legacy_placement,
                placement_type=tpl.placement_type,
                attached_wall=rec.attached_wall,
                parent_id=rec.parent_id,
                mesh_source="template",
            )
        )

    logger.info(
        "[SPATIAL_SOLVER] Solved %d item(s) in %.2fx%.2fx%.2fm room | door=%s@%.2f(%s)",
        len(result),
        room_width_m,
        room_length_m,
        room_height_m,
        resolved_door.wall,
        resolved_door.position,
        resolved_door.swing,
    )
    return result, resolved_door
