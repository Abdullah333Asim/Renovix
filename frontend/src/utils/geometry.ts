import type {
  BoxWallId,
  FurnitureItem,
  RoomDimensions,
  WallAttachmentId,
} from '../types/room';
import { resolveItemPlacementMeta } from '../catalog/furnitureCatalog';

// ─── 2D Geometry, Wall-Mount & Stacking Physics Utilities ─────────────────────
// All floor coordinates are [x, z] in metres (Y is the vertical axis in Three.js).

export const WALL_CLEARANCE_M = 0.03;
export const FURNITURE_GAP_M = 0.01;
export const GRID_SNAP_M = 0.05;
export const WALL_MOUNT_OFFSET_M = 0.01;
export const WALL_ITEM_GAP_M = 0.04;
export const WALL_EDGE_MARGIN_M = 0.05;
export const SURFACE_EDGE_MARGIN_M = 0.02;

export interface OBB2D {
  cx: number;
  cz: number;
  hw: number; // Half width (local X)
  hd: number; // Half depth (local Z)
  uxX: number; // Rotated local +X unit vector
  uxZ: number;
  uzX: number; // Rotated local +Z unit vector
  uzZ: number;
}

export interface SolidObstacle {
  id: string;
  obb: OBB2D;
}

export interface RoomWallSegment {
  id: WallAttachmentId;
  key: string;
  doorWallKey?: BoxWallId;
  p1: [number, number];
  p2: [number, number];
  midX: number;
  midZ: number;
  length: number;
  tx: number; // Unit horizontal tangent along wall matching mounted item's local +X
  tz: number;
  nx: number; // Unit outward normal (pointing away from interior)
  nz: number;
  ix: number; // Unit inward normal (pointing into interior)
  iz: number;
  rotY: number; // Wall box mesh rotation around Y
  mountRotY: number; // Mounted item rotation around Y so local +Z faces inward
}

export interface WallObstacle2D {
  id: string;
  u: number;
  y: number;
  w: number;
  h: number;
}

export interface WallMountPlacement {
  position: [number, number, number];
  rotationY: number;
  attachedWall: WallAttachmentId;
  wallKey: string;
}

// ─── Polygon Helpers ──────────────────────────────────────────────────────────

export function isPointInPolygon(
  point: [number, number],
  polygon: [number, number][],
): boolean {
  const [x, z] = point;
  let inside = false;
  const n = polygon.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    const intersect =
      zi > z !== zj > z &&
      x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function closestPointOnSegment(
  p: [number, number],
  a: [number, number],
  b: [number, number],
): [number, number] {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return a;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / lenSq));
  return [a[0] + t * dx, a[1] + t * dz];
}

export function clampToPolygon(
  point: [number, number],
  polygon: [number, number][],
): [number, number] {
  if (isPointInPolygon(point, polygon)) return point;

  let bestDist = Infinity;
  let best: [number, number] = polygon[0];
  const n = polygon.length;
  for (let i = 0; i < n; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % n];
    const closest = closestPointOnSegment(point, a, b);
    const dx = closest[0] - point[0];
    const dz = closest[1] - point[1];
    const dist = dx * dx + dz * dz;
    if (dist < bestDist) {
      bestDist = dist;
      best = closest;
    }
  }
  return best;
}

export function polygonSignedArea(polygon: [number, number][]): number {
  let area = 0;
  const n = polygon.length;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = polygon[i];
    const [x1, z1] = polygon[(i + 1) % n];
    area += x0 * z1 - x1 * z0;
  }
  return area / 2;
}

export function polygonArea(polygon: [number, number][]): number {
  return Math.abs(polygonSignedArea(polygon));
}

// ─── Unified Room Wall Segments (Standard Box & Custom Polygon) ───────────────

/**
 * Single source of truth for interior room wall segments used by RoomShell,
 * wall-mounted spawning/dragging, cutaway sync, and inspector wall switching.
 *
 * Box convention (user-facing from default +X/+Z orbit camera):
 * - 'back'  at z = -L/2 (far wall facing the viewer; hosts default door wall='front')
 * - 'front' at z = +L/2 (near wall toward viewer; hosts door wall='back')
 * - 'left'  at x = -W/2
 * - 'right' at x = +W/2
 */
export function getRoomWallSegments(roomDims: RoomDimensions): RoomWallSegment[] {
  const { widthM: W, lengthM: L, shapeType, polygonVertices } = roomDims;

  if (shapeType === 'custom_polygon' && polygonVertices && polygonVertices.length >= 3) {
    const n = polygonVertices.length;
    const winding = polygonSignedArea(polygonVertices) >= 0 ? 1 : -1;
    const segments: RoomWallSegment[] = [];

    for (let i = 0; i < n; i++) {
      const p1 = polygonVertices[i];
      const p2 = polygonVertices[(i + 1) % n];
      const dx = p2[0] - p1[0];
      const dz = p2[1] - p1[1];
      const length = Math.hypot(dx, dz);
      if (length < 1e-4) continue;

      const angle = Math.atan2(dz, dx);
      const nx = (winding * dz) / length;
      const nz = (-winding * dx) / length;
      const ix = -nx;
      const iz = -nz;
      const mountRotY = Math.atan2(ix, iz);
      // Local +X of item rotated by mountRotY is (cos(mountRotY), -sin(mountRotY)) = (iz, -ix)
      const tx = iz;
      const tz = -ix;

      segments.push({
        id: i,
        key: `poly-${i}`,
        p1,
        p2,
        midX: (p1[0] + p2[0]) / 2,
        midZ: (p1[1] + p2[1]) / 2,
        length,
        tx,
        tz,
        nx,
        nz,
        ix,
        iz,
        rotY: -angle,
        mountRotY,
      });
    }
    return segments;
  }

  return [
    {
      id: 'back',
      key: 'box-back',
      doorWallKey: 'back',
      p1: [-W / 2, -L / 2],
      p2: [W / 2, -L / 2],
      midX: 0,
      midZ: -L / 2,
      length: W,
      tx: 1,
      tz: 0,
      nx: 0,
      nz: -1,
      ix: 0,
      iz: 1,
      rotY: Math.PI,
      mountRotY: 0,
    },
    {
      id: 'front',
      key: 'box-front',
      doorWallKey: 'front',
      p1: [W / 2, L / 2],
      p2: [-W / 2, L / 2],
      midX: 0,
      midZ: L / 2,
      length: W,
      tx: -1,
      tz: 0,
      nx: 0,
      nz: 1,
      ix: 0,
      iz: -1,
      rotY: 0,
      mountRotY: Math.PI,
    },
    {
      id: 'left',
      key: 'box-left',
      doorWallKey: 'left',
      p1: [-W / 2, L / 2],
      p2: [-W / 2, -L / 2],
      midX: -W / 2,
      midZ: 0,
      length: L,
      tx: 0,
      tz: -1,
      nx: -1,
      nz: 0,
      ix: 1,
      iz: 0,
      rotY: Math.PI / 2,
      mountRotY: Math.PI / 2,
    },
    {
      id: 'right',
      key: 'box-right',
      doorWallKey: 'right',
      p1: [W / 2, -L / 2],
      p2: [W / 2, L / 2],
      midX: W / 2,
      midZ: 0,
      length: L,
      tx: 0,
      tz: 1,
      nx: 1,
      nz: 0,
      ix: -1,
      iz: 0,
      rotY: -Math.PI / 2,
      mountRotY: -Math.PI / 2,
    },
  ];
}

