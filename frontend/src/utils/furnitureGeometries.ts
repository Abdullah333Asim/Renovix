import * as THREE from 'three';

// ─── High-Craft Procedural Geometry Helpers ───────────────────────────────────
// Generates lean, beveled, sculpted BufferGeometries with exact outer bounding
// box alignment and uniform metric box-projected UVs so PBR wood grain, woven
// fabric, and leather never stretch under dynamic dimension scaling.

/**
 * Applies tri-planar metric box-projected UVs to any BufferGeometry so wood
 * grain, fabric weave, and leather maintain uniform physical density across
 * arbitrary dimensions without stretching along bevels.
 */
export function applyBoxUVs(
  geom: THREE.BufferGeometry,
  tileSizeM = 0.55,
  verticalGrain = false,
): THREE.BufferGeometry {
  if (!geom.attributes.normal) {
    geom.computeVertexNormals();
  }
  const pos = geom.attributes.position;
  const norm = geom.attributes.normal;
  if (!pos || !norm) return geom;

  const uvs = new Float32Array(pos.count * 2);
  const invScale = 1 / Math.max(0.05, tileSizeM);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));

    let u: number;
    let v: number;

    if (ny >= nx && ny >= nz) {
      // Top / bottom faces: grain runs along local X
      u = x * invScale;
      v = z * invScale;
    } else if (nz >= nx) {
      // Front / back faces
      u = (verticalGrain ? y : x) * invScale;
      v = (verticalGrain ? x : y) * invScale;
    } else {
      // Left / right side faces
      u = (verticalGrain ? y : z) * invScale;
      v = (verticalGrain ? z : y) * invScale;
    }

    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }

  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geom;
}

/**
 * Creates a rounded/beveled box whose exact outer bounding box equals [w, h, d]
 * centered at (0, 0, 0). Keeps triangle count lean (~160–240 tris) for 60 FPS.
 */
export function createBeveledBoxGeometry(
  w: number,
  h: number,
  d: number,
  bevel = 0.01,
  cornerRadius?: number,
  bevelSegments = 2,
  tileSizeM = 0.55,
  verticalGrain = false,
): THREE.BufferGeometry {
  const safeW = Math.max(0.004, w);
  const safeH = Math.max(0.004, h);
  const safeD = Math.max(0.004, d);
  const minDim = Math.min(safeW, safeH, safeD);
  const b = Math.min(bevel, minDim * 0.36);

  if (b < 0.0012) {
    const fallback = new THREE.BoxGeometry(safeW, safeH, safeD);
    return applyBoxUVs(fallback, tileSizeM, verticalGrain);
  }

  const innerW = Math.max(0.001, safeW - b * 2);
  const innerD = Math.max(0.001, safeD - b * 2);
  const innerH = Math.max(0.001, safeH - b * 2);

  const requestedR = cornerRadius ?? b * 1.4;
  const maxInnerR = Math.min(innerW, innerD) * 0.46;
  const r = Math.max(0.0004, Math.min(requestedR - b, maxInnerR));

  const hw = innerW / 2;
  const hd = innerD / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: innerH,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: 0,
    bevelSegments: Math.max(1, bevelSegments),
    curveSegments: Math.max(2, bevelSegments + 1),
    steps: 1,
  });

  // Map extrusion Z -> Y so [W, H, D] align with [X, Y, Z]
  geom.rotateX(-Math.PI / 2);
  geom.center();

  // Guarantee exact outer bounding box [safeW, safeH, safeD]
  geom.computeBoundingBox();
  if (geom.boundingBox) {
    const size = new THREE.Vector3();
    geom.boundingBox.getSize(size);
    const sx = size.x > 1e-5 ? safeW / size.x : 1;
    const sy = size.y > 1e-5 ? safeH / size.y : 1;
    const sz = size.z > 1e-5 ? safeD / size.z : 1;
    if (Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4 || Math.abs(sz - 1) > 1e-4) {
      geom.scale(sx, sy, sz);
    }
  }

  geom.computeVertexNormals();
  return applyBoxUVs(geom, tileSizeM, verticalGrain);
}

/**
 * Creates a softly plumped, edge-pinched pillow geometry centered at (0, 0, 0)
 * fitting inside [w, h, d] cleanly (~320 tris).
 */
