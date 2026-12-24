import type { FurnitureItem, RoomDimensions } from '../types/room';

// ─── 2D Geometry & Collision Physics Utilities ────────────────────────────────
// All coordinates are [x, z] in metres (Y is the vertical axis in Three.js).

export const WALL_CLEARANCE_M = 0.03;
export const FURNITURE_GAP_M = 0.01;
export const GRID_SNAP_M = 0.05;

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

// ─── Polygon Helpers ──────────────────────────────────────────────────────────

/**
 * Ray-casting even-odd Point-in-Polygon test.
 * Returns true when `point` lies strictly inside `polygon`.
 */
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

/**
 * Returns the closest point on a line-segment [a, b] to `p`.
 */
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

/**
 * If `point` is already inside `polygon`, return it unchanged.
 * Otherwise return the nearest point on the polygon boundary.
 */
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

/**
 * Signed area of a polygon (positive = counter-clockwise in standard math coords).
 * Used to determine winding order.
 */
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

/**
 * Unsigned area of a 2D polygon in square metres.
 */
export function polygonArea(polygon: [number, number][]): number {
  return Math.abs(polygonSignedArea(polygon));
}

// ─── Item Collision Classification ────────────────────────────────────────────

/**
 * Returns true for items that should NOT block floor-level furniture collisions:
 * flat floor rugs, wall-mounted items, and stackable tabletop / elevated items.
 */
export function isNonCollidingFloorItem(
  item: Pick<FurnitureItem, 'label' | 'templateId' | 'dimensions' | 'placement'> & {
    position?: [number, number, number];
  },
): boolean {
  if (item.placement === 'wall') return true;
  const tid = (item.templateId || '').toLowerCase();
  const lbl = (item.label || '').toLowerCase();

  // Flat rugs / floor mats
  if (tid.includes('rug') || tid.includes('carpet') || lbl.includes('rug') || item.dimensions[1] <= 0.05) {
    return true;
  }

  // Wall-mounted fixtures & art
  if (tid.startsWith('wall_')) {
    return true;
  }

  // Stackable tabletop items (e.g., table lamps) or items elevated above the floor
  if (tid.includes('lamp_table') || tid.includes('table_lamp') || (item.position && item.position[1] > 0.05)) {
    return true;
  }

  return false;
}

// ─── 2D OBB Math (Three.js Right-Handed Y Rotation) ───────────────────────────

/**
 * Builds a 2D XZ Oriented Bounding Box matching Three.js rotation=[0, rotationY, 0].
 * In Three.js:
 *   x' =  x * cos(θ) + z * sin(θ)
 *   z' = -x * sin(θ) + z * cos(θ)
 */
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

/**
 * 2D Separating Axis Theorem (SAT) overlap test between two OBBs.
 * Returns the Minimum Translation Vector `[mx, mz]` to move `a` clear of `b`,
 * or `null` if they do not overlap (accounting for `gap`).
 */
export function getOBBOverlapMTV(
  a: OBB2D,
  b: OBB2D,
  gap: number = FURNITURE_GAP_M,
): [number, number] | null {
  const dx = a.cx - b.cx;
  const dz = a.cz - b.cz;

  // Quick broadphase bounding-circle reject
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
      return null; // Separated along this axis
    }

    if (overlap < minOverlap) {
      minOverlap = overlap;
      // Push `a` away from `b`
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

  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
    ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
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
      // Outward normal is (winding * ez / eLen, -winding * ex / eLen); inward is negated
      bestInward = [(-winding * ez) / eLen, (winding * ex) / eLen];
    }
  }

  return {
    dist: Math.sqrt(bestDistSq),
    closest: bestClosest,
    inwardNormal: bestInward,
  };
}

function isPointInsideOBB(p: [number, number], obb: OBB2D, pad = 0): boolean {
  const dx = p[0] - obb.cx;
  const dz = p[1] - obb.cz;
  const lx = dx * obb.uxX + dz * obb.uxZ;
  const lz = dx * obb.uzX + dz * obb.uzZ;
  return Math.abs(lx) < obb.hw + pad && Math.abs(lz) < obb.hd + pad;
}

/**
 * Checks whether an entire rotated OBB stays inside the room (Standard Box or Custom Polygon)
 * respecting `wallMargin`.
 */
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

    // Also ensure no OBB edge crosses a polygon reflex corner / wall segment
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

    // Ensure no concave polygon vertex pokes inside the OBB
    for (let j = 0; j < n; j++) {
      if (isPointInsideOBB(polygonVertices[j], obb, minClearance)) return false;
    }

    return true;
  }

  // Standard Rectangular Box
  const hx = Math.abs(obb.uxX) * obb.hw + Math.abs(obb.uzX) * obb.hd;
  const hz = Math.abs(obb.uxZ) * obb.hw + Math.abs(obb.uzZ) * obb.hd;
  const maxX = Math.max(0, widthM / 2 - hx - wallMargin);
  const maxZ = Math.max(0, lengthM / 2 - hz - wallMargin);

  return Math.abs(obb.cx) <= maxX + 1e-4 && Math.abs(obb.cz) <= maxZ + 1e-4;
}