export function getWallSegmentKey(
  wallId: WallAttachmentId | undefined,
  roomDims: RoomDimensions,
): string | null {
  const seg = getWallSegmentById(wallId, roomDims);
  return seg ? seg.key : null;
}

export function getWallSegmentById(
  wallId: WallAttachmentId | undefined,
  roomDims: RoomDimensions,
): RoomWallSegment | undefined {
  if (wallId === undefined) return undefined;
  const segments = getRoomWallSegments(roomDims);
  return segments.find((s) => s.id === wallId);
}

export function getDefaultBackWallSegment(roomDims: RoomDimensions): RoomWallSegment {
  const segments = getRoomWallSegments(roomDims);
  const backBox = segments.find((s) => s.id === 'back');
  if (backBox) return backBox;

  // For custom polygons, prefer the wall segment best facing +Z (visible back wall)
  let best = segments[0];
  let bestScore = -Infinity;
  for (const seg of segments) {
    // Score combines inward normal pointing +Z and wall width
    const score = seg.iz * 2.0 - seg.midZ * 0.25 + Math.min(seg.length, 4) * 0.15;
    if (score > bestScore) {
      bestScore = score;
      best = seg;
    }
  }
  return best;
}

export function findNearestWallSegment(
  pointXZ: [number, number],
  roomDims: RoomDimensions,
): RoomWallSegment {
  const segments = getRoomWallSegments(roomDims);
  let best = segments[0];
  let bestDistSq = Infinity;

  for (const seg of segments) {
    const closest = closestPointOnSegment(pointXZ, seg.p1, seg.p2);
    const dx = pointXZ[0] - closest[0];
    const dz = pointXZ[1] - closest[1];
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = seg;
    }
  }
  return best;
}

// ─── Item Collision Classification (Catalog Metadata Driven) ──────────────────

/**
 * Returns true for items that should NOT participate in floor-to-floor solid collision:
 * wall-mounted items, stackable surface items, and flat floor rugs.
 */
export function isNonCollidingFloorItem(
  item: Pick<
    FurnitureItem,
    'templateId' | 'placementType' | 'placement' | 'isRug' | 'supportsStacking'
  >,
): boolean {
  const meta = resolveItemPlacementMeta(item);
  return meta.placementType !== 'floor' || meta.isRug;
}

// ─── 2D OBB Math (Three.js Right-Handed Y Rotation) ───────────────────────────

export function createOBB(
  cx: number,
  cz: number,
  width: number,
  depth: number,
  rotationY: number,
): OBB2D {
  const cos = Math.cos(rotationY);
  const sin = Math.sin(rotationY);
  return {
    cx,
    cz,
    hw: Math.max(0.05, width / 2),
    hd: Math.max(0.05, depth / 2),
    uxX: cos,
    uxZ: -sin,
    uzX: sin,
    uzZ: cos,
  };
}

export function getRotatedHalfExtents(
  width: number,
  depth: number,
  rotationY: number,
): [number, number] {
  const cos = Math.abs(Math.cos(rotationY));
  const sin = Math.abs(Math.sin(rotationY));
  const hw = width / 2;
  const hd = depth / 2;
  return [hw * cos + hd * sin, hw * sin + hd * cos];
}

export function getOBBCorners(obb: OBB2D): [number, number][] {
  const { cx, cz, hw, hd, uxX, uxZ, uzX, uzZ } = obb;
  const wx = uxX * hw;
  const wz = uxZ * hw;
  const dx = uzX * hd;
  const dz = uzZ * hd;
  return [
    [cx - wx - dx, cz - wz - dz],
    [cx + wx - dx, cz + wz - dz],
    [cx + wx + dx, cz + wz + dz],
    [cx - wx + dx, cz - wz + dz],
  ];
}

export function getOBBOverlapMTV(
  a: OBB2D,
  b: OBB2D,
  gap: number = FURNITURE_GAP_M,
): [number, number] | null {
  const dx = a.cx - b.cx;
  const dz = a.cz - b.cz;

  const rMaxA = Math.hypot(a.hw, a.hd);
  const rMaxB = Math.hypot(b.hw, b.hd);
  if (dx * dx + dz * dz > (rMaxA + rMaxB + gap + 0.02) ** 2) {
    return null;
  }

  const axes: [number, number][] = [
    [a.uxX, a.uxZ],
    [a.uzX, a.uzZ],
    [b.uxX, b.uxZ],
    [b.uzX, b.uzZ],
  ];

  let minOverlap = Infinity;
  let bestAxisX = 0;
  let bestAxisZ = 0;

  for (let i = 0; i < 4; i++) {
    const ax = axes[i][0];
    const az = axes[i][1];

    const projA =
      Math.abs(a.uxX * ax + a.uxZ * az) * a.hw +
      Math.abs(a.uzX * ax + a.uzZ * az) * a.hd;
    const projB =
      Math.abs(b.uxX * ax + b.uxZ * az) * b.hw +
      Math.abs(b.uzX * ax + b.uzZ * az) * b.hd;

    const centerProj = dx * ax + dz * az;
    const overlap = projA + projB + gap - Math.abs(centerProj);

    if (overlap <= 0) {
      return null;
    }

    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = centerProj >= 0 ? 1 : -1;
      bestAxisX = ax * sign;
      bestAxisZ = az * sign;
    }
  }

  return [bestAxisX * minOverlap, bestAxisZ * minOverlap];
}

export function buildSolidObstacles(
  items: FurnitureItem[],
  excludeId?: string,
): SolidObstacle[] {
  const obstacles: SolidObstacle[] = [];
  for (const item of items) {
    if (item.id === excludeId) continue;
    if (isNonCollidingFloorItem(item)) continue;
    obstacles.push({
      id: item.id,
      obb: createOBB(
        item.position[0],
        item.position[2],
        item.dimensions[0],
        item.dimensions[2],
        item.rotationY,
      ),
    });
  }
  return obstacles;
}

/**
 * Builds floor obstacles for a `'surface'` item resting on the floor (Y = 0):
 * includes non-stackable solid floor items AND other unstacked floor-level surface items,
 * while excluding `supportsStacking` furniture so the item can seamlessly hop onto tabletops.
 */
export function buildFloorObstaclesForSurfaceItem(
  items: FurnitureItem[],
  excludeId?: string,
): SolidObstacle[] {
  const obstacles: SolidObstacle[] = [];
  for (const item of items) {
    if (item.id === excludeId) continue;
    const meta = resolveItemPlacementMeta(item);
    if (meta.placementType === 'wall' || meta.isRug) continue;
    // Do not block against stacking parents so dragging into a table/nightstand climbs onto it
    if (meta.supportsStacking) continue;
    // Skip items currently stacked on an elevated surface
    if (item.parentId) continue;

    obstacles.push({
      id: item.id,
      obb: createOBB(
        item.position[0],
        item.position[2],
        item.dimensions[0],
        item.dimensions[2],
        item.rotationY,
      ),
    });
  }
  return obstacles;
}

