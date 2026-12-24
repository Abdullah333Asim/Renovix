"""
Automated verification suite for Renovix backend:
  1. Catalog synchronization check (all 35 templates + 13 presets vs frontend)
  2. Unit tests for the deterministic 6-pass architectural spatial solver
  3. Photo angle parsing & pure-Pillow wall/floor color fallback (Path and bytes)
  4. Stateless single-request SSE endpoint (`/api/v1/rooms/generate`) + `/health` & `/api/health`
     - Strict honest error SSE event when GEMINI_API_KEY is missing (zero disk writes, no mock fallback)
     - Full mocked single-request SSE stream (`status` -> `manifest` -> `done`)
  5. Live Gemini Vision test against `backend/data/test/test_room.jpg` (in-memory bytes) + SceneManifest assembly

Run from repo root or backend/:
    backend\\.venv\\Scripts\\python.exe backend\\tests\\test_spatial_solver.py
"""
from __future__ import annotations

import io
import json
import logging
import math
import os
import re
import sys
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

# Ensure backend package root is importable
BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.api.endpoints import _parse_photo_angles
from app.pipeline.catalog_registry import (
    CATALOG_TEMPLATES,
    MATERIAL_PRESETS,
    VALID_MATERIAL_PRESETS,
    VALID_TEMPLATE_IDS,
    is_valid_hex,
)
from app.pipeline.spatial_planner import (
    CANDIDATE_MODELS,
    DoorPlan,
    EstimatedDimensions,
    RelativePlacement,
    TopologicalFurnitureItem,
    TopologicalRoomPlan,
    VisionAnalysisError,
    analyze_room_photos,
    sample_wall_and_floor_colors_pillow,
)
from app.pipeline.spatial_solver import (
    create_obb,
    get_wall_specs,
    is_obb_in_room,
    obb_overlap_mtv,
    resolve_door_and_clearance,
    solve_spatial_layout,
)
from app.schemas import FurnitureItem, RoomDimensions, SceneManifest, SceneTextures
from main import app

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")


# ─── Helpers ──────────────────────────────────────────────────────────────────

def _by_id(items: list[FurnitureItem]) -> dict[str, FurnitureItem]:
    return {it.id: it for it in items}


def _parse_sse_frames(body_text: str) -> list[tuple[str, dict]]:
    """Parse raw text/event-stream response body into (event_name, parsed_json) tuples."""
    frames: list[tuple[str, dict]] = []
    for raw_frame in re.split(r"\r?\n\r?\n", body_text.strip()):
        if not raw_frame.strip():
            continue
        event_name = "message"
        data_lines: list[str] = []
        for line in raw_frame.splitlines():
            if not line or line.startswith(":"):
                continue
            if line.startswith("event:"):
                event_name = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                data_lines.append(line.split(":", 1)[1].lstrip())
        if data_lines:
            frames.append((event_name, json.loads("\n".join(data_lines))))
    return frames


def _make_synthetic_room_jpeg_bytes() -> bytes:
    img = Image.new("RGB", (640, 480), (240, 236, 228))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 340, 640, 480], fill=(176, 142, 104))
    draw.rectangle([180, 240, 460, 380], fill=(215, 205, 190), outline=(90, 80, 70), width=2)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88)
    return buf.getvalue()