/**
 * Clamps a rotated OBB's center `[tx, tz]` so its full footprint remains inside the room.
 * Works for both Standard Box and Custom Polygon rooms.
 */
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

  // Standard Rectangular Box (exact O(1) rotated clamp)
  if (!(shapeType === 'custom_polygon' && polygonVertices && polygonVertices.length >= 3)) {
    const [hx, hz] = getRotatedHalfExtents(width, depth, rotationY);
    const maxX = Math.max(0, widthM / 2 - hx - wallMargin);
    const maxZ = Math.max(0, lengthM / 2 - hz - wallMargin);
    return [
      Math.max(-maxX, Math.min(maxX, targetXZ[0])),
      Math.max(-maxZ, Math.min(maxZ, targetXZ[1])),
    ];
  }

  // Custom Polygon Room
  const poly = polygonVertices;
  let cx = targetXZ[0];
  let cz = targetXZ[1];

  if (isOBBInsideRoom(createOBB(cx, cz, width, depth, rotationY), roomDims, wallMargin)) {
    return [cx, cz];
  }

  // Iterative corner & reflex-vertex inward projection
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

    // Check concave reflex polygon vertices poking inside the OBB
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

  // If iterative projection landed inside, use it
  if (isOBBInsideRoom(createOBB(cx, cz, width, depth, rotationY), roomDims, wallMargin)) {
    return [cx, cz];
  }

  // Otherwise binary-search smoothly from fallbackXZ (previous valid drag spot)
  if (fallbackXZ && isOBBInsideRoom(createOBB(fallbackXZ[0], fallbackXZ[1], width, depth, rotationY), roomDims, wallMargin)) {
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

// ─── Non-Overlapping Drag & Sliding Resolution ────────────────────────────────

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

    // Add tiny epsilon so the next SAT test clearly separates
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

/**
 * Resolves a furniture drag from `prevXZ` to `targetXZ` with:
 * - Rotated OBB room boundary clamping (Box & Custom Polygon)
 * - Exact 2D OBB non-overlapping physics against solid floor furniture
 * - Clean edge-sliding along obstacles and walls without tunneling or getting stuck
 */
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

  // Fast path: if small direct step is completely collision-free
  const totalDist = Math.hypot(clampedTarget[0] - prevXZ[0], clampedTarget[1] - prevXZ[1]);
  if (totalDist <= 0.12 && !collidesWithObstacles(targetObb, obstacles) && isOBBInsideRoom(targetObb, roomDims)) {
    return { position: clampedTarget, blocked: false };
  }

  // If item somehow started overlapping an obstacle, let it escape freely to a valid target or MTV push-out
  if (startColliding) {
    if (!collidesWithObstacles(targetObb, obstacles) && isOBBInsideRoom(targetObb, roomDims)) {
      return { position: clampedTarget, blocked: false };
    }
    const escaped = tryMTVResolve(clampedTarget, width, depth, rotationY, roomDims, obstacles, prevXZ);
    if (escaped) {
      return { position: escaped, blocked: true };
    }
  }

  // Incremental substepped sliding from `cur` toward `clampedTarget`:
  // prevents tunneling AND keeps objects smoothly glued to obstacle edges without corner popping.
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

    // 1. Try SAT MTV sliding (glides cleanly along both axis-aligned and angled rotated edges)
    const mtvCandidate = tryMTVResolve(clampedStep, width, depth, rotationY, roomDims, obstacles, cur);
    if (mtvCandidate) {
      const disp = Math.hypot(mtvCandidate[0] - cur[0], mtvCandidate[1] - cur[1]);
      const prevRem = Math.hypot(clampedTarget[0] - cur[0], clampedTarget[1] - cur[1]);
      const nextRem = Math.hypot(clampedTarget[0] - mtvCandidate[0], clampedTarget[1] - mtvCandidate[1]);
      // Accept MTV slide only if it stays local and makes genuine progress toward target
      if (disp <= stepDist + 0.04 && nextRem < prevRem - 1e-4) {
        nextCur = mtvCandidate;
      }
    }

    // 2. Fallback: axis-separated sliding (X-only vs Z-only, with flush binary-search contact)
    if (!nextCur) {
      const tryX = clampOBBToRoom([clampedStep[0], cur[1]], width, depth, rotationY, roomDims, cur);
      const tryZ = clampOBBToRoom([cur[0], clampedStep[1]], width, depth, rotationY, roomDims, cur);

      const obbX = createOBB(tryX[0], tryX[1], width, depth, rotationY);
      const obbZ = createOBB(tryZ[0], tryZ[1], width, depth, rotationY);

      const slideX = !collidesWithObstacles(obbX, obstacles) && isOBBInsideRoom(obbX, roomDims)
        ? tryX
        : binarySearchSlide(cur, tryX, width, depth, rotationY, roomDims, obstacles);
      const slideZ = !collidesWithObstacles(obbZ, obstacles) && isOBBInsideRoom(obbZ, roomDims)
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

/**
 * Resolves a rotation or resize in place so the object stays inside room walls
 * and nudges gently clear of neighboring solid furniture if needed.
 */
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

// ─── Collision-Free Spawn Position Solver ─────────────────────────────────────

function snapVal(v: number, step = GRID_SNAP_M): number {
  return Math.round(v / step) * step;
}

/**
 * Finds the nearest collision-free open floor spot inside the room near `preferredXZ`
 * so newly spawned catalog items never stack on top of `(0, 0)` or clip walls.
 */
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

  // 1. Expanding concentric ring search from `start` — returns nearest valid spot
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

  // 2. Fallback fine grid sweep across the room bounding box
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

  // Room completely full — stay safely inside room bounds
  return [Number(start[0].toFixed(3)), Number(start[1].toFixed(3))];
}