export function collidesWithObstacles(
  obb: OBB2D,
  obstacles: SolidObstacle[],
  gap: number = FURNITURE_GAP_M,
): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    if (getOBBOverlapMTV(obb, obstacles[i].obb, gap) !== null) {
      return true;
    }
  }
  return false;
}

// ─── Segment Intersection & Polygon Boundary Tests ────────────────────────────

function segmentsStrictlyIntersect(
  a1: [number, number],
  a2: [number, number],
  b1: [number, number],
  b2: [number, number],
): boolean {
  const cross = (o: [number, number], p: [number, number], q: [number, number]) =>
    (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);

  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);

  return (
    ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
    ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6))
  );
}

function pointToPolygonEdgeDist(
  p: [number, number],
  polygon: [number, number][],
): { dist: number; closest: [number, number]; inwardNormal: [number, number] } {
  const n = polygon.length;
  const winding = polygonSignedArea(polygon) >= 0 ? 1 : -1;

  let bestDistSq = Infinity;
  let bestClosest: [number, number] = polygon[0];
  let bestInward: [number, number] = [0, 0];

  for (let i = 0; i < n; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % n];
    const closest = closestPointOnSegment(p, a, b);
    const dx = p[0] - closest[0];
    const dz = p[1] - closest[1];
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestClosest = closest;
      const ex = b[0] - a[0];
      const ez = b[1] - a[1];
      const eLen = Math.hypot(ex, ez) || 1;
      bestInward = [(-winding * ez) / eLen, (winding * ex) / eLen];
    }
  }

  return {
    dist: Math.sqrt(bestDistSq),
    closest: bestClosest,
    inwardNormal: bestInward,
  };
}

export function isPointInsideOBB(p: [number, number], obb: OBB2D, pad = 0): boolean {
  const dx = p[0] - obb.cx;
  const dz = p[1] - obb.cz;
  const lx = dx * obb.uxX + dz * obb.uxZ;
  const lz = dx * obb.uzX + dz * obb.uzZ;
  return Math.abs(lx) <= obb.hw + pad && Math.abs(lz) <= obb.hd + pad;
}

export function isOBBInsideRoom(
  obb: OBB2D,
  roomDims: RoomDimensions,
  wallMargin: number = WALL_CLEARANCE_M,
): boolean {
  const { widthM, lengthM, shapeType, polygonVertices } = roomDims;

  if (shapeType === 'custom_polygon' && polygonVertices && polygonVertices.length >= 3) {
    if (!isPointInPolygon([obb.cx, obb.cz], polygonVertices)) return false;

    const corners = getOBBCorners(obb);
    const minClearance = Math.max(0, wallMargin - 1e-4);

    for (let i = 0; i < 4; i++) {
      const c = corners[i];
      if (!isPointInPolygon(c, polygonVertices)) return false;
      const { dist } = pointToPolygonEdgeDist(c, polygonVertices);
      if (dist < minClearance) return false;
    }

    const n = polygonVertices.length;
    for (let i = 0; i < 4; i++) {
      const a1 = corners[i];
      const a2 = corners[(i + 1) % 4];
      for (let j = 0; j < n; j++) {
        const b1 = polygonVertices[j];
        const b2 = polygonVertices[(j + 1) % n];
        if (segmentsStrictlyIntersect(a1, a2, b1, b2)) return false;
      }
    }

    for (let j = 0; j < n; j++) {
      if (isPointInsideOBB(polygonVertices[j], obb, minClearance)) return false;
    }

    return true;
  }

  const hx = Math.abs(obb.uxX) * obb.hw + Math.abs(obb.uzX) * obb.hd;
  const hz = Math.abs(obb.uxZ) * obb.hw + Math.abs(obb.uzZ) * obb.hd;
  const maxX = Math.max(0, widthM / 2 - hx - wallMargin);
  const maxZ = Math.max(0, lengthM / 2 - hz - wallMargin);

  return Math.abs(obb.cx) <= maxX + 1e-4 && Math.abs(obb.cz) <= maxZ + 1e-4;
}