def _assert_zero_floor_overlaps(
    items: list[FurnitureItem],
    room_w: float,
    room_l: float,
    door_obb=None,
) -> None:
    solids = [
        it
        for it in items
        if it.placement_type != "wall"
        and it.parent_id is None
        and not CATALOG_TEMPLATES[it.template_id].is_rug
    ]
    for it in solids:
        obb = create_obb(it.position[0], it.position[2], it.dimensions[0], it.dimensions[2], it.rotation_y)
        assert is_obb_in_room(obb, room_w, room_l, margin=0.02), (
            f"Item '{it.id}' at {it.position} rot={it.rotation_y} clips outside {room_w}x{room_l}m room"
        )
        if door_obb is not None:
            mtv = obb_overlap_mtv(obb, door_obb, gap=0.0)
            assert mtv is None, (
                f"Item '{it.id}' at {it.position} overlaps door clearance zone (mtv={mtv})"
            )

    for i in range(len(solids)):
        for j in range(i + 1, len(solids)):
            a, b = solids[i], solids[j]
            oa = create_obb(a.position[0], a.position[2], a.dimensions[0], a.dimensions[2], a.rotation_y)
            ob = create_obb(b.position[0], b.position[2], b.dimensions[0], b.dimensions[2], b.rotation_y)
            mtv = obb_overlap_mtv(oa, ob, gap=0.0)
            assert mtv is None, (
                f"Solid floor overlap between '{a.id}' ({a.position}) and '{b.id}' ({b.position}): mtv={mtv}"
            )


# ─── 1. Catalog Synchronization & Model Priority Test ────────────────────────

def test_catalog_sync_with_frontend() -> None:
    assert len(CATALOG_TEMPLATES) == 35, f"Expected 35 templates, got {len(CATALOG_TEMPLATES)}"
    assert len(MATERIAL_PRESETS) == 13, f"Expected 13 material presets, got {len(MATERIAL_PRESETS)}"
    assert CANDIDATE_MODELS[0] == ("v1beta", "gemini-3-flash-preview"), (
        f"Expected gemini-3-flash-preview first, got {CANDIDATE_MODELS[0]}"
    )

    frontend_catalog = REPO_DIR / "frontend" / "src" / "catalog" / "furnitureCatalog.ts"
    assert frontend_catalog.exists(), f"Missing {frontend_catalog}"
    ts_src = frontend_catalog.read_text(encoding="utf-8")

    cat_block = ts_src.split("export const CATALOG_ITEMS:", 1)[1].split("export type CatalogCategoryFilter", 1)[0]
    ts_ids = re.findall(r"id:\s*'([a-z0-9_]+)'", cat_block)
    assert len(ts_ids) == 35, f"Expected 35 frontend template IDs, parsed {len(ts_ids)}"
    assert set(ts_ids) == set(VALID_TEMPLATE_IDS), (
        f"Template mismatch! Missing: {set(ts_ids) - set(VALID_TEMPLATE_IDS)}, "
        f"Extra: {set(VALID_TEMPLATE_IDS) - set(ts_ids)}"
    )

    preset_block = ts_src.split("export const MATERIAL_PRESETS:", 1)[1].split("export const CATALOG_ITEMS:", 1)[0]
    ts_presets = re.findall(r"^\s*'([^']+)':\s*\{", preset_block, flags=re.MULTILINE)
    assert set(ts_presets) == set(VALID_MATERIAL_PRESETS), (
        f"Preset mismatch! Frontend={ts_presets} vs Backend={VALID_MATERIAL_PRESETS}"
    )
    print("[PASS] test_catalog_sync_with_frontend (35 templates, 13 presets, model priority)")


# ─── 2. Spatial Solver Unit Tests ────────────────────────────────────────────