export function createPlushPillowGeometry(
  w: number,
  h: number,
  d: number,
  tileSizeM = 0.42,
): THREE.BufferGeometry {
  const safeW = Math.max(0.05, w);
  const safeH = Math.max(0.03, h);
  const safeD = Math.max(0.05, d);

  const geom = new THREE.BoxGeometry(safeW, safeH, safeD, 7, 3, 7);
  const pos = geom.attributes.position;
  const hw = safeW / 2;
  const hh = safeH / 2;
  const hd = safeD / 2;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const nx = x / hw;
    const ny = y / hh;
    const nz = z / hd;

    // Soft pillow puff in center, gently pinched toward stitched perimeter seam
    const puffX = Math.cos(nx * Math.PI * 0.47);
    const puffZ = Math.cos(nz * Math.PI * 0.47);
    const thicknessProfile = 0.24 + 0.76 * Math.pow(Math.max(0, puffX * puffZ), 0.52);

    // Subtle organic corner rounding in XZ
    const cornerSoft = 1 - 0.08 * nx * nx * nz * nz;
    // Slight crown dome on top face
    const crown = Math.max(0, puffX * puffZ) * hh * 0.14;

    pos.setXYZ(
      i,
      x * cornerSoft,
      y * thicknessProfile + (ny > 0 ? crown : -crown * 0.4),
      z * cornerSoft,
    );
  }

  geom.center();
  geom.computeBoundingBox();
  if (geom.boundingBox) {
    const size = new THREE.Vector3();
    geom.boundingBox.getSize(size);
    geom.scale(
      size.x > 1e-5 ? safeW / size.x : 1,
      size.y > 1e-5 ? safeH / size.y : 1,
      size.z > 1e-5 ? safeD / size.z : 1,
    );
  }

  geom.computeVertexNormals();
  return applyBoxUVs(geom, tileSizeM, false);
}

/**
 * Creates a sculpted, gently arched and cupped botanical leaf blade anchored at
 * its base (0, 0, 0) and extending forward/up along +Z / +Y (~24 tris per leaf).
 */
export function createBotanicalLeafGeometry(
  length: number,
  width: number,
  arch = 0.22,
  cup = 0.03,
  upright = false,
): THREE.BufferGeometry {
  const segsL = 6;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segsL; i++) {
    const t = i / segsL;
    // Natural botanical width silhouette: tapers cleanly at base and pointed tip
    const bladeProfile = upright
      ? Math.sin(Math.pow(t, 0.55) * Math.PI * 0.96) * (1 - 0.12 * t)
      : Math.sin(Math.pow(t, 0.72) * Math.PI);
    const halfW = Math.max(0.001, (width * 0.5) * bladeProfile);

    let y: number;
    let z: number;

    if (upright) {
      // Sansevieria / sword-style leaf rising vertically with subtle graceful bend
      y = t * length;
      z = Math.sin(t * Math.PI * 0.85) * arch * length + t * t * arch * length * 0.45;
    } else {
      // Broad tropical leaf arching smoothly out and gently drooping toward tip
      z = t * length;
      y = Math.sin(t * Math.PI * 0.82) * arch * length - t * t * arch * length * 0.65;
    }

    const cupOffset = cup * bladeProfile;

    // 3 vertices per cross-section: left edge, center midrib, right edge
    if (upright) {
      verts.push(-halfW, y, z + cupOffset);
      verts.push(0, y, z - cupOffset * 0.5);
      verts.push(halfW, y, z + cupOffset);
    } else {
      verts.push(-halfW, y + cupOffset, z);
      verts.push(0, y - cupOffset * 0.5, z);
      verts.push(halfW, y + cupOffset, z);
    }

    uvs.push(0, t, 0.5, t, 1, t);

    if (i < segsL) {
      const r0 = i * 3;
      const r1 = (i + 1) * 3;
      indices.push(r0, r1, r0 + 1);
      indices.push(r0 + 1, r1, r1 + 1);
      indices.push(r0 + 1, r1 + 1, r0 + 2);
      indices.push(r0 + 2, r1 + 1, r1 + 2);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Creates a sculpted ceramic vessel (planter pot or table lamp base) resting
 * strictly flush at Y = 0 up to Y = height, with optional vertical fluting.
 */
export function createCeramicVesselGeometry(
  bottomR: number,
  bellyR: number,
  topR: number,
  height: number,
  radialSegments = 22,
  fluted = false,
): THREE.BufferGeometry {
  const h = Math.max(0.04, height);
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(bottomR * 0.94, 0),
    new THREE.Vector2(bottomR, h * 0.04),
    new THREE.Vector2(bottomR + (bellyR - bottomR) * 0.55, h * 0.22),
    new THREE.Vector2(bellyR, h * 0.48),
    new THREE.Vector2(bellyR * 0.98 + topR * 0.02, h * 0.72),
    new THREE.Vector2(topR * 1.02, h * 0.90),
    new THREE.Vector2(topR, h * 0.98),
    new THREE.Vector2(topR * 0.92, h),
    new THREE.Vector2(topR * 0.86, h * 0.93),
  ];

  const geom = new THREE.LatheGeometry(pts, radialSegments);

  if (fluted) {
    const pos = geom.attributes.position;
    const flutes = 18;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const r = Math.hypot(x, z);
      if (r < 0.01) continue;
      // Fade fluting cleanly to zero near foot and upper rim
      const yNorm = y / h;
      const mask = Math.sin(Math.min(1, Math.max(0, (yNorm - 0.08) / 0.8)) * Math.PI);
      const angle = Math.atan2(z, x);
      const scale = 1 + 0.032 * mask * Math.cos(angle * flutes);
      pos.setX(i, x * scale);
      pos.setZ(i, z * scale);
    }
    geom.computeVertexNormals();
  }

  return geom;
}

