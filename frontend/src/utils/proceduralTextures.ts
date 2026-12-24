import * as THREE from 'three';

// ─── Singleton Cached Procedural PBR CanvasTextures ───────────────────────────
// Generated once on demand via offscreen HTML5 <canvas> and shared across meshes.
// IMPORTANT: Never mutate per-item opacity/transparent on shared materials;
// each FurnitureItem owns its own MeshStandardMaterial instances referencing
// these cached CanvasTextures so wall cutaway fading remains completely isolated.

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface SurfaceTextureSet {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export const FLOOR_TILE_SIZE_M = 1.8;

// ─── Deterministic Periodic 2D Noise (100% Seamless Tiling) ───────────────────

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function periodicNoise2D(
  u: number,
  v: number,
  periodX: number,
  periodY: number,
  seed: number,
): number {
  const x = ((u % 1) + 1) % 1 * periodX;
  const y = ((v % 1) + 1) % 1 * periodY;

  const ix0 = Math.floor(x) % periodX;
  const iy0 = Math.floor(y) % periodY;
  const ix1 = (ix0 + 1) % periodX;
  const iy1 = (iy0 + 1) % periodY;

  const fx = smoothstep(x - Math.floor(x));
  const fy = smoothstep(y - Math.floor(y));

  const v00 = hash2D(ix0, iy0, seed);
  const v10 = hash2D(ix1, iy0, seed);
  const v01 = hash2D(ix0, iy1, seed);
  const v11 = hash2D(ix1, iy1, seed);

  const nx0 = v00 + (v10 - v00) * fx;
  const nx1 = v01 + (v11 - v01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

function periodicFbm2D(
  u: number,
  v: number,
  basePeriodX: number,
  basePeriodY: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = basePeriodX;
  let py = basePeriodY;

  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise2D(u, v, px, py, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    px *= 2;
    py *= 2;
  }
  return sum / norm;
}

function clampByte(val: number): number {
  return val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
}

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy = 4,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ─── Singleton Caches ─────────────────────────────────────────────────────────

let woodCache: PBRTextureSet | null = null;
let fabricCache: PBRTextureSet | null = null;
let leatherCache: PBRTextureSet | null = null;
let floorCache: PBRTextureSet | null = null;
let wallCache: SurfaceTextureSet | null = null;
let brushedMetalCache: SurfaceTextureSet | null = null;
let rugCache: PBRTextureSet | null = null;
let galleryArtCache: THREE.CanvasTexture | null = null;

// ─── 1. Wood Grain (Directional Fibers, Subtle Pores & Satin Roughness) ───────

export function getWoodTextures(): PBRTextureSet | null {
  if (woodCache) return woodCache;

  const size = 512;
  const colorTarget = createCanvas(size);
  const bumpTarget = createCanvas(size);
  const roughTarget = createCanvas(size);
  if (!colorTarget || !bumpTarget || !roughTarget) return null;

  const [colorCanvas, colorCtx] = colorTarget;
  const [bumpCanvas, bumpCtx] = bumpTarget;
  const [roughCanvas, roughCtx] = roughTarget;

  const colorImg = colorCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  const cData = colorImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      // Subtle organic quarter-sawn oak grain running horizontally along U
      const warp = periodicFbm2D(u, v, 2, 4, 3, 11) * 0.14;
      const ringPhase = (v * 10 + warp * 3.6) * Math.PI * 2;
      const rings = 0.5 + 0.5 * Math.sin(ringPhase);
      const sharpRing = Math.pow(rings, 1.35);

      // Fine longitudinal wood fibers & delicate dark timber pores
      const fibers = periodicFbm2D(u, v, 3, 72, 3, 29);
      const fineStreaks = periodicNoise2D(u, v, 6, 128, 41);
      const poresRaw = periodicNoise2D(u, v, 14, 128, 73);
      const pore = poresRaw > 0.86 ? (poresRaw - 0.86) / 0.14 : 0;

      // Broad tonal board undulation (high-luminance to preserve user color_tint)
      const broad = periodicFbm2D(u, v, 2, 4, 2, 53);

      const lum =
        238 -
        sharpRing * 15 -
        (1 - fibers) * 16 -
        (1 - fineStreaks) * 8 -
        pore * 26 +
        (broad - 0.5) * 12;
      const r = clampByte(lum + 3);
      const g = clampByte(lum);
      const b = clampByte(lum - 5);

      cData[idx] = r;
      cData[idx + 1] = g;
      cData[idx + 2] = b;
      cData[idx + 3] = 255;

      // Bump: smooth fiber ridges with recessed dark pores
      const bumpVal = clampByte(150 + fibers * 55 - sharpRing * 28 - pore * 85);
      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      // Roughness: subtle satin variation across rings, rougher inside pores
      const roughVal = clampByte(188 + sharpRing * 24 + pore * 42 + (1 - fibers) * 18);
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  woodCache = {
    map: finalizeTexture(colorCanvas, true, 4),
    bumpMap: finalizeTexture(bumpCanvas, false, 4),
    roughnessMap: finalizeTexture(roughCanvas, false, 4),
  };
  return woodCache;
}

// ─── 2. Woven Fabric (Cross-Hatched Linen / Bouclé Micro-Weave) ───────────────

export function getFabricTextures(): PBRTextureSet | null {
  if (fabricCache) return fabricCache;

  const size = 256;
  const colorTarget = createCanvas(size);
  const bumpTarget = createCanvas(size);
  const roughTarget = createCanvas(size);
  if (!colorTarget || !bumpTarget || !roughTarget) return null;

  const [colorCanvas, colorCtx] = colorTarget;
  const [bumpCanvas, bumpCtx] = bumpTarget;
  const [roughCanvas, roughCtx] = roughTarget;

  const colorImg = colorCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  const cData = colorImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const threadPitch = 4; // 64 woven threads per tile

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const ty = Math.floor(y / threadPitch);
    const ly = (y % threadPitch) / threadPitch;
    const weftProfile = Math.sin(ly * Math.PI);

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const tx = Math.floor(x / threadPitch);
      const lx = (x % threadPitch) / threadPitch;
      const warpProfile = Math.sin(lx * Math.PI);

      // Basket / plain-weave alternation with organic slub noise
      const overWarp = ((tx + ty) & 1) === 0;
      const slub = periodicFbm2D(u, v, 8, 8, 3, 101);
      const microNoise = periodicNoise2D(u, v, 64, 64, 137);

      const threadHeight = overWarp
        ? warpProfile * 0.78 + weftProfile * 0.22
        : weftProfile * 0.78 + warpProfile * 0.22;

      const weave = threadHeight * (0.82 + slub * 0.26) + (microNoise - 0.5) * 0.1;

      // Neutral high-luminance albedo so any upholstery tint stays exact
      const lum = clampByte(216 + weave * 34 + (slub - 0.5) * 12);
      cData[idx] = lum;
      cData[idx + 1] = lum;
      cData[idx + 2] = lum;
      cData[idx + 3] = 255;

      const bumpVal = clampByte(65 + weave * 178);
      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      // High matte textile roughness with crisp micro-thread catch
      const roughVal = clampByte(246 - weave * 22 + (1 - slub) * 10);
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  fabricCache = {
    map: finalizeTexture(colorCanvas, true, 4),
    bumpMap: finalizeTexture(bumpCanvas, false, 4),
    roughnessMap: finalizeTexture(roughCanvas, false, 4),
  };
  return fabricCache;
}

// ─── 3. Soft Leather (Pebbled Voronoi Micro-Grain & Semi-Matte Sheen) ─────────

export function getLeatherTextures(): PBRTextureSet | null {
  if (leatherCache) return leatherCache;

  const size = 256;
  const colorTarget = createCanvas(size);
  const bumpTarget = createCanvas(size);
  const roughTarget = createCanvas(size);
  if (!colorTarget || !bumpTarget || !roughTarget) return null;

  const [colorCanvas, colorCtx] = colorTarget;
  const [bumpCanvas, bumpCtx] = bumpTarget;
  const [roughCanvas, roughCtx] = roughTarget;

  const colorImg = colorCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  const cData = colorImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  // Precompute deterministic periodic jittered cell centers for fast seamless Voronoi
  const cells = 28;
  const cellX = new Float32Array(cells * cells);
  const cellY = new Float32Array(cells * cells);
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const ci = cy * cells + cx;
      cellX[ci] = cx + 0.16 + hash2D(cx, cy, 211) * 0.68;
      cellY[ci] = cy + 0.16 + hash2D(cx, cy, 227) * 0.68;
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const gy = v * cells;
    const baseCy = Math.floor(gy);

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const gx = u * cells;
      const baseCx = Math.floor(gx);
      const idx = (y * size + x) * 4;

      let d1 = 1e9;
      let d2 = 1e9;

      for (let oy = -1; oy <= 1; oy++) {
        const ny = (baseCy + oy + cells) % cells;
        const wrapY = baseCy + oy - ny;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = (baseCx + ox + cells) % cells;
          const wrapX = baseCx + ox - nx;
          const ci = ny * cells + nx;
          const dx = cellX[ci] + wrapX - gx;
          const dy = cellY[ci] + wrapY - gy;
          const dist = Math.hypot(dx, dy);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      // Pebble dome (high inside cell, soft creased valley near cell edges)
      const edgeDist = Math.min(1, (d2 - d1) * 2.4);
      const pebble = smoothstep(edgeDist);
      const hideCrease = periodicFbm2D(u, v, 5, 5, 3, 251);

      const lum = clampByte(230 + pebble * 20 + (hideCrease - 0.5) * 14);
      cData[idx] = lum;
      cData[idx + 1] = lum;
      cData[idx + 2] = lum;
      cData[idx + 3] = 255;

      const bumpVal = clampByte(82 + pebble * 145 + (hideCrease - 0.5) * 32);
      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      // Smooth supple tops catch semi-matte sheen (roughness 0.38 base); creases slightly duller
      const roughVal = clampByte(242 - pebble * 52 + (1 - hideCrease) * 18);
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  leatherCache = {
    map: finalizeTexture(colorCanvas, true, 4),
    bumpMap: finalizeTexture(bumpCanvas, false, 4),
    roughnessMap: finalizeTexture(roughCanvas, false, 4),
  };
  return leatherCache;
}

// ─── 4. Architectural Flooring (Staggered Wide Planks + Micro-Bevel Seams) ────

export function getFloorTextures(): PBRTextureSet | null {
  if (floorCache) return floorCache;

  const size = 512;
  const colorTarget = createCanvas(size);
  const bumpTarget = createCanvas(size);
  const roughTarget = createCanvas(size);
  if (!colorTarget || !bumpTarget || !roughTarget) return null;

  const [colorCanvas, colorCtx] = colorTarget;
  const [bumpCanvas, bumpCtx] = bumpTarget;
  const [roughCanvas, roughCtx] = roughTarget;

  const colorImg = colorCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  const cData = colorImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  const plankRows = 6; // 6 planks across 1.8m => ~30cm wide architectural planks
  const rowHeight = size / plankRows;
  const jointOffsets = [0.18, 0.62, 0.34, 0.81, 0.47, 0.09];

  for (let y = 0; y < size; y++) {
    const rowIdx = Math.min(plankRows - 1, Math.floor(y / rowHeight));
    const localY = (y - rowIdx * rowHeight) / rowHeight; // [0..1)
    const distRowEdge = Math.min(localY, 1 - localY) * rowHeight; // pixels from horizontal seam

    const jointX = jointOffsets[rowIdx];

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const idx = (y * size + x) * 4;

      // Distance from staggered vertical butt-joint seam (seamless wrap across x=0/1)
      let du = Math.abs(u - jointX);
      if (du > 0.5) du = 1 - du;
      const distButtEdge = du * size;

      // Identify distinct plank ID for subtle natural board-to-board variation
      const boardHalf = u >= jointX ? 1 : 0;
      const plankSeed = 311 + rowIdx * 23 + boardHalf * 7;
      const plankTone = (hash2D(rowIdx, boardHalf, 409) - 0.5) * 18;
      const plankRoughShift = (hash2D(rowIdx, boardHalf, 431) - 0.5) * 16;

      // Micro-bevel seam mask (0 at groove center, 1 on plank face)
      const rowSeamMask = Math.min(1, Math.max(0, (distRowEdge - 0.9) / 2.2));
      const buttSeamMask = Math.min(1, Math.max(0, (distButtEdge - 0.8) / 2.0));
      const seamMask = Math.min(rowSeamMask, buttSeamMask);

      // Organic directional wood grain per plank (offset U/V per plank for variety)
      const grainU = (u + hash2D(rowIdx, boardHalf, 443) * 0.5) % 1;
      const grainV = (v + hash2D(rowIdx, boardHalf, 461) * 0.5) % 1;
      const warp = periodicFbm2D(grainU, grainV, 2, 12, 2, plankSeed) * 0.16;
      const ring = 0.5 + 0.5 * Math.sin((localY * 5 + warp * 8) * Math.PI * 2);
      const fibers = periodicFbm2D(grainU, grainV, 4, 48, 3, plankSeed + 17);

      const baseLum = 236 + plankTone - ring * 13 - (1 - fibers) * 11;
      const finalLum = baseLum * (0.72 + 0.28 * seamMask);

      cData[idx] = clampByte(finalLum + 2);
      cData[idx + 1] = clampByte(finalLum);
      cData[idx + 2] = clampByte(finalLum - 3);
      cData[idx + 3] = 255;

      // Bump: recessed plank micro-bevels + delicate timber fibers
      const faceBump = 165 + fibers * 42 - ring * 16;
      const bumpVal = clampByte(35 + (faceBump - 35) * seamMask);
      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      // Roughness: satin architectural floor planks with matte bevel grooves
      const faceRough = 186 + plankRoughShift + ring * 18 + (1 - fibers) * 14;
      const roughVal = clampByte(248 - (248 - faceRough) * seamMask);
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  floorCache = {
    map: finalizeTexture(colorCanvas, true, 8),
    bumpMap: finalizeTexture(bumpCanvas, false, 8),
    roughnessMap: finalizeTexture(roughCanvas, false, 8),
  };
  return floorCache;
}

/**
 * Dynamically scales floor RepeatWrapping UV repeat with room dimensions so
 * planks maintain exact metric size without stretching on resize or polygon mode.
 */
export function updateFloorTextureRepeat(
  textures: PBRTextureSet | null,
  spanX: number,
  spanZ: number,
  tileSizeM: number = FLOOR_TILE_SIZE_M,
): void {
  if (!textures) return;
  const rx = Math.max(0.25, spanX / tileSizeM);
  const rz = Math.max(0.25, spanZ / tileSizeM);
  textures.map.repeat.set(rx, rz);
  textures.bumpMap.repeat.set(rx, rz);
  textures.roughnessMap.repeat.set(rx, rz);
}

// ─── 5. Matte Plaster Wall (Fine-Grain Micro-Roughness & Soft Trowel Finish) ──

export function getWallTextures(): SurfaceTextureSet | null {
  if (wallCache) return wallCache;

  const size = 256;
  const bumpTarget = createCanvas(size);
  const roughTarget = createCanvas(size);
  if (!bumpTarget || !roughTarget) return null;

  const [bumpCanvas, bumpCtx] = bumpTarget;
  const [roughCanvas, roughCtx] = roughTarget;

  const bumpImg = bumpCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  const bData = bumpImg.data;
  const rData = roughImg.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const cloud = periodicFbm2D(u, v, 3, 3, 3, 503);
      const fine = periodicNoise2D(u, v, 64, 64, 521);
      const grit = periodicNoise2D(u, v, 128, 128, 547);

      const bumpVal = clampByte(120 + (cloud - 0.5) * 46 + (fine - 0.5) * 34 + (grit - 0.5) * 26);
      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      // Subtle architectural matte plaster variation (218..252)
      const roughVal = clampByte(226 + cloud * 18 + (fine - 0.5) * 14 + (grit - 0.5) * 8);
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  wallCache = {
    bumpMap: finalizeTexture(bumpCanvas, false, 4),
    roughnessMap: finalizeTexture(roughCanvas, false, 4),
  };
  return wallCache;
}

// ─── 6. Brushed Metal (Subtle Directional Anisotropic Satin Grain) ────────────

export function getBrushedMetalTextures(): SurfaceTextureSet | null {
  if (brushedMetalCache) return brushedMetalCache;

  const size = 256;
  const bumpTarget = createCanvas(size);
  const roughTarget = createCanvas(size);
  if (!bumpTarget || !roughTarget) return null;

  const [bumpCanvas, bumpCtx] = bumpTarget;
  const [roughCanvas, roughCtx] = roughTarget;

  const bumpImg = bumpCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  const bData = bumpImg.data;
  const rData = roughImg.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const streak = periodicFbm2D(u, v, 2, 96, 2, 607);
      const micro = periodicNoise2D(u, v, 8, 128, 631);

      const bumpVal = clampByte(115 + streak * 45 + (micro - 0.5) * 28);
      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      const roughVal = clampByte(205 + streak * 32 + (micro - 0.5) * 18);
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  brushedMetalCache = {
    bumpMap: finalizeTexture(bumpCanvas, false, 4),
    roughnessMap: finalizeTexture(roughCanvas, false, 4),
  };
  return brushedMetalCache;
}

// ─── 7. Woven Wool Area Rug Texture ───────────────────────────────────────────

export function getRugTextures(): PBRTextureSet | null {
  if (rugCache) return rugCache;

  const size = 256;
  const colorTarget = createCanvas(size);
  const bumpTarget = createCanvas(size);
  const roughTarget = createCanvas(size);
  if (!colorTarget || !bumpTarget || !roughTarget) return null;

  const [colorCanvas, colorCtx] = colorTarget;
  const [bumpCanvas, bumpCtx] = bumpTarget;
  const [roughCanvas, roughCtx] = roughTarget;

  const colorImg = colorCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);

  const cData = colorImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowWave = Math.sin((y / 3) * Math.PI);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const knot = Math.sin((x / 4 + (Math.floor(y / 3) % 2) * 0.5) * Math.PI);
      const pile = periodicFbm2D(u, v, 16, 16, 3, 701);
      const tuft = 0.5 + 0.25 * rowWave + 0.25 * knot;

      const lum = clampByte(208 + tuft * 30 + (pile - 0.5) * 24);
      cData[idx] = lum;
      cData[idx + 1] = lum;
      cData[idx + 2] = lum;
      cData[idx + 3] = 255;

      const bumpVal = clampByte(60 + tuft * 140 + pile * 50);
      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      const roughVal = clampByte(236 + (1 - tuft) * 18);
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  rugCache = {
    map: finalizeTexture(colorCanvas, true, 4),
    bumpMap: finalizeTexture(bumpCanvas, false, 4),
    roughnessMap: finalizeTexture(roughCanvas, false, 4),
  };
  return rugCache;
}

// ─── 8. Minimalist Gallery Canvas Artwork Texture ─────────────────────────────

export function getGalleryArtTexture(): THREE.CanvasTexture | null {
  if (galleryArtCache) return galleryArtCache;

  const size = 512;
  const target = createCanvas(size);
  if (!target) return null;

  const [canvas, ctx] = target;

  // Warm museum linen paper ground
  ctx.fillStyle = '#F3EFE6';
  ctx.fillRect(0, 0, size, size);

  // Soft warm sand geometric field on right
  ctx.fillStyle = '#E5D9C7';
  ctx.fillRect(size * 0.44, size * 0.14, size * 0.44, size * 0.72);

  // Architectural terracotta arch on left-center
  ctx.fillStyle = '#B86448';
  ctx.beginPath();
  ctx.arc(size * 0.36, size * 0.48, size * 0.21, Math.PI, 0, false);
  ctx.lineTo(size * 0.57, size * 0.82);
  ctx.lineTo(size * 0.15, size * 0.82);
  ctx.closePath();
  ctx.fill();

  // Warm ochre sun circle
  ctx.fillStyle = '#D59B4C';
  ctx.beginPath();
  ctx.arc(size * 0.67, size * 0.31, size * 0.105, 0, Math.PI * 2);
  ctx.fill();

  // Deep charcoal architectural crescent / balance block
  ctx.fillStyle = '#252629';
  ctx.beginPath();
  ctx.arc(size * 0.62, size * 0.65, size * 0.16, 0, Math.PI, false);
  ctx.closePath();
  ctx.fill();

  // Crisp minimalist studio line accents
  ctx.strokeStyle = '#252629';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(size * 0.14, size * 0.82);
  ctx.lineTo(size * 0.86, size * 0.82);
  ctx.stroke();

  ctx.strokeStyle = '#F3EFE6';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(size * 0.36, size * 0.48, size * 0.13, Math.PI * 1.08, Math.PI * 1.92, false);
  ctx.stroke();

  // Subtle canvas linen texture grain overlay
  ctx.fillStyle = 'rgba(28, 24, 20, 0.028)';
  for (let i = 0; i < size; i += 4) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  galleryArtCache = tex;
  return galleryArtCache;
}