def test_wall_ratio_corner_and_center_placement() -> None:
    W, L, H = 5.0, 6.0, 2.7
    plan = TopologicalRoomPlan(
        room_type="bedroom",
        door=DoorPlan(detected=False),
        furniture=[
            TopologicalFurnitureItem(
                id="wardrobe_left",
                template_id="wardrobe_two_door",
                label="Wardrobe",
                placement_type="floor",
                wall_anchor="back",
                wall_position_ratio=0.0,
                depth_zone="against_wall",
                facing="into_room",
            ),
            TopologicalFurnitureItem(
                id="bed_center",
                template_id="bed_modern_double",
                label="Bed",
                placement_type="floor",
                wall_anchor="back",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
                facing="into_room",
            ),
            TopologicalFurnitureItem(
                id="bookshelf_right",
                template_id="bookshelf_tall",
                label="Bookshelf",
                placement_type="floor",
                wall_anchor="back",
                wall_position_ratio=1.0,
                depth_zone="against_wall",
                facing="into_room",
            ),
            TopologicalFurnitureItem(
                id="desk_left_wall",
                template_id="desk_wooden",
                label="Desk",
                placement_type="floor",
                wall_anchor="left",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
                facing="into_room",
            ),
            TopologicalFurnitureItem(
                id="console_right_wall",
                template_id="stand_tv_console",
                label="Media Console",
                placement_type="floor",
                wall_anchor="right",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
                facing="into_room",
            ),
        ],
    )

    items, door = solve_spatial_layout(plan, W, L, H, detect_door=True)
    m = _by_id(items)

    assert door.wall == "front" and abs(door.position) < 1e-4 and door.swing == "inward"
    assert abs(m["bed_center"].rotation_y - 0.0) < 1e-3
    assert abs(m["bed_center"].position[0] - 0.0) < 0.05
    assert abs(m["bed_center"].position[2] - (-L / 2 + 2.1 / 2 + 0.04)) < 0.02

    assert m["wardrobe_left"].position[0] < -1.5
    assert m["bookshelf_right"].position[0] > 1.5
    assert abs(m["wardrobe_left"].position[2] - (-L / 2 + 0.60 / 2 + 0.04)) < 0.02

    assert abs(m["desk_left_wall"].rotation_y - math.pi / 2) < 1e-3
    assert abs(m["desk_left_wall"].position[0] - (-W / 2 + 0.70 / 2 + 0.04)) < 0.02

    assert abs(m["console_right_wall"].rotation_y - (-math.pi / 2)) < 1e-3
    assert abs(m["console_right_wall"].position[0] - (W / 2 - 0.40 / 2 - 0.04)) < 0.02

    walls = get_wall_specs(W, L)
    _, door_obb, _ = resolve_door_and_clearance(plan, W, L, H, True, None, walls)
    _assert_zero_floor_overlaps(items, W, L, door_obb=door_obb)
    print("[PASS] test_wall_ratio_corner_and_center_placement")


def test_door_clearance_avoidance() -> None:
    W, L, H = 4.5, 5.0, 2.7
    plan = TopologicalRoomPlan(
        room_type="office",
        door=DoorPlan(detected=True, wall="right", position_ratio=0.5, width_m=0.9, swing="outward"),
        furniture=[
            TopologicalFurnitureItem(
                id="wardrobe_blocking",
                template_id="wardrobe_two_door",
                label="Wardrobe",
                placement_type="floor",
                wall_anchor="right",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
                facing="into_room",
            ),
        ],
    )
    items, door = solve_spatial_layout(plan, W, L, H, detect_door=True)
    assert door.wall == "right"
    assert abs(door.position - 0.0) < 1e-3
    assert door.swing == "outward"

    walls = get_wall_specs(W, L)
    _, door_obb, _ = resolve_door_and_clearance(plan, W, L, H, True, None, walls)
    _assert_zero_floor_overlaps(items, W, L, door_obb=door_obb)

    w_item = _by_id(items)["wardrobe_blocking"]
    assert abs(w_item.position[2]) > 0.9, f"Expected wardrobe shifted clear of doorway, got {w_item.position}"

    plan_corner = TopologicalRoomPlan(
        door=DoorPlan(detected=True, wall="back", position_ratio=0.0, width_m=0.9, swing="inward"),
        furniture=[],
    )
    _, corner_door = solve_spatial_layout(plan_corner, 4.0, 5.0, 2.7, detect_door=True)
    expected_max = 4.0 / 2.0 - 0.9 / 2.0 - 0.15
    assert abs(corner_door.position - (-expected_max)) < 1e-3, (
        f"Expected door clamped to {-expected_max}, got {corner_door.position}"
    )
    print("[PASS] test_door_clearance_avoidance")