export function clampOBBToRoom(
  targetXZ: [number, number],
  width: number,
  depth: number,
  rotationY: number,
  roomDims: RoomDimensions,
  fallbackXZ?: [number, number],
  wallMargin: number = WALL_CLEARANCE_M,
): [number, number] {
  const { widthM, lengthM, shapeType, polygonVertices } = roomDims;

  if (!(shapeType === 'custom_polygon' && polygonVertices && polygonVertices.length >= 3)) {
    const [hx, hz] = getRotatedHalfExtents(width, depth, rotationY);
    const maxX = Math.max(0, widthM / 2 - hx - wallMargin);
    const maxZ = Math.max(0, lengthM / 2 - hz - wallMargin);
    return [
      Math.max(-maxX, Math.min(maxX, targetXZ[0])),
      Math.max(-maxZ, Math.min(maxZ, targetXZ[1])),
    ];
  }

  const poly = polygonVertices;
  let cx = targetXZ[0];
  let cz = targetXZ[1];

  if (isOBBInsideRoom(createOBB(cx, cz, width, depth, rotationY), roomDims, wallMargin)) {
    return [cx, cz];
  }

  for (let iter = 0; iter < 10; iter++) {
    if (!isPointInPolygon([cx, cz], poly)) {
      const { closest, inwardNormal } = pointToPolygonEdgeDist([cx, cz], poly);
      cx = closest[0] + inwardNormal[0] * (wallMargin + 0.02);
      cz = closest[1] + inwardNormal[1] * (wallMargin + 0.02);
    }

    const obb = createOBB(cx, cz, width, depth, rotationY);
    const corners = getOBBCorners(obb);
    let pushX = 0;
    let pushZ = 0;
    let worstMag = 0;

    for (let i = 0; i < 4; i++) {
      const c = corners[i];
      const inside = isPointInPolygon(c, poly);
      const { dist, closest, inwardNormal } = pointToPolygonEdgeDist(c, poly);

      if (!inside) {
        const dx = closest[0] + inwardNormal[0] * (wallMargin + 0.004) - c[0];
        const dz = closest[1] + inwardNormal[1] * (wallMargin + 0.004) - c[1];
        const mag = Math.hypot(dx, dz);
        if (mag > worstMag) {
          worstMag = mag;
          pushX = dx;
          pushZ = dz;
        }
      } else if (dist < wallMargin) {
        const need = wallMargin + 0.004 - dist;
        if (need > worstMag) {
          worstMag = need;
          pushX = inwardNormal[0] * need;
          pushZ = inwardNormal[1] * need;
        }
      }
    }

    for (let j = 0; j < poly.length; j++) {
      const v = poly[j];
      const dx = v[0] - obb.cx;
      const dz = v[1] - obb.cz;
      const lx = dx * obb.uxX + dz * obb.uxZ;
      const lz = dx * obb.uzX + dz * obb.uzZ;
      const penX = obb.hw + wallMargin - Math.abs(lx);
      const penZ = obb.hd + wallMargin - Math.abs(lz);
      if (penX > 0 && penZ > 0) {
        let px: number;
        let pz: number;
        let mag: number;
        if (penX < penZ) {
          const sign = lx >= 0 ? -1 : 1;
          px = obb.uxX * sign * (penX + 0.004);
          pz = obb.uxZ * sign * (penX + 0.004);
          mag = penX + 0.004;
        } else {
          const sign = lz >= 0 ? -1 : 1;
          px = obb.uzX * sign * (penZ + 0.004);
          pz = obb.uzZ * sign * (penZ + 0.004);
          mag = penZ + 0.004;
        }
        if (mag > worstMag) {
          worstMag = mag;
          pushX = px;
          pushZ = pz;
        }
      }
    }

    if (worstMag < 1e-4) break;
    cx += pushX;
    cz += pushZ;

    if (isOBBInsideRoom(createOBB(cx, cz, width, depth, rotationY), roomDims, wallMargin)) {
      return [cx, cz];
    }
  }

  if (isOBBInsideRoom(createOBB(cx, cz, width, depth, rotationY), roomDims, wallMargin)) {
    return [cx, cz];
  }

  if (
    fallbackXZ &&
    isOBBInsideRoom(createOBB(fallbackXZ[0], fallbackXZ[1], width, depth, rotationY), roomDims, wallMargin)
  ) {
    let lo = 0;
    let hi = 1;
    let best: [number, number] = fallbackXZ;
    for (let s = 0; s < 10; s++) {
      const mid = (lo + hi) / 2;
      const mx = fallbackXZ[0] + (targetXZ[0] - fallbackXZ[0]) * mid;
      const mz = fallbackXZ[1] + (targetXZ[1] - fallbackXZ[1]) * mid;
      if (isOBBInsideRoom(createOBB(mx, mz, width, depth, rotationY), roomDims, wallMargin)) {
        best = [mx, mz];
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return best;
  }

  return [cx, cz];
}

// ─── Non-Overlapping Floor Drag & Sliding Resolution ──────────────────────────

function tryMTVResolve(
  candidateXZ: [number, number],
  width: number,
  depth: number,
  rotationY: number,
  roomDims: RoomDimensions,
  obstacles: SolidObstacle[],
  fallbackXZ: [number, number],
): [number, number] | null {
  let [x, z] = clampOBBToRoom(candidateXZ, width, depth, rotationY, roomDims, fallbackXZ);

  for (let iter = 0; iter < 6; iter++) {
    const obb = createOBB(x, z, width, depth, rotationY);
    let maxMagSq = 0;
    let bestMtvX = 0;
    let bestMtvZ = 0;
    let hitAny = false;

    for (let i = 0; i < obstacles.length; i++) {
      const mtv = getOBBOverlapMTV(obb, obstacles[i].obb, FURNITURE_GAP_M);
      if (mtv) {
        hitAny = true;
        const mSq = mtv[0] * mtv[0] + mtv[1] * mtv[1];
        if (mSq > maxMagSq) {
          maxMagSq = mSq;
          bestMtvX = mtv[0];
          bestMtvZ = mtv[1];
        }
      }
    }

    if (!hitAny) {
      if (isOBBInsideRoom(obb, roomDims)) {
        return [x, z];
      }
      return null;
    }

    const mag = Math.sqrt(maxMagSq) || 1;
    const scale = (mag + 0.002) / mag;
    const next = clampOBBToRoom(
      [x + bestMtvX * scale, z + bestMtvZ * scale],
      width,
      depth,
      rotationY,
      roomDims,
      fallbackXZ,
    );
    x = next[0];
    z = next[1];
  }

  const finalObb = createOBB(x, z, width, depth, rotationY);
  if (isOBBInsideRoom(finalObb, roomDims) && !collidesWithObstacles(finalObb, obstacles)) {
    return [x, z];
  }
  return null;
}

function binarySearchSlide(
  startXZ: [number, number],
  endXZ: [number, number],
  width: number,
  depth: number,
  rotationY: number,
  roomDims: RoomDimensions,
  obstacles: SolidObstacle[],
): [number, number] {
  let lo = 0;
  let hi = 1;
  let best = startXZ;

  for (let s = 0; s < 8; s++) {
    const mid = (lo + hi) / 2;
    const mx = startXZ[0] + (endXZ[0] - startXZ[0]) * mid;
    const mz = startXZ[1] + (endXZ[1] - startXZ[1]) * mid;
    const obb = createOBB(mx, mz, width, depth, rotationY);
    if (isOBBInsideRoom(obb, roomDims) && !collidesWithObstacles(obb, obstacles)) {
      best = [mx, mz];
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return best;
}

export function resolveFurnitureMove(
  prevXZ: [number, number],
  targetXZ: [number, number],
  width: number,
  depth: number,
  rotationY: number,
  roomDims: RoomDimensions,
  obstacles: SolidObstacle[],
  isNonColliding: boolean,
): { position: [number, number]; blocked: boolean } {
  const clampedTarget = clampOBBToRoom(targetXZ, width, depth, rotationY, roomDims, prevXZ);

  if (isNonColliding || obstacles.length === 0) {
    return { position: clampedTarget, blocked: false };
  }

  const targetObb = createOBB(clampedTarget[0], clampedTarget[1], width, depth, rotationY);
  const startObb = createOBB(prevXZ[0], prevXZ[1], width, depth, rotationY);
  const startColliding = collidesWithObstacles(startObb, obstacles);

  const totalDist = Math.hypot(clampedTarget[0] - prevXZ[0], clampedTarget[1] - prevXZ[1]);
  if (
    totalDist <= 0.12 &&
    !collidesWithObstacles(targetObb, obstacles) &&
    isOBBInsideRoom(targetObb, roomDims)
  ) {
    return { position: clampedTarget, blocked: false };
  }

  if (startColliding) {
    if (!collidesWithObstacles(targetObb, obstacles) && isOBBInsideRoom(targetObb, roomDims)) {
      return { position: clampedTarget, blocked: false };
    }
    const escaped = tryMTVResolve(clampedTarget, width, depth, rotationY, roomDims, obstacles, prevXZ);
    if (escaped) {
      return { position: escaped, blocked: true };
    }
  }

  const SUBSTEP_M = 0.05;
  const maxSteps = Math.max(1, Math.min(60, Math.ceil(totalDist / SUBSTEP_M) * 2));
  let cur: [number, number] = [prevXZ[0], prevXZ[1]];
  let blocked = false;

  for (let s = 0; s < maxSteps; s++) {
    const remX = clampedTarget[0] - cur[0];
    const remZ = clampedTarget[1] - cur[1];
    const remDist = Math.hypot(remX, remZ);
    if (remDist < 1e-4) break;

    const stepDist = Math.min(SUBSTEP_M, remDist);
    const stepTarget: [number, number] = [
      cur[0] + (remX / remDist) * stepDist,
      cur[1] + (remZ / remDist) * stepDist,
    ];
    const clampedStep = clampOBBToRoom(stepTarget, width, depth, rotationY, roomDims, cur);
    const stepObb = createOBB(clampedStep[0], clampedStep[1], width, depth, rotationY);

    if (!collidesWithObstacles(stepObb, obstacles) && isOBBInsideRoom(stepObb, roomDims)) {
      const moved = Math.hypot(clampedStep[0] - cur[0], clampedStep[1] - cur[1]);
      cur = clampedStep;
      if (moved < 1e-4) break;
      continue;
    }

    blocked = true;
    let nextCur: [number, number] | null = null;

    const mtvCandidate = tryMTVResolve(clampedStep, width, depth, rotationY, roomDims, obstacles, cur);
    if (mtvCandidate) {
      const disp = Math.hypot(mtvCandidate[0] - cur[0], mtvCandidate[1] - cur[1]);
      const prevRem = Math.hypot(clampedTarget[0] - cur[0], clampedTarget[1] - cur[1]);
      const nextRem = Math.hypot(clampedTarget[0] - mtvCandidate[0], clampedTarget[1] - mtvCandidate[1]);
      if (disp <= stepDist + 0.04 && nextRem < prevRem - 1e-4) {
        nextCur = mtvCandidate;
      }
    }

    if (!nextCur) {
      const tryX = clampOBBToRoom([clampedStep[0], cur[1]], width, depth, rotationY, roomDims, cur);
      const tryZ = clampOBBToRoom([cur[0], clampedStep[1]], width, depth, rotationY, roomDims, cur);

      const obbX = createOBB(tryX[0], tryX[1], width, depth, rotationY);
      const obbZ = createOBB(tryZ[0], tryZ[1], width, depth, rotationY);

      const slideX =
        !collidesWithObstacles(obbX, obstacles) && isOBBInsideRoom(obbX, roomDims)
          ? tryX
          : binarySearchSlide(cur, tryX, width, depth, rotationY, roomDims, obstacles);
      const slideZ =
        !collidesWithObstacles(obbZ, obstacles) && isOBBInsideRoom(obbZ, roomDims)
          ? tryZ
          : binarySearchSlide(cur, tryZ, width, depth, rotationY, roomDims, obstacles);

      const distX = Math.hypot(slideX[0] - clampedTarget[0], slideX[1] - clampedTarget[1]);
      const distZ = Math.hypot(slideZ[0] - clampedTarget[0], slideZ[1] - clampedTarget[1]);
      const distCur = Math.hypot(cur[0] - clampedTarget[0], cur[1] - clampedTarget[1]);

      if (distX <= distZ && distX < distCur - 1e-4) {
        nextCur = slideX;
      } else if (distZ < distCur - 1e-4) {
        nextCur = slideZ;
      } else {
        const contact = binarySearchSlide(cur, clampedStep, width, depth, rotationY, roomDims, obstacles);
        if (Math.hypot(contact[0] - cur[0], contact[1] - cur[1]) > 1e-4) {
          nextCur = contact;
        }
      }
    }

    if (!nextCur || Math.hypot(nextCur[0] - cur[0], nextCur[1] - cur[1]) < 1e-4) {
      break;
    }
    cur = nextCur;
  }

  return { position: cur, blocked };
}

export function resolveStaticPlacement(
  currentXZ: [number, number],
  width: number,
  depth: number,
  rotationY: number,
  roomDims: RoomDimensions,
  obstacles: SolidObstacle[],
  isNonColliding: boolean,
): [number, number] {
  const clamped = clampOBBToRoom(currentXZ, width, depth, rotationY, roomDims, currentXZ);
  if (isNonColliding || obstacles.length === 0) return clamped;

  const obb = createOBB(clamped[0], clamped[1], width, depth, rotationY);
  if (!collidesWithObstacles(obb, obstacles) && isOBBInsideRoom(obb, roomDims)) {
    return clamped;
  }

  const resolved = tryMTVResolve(clamped, width, depth, rotationY, roomDims, obstacles, currentXZ);
  return resolved ?? clamped;
}

// ─── Collision-Free Floor Spawn Solver ────────────────────────────────────────

function snapVal(v: number, step = GRID_SNAP_M): number {
  return Math.round(v / step) * step;
}

export function findOpenSpawnPosition(
  preferredXZ: [number, number],
  width: number,
  depth: number,
  rotationY: number,
  roomDims: RoomDimensions,
  existingItems: FurnitureItem[],
  isNonColliding: boolean,
): [number, number] {
  const start = clampOBBToRoom(preferredXZ, width, depth, rotationY, roomDims);
  const obstacles = isNonColliding ? [] : buildSolidObstacles(existingItems);

  if (isNonColliding || obstacles.length === 0) {
    return [Number(start[0].toFixed(3)), Number(start[1].toFixed(3))];
  }

  const startObb = createOBB(start[0], start[1], width, depth, rotationY);
  if (isOBBInsideRoom(startObb, roomDims) && !collidesWithObstacles(startObb, obstacles)) {
    return [Number(start[0].toFixed(3)), Number(start[1].toFixed(3))];
  }

  const maxRadius = Math.hypot(roomDims.widthM, roomDims.lengthM);
  const ringStep = 0.15;
  const angleSamples = 24;

  for (let r = ringStep; r <= maxRadius; r += ringStep) {
    let bestCand: [number, number] | null = null;
    let bestDistSq = Infinity;

    for (let a = 0; a < angleSamples; a++) {
      const theta = (a / angleSamples) * Math.PI * 2;
      const cx = snapVal(start[0] + Math.cos(theta) * r);
      const cz = snapVal(start[1] + Math.sin(theta) * r);
      const obb = createOBB(cx, cz, width, depth, rotationY);

      if (isOBBInsideRoom(obb, roomDims) && !collidesWithObstacles(obb, obstacles)) {
        const dSq = (cx - start[0]) ** 2 + (cz - start[1]) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestCand = [cx, cz];
        }
      }
    }

    if (bestCand) {
      return [Number(bestCand[0].toFixed(3)), Number(bestCand[1].toFixed(3))];
    }
  }

  const halfW = roomDims.widthM / 2;
  const halfL = roomDims.lengthM / 2;
  let bestGrid: [number, number] | null = null;
  let bestGridDistSq = Infinity;

  for (let x = -halfW; x <= halfW; x += 0.2) {
    for (let z = -halfL; z <= halfL; z += 0.2) {
      const cx = snapVal(x);
      const cz = snapVal(z);
      const obb = createOBB(cx, cz, width, depth, rotationY);
      if (isOBBInsideRoom(obb, roomDims) && !collidesWithObstacles(obb, obstacles)) {
        const dSq = (cx - start[0]) ** 2 + (cz - start[1]) ** 2;
        if (dSq < bestGridDistSq) {
          bestGridDistSq = dSq;
          bestGrid = [cx, cz];
        }
      }
    }
  }

  if (bestGrid) {
    return [Number(bestGrid[0].toFixed(3)), Number(bestGrid[1].toFixed(3))];
  }

  return [Number(start[0].toFixed(3)), Number(start[1].toFixed(3))];
}

// ─── Wall-Mounted Placement, Clamping & Drag Physics ──────────────────────────

export function clampWallMountHeight(
  y: number,
  itemHeight: number,
  roomHeight: number,
): number {
  const minY = Math.max(0.4, itemHeight / 2 + 0.05);
  const maxY = Math.max(minY, roomHeight - itemHeight / 2 - 0.1);
  return Math.max(minY, Math.min(maxY, y));
}

export function getWallMountHeightBounds(
  itemHeight: number,
  roomHeight: number,
): { minY: number; maxY: number } {
  const minY = Math.max(0.4, itemHeight / 2 + 0.05);
  const maxY = Math.max(minY, roomHeight - itemHeight / 2 - 0.1);
  return {
    minY: Number(minY.toFixed(2)),
    maxY: Number(maxY.toFixed(2)),
  };
}

export function clampWallHorizontalOffset(
  u: number,
  itemWidth: number,
  wallLength: number,
): number {
  const maxU = Math.max(0, wallLength / 2 - itemWidth / 2 - WALL_EDGE_MARGIN_M);
  return Math.max(-maxU, Math.min(maxU, u));
}

export function projectPointToWallSegment(
  x: number,
  z: number,
  seg: RoomWallSegment,
): number {
  return (x - seg.midX) * seg.tx + (z - seg.midZ) * seg.tz;
}

export function wallCoordsToWorld(
  seg: RoomWallSegment,
  u: number,
  y: number,
  itemDepth: number,
): [number, number, number] {
  const flush = itemDepth / 2 + WALL_MOUNT_OFFSET_M;
  return [
    Number((seg.midX + seg.tx * u + seg.ix * flush).toFixed(3)),
    Number(y.toFixed(3)),
    Number((seg.midZ + seg.tz * u + seg.iz * flush).toFixed(3)),
  ];
}

export function wallItemsOverlap2D(
  uA: number,
  yA: number,
  wA: number,
  hA: number,
  uB: number,
  yB: number,
  wB: number,
  hB: number,
  gap: number = WALL_ITEM_GAP_M,
): boolean {
  return (
    Math.abs(uA - uB) < (wA + wB) / 2 + gap &&
    Math.abs(yA - yB) < (hA + hB) / 2 + gap
  );
}

export function getWallObstaclesOnSegment(
  items: FurnitureItem[],
  seg: RoomWallSegment,
  excludeId?: string,
): WallObstacle2D[] {
  const obs: WallObstacle2D[] = [];
  for (const item of items) {
    if (item.id === excludeId) continue;
    const meta = resolveItemPlacementMeta(item);
    if (meta.placementType !== 'wall') continue;

    // Match explicitly attached wall or geometrically closest wall for legacy items
    const isOnSeg =
      item.attachedWall !== undefined
        ? item.attachedWall === seg.id
        : Math.abs((item.position[0] - seg.midX) * seg.ix + (item.position[2] - seg.midZ) * seg.iz) < 0.25;

    if (!isOnSeg) continue;
    const u = projectPointToWallSegment(item.position[0], item.position[2], seg);
    obs.push({
      id: item.id,
      u,
      y: item.position[1],
      w: item.dimensions[0],
      h: item.dimensions[1],
    });
  }
  return obs;
}

function collidesWall2D(
  u: number,
  y: number,
  w: number,
  h: number,
  obstacles: WallObstacle2D[],
): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (wallItemsOverlap2D(u, y, w, h, o.u, o.y, o.w, o.h)) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the nearest non-overlapping wall-mounted placement for a `'wall'` item,
 * defaulting to the preferred wall (back wall on catalog click, nearest wall on drop),
 * and spilling horizontally or to adjacent walls if occupied.
 */
export function findOpenWallMountPosition(
  preferredWallId: WallAttachmentId | undefined,
  preferredU: number,
  preferredY: number,
  dimensions: [number, number, number],
  roomDims: RoomDimensions,
  existingItems: FurnitureItem[],
  excludeId?: string,
): WallMountPlacement {
  const [w, h, d] = dimensions;
  const allSegments = getRoomWallSegments(roomDims);
  const primary =
    getWallSegmentById(preferredWallId, roomDims) ?? getDefaultBackWallSegment(roomDims);

  // Order candidate walls: primary first, then other segments
  const orderedSegments: RoomWallSegment[] = [
    primary,
    ...allSegments.filter((s) => s.id !== primary.id),
  ];

  const baseY = clampWallMountHeight(preferredY, h, roomDims.heightM);

  for (let sIdx = 0; sIdx < orderedSegments.length; sIdx++) {
    const seg = orderedSegments[sIdx];
    const obstacles = getWallObstaclesOnSegment(existingItems, seg, excludeId);
    const maxU = Math.max(0, seg.length / 2 - w / 2 - WALL_EDGE_MARGIN_M);
    const startU = sIdx === 0 ? clampWallHorizontalOffset(preferredU, w, seg.length) : 0;

    // 1. Check preferred spot directly
    if (!collidesWall2D(startU, baseY, w, h, obstacles)) {
      return {
        position: wallCoordsToWorld(seg, startU, baseY, d),
        rotationY: seg.mountRotY,
        attachedWall: seg.id,
        wallKey: seg.key,
      };
    }

    // 2. Search outward horizontally along the wall at baseY (5cm increments)
    const maxSpan = seg.length;
    for (let offset = 0.05; offset <= maxSpan; offset += 0.05) {
      for (const sign of [1, -1]) {
        const candU = snapVal(startU + sign * offset);
        if (candU < -maxU - 1e-4 || candU > maxU + 1e-4) continue;
        const clampedU = Math.max(-maxU, Math.min(maxU, candU));
        if (!collidesWall2D(clampedU, baseY, w, h, obstacles)) {
          return {
            position: wallCoordsToWorld(seg, clampedU, baseY, d),
            rotationY: seg.mountRotY,
            attachedWall: seg.id,
            wallKey: seg.key,
          };
        }
      }
    }

    // 3. Try vertical offsets on the same wall if full horizontally
    const { minY, maxY } = getWallMountHeightBounds(h, roomDims.heightM);
    for (const dy of [0.25, -0.25, 0.5, -0.5]) {
      const candY = Math.max(minY, Math.min(maxY, snapVal(baseY + dy)));
      for (let u = -maxU; u <= maxU + 1e-4; u += 0.1) {
        const clampedU = Math.max(-maxU, Math.min(maxU, snapVal(u)));
        if (!collidesWall2D(clampedU, candY, w, h, obstacles)) {
          return {
            position: wallCoordsToWorld(seg, clampedU, candY, d),
            rotationY: seg.mountRotY,
            attachedWall: seg.id,
            wallKey: seg.key,
          };
        }
      }
    }
  }

  // Fallback: mount safely clamped on primary wall
  const clampedU = clampWallHorizontalOffset(preferredU, w, primary.length);
  return {
    position: wallCoordsToWorld(primary, clampedU, baseY, d),
    rotationY: primary.mountRotY,
    attachedWall: primary.id,
    wallKey: primary.key,
  };
}

/**
 * Resolves 2D wall-plane drag movement `(u, y)` against other wall items on `seg`
 * so wall items slide cleanly past one another horizontally or vertically without overlapping.
 */
export function resolveWallDragOnSegment(
  prevU: number,
  prevY: number,
  targetU: number,
  targetY: number,
  dimensions: [number, number, number],
  seg: RoomWallSegment,
  roomDims: RoomDimensions,
  obstacles: WallObstacle2D[],
): { u: number; y: number; blocked: boolean } {
  const [w, h] = dimensions;
  const clampedU = clampWallHorizontalOffset(targetU, w, seg.length);
  const clampedY = clampWallMountHeight(targetY, h, roomDims.heightM);

  if (obstacles.length === 0 || !collidesWall2D(clampedU, clampedY, w, h, obstacles)) {
    return { u: clampedU, y: clampedY, blocked: false };
  }

  // 1. Try 2D AABB MTV push-out on wall plane
  let u = clampedU;
  let y = clampedY;
  for (let iter = 0; iter < 5; iter++) {
    let worstPen = 0;
    let pushU = 0;
    let pushY = 0;
    let hit = false;

    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      const penU = (w + o.w) / 2 + WALL_ITEM_GAP_M - Math.abs(u - o.u);
      const penY = (h + o.h) / 2 + WALL_ITEM_GAP_M - Math.abs(y - o.y);
      if (penU > 0 && penY > 0) {
        hit = true;
        if (penU <= penY) {
          const sign = u >= o.u ? 1 : -1;
          if (penU > worstPen) {
            worstPen = penU;
            pushU = sign * (penU + 0.002);
            pushY = 0;
          }
        } else {
          const sign = y >= o.y ? 1 : -1;
          if (penY > worstPen) {
            worstPen = penY;
            pushU = 0;
            pushY = sign * (penY + 0.002);
          }
        }
      }
    }

    if (!hit) {
      return { u, y, blocked: true };
    }
    u = clampWallHorizontalOffset(u + pushU, w, seg.length);
    y = clampWallMountHeight(y + pushY, h, roomDims.heightM);
  }

  if (!collidesWall2D(u, y, w, h, obstacles)) {
    return { u, y, blocked: true };
  }

  // 2. Axis-separated slide fallback (U-only vs Y-only)
  const safePrevU = clampWallHorizontalOffset(prevU, w, seg.length);
  const safePrevY = clampWallMountHeight(prevY, h, roomDims.heightM);

  if (!collidesWall2D(clampedU, safePrevY, w, h, obstacles)) {
    return { u: clampedU, y: safePrevY, blocked: true };
  }
  if (!collidesWall2D(safePrevU, clampedY, w, h, obstacles)) {
    return { u: safePrevU, y: clampedY, blocked: true };
  }

  return { u: safePrevU, y: safePrevY, blocked: true };
}

/**
 * Intersects a 3D camera ray against all interior wall planes (Box or Custom Polygon)
 * so wall-mounted items slide seamlessly along walls and wrap cleanly around corners.
 */
export function raycastInteriorWallSegments(
  rayOrigin: [number, number, number],
  rayDir: [number, number, number],
  roomDims: RoomDimensions,
  preferredWallId?: WallAttachmentId,
): { segment: RoomWallSegment; u: number; y: number } | null {
  const segments = getRoomWallSegments(roomDims);
  let bestStrict: { segment: RoomWallSegment; u: number; y: number; t: number } | null = null;
  let bestOverhang: { segment: RoomWallSegment; u: number; y: number; t: number } | null = null;

  for (const seg of segments) {
    // Ray must move toward the interior face of the wall (positive dot with outward normal)
    const denom = rayDir[0] * seg.nx + rayDir[2] * seg.nz;
    if (denom <= 0.04) continue;

    const num = (seg.midX - rayOrigin[0]) * seg.nx + (seg.midZ - rayOrigin[2]) * seg.nz;
    const t = num / denom;
    if (t <= 0) continue;

    const hx = rayOrigin[0] + rayDir[0] * t;
    const hy = rayOrigin[1] + rayDir[1] * t;
    const hz = rayOrigin[2] + rayDir[2] * t;

    if (hy < -0.6 || hy > roomDims.heightM + 1.2) continue;

    const u = projectPointToWallSegment(hx, hz, seg);
    const halfLen = seg.length / 2;

    if (Math.abs(u) <= halfLen + 0.02) {
      if (!bestStrict || t < bestStrict.t) {
        bestStrict = { segment: seg, u, y: hy, t };
      }
    } else if (Math.abs(u) <= halfLen + 0.45) {
      if (!bestOverhang || t < bestOverhang.t) {
        bestOverhang = { segment: seg, u, y: hy, t };
      }
    }
  }

  if (bestStrict) {
    return { segment: bestStrict.segment, u: bestStrict.u, y: bestStrict.y };
  }
  if (bestOverhang) {
    return { segment: bestOverhang.segment, u: bestOverhang.u, y: bestOverhang.y };
  }

  // Fallback to currently attached wall plane if front-facing
  const fallbackSeg = getWallSegmentById(preferredWallId, roomDims);
  if (fallbackSeg) {
    const denom = rayDir[0] * fallbackSeg.nx + rayDir[2] * fallbackSeg.nz;
    if (Math.abs(denom) > 0.05) {
      const t =
        ((fallbackSeg.midX - rayOrigin[0]) * fallbackSeg.nx +
          (fallbackSeg.midZ - rayOrigin[2]) * fallbackSeg.nz) /
        denom;
      if (t > 0) {
        const hx = rayOrigin[0] + rayDir[0] * t;
        const hy = rayOrigin[1] + rayDir[1] * t;
        const hz = rayOrigin[2] + rayDir[2] * t;
        return {
          segment: fallbackSeg,
          u: projectPointToWallSegment(hx, hz, fallbackSeg),
          y: hy,
        };
      }
    }
  }

  return null;
}

// ─── Stackable Surface Placement & Parent-Child Transforms ────────────────────

export function getSupportingSurfaceTopY(parent: FurnitureItem): number {
  return Number((parent.position[1] + parent.dimensions[1]).toFixed(3));
}

export function getSupportingParents(
  items: FurnitureItem[],
  excludeId?: string,
): FurnitureItem[] {
  return items.filter((item) => {
    if (item.id === excludeId) return false;
    return resolveItemPlacementMeta(item).supportsStacking;
  });
}

/**
 * Raycasts the camera ray directly against the elevated tabletop planes of all
 * `supportsStacking` furniture items so dragging a lamp over a table snaps accurately
 * without floor-plane parallax offset.
 */
export function findSupportingSurfaceAtRay(
  rayOrigin: [number, number, number],
  rayDir: [number, number, number],
  supportingParents: FurnitureItem[],
  captureMargin = 0.03,
): { parent: FurnitureItem; hitXZ: [number, number] } | null {
  if (Math.abs(rayDir[1]) < 1e-4) return null;

  let best: { parent: FurnitureItem; hitXZ: [number, number]; t: number } | null = null;

  for (const parent of supportingParents) {
    const topY = getSupportingSurfaceTopY(parent);
    const t = (topY - rayOrigin[1]) / rayDir[1];
    if (t <= 0) continue;

    const hx = rayOrigin[0] + rayDir[0] * t;
    const hz = rayOrigin[2] + rayDir[2] * t;

    const obb = createOBB(
      parent.position[0],
      parent.position[2],
      parent.dimensions[0],
      parent.dimensions[2],
      parent.rotationY,
    );

    if (isPointInsideOBB([hx, hz], obb, captureMargin)) {
      if (!best || t < best.t) {
        best = { parent, hitXZ: [hx, hz], t };
      }
    }
  }

  return best ? { parent: best.parent, hitXZ: best.hitXZ } : null;
}

export function findSupportingSurfaceAtXZ(
  xz: [number, number],
  supportingParents: FurnitureItem[],
  captureMargin = 0.02,
): FurnitureItem | null {
  let best: FurnitureItem | null = null;
  let bestTopY = -Infinity;

  for (const parent of supportingParents) {
    const obb = createOBB(
      parent.position[0],
      parent.position[2],
      parent.dimensions[0],
      parent.dimensions[2],
      parent.rotationY,
    );
    if (isPointInsideOBB(xz, obb, captureMargin)) {
      const topY = getSupportingSurfaceTopY(parent);
      if (topY > bestTopY) {
        bestTopY = topY;
        best = parent;
      }
    }
  }
  return best;
}

/**
 * Clamps a stacked child's world XZ inside its supporting parent's rotated tabletop bounds.
 */
export function clampChildToParentSurface(
  targetXZ: [number, number],
  childW: number,
  childD: number,
  childRotY: number,
  parent: FurnitureItem,
  edgeMargin: number = SURFACE_EDGE_MARGIN_M,
): [number, number] {
  const parentObb = createOBB(
    parent.position[0],
    parent.position[2],
    parent.dimensions[0],
    parent.dimensions[2],
    parent.rotationY,
  );

  const dx = targetXZ[0] - parentObb.cx;
  const dz = targetXZ[1] - parentObb.cz;

  // Project into parent's local 2D axes
  const lx = dx * parentObb.uxX + dz * parentObb.uxZ;
  const lz = dx * parentObb.uzX + dz * parentObb.uzZ;

  // Child half-extents projected onto parent's local frame
  const relRot = childRotY - parent.rotationY;
  const [projHalfX, projHalfZ] = getRotatedHalfExtents(childW, childD, relRot);

  const maxLx = Math.max(0, parentObb.hw - projHalfX - edgeMargin);
  const maxLz = Math.max(0, parentObb.hd - projHalfZ - edgeMargin);

  const clx = Math.max(-maxLx, Math.min(maxLx, lx));
  const clz = Math.max(-maxLz, Math.min(maxLz, lz));

  // Back to world XZ
  return [
    Number((parentObb.cx + parentObb.uxX * clx + parentObb.uzX * clz).toFixed(3)),
    Number((parentObb.cz + parentObb.uxZ * clx + parentObb.uzZ * clz).toFixed(3)),
  ];
}

export function buildStackedSiblingObstacles(
  items: FurnitureItem[],
  parentId: string,
  excludeId?: string,
): SolidObstacle[] {
  const obs: SolidObstacle[] = [];
  for (const item of items) {
    if (item.id === excludeId) continue;
    if (item.parentId !== parentId) continue;
    obs.push({
      id: item.id,
      obb: createOBB(
        item.position[0],
        item.position[2],
        item.dimensions[0],
        item.dimensions[2],
        item.rotationY,
      ),
    });
  }
  return obs;
}

/**
 * Resolves placing/dragging a `'surface'` child on top of `parent` while clamping to
 * the tabletop bounds and avoiding overlap with sibling items stacked on the same parent.
 */
export function resolveStackedSurfacePosition(
  prevXZ: [number, number],
  targetXZ: [number, number],
  childW: number,
  childD: number,
  childRotY: number,
  parent: FurnitureItem,
  siblingObstacles: SolidObstacle[],
): { position: [number, number, number]; blocked: boolean } {
  const topY = getSupportingSurfaceTopY(parent);
  let [x, z] = clampChildToParentSurface(targetXZ, childW, childD, childRotY, parent);

  if (siblingObstacles.length === 0) {
    return { position: [x, topY, z], blocked: false };
  }

  const startObb = createOBB(x, z, childW, childD, childRotY);
  if (!collidesWithObstacles(startObb, siblingObstacles, FURNITURE_GAP_M)) {
    return { position: [x, topY, z], blocked: false };
  }

  // Iterative SAT MTV push-out clamped inside parent tabletop
  for (let iter = 0; iter < 6; iter++) {
    const obb = createOBB(x, z, childW, childD, childRotY);
    let maxMagSq = 0;
    let bestMtvX = 0;
    let bestMtvZ = 0;
    let hit = false;

    for (let i = 0; i < siblingObstacles.length; i++) {
      const mtv = getOBBOverlapMTV(obb, siblingObstacles[i].obb, FURNITURE_GAP_M);
      if (mtv) {
        hit = true;
        const mSq = mtv[0] * mtv[0] + mtv[1] * mtv[1];
        if (mSq > maxMagSq) {
          maxMagSq = mSq;
          bestMtvX = mtv[0];
          bestMtvZ = mtv[1];
        }
      }
    }

    if (!hit) {
      return { position: [x, topY, z], blocked: true };
    }

    const mag = Math.sqrt(maxMagSq) || 1;
    const scale = (mag + 0.002) / mag;
    [x, z] = clampChildToParentSurface(
      [x + bestMtvX * scale, z + bestMtvZ * scale],
      childW,
      childD,
      childRotY,
      parent,
    );
  }

  const resolvedObb = createOBB(x, z, childW, childD, childRotY);
  if (!collidesWithObstacles(resolvedObb, siblingObstacles, FURNITURE_GAP_M)) {
    return { position: [x, topY, z], blocked: true };
  }

  // Fallback to clamped previous spot if tabletop is packed
  const [px, pz] = clampChildToParentSurface(prevXZ, childW, childD, childRotY, parent);
  return { position: [px, topY, pz], blocked: true };
}

/**
 * Transforms a stacked child's position and rotation whenever its supporting parent
 * moves, rotates, or resizes (width, height, or depth).
 */
export function transformStackedChildWithParent(
  child: FurnitureItem,
  oldParent: FurnitureItem,
  newParent: FurnitureItem,
): { position: [number, number, number]; rotationY: number } {
  const rx = child.position[0] - oldParent.position[0];
  const rz = child.position[2] - oldParent.position[2];

  const deltaRot = newParent.rotationY - oldParent.rotationY;
  const cos = Math.cos(deltaRot);
  const sin = Math.sin(deltaRot);

  // Three.js right-handed Y rotation
  const rotX = rx * cos + rz * sin;
  const rotZ = -rx * sin + rz * cos;

  const newChildRotY = child.rotationY + deltaRot;
  const [clampedX, clampedZ] = clampChildToParentSurface(
    [newParent.position[0] + rotX, newParent.position[2] + rotZ],
    child.dimensions[0],
    child.dimensions[2],
    newChildRotY,
    newParent,
  );

  const topY = getSupportingSurfaceTopY(newParent);
  return {
    position: [clampedX, topY, clampedZ],
    rotationY: newChildRotY,
  };
}