/**
 * Creates a smooth sweeping curved tube stem for arc floor lamps.
 */
export function createArcLampStemGeometry(
  baseZ: number,
  peakY: number,
  shadeZ: number,
  shadeY: number,
  tubeRadius = 0.012,
): THREE.BufferGeometry {
  const midZ = (baseZ + shadeZ) * 0.5;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.03, baseZ),
    new THREE.Vector3(0, peakY * 0.45, baseZ),
    new THREE.Vector3(0, peakY * 0.78, baseZ * 0.82 + midZ * 0.18),
    new THREE.Vector3(0, peakY * 0.94, baseZ * 0.35 + midZ * 0.65),
    new THREE.Vector3(0, peakY, midZ * 0.45 + shadeZ * 0.55),
    new THREE.Vector3(0, peakY * 0.97, shadeZ * 0.9),
    new THREE.Vector3(0, shadeY, shadeZ),
  ]);
  return new THREE.TubeGeometry(curve, 36, tubeRadius, 12, false);
}

/**
 * Creates an architectural baseboard profile extruded along X ([-length/2, +length/2]),
 * resting on Y = 0 up to Y = height, back flush at Z = 0, molded profile facing +Z.
 */
export function createBaseboardProfileGeometry(
  length: number,
  height = 0.105,
  depth = 0.018,
): THREE.BufferGeometry {
  const safeLen = Math.max(0.02, length);
  // 2D cross-section in (u = depth toward +Z, v = height toward +Y)
  const profile = new THREE.Shape();
  profile.moveTo(0, 0);
  profile.lineTo(depth, 0);
  profile.lineTo(depth, height * 0.68);
  // Subtle recessed architectural shadow reveal step
  profile.lineTo(depth * 0.78, height * 0.74);
  profile.lineTo(depth * 0.84, height * 0.84);
  // Crisp chamfered top cap returning cleanly to wall
  profile.lineTo(depth * 0.28, height);
  profile.lineTo(0, height);
  profile.closePath();

  const geom = new THREE.ExtrudeGeometry(profile, {
    depth: safeLen,
    bevelEnabled: false,
    steps: 1,
    curveSegments: 1,
  });

  // ExtrudeGeometry builds cross-section in XY extruded along +Z.
  // Rotate around Y by -PI/2 so:
  //   old X (depth)   -> +Z (protruding inward into room)
  //   old Y (height)  -> +Y (upward from floor)
  //   old Z (length)  -> -X (along wall length)
  geom.rotateY(-Math.PI / 2);
  // Center along X ([-safeLen/2, +safeLen/2]) while preserving Y >= 0 and Z >= 0
  geom.translate(safeLen / 2, 0, 0);
  geom.computeVertexNormals();
  return applyBoxUVs(geom, 0.8, false);
}

/**
 * Safely disposes an array of BufferGeometries (ignores nulls/duplicates).
 */
export function disposeGeometries(geometries: (THREE.BufferGeometry | null | undefined)[]): void {
  const seen = new Set<THREE.BufferGeometry>();
  for (const g of geometries) {
    if (g && !seen.has(g)) {
      seen.add(g);
      g.dispose();
    }
  }
}