def test_bedroom_nightstands_stacked_lamp_chair_desk_and_wall_tv() -> None:
    W, L, H = 4.5, 5.5, 2.8
    plan = TopologicalRoomPlan(
        room_type="bedroom",
        wall_color_hex="#EFECE6",
        floor_color_hex="#C4A67A",
        door=DoorPlan(detected=True, wall="front", position_ratio=0.85, width_m=0.9, swing="inward"),
        furniture=[
            TopologicalFurnitureItem(
                id="bed_1",
                template_id="bed_modern_double",
                label="Modern Double Bed",
                placement_type="floor",
                color_hex="#D8CEBE",
                material_preset="Warm Beige",
                wall_anchor="back",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
                facing="into_room",
            ),
            TopologicalFurnitureItem(
                id="nightstand_left",
                template_id="nightstand_modern",
                label="Left Nightstand",
                placement_type="floor",
                color_hex="#C49E6C",
                material_preset="Oak Wood",
                wall_anchor="back",
                wall_position_ratio=0.25,
                depth_zone="against_wall",
                facing="into_room",
                relative_to=RelativePlacement(target_id="bed_1", relation="left_of"),
            ),
            TopologicalFurnitureItem(
                id="table_lamp_1",
                template_id="lamp_table_modern",
                label="Bedside Lamp",
                placement_type="surface",
                color_hex="#EFECE6",
                material_preset="Warm Beige",
                wall_anchor="back",
                wall_position_ratio=0.25,
                relative_to=RelativePlacement(target_id="nightstand_left", relation="on_top_of"),
            ),
            TopologicalFurnitureItem(
                id="rug_1",
                template_id="rug_area_large",
                label="Wool Rug",
                placement_type="floor",
                color_hex="#D8CEBE",
                material_preset="Warm Beige",
                wall_anchor="center",
                depth_zone="center",
                relative_to=RelativePlacement(target_id="bed_1", relation="underneath"),
            ),
            TopologicalFurnitureItem(
                id="desk_1",
                template_id="desk_wooden",
                label="Study Desk",
                placement_type="floor",
                color_hex="#C49E6C",
                material_preset="Oak Wood",
                wall_anchor="left",
                wall_position_ratio=0.35,
                depth_zone="against_wall",
                facing="into_room",
            ),
            TopologicalFurnitureItem(
                id="chair_1",
                template_id="chair_office_mesh",
                label="Office Chair",
                placement_type="floor",
                color_hex="#1E2024",
                material_preset="Matte Black",
                wall_anchor="left",
                depth_zone="near_wall",
                facing="into_room",
                relative_to=RelativePlacement(target_id="desk_1", relation="in_front_of"),
            ),
            TopologicalFurnitureItem(
                id="desk_lamp",
                template_id="lamp_table_modern",
                label="Desk Lamp",
                placement_type="surface",
                relative_to=RelativePlacement(target_id="desk_1", relation="on_top_of"),
            ),
            TopologicalFurnitureItem(
                id="desk_plant",
                template_id="plant_table_mini",
                label="Mini Plant",
                placement_type="surface",
                relative_to=RelativePlacement(target_id="desk_1", relation="on_top_of"),
            ),
            TopologicalFurnitureItem(
                id="wall_tv_1",
                template_id="wall_tv_flat",
                label="Wall TV",
                placement_type="wall",
                color_hex="#1E2024",
                material_preset="Matte Black",
                wall_anchor="right",
                wall_position_ratio=0.5,
                mount_height_m=1.45,
            ),
            TopologicalFurnitureItem(
                id="wall_art_1",
                template_id="wall_art_canvas",
                label="Framed Canvas",
                placement_type="wall",
                wall_anchor="right",
                wall_position_ratio=0.5,
                mount_height_m=1.45,
            ),
            TopologicalFurnitureItem(
                id="floor_lamp_orphan",
                template_id="plant_table_mini",
                label="Unstacked Mini Plant",
                placement_type="surface",
                wall_anchor="front",
                wall_position_ratio=0.15,
                relative_to=None,
            ),
        ],
    )

    items, _ = solve_spatial_layout(plan, W, L, H, detect_door=True)
    m = _by_id(items)

    bed = m["bed_1"]
    ns = m["nightstand_left"]
    expected_ns_x = bed.position[0] - (bed.dimensions[0] / 2 + ns.dimensions[0] / 2 + 0.12)
    assert abs(ns.position[0] - expected_ns_x) < 0.02
    assert abs(ns.position[2] - (-L / 2 + ns.dimensions[2] / 2 + 0.04)) < 0.02

    lamp = m["table_lamp_1"]
    assert lamp.parent_id == "nightstand_left"
    assert lamp.placement_type == "surface"
    assert abs(lamp.position[1] - ns.dimensions[1]) < 1e-3

    d_lamp, d_plant, desk = m["desk_lamp"], m["desk_plant"], m["desk_1"]
    assert d_lamp.parent_id == "desk_1" and d_plant.parent_id == "desk_1"
    assert abs(d_lamp.position[1] - desk.dimensions[1]) < 1e-3
    assert abs(d_plant.position[1] - desk.dimensions[1]) < 1e-3
    sep = math.hypot(d_lamp.position[0] - d_plant.position[0], d_lamp.position[2] - d_plant.position[2])
    assert sep > 0.30

    orphan = m["floor_lamp_orphan"]
    assert orphan.parent_id is None and abs(orphan.position[1] - 0.0) < 1e-3

    chair = m["chair_1"]
    assert chair.position[0] > desk.position[0] + 0.5
    assert abs(chair.position[2] - desk.position[2]) < 0.15
    assert abs(chair.rotation_y - (-math.pi / 2)) < 1e-3

    tv = m["wall_tv_1"]
    assert tv.placement_type == "wall" and tv.placement == "wall"
    assert tv.attached_wall == "right"
    assert abs(tv.position[0] - (W / 2 - (tv.dimensions[2] / 2 + 0.01))) < 1e-3
    assert abs(tv.position[1] - 1.45) < 1e-3

    art = m["wall_art_1"]
    assert art.attached_wall == "right"
    assert abs(art.position[2] - tv.position[2]) >= (tv.dimensions[0] + art.dimensions[0]) / 2

    rug = m["rug_1"]
    assert abs(rug.position[1]) < 1e-3
    assert abs(rug.position[0] - bed.position[0]) < 0.05

    walls = get_wall_specs(W, L)
    _, door_obb, _ = resolve_door_and_clearance(plan, W, L, H, True, None, walls)
    _assert_zero_floor_overlaps(items, W, L, door_obb=door_obb)
    print("[PASS] test_bedroom_nightstands_stacked_lamp_chair_desk_and_wall_tv")


def test_crowded_living_room_deoverlap_and_coffee_table() -> None:
    W, L, H = 4.2, 4.8, 2.7
    plan = TopologicalRoomPlan(
        room_type="living_room",
        door=DoorPlan(detected=True, wall="front", position_ratio=0.5, width_m=0.9, swing="inward"),
        furniture=[
            TopologicalFurnitureItem(
                id="sofa_1",
                template_id="sofa_three_seater",
                label="3-Seater Sofa",
                wall_anchor="back",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
            ),
            TopologicalFurnitureItem(
                id="coffee_1",
                template_id="table_coffee",
                label="Coffee Table",
                wall_anchor="center",
                relative_to=RelativePlacement(target_id="sofa_1", relation="in_front_of"),
            ),
            TopologicalFurnitureItem(
                id="armchair_1",
                template_id="armchair_lounge",
                label="Armchair",
                wall_anchor="back",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
            ),
            TopologicalFurnitureItem(
                id="lamp_1",
                template_id="lamp_floor_arc",
                label="Arc Lamp",
                wall_anchor="back",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
            ),
            TopologicalFurnitureItem(
                id="plant_1",
                template_id="plant_potted_monstera",
                label="Monstera",
                wall_anchor="back",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
            ),
            TopologicalFurnitureItem(
                id="console_1",
                template_id="stand_tv_console",
                label="TV Console",
                wall_anchor="right",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
            ),
            TopologicalFurnitureItem(
                id="mini_plant_coffee",
                template_id="plant_table_mini",
                label="Coffee Table Plant",
                placement_type="surface",
                relative_to=RelativePlacement(target_id="coffee_1", relation="on_top_of"),
            ),
        ],
    )
    items, _ = solve_spatial_layout(plan, W, L, H, detect_door=True)
    m = _by_id(items)

    sofa, coffee = m["sofa_1"], m["coffee_1"]
    edge_gap = (coffee.position[2] - coffee.dimensions[2] / 2) - (sofa.position[2] + sofa.dimensions[2] / 2)
    assert 0.35 <= edge_gap <= 0.75

    mp = m["mini_plant_coffee"]
    assert mp.parent_id == "coffee_1"
    assert abs(mp.position[0] - coffee.position[0]) < 1e-3
    assert abs(mp.position[1] - coffee.dimensions[1]) < 1e-3
    assert abs(mp.position[2] - coffee.position[2]) < 1e-3

    walls = get_wall_specs(W, L)
    _, door_obb, _ = resolve_door_and_clearance(plan, W, L, H, True, None, walls)
    _assert_zero_floor_overlaps(items, W, L, door_obb=door_obb)
    print("[PASS] test_crowded_living_room_deoverlap_and_coffee_table")


# ─── 3. Endpoint Angle Parsing & Pure-Pillow Fallback Check ──────────────────

def test_photo_angle_parsing_and_pillow_color_fallback() -> None:
    assert _parse_photo_angles(None, 3) == ["general", "general", "general"]
    assert _parse_photo_angles(['["back", "left", "right"]'], 3) == ["back", "left", "right"]
    assert _parse_photo_angles(["back", "left"], 3) == ["back", "left", "general"]
    assert _parse_photo_angles(["BACK", "Front"], 2) == ["back", "front"]

    # Test with in-memory bytes
    synthetic_bytes = _make_synthetic_room_jpeg_bytes()
    w_hex_b, f_hex_b = sample_wall_and_floor_colors_pillow([synthetic_bytes])
    assert is_valid_hex(w_hex_b) and is_valid_hex(f_hex_b), f"Invalid bytes fallback hex: {w_hex_b}, {f_hex_b}"

    # Test with Path on test_room.jpg
    sample_img = BACKEND_DIR / "data" / "test" / "test_room.jpg"
    if sample_img.exists():
        w_hex, f_hex = sample_wall_and_floor_colors_pillow([sample_img])
        assert is_valid_hex(w_hex) and is_valid_hex(f_hex), f"Invalid file fallback hex: {w_hex}, {f_hex}"
    print(f"[PASS] test_photo_angle_parsing_and_pillow_color_fallback (wall={w_hex_b}, floor={f_hex_b})")


# ─── 4. Health Routes & Single-Request Stateless SSE Endpoint Tests ──────────

def test_health_and_single_request_sse_endpoint() -> None:
    """Verify /health, /api/health, honest error SSE, and complete single-request SSE flow."""
    client = TestClient(app)

    # 4a. Both health routes return 200 OK JSON
    for path in ("/health", "/api/health"):
        r = client.get(path)
        assert r.status_code == 200, f"Expected 200 on {path}, got {r.status_code}"
        body = r.json()
        assert body["status"] == "ok"

    synthetic_bytes = _make_synthetic_room_jpeg_bytes()

    # 4b. Missing GEMINI_API_KEY -> honest SSE error event (no silent mock manifest)
    with patch("app.pipeline.spatial_planner.get_settings") as mock_settings, patch.dict(
        os.environ, {"GEMINI_API_KEY": ""}, clear=False
    ):
        mock_settings.return_value.gemini_api_key = ""

        # Direct call raises VisionAnalysisError
        try:
            analyze_room_photos([synthetic_bytes], photo_angles=["back"])
            raise AssertionError("Expected VisionAnalysisError when GEMINI_API_KEY is missing")
        except VisionAnalysisError as exc:
            assert "GEMINI_API_KEY" in str(exc)

        # Single-request POST /api/v1/rooms/generate streams SSE error event
        resp = client.post(
            "/api/v1/rooms/generate",
            data={
                "width_m": "4.0",
                "length_m": "5.0",
                "height_m": "2.7",
                "photo_angles": '["back"]',
                "estimate_dimensions": "false",
                "detect_door": "true",
            },
            files=[("images", ("room.jpg", synthetic_bytes, "image/jpeg"))],
        )
        assert resp.status_code == 200
        assert "text/event-stream" in resp.headers.get("content-type", "")
        assert "no-cache" in resp.headers.get("cache-control", "")
        assert resp.headers.get("x-accel-buffering") == "no"

        frames = _parse_sse_frames(resp.text)
        event_names = [name for name, _ in frames]
        assert "error" in event_names, f"Expected 'error' event, got {event_names}"
        assert "manifest" not in event_names, "Must never emit a fallback manifest on Vision failure"
        err_payload = next(data for name, data in frames if name == "error")
        assert "GEMINI_API_KEY" in (err_payload.get("error") or "")

    # 4c. Mocked successful Gemini Vision -> streams status -> manifest -> done with zero disk writes
    mock_plan = TopologicalRoomPlan(
        room_type="bedroom",
        estimated_dimensions=EstimatedDimensions(width_m=4.2, length_m=5.0, height_m=2.7),
        wall_color_hex="#EFECE6",
        floor_color_hex="#C4A67A",
        door=DoorPlan(detected=True, wall="front", position_ratio=0.8, width_m=0.9, swing="inward"),
        furniture=[
            TopologicalFurnitureItem(
                id="bed_1",
                template_id="bed_modern_double",
                label="Modern Double Bed",
                placement_type="floor",
                color_hex="#D8CEBE",
                material_preset="Warm Beige",
                wall_anchor="back",
                wall_position_ratio=0.5,
                depth_zone="against_wall",
                facing="into_room",
            )
        ],
    )

    jobs_dir = BACKEND_DIR / "data" / "jobs"
    before_jobs = set(jobs_dir.iterdir()) if jobs_dir.exists() else set()

    with patch("app.pipeline.spatial_planner.analyze_room_photos", return_value=mock_plan):
        resp = client.post(
            "/api/v1/rooms/generate",
            data={
                "width_m": "4.0",
                "length_m": "5.0",
                "height_m": "2.7",
                "photo_angles": '["back"]',
                "estimate_dimensions": "true",
                "detect_door": "true",
            },
            files=[("images", ("room.jpg", synthetic_bytes, "image/jpeg"))],
        )

    assert resp.status_code == 200
    assert "text/event-stream" in resp.headers.get("content-type", "")
    frames = _parse_sse_frames(resp.text)
    event_names = [name for name, _ in frames]
    assert "status" in event_names
    assert "manifest" in event_names
    assert event_names[-1] == "done", f"Expected terminal 'done' event, got {event_names}"

    manifest_data = next(data for name, data in frames if name == "manifest")
    assert len(manifest_data["furniture"]) == 1
    assert manifest_data["room_dimensions"]["width_m"] == 4.2
    assert manifest_data["room_dimensions"]["wall_color"] == "#EFECE6"

    after_jobs = set(jobs_dir.iterdir()) if jobs_dir.exists() else set()
    assert after_jobs == before_jobs, "Stateless endpoint must not write job files to disk!"

    print("[PASS] test_health_and_single_request_sse_endpoint (zero disk writes verified)")


# ─── 5. Live Gemini Vision End-to-End Test ───────────────────────────────────

def test_live_gemini_vision_pipeline() -> None:
    sample_img = BACKEND_DIR / "data" / "test" / "test_room.jpg"
    assert sample_img.exists(), f"Missing sample room photo at {sample_img}"

    img_bytes = sample_img.read_bytes()
    print(f"[LIVE TEST] Running Gemini Vision (in-memory bytes) on: {sample_img.name} ({len(img_bytes)} bytes)")
    room_dims = RoomDimensions(width_m=4.2, length_m=5.0, height_m=2.7)

    plan = analyze_room_photos(
        images=[img_bytes],
        photo_angles=["back"],
        room_dimensions=room_dims,
        estimate_dimensions=True,
        detect_door=True,
    )

    assert plan.room_type in ("bedroom", "living_room", "office", "dining", "studio")
    assert is_valid_hex(plan.wall_color_hex), f"Invalid wall hex: {plan.wall_color_hex}"
    assert is_valid_hex(plan.floor_color_hex), f"Invalid floor hex: {plan.floor_color_hex}"
    assert plan.estimated_dimensions is not None, "Expected estimated_dimensions from Gemini"
    assert len(plan.furniture) >= 1, "Expected at least 1 detected furniture item in room photo"

    for item in plan.furniture:
        assert item.template_id in VALID_TEMPLATE_IDS, f"Invalid template_id: {item.template_id}"
        assert item.material_preset in VALID_MATERIAL_PRESETS, f"Invalid preset: {item.material_preset}"
        assert is_valid_hex(item.color_hex), f"Invalid item hex: {item.color_hex}"

    w = max(2.0, min(15.0, plan.estimated_dimensions.width_m))
    l = max(2.0, min(15.0, plan.estimated_dimensions.length_m))
    h = max(2.2, min(5.0, plan.estimated_dimensions.height_m))

    furniture_items, resolved_door = solve_spatial_layout(
        plan=plan,
        room_width_m=w,
        room_length_m=l,
        room_height_m=h,
        detect_door=True,
    )

    manifest = SceneManifest(
        job_id="live-test-job",
        room_dimensions=RoomDimensions(
            width_m=w,
            length_m=l,
            height_m=h,
            shape_type="rectangle",
            wall_color=plan.wall_color_hex,
            floor_color=plan.floor_color_hex,
            door=resolved_door,
        ),
        textures=SceneTextures(),
        furniture=furniture_items,
    )

    walls = get_wall_specs(w, l)
    _, door_obb, _ = resolve_door_and_clearance(plan, w, l, h, True, None, walls)
    _assert_zero_floor_overlaps(manifest.furniture, w, l, door_obb=door_obb)

    manifest_dict = manifest.model_dump()
    assert len(manifest_dict["furniture"]) == len(plan.furniture)

    print(
        f"[PASS] test_live_gemini_vision_pipeline -> room={plan.room_type}, "
        f"dims={w:.2f}x{l:.2f}x{h:.2f}m, wall={plan.wall_color_hex}, floor={plan.floor_color_hex}, "
        f"door={resolved_door.wall}@{resolved_door.position:.2f}m({resolved_door.swing}), "
        f"items={[(f.id, f.template_id, f.placement_type, f.parent_id, f.attached_wall) for f in manifest.furniture]}"
    )


if __name__ == "__main__":
    test_catalog_sync_with_frontend()
    test_wall_ratio_corner_and_center_placement()
    test_door_clearance_avoidance()
    test_bedroom_nightstands_stacked_lamp_chair_desk_and_wall_tv()
    test_crowded_living_room_deoverlap_and_coffee_table()
    test_photo_angle_parsing_and_pillow_color_fallback()
    test_health_and_single_request_sse_endpoint()
    test_live_gemini_vision_pipeline()
    print("\nALL PHASE 7 BACKEND TESTS PASSED!")
