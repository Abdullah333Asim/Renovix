import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { MATERIAL_PRESETS } from '../../catalog/furnitureCatalog';
import {
  getBrushedMetalTextures,
  getFabricTextures,
  getGalleryArtTexture,
  getLeatherTextures,
  getRugTextures,
  getWallTextures,
  getWoodTextures,
} from '../../utils/proceduralTextures';
import {
  applyBoxUVs,
  createArcLampStemGeometry,
  createBeveledBoxGeometry,
  createBotanicalLeafGeometry,
  createCeramicVesselGeometry,
  createPlushPillowGeometry,
  disposeGeometries,
} from '../../utils/furnitureGeometries';

interface ProceduralFurnitureMeshProps {
  templateId?: string;
  category: string;
  dimensions: [number, number, number]; // [W, H, D]
  colorTint?: string;
  materialPreset?: string;
  materialType?: string;
}

interface MaterialBundle {
  primary: THREE.MeshStandardMaterial;
  woodAccent: THREE.MeshStandardMaterial;
  darkMetal: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  linen: THREE.MeshStandardMaterial;
  throwPillow: THREE.MeshStandardMaterial;
  ceramic: THREE.MeshStandardMaterial;
  shade: THREE.MeshStandardMaterial;
  foliage: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  soil: THREE.MeshStandardMaterial;
  tvGlass: THREE.MeshStandardMaterial;
  mirrorGlass: THREE.MeshStandardMaterial;
  temperedGlass: THREE.MeshStandardMaterial;
  shadowGap: THREE.MeshStandardMaterial;
  galleryArt: THREE.MeshStandardMaterial;
  matBoard: THREE.MeshStandardMaterial;
  rug: THREE.MeshStandardMaterial;
  whiteLacquer: THREE.MeshStandardMaterial;
  isMetalPrimary: boolean;
  isWoodPrimary: boolean;
  isLightPrimary: boolean;
  all: THREE.MeshStandardMaterial[];
}

interface SubMeshProps {
  W: number;
  H: number;
  D: number;
  mats: MaterialBundle;
  templateKey: string;
}

// ─── Helper: Compute Tasteful Contrasting Throw Pillow Color ──────────────────

function deriveThrowAccentHex(baseHex: string): string {
  const c = new THREE.Color(baseHex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l > 0.65) {
    // Light sofa -> warm terracotta/sand accent pillow
    return '#B66B4F';
  }
  if (hsl.l < 0.28) {
    // Dark sofa -> warm oatmeal linen accent pillow
    return '#DED4C3';
  }
  // Mid-tone sofa -> soft warm ivory accent
  return '#EAE3D5';
}

// ─── 0. WALL-MOUNTED FIXTURES ─────────────────────────────────────────────────

function WallTVMesh({ W, H, D, mats }: SubMeshProps) {
  const bezel = Math.min(0.014, Math.min(W, H) * 0.04);
  const chassisD = Math.max(0.016, Math.min(0.028, D * 0.52));
  const glassW = Math.max(0.05, W - bezel * 2);
  const glassH = Math.max(0.05, H - bezel * 2);
  const frontZ = D * 0.5;
  const chassisZ = frontZ - chassisD * 0.5 - 0.002;

  const geos = useMemo(() => {
    const chassis = createBeveledBoxGeometry(W, H, chassisD, 0.003, 0.005, 1, 0.5);
    const screen = new THREE.BoxGeometry(glassW, glassH, 0.004);
    const bracket = new THREE.BoxGeometry(W * 0.44, H * 0.34, Math.max(0.008, D - chassisD));
    return { chassis, screen, bracket };
  }, [W, H, D, chassisD, glassW, glassH]);

  useEffect(() => () => disposeGeometries([geos.chassis, geos.screen, geos.bracket]), [geos]);

  return (
    <group>
      {/* Recessed wall-mount bracket creating crisp wall shadow reveal */}
      <mesh
        position={[0, 0, -D * 0.5 + Math.max(0.008, D - chassisD) * 0.5]}
        geometry={geos.bracket}
        material={mats.shadowGap}
      />
      {/* Ultra-slim anodized bezel frame */}
      <mesh
        position={[0, 0, chassisZ]}
        geometry={geos.chassis}
        material={mats.isMetalPrimary ? mats.primary : mats.darkMetal}
        castShadow
        receiveShadow
      />
      {/* Flush dark glossy TV glass panel (roughness: 0.12) */}
      <mesh
        position={[0, 0, frontZ - 0.001]}
        geometry={geos.screen}
        material={mats.tvGlass}
      />
      {/* Subtle chin bar lip */}
      <mesh position={[0, -H * 0.5 + bezel * 0.45, frontZ + 0.001]} material={mats.darkMetal}>
        <boxGeometry args={[W * 0.98, bezel * 0.4, 0.002]} />
      </mesh>
      {/* Tiny brushed power indicator dot */}
      <mesh position={[W * 0.36, -H * 0.5 + bezel * 0.5, frontZ + 0.0025]} material={mats.brass}>
        <boxGeometry args={[0.018, 0.003, 0.001]} />
      </mesh>
    </group>
  );
}

function WallArtMesh({ W, H, D, mats }: SubMeshProps) {
  const frameW = Math.min(0.028, Math.min(W, H) * 0.07);
  const frameD = Math.max(0.016, D * 0.72);
  const innerW = Math.max(0.05, W - frameW * 2);
  const innerH = Math.max(0.05, H - frameW * 2);
  const matPad = Math.min(0.065, Math.min(innerW, innerH) * 0.14);
  const artW = Math.max(0.03, innerW - matPad * 2);
  const artH = Math.max(0.03, innerH - matPad * 2);
  const frontZ = D * 0.5;
  const frameZ = frontZ - frameD * 0.5;
  const matFrontZ = frontZ - frameD * 0.36;

  const geos = useMemo(() => {
    const topRail = createBeveledBoxGeometry(W, frameW, frameD, 0.0025, 0.003, 1, 0.45, false);
    const sideRail = createBeveledBoxGeometry(frameW, innerH + 0.002, frameD, 0.0025, 0.003, 1, 0.45, true);
    const matPlane = new THREE.BoxGeometry(innerW + 0.004, innerH + 0.004, 0.004);
    const artPlane = new THREE.PlaneGeometry(artW, artH);
    const backCleat = new THREE.BoxGeometry(W * 0.84, H * 0.84, Math.max(0.005, D - frameD));
    return { topRail, sideRail, matPlane, artPlane, backCleat };
  }, [W, H, D, frameW, frameD, innerW, innerH, artW, artH]);

  useEffect(
    () =>
      () =>
        disposeGeometries([geos.topRail, geos.sideRail, geos.matPlane, geos.artPlane, geos.backCleat]),
    [geos],
  );

  return (
    <group>
      {/* Recessed shadow reveal backing cleat */}
      <mesh
        position={[0, 0, -D * 0.5 + Math.max(0.005, D - frameD) * 0.5]}
        geometry={geos.backCleat}
        material={mats.shadowGap}
      />
      {/* Crisp mitered outer gallery frame (honors primaryMaterial wood/metal/colorTint) */}
      <mesh position={[0, H * 0.5 - frameW * 0.5, frameZ]} geometry={geos.topRail} material={mats.primary} castShadow receiveShadow />
      <mesh position={[0, -H * 0.5 + frameW * 0.5, frameZ]} geometry={geos.topRail} material={mats.primary} castShadow receiveShadow />
      <mesh position={[-W * 0.5 + frameW * 0.5, 0, frameZ]} geometry={geos.sideRail} material={mats.primary} castShadow receiveShadow />
      <mesh position={[W * 0.5 - frameW * 0.5, 0, frameZ]} geometry={geos.sideRail} material={mats.primary} castShadow receiveShadow />
      {/* Museum off-white linen mat board (recessed cleanly behind frame lip) */}
      <mesh position={[0, 0, matFrontZ - 0.002]} geometry={geos.matPlane} material={mats.matBoard} receiveShadow />
      {/* Crisp inner window bevel hairline */}
      <mesh position={[0, 0, matFrontZ + 0.001]} material={mats.shadowGap}>
        <planeGeometry args={[artW + 0.008, artH + 0.008]} />
      </mesh>
      {/* Minimalist geometric gallery print */}
      <mesh position={[0, 0, matFrontZ + 0.0022]} geometry={geos.artPlane} material={mats.galleryArt} receiveShadow />
    </group>
  );
}

function WallMirrorCircularMesh({ W, H, D, mats }: SubMeshProps) {
  const r = Math.min(W, H) * 0.5;
  const rimThick = Math.min(0.018, r * 0.09);
  const frameD = Math.max(0.016, D * 0.72);
  const frontZ = D * 0.5;

  const geos = useMemo(() => {
    // Sleek spun metal cylindrical ring bezel
    const outerShape = new THREE.Shape();
    outerShape.absarc(0, 0, r, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, Math.max(0.02, r - rimThick), 0, Math.PI * 2, true);
    outerShape.holes.push(hole);
    const bezel = new THREE.ExtrudeGeometry(outerShape, {
      depth: frameD,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.002,
      bevelSegments: 2,
      curveSegments: 40,
    });
    bezel.center();

    const glass = new THREE.CircleGeometry(Math.max(0.02, r - rimThick + 0.002), 40);
    const backDisc = new THREE.CylinderGeometry(r * 0.88, r * 0.88, Math.max(0.006, D - frameD * 0.6), 28);
    backDisc.rotateX(Math.PI / 2);
    return { bezel, glass, backDisc };
  }, [r, rimThick, frameD, D]);

  useEffect(() => () => disposeGeometries([geos.bezel, geos.glass, geos.backDisc]), [geos]);

  return (
    <group>
      {/* Recessed rear shadow mount */}
      <mesh position={[0, 0, -D * 0.25]} geometry={geos.backDisc} material={mats.shadowGap} />
      {/* Thin architectural metal surround (honors preset/tint) */}
      <mesh position={[0, 0, frontZ - frameD * 0.5]} geometry={geos.bezel} material={mats.primary} castShadow receiveShadow />
      {/* Reflective mirror glass face */}
      <mesh position={[0, 0, frontZ - frameD * 0.28]} geometry={geos.glass} material={mats.mirrorGlass} />
    </group>
  );
}

function WallClockMesh({ W, H, D, mats }: SubMeshProps) {
  const r = Math.min(W, H) * 0.5;
  const rimThick = Math.min(0.014, r * 0.11);
  const caseD = Math.max(0.016, D * 0.72);
  const frontZ = D * 0.5;

  const geos = useMemo(() => {
    const outerShape = new THREE.Shape();
    outerShape.absarc(0, 0, r, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, Math.max(0.02, r - rimThick), 0, Math.PI * 2, true);
    outerShape.holes.push(hole);
    const bezel = new THREE.ExtrudeGeometry(outerShape, {
      depth: caseD,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.0015,
      bevelSegments: 2,
      curveSegments: 36,
    });
    bezel.center();

    const dial = new THREE.CylinderGeometry(r - rimThick * 0.4, r - rimThick * 0.4, caseD * 0.64, 36);
    dial.rotateX(Math.PI / 2);
    return { bezel, dial };
  }, [r, rimThick, caseD]);

  useEffect(() => () => disposeGeometries([geos.bezel, geos.dial]), [geos]);

  const ticks = useMemo(() => Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6), []);
  const dialDepth = caseD * 0.64;
  const dialCenterZ = frontZ - caseD * 0.55;
  const dialFaceZ = dialCenterZ + dialDepth * 0.5;

  return (
    <group>
      {/* Matte warm dial body */}
      <mesh position={[0, 0, dialCenterZ]} geometry={geos.dial} material={mats.matBoard} castShadow receiveShadow />
      {/* Sleek metal outer bezel */}
      <mesh position={[0, 0, frontZ - caseD * 0.5]} geometry={geos.bezel} material={mats.primary} castShadow />
      {/* 12 minimalist radial hour baton markers */}
      {ticks.map((angle, i) => {
        const isCardinal = i % 3 === 0;
        const tickLen = isCardinal ? r * 0.14 : r * 0.08;
        const tickW = isCardinal ? 0.006 : 0.0035;
        const dist = r - rimThick - tickLen * 0.5 - r * 0.08;
        return (
          <mesh
            key={i}
            position={[Math.sin(angle) * dist, Math.cos(angle) * dist, dialFaceZ + 0.0014]}
            rotation={[0, 0, -angle]}
            material={mats.darkMetal}
          >
            <boxGeometry args={[tickW, tickLen, 0.0018]} />
          </mesh>
        );
      })}
      {/* Hour hand (~10 o'clock) */}
      <group position={[0, 0, dialFaceZ + 0.0036]} rotation={[0, 0, Math.PI / 3]}>
        <mesh position={[0, r * 0.2, 0]} material={mats.darkMetal}>
          <boxGeometry args={[0.007, r * 0.44, 0.002]} />
        </mesh>
      </group>
      {/* Minute hand (~2 o'clock) */}
      <group position={[0, 0, dialFaceZ + 0.006]} rotation={[0, 0, -Math.PI / 3]}>
        <mesh position={[0, r * 0.3, 0]} material={mats.darkMetal}>
          <boxGeometry args={[0.0045, r * 0.64, 0.002]} />
        </mesh>
      </group>
      {/* Brushed brass center cap */}
      <mesh position={[0, 0, dialFaceZ + 0.0085]} rotation={[Math.PI / 2, 0, 0]} material={mats.brass}>
        <cylinderGeometry args={[0.009, 0.009, 0.004, 16]} />
      </mesh>
    </group>
  );
}

function WallShelfFloatingMesh({ W, H, D, mats }: SubMeshProps) {
  const plankH = Math.max(0.025, H * 0.72);
  const cleatH = Math.max(0.012, H - plankH);

  const geos = useMemo(() => {
    const plank = createBeveledBoxGeometry(W, plankH, D, 0.005, 0.006, 2, 0.6, false);
    const cleat = createBeveledBoxGeometry(W * 0.9, cleatH, Math.min(0.022, D * 0.15), 0.002, 0.002, 1, 0.5);
    return { plank, cleat };
  }, [W, plankH, D, cleatH]);

  useEffect(() => () => disposeGeometries([geos.plank, geos.cleat]), [geos]);

  return (
    <group>
      {/* Clean beveled cantilevered timber shelf plank */}
      <mesh position={[0, H * 0.5 - plankH * 0.5, 0]} geometry={geos.plank} material={mats.primary} castShadow receiveShadow />
      {/* Recessed underside shadow-reveal mounting rail flush at back */}
      <mesh
        position={[0, -H * 0.5 + cleatH * 0.5, -D * 0.5 + Math.min(0.022, D * 0.15) * 0.5]}
        geometry={geos.cleat}
        material={mats.shadowGap}
      />
    </group>
  );
}

// ─── 1. LIGHTING FIXTURES ─────────────────────────────────────────────────────

function ArcFloorLampMesh({ W, H, D, mats }: SubMeshProps) {
  const baseR = Math.min(0.18, Math.min(W, D) * 0.36);
  const baseH = 0.055;
  const baseZ = -D * 0.5 + baseR + 0.02;
  const shadeZ = D * 0.5 - Math.min(0.17, W * 0.36) - 0.02;
  const shadeR = Math.min(0.165, W * 0.36);
  const shadeY = H * 0.84;

  const geos = useMemo(() => {
    const stem = createArcLampStemGeometry(baseZ, H * 0.99, shadeZ, shadeY + 0.06, 0.011);
    // Spun architectural hemisphere dome shade via LatheGeometry
    const domePts: THREE.Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * (Math.PI * 0.52);
      domePts.push(new THREE.Vector2(Math.max(0.015, Math.sin(a) * shadeR), Math.cos(a) * shadeR * 0.82));
    }
    const dome = new THREE.LatheGeometry(domePts, 24);
    return { stem, dome };
  }, [baseZ, H, shadeZ, shadeY, shadeR]);

  useEffect(() => () => disposeGeometries([geos.stem, geos.dome]), [geos]);

  const stemMat = mats.isMetalPrimary ? mats.primary : mats.brass;

  return (
    <group>
      {/* Heavy beveled stone/metal cylindrical base resting at Y = 0 */}
      <mesh position={[0, baseH * 0.5, baseZ]} material={mats.darkMetal} castShadow receiveShadow>
        <cylinderGeometry args={[baseR * 0.95, baseR, baseH, 28]} />
      </mesh>
      {/* Subtle brass collar where stem rises from base */}
      <mesh position={[0, baseH + 0.015, baseZ]} material={stemMat} castShadow>
        <cylinderGeometry args={[0.024, 0.028, 0.03, 18]} />
      </mesh>
      {/* Smooth curved overhanging arch tube */}
      <mesh geometry={geos.stem} material={stemMat} castShadow />
      {/* Brass swivel mount above dome */}
      <mesh position={[0, shadeY + shadeR * 0.82, shadeZ]} material={stemMat} castShadow>
        <cylinderGeometry args={[0.022, 0.026, 0.04, 16]} />
      </mesh>
      {/* Spun dome shade with warm inner glow */}
      <mesh position={[0, shadeY, shadeZ]} geometry={geos.dome} material={mats.shade} castShadow />
      {/* Warm glowing bulb diffuser */}
      <mesh position={[0, shadeY + 0.025, shadeZ]}>
        <sphereGeometry args={[0.038, 14, 14]} />
        <meshBasicMaterial color="#FFF4D6" />
      </mesh>
      <pointLight position={[0, shadeY - 0.05, shadeZ]} intensity={0.85} color="#FFECD0" distance={3.4} decay={2} castShadow={false} />
    </group>
  );
}

function TableLampMesh({ W, H, D, mats }: SubMeshProps) {
  const maxR = Math.min(W, D) * 0.5;
  const baseH = H * 0.47;
  const shadeH = H * 0.43;
  const shadeR = maxR * 0.96;
  const neckH = H * 0.07;
  const shadeCenterY = baseH + neckH + shadeH * 0.48;

  const geos = useMemo(() => {
    // Sculpted organic ceramic vase body resting flush at Y = 0
    const base = createCeramicVesselGeometry(maxR * 0.46, maxR * 0.62, maxR * 0.24, baseH, 22, false);
    const shade = new THREE.CylinderGeometry(shadeR * 0.86, shadeR, shadeH, 28, 1, true);
    return { base, shade };
  }, [maxR, baseH, shadeR, shadeH]);

  useEffect(() => () => disposeGeometries([geos.base, geos.shade]), [geos]);

  return (
    <group>
      {/* Sculpted ceramic vessel base (minY === 0.000) */}
      <mesh position={[0, 0, 0]} geometry={geos.base} material={mats.ceramic} castShadow receiveShadow />
      {/* Brushed brass socket neck */}
      <mesh position={[0, baseH + neckH * 0.5, 0]} material={mats.brass} castShadow>
        <cylinderGeometry args={[0.018, 0.024, neckH + 0.01, 16]} />
      </mesh>
      {/* Woven linen tapered drum shade with warm inner glow */}
      <mesh position={[0, shadeCenterY, 0]} geometry={geos.shade} material={mats.shade} castShadow />
      {/* Top & bottom crisp shade trim rings */}
      <mesh position={[0, shadeCenterY + shadeH * 0.5, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.brass}>
        <torusGeometry args={[shadeR * 0.86, 0.003, 8, 28]} />
      </mesh>
      <mesh position={[0, shadeCenterY - shadeH * 0.5, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.brass}>
        <torusGeometry args={[shadeR, 0.003, 8, 28]} />
      </mesh>
      {/* Brass finial */}
      <mesh position={[0, shadeCenterY + shadeH * 0.5 + 0.016, 0]} material={mats.brass}>
        <sphereGeometry args={[0.012, 12, 12]} />
      </mesh>
      {/* Warm inner glowing bulb */}
      <mesh position={[0, shadeCenterY - 0.01, 0]}>
        <sphereGeometry args={[0.032, 12, 12]} />
        <meshBasicMaterial color="#FFF3D1" />
      </mesh>
      <pointLight position={[0, shadeCenterY, 0]} intensity={0.7} color="#FFECD0" distance={2.8} decay={2} castShadow={false} />
    </group>
  );
}

function TripodFloorLampMesh({ W, H, D, mats }: SubMeshProps) {
  const maxR = Math.min(W, D) * 0.5;
  const shadeH = Math.min(0.36, H * 0.25);
  const legTopY = H - shadeH - 0.04;
  const footSpread = maxR * 0.88;
  const topSpread = 0.035;
  const legLen = Math.hypot(legTopY, footSpread - topSpread);
  const tilt = Math.atan2(footSpread - topSpread, legTopY);
  const shadeR = maxR * 0.86;
  const shadeCenterY = H - shadeH * 0.5;

  const legMat = mats.isWoodPrimary ? mats.primary : mats.woodAccent;

  return (
    <group>
      {/* 3 Tapered Timber Tripod Legs resting flush at Y = 0 */}
      {[0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].map((angle, i) => (
        <group key={i} rotation={[0, angle, 0]}>
          <mesh
            position={[(footSpread + topSpread) * 0.5, legTopY * 0.5, 0]}
            rotation={[0, 0, tilt]}
            material={legMat}
            castShadow
            receiveShadow
          >
            <cylinderGeometry args={[0.015, 0.011, legLen, 12]} />
          </mesh>
          {/* Brass ferrule foot tip */}
          <mesh position={[footSpread, 0.016, 0]} rotation={[0, 0, tilt]} material={mats.brass}>
            <cylinderGeometry args={[0.012, 0.011, 0.032, 12]} />
          </mesh>
        </group>
      ))}
      {/* Brushed brass tripod hub collar */}
      <mesh position={[0, legTopY + 0.01, 0]} material={mats.brass} castShadow>
        <cylinderGeometry args={[0.048, 0.052, 0.035, 20]} />
      </mesh>
      <mesh position={[0, legTopY + 0.045, 0]} material={mats.brass} castShadow>
        <cylinderGeometry args={[0.012, 0.014, 0.06, 12]} />
      </mesh>
      {/* Woven linen drum shade */}
      <mesh position={[0, shadeCenterY, 0]} material={mats.shade} castShadow>
        <cylinderGeometry args={[shadeR * 0.9, shadeR, shadeH, 30, 1, true]} />
      </mesh>
      <mesh position={[0, shadeCenterY + shadeH * 0.5, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.brass}>
        <torusGeometry args={[shadeR * 0.9, 0.0035, 8, 28]} />
      </mesh>
      <mesh position={[0, shadeCenterY - shadeH * 0.5, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.brass}>
        <torusGeometry args={[shadeR, 0.0035, 8, 28]} />
      </mesh>
      <mesh position={[0, shadeCenterY, 0]}>
        <sphereGeometry args={[0.04, 14, 14]} />
        <meshBasicMaterial color="#FFF4D4" />
      </mesh>
      <pointLight position={[0, shadeCenterY, 0]} intensity={0.85} color="#FFECD0" distance={3.4} decay={2} castShadow={false} />
    </group>
  );
}

// ─── 2. BOTANICAL PLANTS & DECOR ──────────────────────────────────────────────

function MonsteraPlantMesh({ W, H, D, mats }: SubMeshProps) {
  const maxR = Math.min(W, D) * 0.5;
  const potH = H * 0.31;
  const potR = maxR * 0.58;
  const foliageH = H - potH;

  const geos = useMemo(() => {
    const pot = createCeramicVesselGeometry(potR * 0.78, potR * 1.02, potR * 0.96, potH, 22, false);
    const leaf = createBotanicalLeafGeometry(maxR * 0.78, maxR * 0.58, 0.28, 0.028, false);
    return { pot, leaf };
  }, [potR, potH, maxR]);

  useEffect(() => () => disposeGeometries([geos.pot, geos.leaf]), [geos]);

  const leaves = useMemo(
    () => [
      // Lower outer fanned ring
      { angle: 0.2, stemH: 0.36, lean: 0.42, pitch: 0.25, scale: 0.88, shade: 0 },
      { angle: 1.45, stemH: 0.40, lean: 0.44, pitch: 0.28, scale: 0.92, shade: 2 },
      { angle: 2.7, stemH: 0.38, lean: 0.4, pitch: 0.22, scale: 0.85, shade: 1 },
      { angle: 3.95, stemH: 0.42, lean: 0.45, pitch: 0.3, scale: 0.9, shade: 0 },
      { angle: 5.2, stemH: 0.35, lean: 0.38, pitch: 0.2, scale: 0.84, shade: 2 },
      // Mid lush canopy ring
      { angle: 0.8, stemH: 0.60, lean: 0.32, pitch: 0.14, scale: 1.0, shade: 1 },
      { angle: 2.1, stemH: 0.64, lean: 0.30, pitch: 0.12, scale: 0.96, shade: 0 },
      { angle: 3.35, stemH: 0.58, lean: 0.34, pitch: 0.16, scale: 0.98, shade: 2 },
      { angle: 4.65, stemH: 0.62, lean: 0.29, pitch: 0.12, scale: 0.95, shade: 1 },
      // Upper crown leaves
      { angle: 1.2, stemH: 0.78, lean: 0.16, pitch: -0.04, scale: 0.86, shade: 1 },
      { angle: 4.1, stemH: 0.82, lean: 0.14, pitch: -0.08, scale: 0.82, shade: 0 },
    ],
    [],
  );

  return (
    <group>
      {/* Ceramic floor planter resting at Y = 0 */}
      <mesh geometry={geos.pot} material={mats.ceramic} castShadow receiveShadow />
      {/* Textured potting soil layer */}
      <mesh position={[0, potH * 0.92, 0]} material={mats.soil} receiveShadow>
        <cylinderGeometry args={[potR * 0.86, potR * 0.84, 0.025, 18]} />
      </mesh>
      {/* Multi-layered fanned arched leaves with subtle green tone variation */}
      {leaves.map((lf, i) => {
        const sh = foliageH * lf.stemH;
        const tipR = Math.sin(lf.lean) * sh;
        const tipY = potH * 0.92 + Math.cos(lf.lean) * sh;
        return (
          <group key={i} rotation={[0, lf.angle, 0]}>
            {/* Slender angled petiole stem */}
            <mesh
              position={[0, potH * 0.92 + (tipY - potH * 0.92) * 0.5, tipR * 0.5]}
              rotation={[lf.lean, 0, 0]}
              material={mats.foliage[2]}
              castShadow
            >
              <cylinderGeometry args={[0.005, 0.008, sh, 6]} />
            </mesh>
            {/* Sculpted arched botanical leaf */}
            <mesh
              position={[0, tipY, tipR]}
              rotation={[lf.pitch, 0, 0]}
              scale={[lf.scale, lf.scale, lf.scale]}
              geometry={geos.leaf}
              material={mats.foliage[lf.shade]}
              castShadow
              receiveShadow
            />
          </group>
        );
      })}
    </group>
  );
}

function SnakePlantMesh({ W, H, D, mats }: SubMeshProps) {
  const maxR = Math.min(W, D) * 0.5;
  const potH = H * 0.30;
  const potR = maxR * 0.78;
  const bladeMaxH = H - potH;

  const geos = useMemo(() => {
    const pot = createCeramicVesselGeometry(potR * 0.88, potR, potR * 0.98, potH, 24, true);
    const blade = createBotanicalLeafGeometry(bladeMaxH, Math.min(0.068, potR * 0.48), 0.08, 0.012, true);
    return { pot, blade };
  }, [potR, potH, bladeMaxH]);

  useEffect(() => () => disposeGeometries([geos.pot, geos.blade]), [geos]);

  const blades = useMemo(
    () => [
      { angle: 0.0, r: 0.12, hScale: 0.98, lean: 0.05, shade: 0 },
      { angle: 0.65, r: 0.35, hScale: 0.84, lean: 0.11, shade: 1 },
      { angle: 1.25, r: 0.22, hScale: 0.92, lean: 0.07, shade: 2 },
      { angle: 1.9, r: 0.45, hScale: 0.72, lean: 0.15, shade: 0 },
      { angle: 2.55, r: 0.28, hScale: 0.88, lean: 0.09, shade: 1 },
      { angle: 3.15, r: 0.15, hScale: 0.95, lean: 0.06, shade: 2 },
      { angle: 3.8, r: 0.42, hScale: 0.76, lean: 0.14, shade: 1 },
      { angle: 4.45, r: 0.25, hScale: 0.90, lean: 0.08, shade: 0 },
      { angle: 5.1, r: 0.48, hScale: 0.68, lean: 0.17, shade: 2 },
      { angle: 5.75, r: 0.32, hScale: 0.82, lean: 0.12, shade: 1 },
      { angle: 0.35, r: 0.54, hScale: 0.58, lean: 0.19, shade: 0 },
      { angle: 3.45, r: 0.52, hScale: 0.62, lean: 0.18, shade: 2 },
    ],
    [],
  );

  return (
    <group>
      {/* Fluted ceramic planter pot */}
      <mesh geometry={geos.pot} material={mats.ceramic} castShadow receiveShadow />
      {/* Textured soil */}
      <mesh position={[0, potH * 0.92, 0]} material={mats.soil}>
        <cylinderGeometry args={[potR * 0.88, potR * 0.86, 0.02, 18]} />
      </mesh>
      {/* Upright sculpted Sansevieria sword cluster */}
      {blades.map((b, i) => (
        <group
          key={i}
          position={[Math.cos(b.angle) * potR * b.r, potH * 0.91, Math.sin(b.angle) * potR * b.r]}
          rotation={[0, b.angle + Math.PI * 0.5, 0]}
        >
          <mesh
            rotation={[b.lean, 0, 0]}
            scale={[1, b.hScale, 1]}
            geometry={geos.blade}
            material={mats.foliage[b.shade]}
            castShadow
            receiveShadow
          />
        </group>
      ))}
    </group>
  );
}

function MiniTablePlantMesh({ W, H, D, mats }: SubMeshProps) {
  const maxR = Math.min(W, D) * 0.5;
  const potH = H * 0.44;
  const potR = maxR * 0.66;
  const leafLen = Math.max(0.06, Math.min(maxR * 0.92, (H - potH) * 0.92));

  const geos = useMemo(() => {
    const pot = createCeramicVesselGeometry(potR * 0.8, potR * 1.04, potR * 0.94, potH, 22, true);
    const leaf = createBotanicalLeafGeometry(leafLen, leafLen * 0.58, 0.34, 0.012, false);
    return { pot, leaf };
  }, [potR, potH, leafLen]);

  useEffect(() => () => disposeGeometries([geos.pot, geos.leaf]), [geos]);

  const rosette = useMemo(
    () => [
      // Outer fanned leaves
      { angle: 0.0, pitch: -0.34, scale: 1.0, yOff: 0.0, shade: 0 },
      { angle: 1.05, pitch: -0.32, scale: 0.96, yOff: 0.0, shade: 2 },
      { angle: 2.1, pitch: -0.36, scale: 1.0, yOff: 0.0, shade: 1 },
      { angle: 3.15, pitch: -0.31, scale: 0.94, yOff: 0.0, shade: 0 },
      { angle: 4.2, pitch: -0.35, scale: 0.98, yOff: 0.0, shade: 2 },
      { angle: 5.25, pitch: -0.33, scale: 0.95, yOff: 0.0, shade: 1 },
      // Mid upright arched ring
      { angle: 0.52, pitch: -0.78, scale: 0.82, yOff: 0.012, shade: 1 },
      { angle: 1.78, pitch: -0.82, scale: 0.85, yOff: 0.012, shade: 0 },
      { angle: 3.04, pitch: -0.76, scale: 0.80, yOff: 0.012, shade: 2 },
      { angle: 4.3, pitch: -0.84, scale: 0.84, yOff: 0.012, shade: 1 },
      { angle: 5.56, pitch: -0.79, scale: 0.78, yOff: 0.012, shade: 0 },
      // Inner crown shoot
      { angle: 1.1, pitch: -1.16, scale: 0.62, yOff: 0.02, shade: 1 },
      { angle: 4.1, pitch: -1.12, scale: 0.58, yOff: 0.02, shade: 0 },
    ],
    [],
  );

  return (
    <group>
      {/* Fluted compact ceramic pot flush at Y = 0 */}
      <mesh geometry={geos.pot} material={mats.ceramic} castShadow receiveShadow />
      {/* Dark soil layer */}
      <mesh position={[0, potH * 0.91, 0]} material={mats.soil}>
        <cylinderGeometry args={[potR * 0.84, potR * 0.82, 0.015, 16]} />
      </mesh>
      {/* Fanned multi-layered leaf rosette */}
      {rosette.map((lf, i) => (
        <group key={i} position={[0, potH * 0.92 + lf.yOff, 0]} rotation={[0, lf.angle, 0]}>
          <mesh
            rotation={[lf.pitch, 0, 0]}
            scale={[lf.scale, lf.scale, lf.scale]}
            geometry={geos.leaf}
            material={mats.foliage[lf.shade]}
            castShadow
            receiveShadow
          />
        </group>
      ))}
    </group>
  );
}

function ArchedFloorMirrorMesh({ W, H, D, mats }: SubMeshProps) {
  const frameBorder = Math.min(0.022, W * 0.05);
  const frameDepth = Math.min(0.032, Math.max(0.018, D * 0.35));

  const geos = useMemo(() => {
    const hw = W * 0.5;
    const archR = hw;
    const straightH = Math.max(0.1, H - archR);

    const outer = new THREE.Shape();
    outer.moveTo(-hw, 0);
    outer.lineTo(hw, 0);
    outer.lineTo(hw, straightH);
    outer.absarc(0, straightH, archR, 0, Math.PI, false);
    outer.closePath();

    const frame = new THREE.ExtrudeGeometry(outer, {
      depth: frameDepth,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.002,
      bevelSegments: 2,
      curveSegments: 24,
    });
    frame.translate(0, 0, -frameDepth * 0.5);

    const ihw = Math.max(0.04, hw - frameBorder);
    const inner = new THREE.Shape();
    inner.moveTo(-ihw, frameBorder);
    inner.lineTo(ihw, frameBorder);
    inner.lineTo(ihw, straightH);
    inner.absarc(0, straightH, ihw, 0, Math.PI, false);
    inner.closePath();
    const glass = new THREE.ShapeGeometry(inner, 24);

    return { frame, glass };
  }, [W, H, frameDepth, frameBorder]);

  useEffect(() => () => disposeGeometries([geos.frame, geos.glass]), [geos]);

  return (
    <group>
      <group position={[0, 0, D * 0.16]} rotation={[-0.06, 0, 0]}>
        <mesh geometry={geos.frame} material={mats.isMetalPrimary ? mats.primary : mats.brass} castShadow receiveShadow />
        <mesh position={[0, 0, frameDepth * 0.5 + 0.003]} geometry={geos.glass} material={mats.mirrorGlass} />
      </group>
      {/* Rear folding support easel strut hinged strictly behind the mirror back */}
      <mesh position={[0, H * 0.325, -0.195]} rotation={[0.21, 0, 0]} material={mats.darkMetal} castShadow>
        <cylinderGeometry args={[0.009, 0.009, H * 0.66, 10]} />
      </mesh>
    </group>
  );
}

function AreaRugMesh({ W, H, D, mats }: SubMeshProps) {
  const rugH = Math.max(0.01, Math.min(0.02, H));
  const geos = useMemo(() => {
    const main = createBeveledBoxGeometry(W, rugH, D, 0.004, 0.015, 2, 0.65, false);
    const borderW = Math.min(0.11, Math.min(W, D) * 0.08);
    const inner = new THREE.PlaneGeometry(Math.max(0.1, W - borderW * 2), Math.max(0.1, D - borderW * 2));
    inner.rotateX(-Math.PI / 2);
    applyBoxUVs(inner, 0.55);
    return { main, inner };
  }, [W, rugH, D]);

  useEffect(() => () => disposeGeometries([geos.main, geos.inner]), [geos]);

  return (
    <group>
      {/* Woven wool rug body flush just above floor to prevent z-fighting */}
      <mesh position={[0, rugH * 0.5 + 0.002, 0]} geometry={geos.main} material={mats.rug} receiveShadow />
      {/* Subtle woven inset Scandinavian linear trim */}
      <mesh position={[0, rugH + 0.0028, 0]} geometry={geos.inner} material={mats.linen} receiveShadow />
      <mesh position={[0, rugH + 0.0034, 0]} scale={[0.96, 1, 0.96]} geometry={geos.inner} material={mats.rug} receiveShadow />
    </group>
  );
}

function PoufOttomanMesh({ W, H, D, mats }: SubMeshProps) {
  const r = Math.min(W, D) * 0.5;
  const plinthH = 0.028;

  const geos = useMemo(() => {
    const bodyH = Math.max(0.12, H - plinthH);
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(r * 0.88, 0),
      new THREE.Vector2(r * 0.98, bodyH * 0.12),
      new THREE.Vector2(r, bodyH * 0.45),
      new THREE.Vector2(r * 0.99, bodyH * 0.8),
      new THREE.Vector2(r * 0.93, bodyH * 0.94),
      new THREE.Vector2(r * 0.78, bodyH * 0.99),
      new THREE.Vector2(0.01, bodyH),
    ];
    const body = new THREE.LatheGeometry(pts, 28);
    applyBoxUVs(body, 0.42);
    const piping = new THREE.TorusGeometry(r * 0.94, 0.007, 8, 28);
    piping.rotateX(Math.PI / 2);
    return { body, piping };
  }, [r, H, plinthH]);

  useEffect(() => () => disposeGeometries([geos.body, geos.piping]), [geos]);

  return (
    <group>
      {/* Recessed low plinth foot */}
      <mesh position={[0, plinthH * 0.5, 0]} material={mats.woodAccent} receiveShadow>
        <cylinderGeometry args={[r * 0.84, r * 0.86, plinthH, 24]} />
      </mesh>
      {/* Soft rounded upholstered drum body */}
      <mesh position={[0, plinthH, 0]} geometry={geos.body} material={mats.primary} castShadow receiveShadow />
      {/* Piped seam welt detail */}
      <mesh position={[0, H - 0.03, 0]} geometry={geos.piping} material={mats.throwPillow} />
      {/* Subtle central tufted button */}
      <mesh position={[0, H - 0.004, 0]} material={mats.throwPillow}>
        <cylinderGeometry args={[0.022, 0.022, 0.01, 14]} />
      </mesh>
    </group>
  );
}

function CoatRackMesh({ W, H, D, mats }: SubMeshProps) {
  const baseR = Math.min(W, D) * 0.46;
  const baseH = 0.042;
  const pegs = useMemo(
    () => [
      { y: H * 0.66, angle: 0.0 },
      { y: H * 0.72, angle: (2 * Math.PI) / 3 },
      { y: H * 0.78, angle: (4 * Math.PI) / 3 },
      { y: H * 0.84, angle: Math.PI / 3 },
      { y: H * 0.90, angle: Math.PI },
      { y: H * 0.95, angle: (5 * Math.PI) / 3 },
    ],
    [H],
  );

  return (
    <group>
      <mesh position={[0, baseH * 0.5, 0]} material={mats.primary} castShadow receiveShadow>
        <cylinderGeometry args={[baseR * 0.92, baseR, baseH, 24]} />
      </mesh>
      <mesh position={[0, baseH + 0.01, 0]} material={mats.brass}>
        <cylinderGeometry args={[0.036, 0.042, 0.02, 16]} />
      </mesh>
      <mesh position={[0, H * 0.5, 0]} material={mats.primary} castShadow>
        <cylinderGeometry args={[0.02, 0.028, H - 0.02, 16]} />
      </mesh>
      {pegs.map((peg, i) => (
        <group key={i} position={[0, peg.y, 0]} rotation={[0, peg.angle, 0]}>
          <mesh position={[0.068, 0.036, 0]} rotation={[0, 0, -0.52]} material={mats.woodAccent} castShadow>
            <cylinderGeometry args={[0.009, 0.012, 0.145, 10]} />
          </mesh>
          <mesh position={[0.104, 0.098, 0]} material={mats.brass}>
            <sphereGeometry args={[0.012, 10, 10]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ─── 3. BED TEMPLATES ─────────────────────────────────────────────────────────

function BedMesh({ W, H, D, mats, templateKey }: SubMeshProps) {
  const isPlatform = templateKey.includes('platform') || templateKey.includes('minimalist');
  const isUpholstered = templateKey.includes('upholstered') || templateKey.includes('modern_double');

  const legH = isPlatform ? 0.09 : 0.16;
  const frameH = isPlatform ? 0.17 : 0.21;
  const mattressH = Math.min(0.24, H * 0.26);
  const headThick = isUpholstered ? 0.11 : 0.075;
  const headH = Math.max(0.32, H - legH);
  const mattressTopY = legH + frameH * 0.65 + mattressH;

  const matW = W * 0.93;
  const matD = Math.max(0.4, D - headThick - 0.06);
  const matCenterZ = headThick * 0.5 + 0.01;

  const duvetD = matD * 0.64;
  const duvetCenterZ = matCenterZ + (matD - duvetD) * 0.5 + 0.006;
  const cuffD = Math.min(0.24, matD * 0.16);

  const pillowW = Math.min(matW * 0.43, 0.72);
  const pillowH = 0.13;
  const pillowD = 0.40;

  const geos = useMemo(() => {
    const baseFrame = createBeveledBoxGeometry(W, frameH, D - 0.02, 0.012, 0.02, 2, 0.65, false);
    const mattress = createBeveledBoxGeometry(matW, mattressH, matD, 0.042, 0.06, 2, 0.5, false);
    const duvetTop = createBeveledBoxGeometry(matW + 0.03, 0.055, duvetD, 0.022, 0.04, 2, 0.48, false);
    const duvetSide = createBeveledBoxGeometry(0.032, mattressH * 0.72, duvetD - 0.03, 0.012, 0.018, 1, 0.48, false);
    const duvetFoot = createBeveledBoxGeometry(matW + 0.03, mattressH * 0.72, 0.032, 0.012, 0.018, 1, 0.48, false);
    const duvetCuff = createBeveledBoxGeometry(matW + 0.036, 0.042, cuffD, 0.016, 0.025, 2, 0.46, false);
    const pillow = createPlushPillowGeometry(pillowW, pillowH, pillowD);
    const lumbar = createPlushPillowGeometry(Math.min(0.54, matW * 0.34), 0.11, 0.24);
    const headboardOuter = createBeveledBoxGeometry(W, headH, headThick, 0.014, 0.024, 2, 0.6, false);
    const panelCount = 4;
    const panelGap = 0.012;
    const panelW = Math.max(0.08, (W - 0.12 - panelGap * (panelCount - 1)) / panelCount);
    const channelPanel = createBeveledBoxGeometry(panelW, headH * 0.64, 0.042, 0.016, 0.02, 2, 0.48, true);

    return {
      baseFrame,
      mattress,
      duvetTop,
      duvetSide,
      duvetFoot,
      duvetCuff,
      pillow,
      lumbar,
      headboardOuter,
      channelPanel,
      panelCount,
      panelW,
      panelGap,
    };
  }, [W, D, frameH, matW, mattressH, matD, duvetD, cuffD, pillowW, pillowH, pillowD, headH, headThick]);

  useEffect(
    () =>
      () =>
        disposeGeometries([
          geos.baseFrame,
          geos.mattress,
          geos.duvetTop,
          geos.duvetSide,
          geos.duvetFoot,
          geos.duvetCuff,
          geos.pillow,
          geos.lumbar,
          geos.headboardOuter,
          geos.channelPanel,
        ]),
    [geos],
  );

  const frameMat = mats.primary;
  const legMat = mats.isWoodPrimary ? mats.darkMetal : mats.woodAccent;
  const duvetMat = mats.isWoodPrimary ? mats.throwPillow : mats.primary;
  const legInsetX = W * 0.5 - 0.08;
  const legInsetZ = D * 0.5 - 0.09;

  return (
    <group>
      {/* 4 Tapered Raised Legs (fixed radius — never stretched on resize) */}
      {[
        [-legInsetX, legH * 0.5, -legInsetZ],
        [legInsetX, legH * 0.5, -legInsetZ],
        [-legInsetX, legH * 0.5, legInsetZ],
        [legInsetX, legH * 0.5, legInsetZ],
      ].map((pos, i) => (
        <mesh key={i} position={pos as [number, number, number]} material={legMat} castShadow>
          <cylinderGeometry args={[0.028, 0.019, legH, 12]} />
        </mesh>
      ))}

      {/* Beveled Bed Frame / Platform */}
      <mesh position={[0, legH + frameH * 0.5, 0]} geometry={geos.baseFrame} material={frameMat} castShadow receiveShadow />

      {/* Headboard with Paneled / Tufted Channeled Detail */}
      <mesh
        position={[0, legH + headH * 0.5, -D * 0.5 + headThick * 0.5]}
        geometry={geos.headboardOuter}
        material={frameMat}
        castShadow
        receiveShadow
      />
      {isUpholstered ? (
        // 4 vertical channeled upholstered headboard panels with shadow gaps
        Array.from({ length: geos.panelCount }).map((_, idx) => {
          const totalW = geos.panelCount * geos.panelW + (geos.panelCount - 1) * geos.panelGap;
          const x = -totalW * 0.5 + geos.panelW * 0.5 + idx * (geos.panelW + geos.panelGap);
          return (
            <mesh
              key={idx}
              position={[x, legH + headH * 0.62, -D * 0.5 + headThick + 0.012]}
              geometry={geos.channelPanel}
              material={frameMat}
              castShadow
              receiveShadow
            />
          );
        })
      ) : (
        // Horizontal architectural slatted wood reveal lines on platform headboards
        [0.58, 0.72, 0.86].map((frac, idx) => (
          <mesh
            key={idx}
            position={[0, legH + headH * frac, -D * 0.5 + headThick + 0.002]}
            material={mats.shadowGap}
          >
            <boxGeometry args={[W * 0.94, 0.007, 0.004]} />
          </mesh>
        ))
      )}

      {/* Softly Rounded Mattress */}
      <mesh
        position={[0, legH + frameH * 0.65 + mattressH * 0.5, matCenterZ]}
        geometry={geos.mattress}
        material={mats.linen}
        castShadow
        receiveShadow
      />

      {/* Draped Duvet Blanket Layer + Side & Foot Overhangs */}
      <mesh
        position={[0, mattressTopY + 0.018, duvetCenterZ]}
        geometry={geos.duvetTop}
        material={duvetMat}
        castShadow
        receiveShadow
      />
      <mesh
        position={[-matW * 0.5 - 0.004, mattressTopY - mattressH * 0.34, duvetCenterZ]}
        geometry={geos.duvetSide}
        material={duvetMat}
        castShadow
      />
      <mesh
        position={[matW * 0.5 + 0.004, mattressTopY - mattressH * 0.34, duvetCenterZ]}
        geometry={geos.duvetSide}
        material={duvetMat}
        castShadow
      />
      <mesh
        position={[0, mattressTopY - mattressH * 0.34, duvetCenterZ + duvetD * 0.5 - 0.004]}
        geometry={geos.duvetFoot}
        material={duvetMat}
        castShadow
      />
      {/* Folded-back contrast duvet turn-down cuff */}
      <mesh
        position={[0, mattressTopY + 0.038, duvetCenterZ - duvetD * 0.5 + cuffD * 0.45]}
        geometry={geos.duvetCuff}
        material={mats.linen}
        castShadow
        receiveShadow
      />

      {/* Two Angled Plush Sleeping Pillows */}
      <mesh
        position={[-matW * 0.24, mattressTopY + pillowH * 0.65, -D * 0.5 + headThick + 0.24]}
        rotation={[0.36, 0.05, 0]}
        geometry={geos.pillow}
        material={mats.linen}
        castShadow
        receiveShadow
      />
      <mesh
        position={[matW * 0.24, mattressTopY + pillowH * 0.65, -D * 0.5 + headThick + 0.24]}
        rotation={[0.36, -0.05, 0]}
        geometry={geos.pillow}
        material={mats.linen}
        castShadow
        receiveShadow
      />

      {/* Center Accent Lumbar Throw Pillow */}
      <mesh
        position={[0, mattressTopY + 0.11, -D * 0.5 + headThick + 0.44]}
        rotation={[0.42, 0, 0]}
        geometry={geos.lumbar}
        material={mats.throwPillow}
        castShadow
      />
    </group>
  );
}

// ─── 4. SEATING: SOFAS, ARMCHAIRS, CHAIRS ─────────────────────────────────────

function SofaMesh({ W, H, D, mats, templateKey }: SubMeshProps) {
  const isSectional = templateKey.includes('sectional');
  const legH = 0.13;
  const plinthH = 0.14;
  const seatCushionH = 0.14;
  const seatTopY = legH + plinthH + seatCushionH;

  const armW = Math.min(0.155, W * 0.11);
  const armH = Math.min(0.32, H - legH - plinthH + 0.04);
  const backFrameD = Math.min(0.14, D * 0.18);
  const mainDepth = isSectional ? D * 0.58 : D;
  const mainBackZ = -D * 0.5;
  const innerW = Math.max(0.3, W - armW * 2);

  const gap = 0.014;
  const backCushionH = Math.max(0.24, H - seatTopY + 0.03);
  const backCushionD = 0.16;

  const geos = useMemo(() => {
    const legMatDepth = mainDepth;
    const plinth = createBeveledBoxGeometry(W - 0.02, plinthH, legMatDepth - 0.02, 0.014, 0.025, 2, 0.48, false);
    const backFrame = createBeveledBoxGeometry(W, H - legH - plinthH * 0.4, backFrameD, 0.016, 0.025, 2, 0.5, false);
    const arm = createBeveledBoxGeometry(armW, armH, legMatDepth, 0.022, 0.036, 2, 0.48, false);

    if (!isSectional) {
      const seatCount = W > 1.55 ? 3 : 2;
      const cW = Math.max(0.2, (innerW - gap * (seatCount + 1)) / seatCount);
      const cD = Math.max(0.3, mainDepth - backFrameD - 0.02);
      const seatCushion = createBeveledBoxGeometry(cW, seatCushionH, cD, 0.032, 0.055, 2, 0.44, false);
      const backCushion = createBeveledBoxGeometry(cW, backCushionH, backCushionD, 0.034, 0.06, 2, 0.44, false);
      const throwP = createPlushPillowGeometry(0.36, 0.11, 0.34);
      return {
        plinth,
        backFrame,
        arm,
        seatCushion,
        backCushion,
        throwP,
        seatCount,
        cW,
        cD,
        chaisePlinth: null as THREE.BufferGeometry | null,
        chaiseCushion: null as THREE.BufferGeometry | null,
        chaiseArm: null as THREE.BufferGeometry | null,
      };
    }

    // Sectional L-shape kept strictly flush inside [-W/2, W/2] x [-D/2, D/2]
    const chaiseW = Math.min(W * 0.36, innerW * 0.42);
    const stdAreaW = Math.max(0.4, innerW - chaiseW - gap);
    const stdSeatW = Math.max(0.2, (stdAreaW - gap * 2) / 2);
    const cD = Math.max(0.3, mainDepth - backFrameD - 0.02);
    const chaiseDepth = D;

    const seatCushion = createBeveledBoxGeometry(stdSeatW, seatCushionH, cD, 0.032, 0.055, 2, 0.44, false);
    const backCushion = createBeveledBoxGeometry(stdSeatW, backCushionH, backCushionD, 0.034, 0.06, 2, 0.44, false);
    const chaisePlinth = createBeveledBoxGeometry(chaiseW + armW * 0.9, plinthH, chaiseDepth - 0.02, 0.014, 0.025, 2, 0.48, false);
    const chaiseCushion = createBeveledBoxGeometry(chaiseW, seatCushionH, chaiseDepth - backFrameD - 0.02, 0.032, 0.055, 2, 0.44, false);
    const chaiseArm = createBeveledBoxGeometry(armW, armH, chaiseDepth * 0.72, 0.022, 0.036, 2, 0.48, false);
    const throwP = createPlushPillowGeometry(0.36, 0.11, 0.34);

    return {
      plinth,
      backFrame,
      arm,
      seatCushion,
      backCushion,
      throwP,
      seatCount: 2,
      cW: stdSeatW,
      cD,
      chaisePlinth,
      chaiseCushion,
      chaiseArm,
      chaiseW,
    };
  }, [W, H, D, isSectional, mainDepth, plinthH, backFrameD, armW, armH, innerW, seatCushionH, backCushionH, backCushionD]);

  useEffect(
    () =>
      () =>
        disposeGeometries([
          geos.plinth,
          geos.backFrame,
          geos.arm,
          geos.seatCushion,
          geos.backCushion,
          geos.throwP,
          geos.chaisePlinth,
          geos.chaiseCushion,
          geos.chaiseArm,
        ]),
    [geos],
  );

  const legMat = mats.isWoodPrimary ? mats.darkMetal : mats.woodAccent;
  const mainCenterZ = mainBackZ + mainDepth * 0.5;
  const legPositions: [number, number, number][] = isSectional
    ? [
        [-W * 0.5 + 0.08, legH * 0.5, mainBackZ + 0.08],
        [W * 0.5 - 0.08, legH * 0.5, mainBackZ + 0.08],
        [-W * 0.5 + 0.08, legH * 0.5, mainBackZ + mainDepth - 0.08],
        [W * 0.5 - (geos.chaiseW ?? 0.7) - armW, legH * 0.5, D * 0.5 - 0.09],
        [W * 0.5 - 0.08, legH * 0.5, D * 0.5 - 0.09],
      ]
    : [
        [-W * 0.5 + 0.09, legH * 0.5, -D * 0.5 + 0.09],
        [W * 0.5 - 0.09, legH * 0.5, -D * 0.5 + 0.09],
        [-W * 0.5 + 0.09, legH * 0.5, D * 0.5 - 0.09],
        [W * 0.5 - 0.09, legH * 0.5, D * 0.5 - 0.09],
      ];

  return (
    <group>
      {/* Tapered Wood / Slim Metal Legs */}
      {legPositions.map((pos, i) => (
        <mesh key={i} position={pos} material={legMat} castShadow>
          <cylinderGeometry args={[0.022, 0.014, legH, 12]} />
        </mesh>
      ))}

      {/* Base Plinth */}
      <mesh position={[0, legH + plinthH * 0.5, mainCenterZ]} geometry={geos.plinth} material={mats.primary} castShadow receiveShadow />

      {/* Structured Outer Back Frame */}
      <mesh
        position={[0, legH + plinthH * 0.4 + (H - legH - plinthH * 0.4) * 0.5, mainBackZ + backFrameD * 0.5]}
        geometry={geos.backFrame}
        material={mats.primary}
        castShadow
        receiveShadow
      />

      {/* Structured Armrests */}
      <mesh position={[-W * 0.5 + armW * 0.5, legH + plinthH + armH * 0.5 - 0.02, mainCenterZ]} geometry={geos.arm} material={mats.primary} castShadow receiveShadow />
      {isSectional && geos.chaiseArm && geos.chaisePlinth && geos.chaiseCushion && geos.chaiseW ? (
        <>
          <mesh
            position={[W * 0.5 - armW * 0.5, legH + plinthH + armH * 0.5 - 0.02, mainBackZ + D * 0.36]}
            geometry={geos.chaiseArm}
            material={mats.primary}
            castShadow
            receiveShadow
          />
          <mesh
            position={[W * 0.5 - (geos.chaiseW + armW * 0.9) * 0.5 - 0.01, legH + plinthH * 0.5, 0]}
            geometry={geos.chaisePlinth}
            material={mats.primary}
            castShadow
            receiveShadow
          />
          {/* Chaise Lounge Cushion */}
          <mesh
            position={[W * 0.5 - armW - geos.chaiseW * 0.5 - gap * 0.5, legH + plinthH + seatCushionH * 0.5, backFrameD * 0.5]}
            geometry={geos.chaiseCushion}
            material={mats.primary}
            castShadow
            receiveShadow
          />
          {/* Main 2 Seat Cushions & Angled Back Cushions */}
          {[0, 1].map((idx) => {
            const x = -W * 0.5 + armW + gap + geos.cW * 0.5 + idx * (geos.cW + gap);
            return (
              <group key={idx}>
                <mesh
                  position={[x, legH + plinthH + seatCushionH * 0.5, mainBackZ + backFrameD + geos.cD * 0.5 + 0.01]}
                  geometry={geos.seatCushion}
                  material={mats.primary}
                  castShadow
                  receiveShadow
                />
                <mesh
                  position={[x, seatTopY + backCushionH * 0.44, mainBackZ + backFrameD + backCushionD * 0.5 + 0.02]}
                  rotation={[-0.17, 0, 0]}
                  geometry={geos.backCushion}
                  material={mats.primary}
                  castShadow
                  receiveShadow
                />
              </group>
            );
          })}
          {/* Chaise Back Cushion */}
          <mesh
            position={[W * 0.5 - armW - geos.chaiseW * 0.5 - gap * 0.5, seatTopY + backCushionH * 0.44, mainBackZ + backFrameD + backCushionD * 0.5 + 0.02]}
            rotation={[-0.17, 0, 0]}
            scale={[geos.chaiseW / Math.max(0.1, geos.cW), 1, 1]}
            geometry={geos.backCushion}
            material={mats.primary}
            castShadow
            receiveShadow
          />
        </>
      ) : (
        <>
          <mesh position={[W * 0.5 - armW * 0.5, legH + plinthH + armH * 0.5 - 0.02, mainCenterZ]} geometry={geos.arm} material={mats.primary} castShadow receiveShadow />
          {/* Individual Beveled Seat & Angled Back Cushions with Subtle Shadow Gaps */}
          {Array.from({ length: geos.seatCount }).map((_, idx) => {
            const totalW = geos.seatCount * geos.cW + (geos.seatCount - 1) * gap;
            const x = -totalW * 0.5 + geos.cW * 0.5 + idx * (geos.cW + gap);
            return (
              <group key={idx}>
                <mesh
                  position={[x, legH + plinthH + seatCushionH * 0.5, mainBackZ + backFrameD + geos.cD * 0.5 + 0.01]}
                  geometry={geos.seatCushion}
                  material={mats.primary}
                  castShadow
                  receiveShadow
                />
                <mesh
                  position={[x, seatTopY + backCushionH * 0.44, mainBackZ + backFrameD + backCushionD * 0.5 + 0.02]}
                  rotation={[-0.17, 0, 0]}
                  geometry={geos.backCushion}
                  material={mats.primary}
                  castShadow
                  receiveShadow
                />
              </group>
            );
          })}
        </>
      )}

      {/* 2 Angled Accent Throw Pillows tucked neatly at corners */}
      <mesh
        position={[-W * 0.5 + armW + 0.16, seatTopY + 0.16, mainBackZ + backFrameD + 0.22]}
        rotation={[1.22, 0.36, -0.18]}
        geometry={geos.throwP}
        material={mats.throwPillow}
        castShadow
      />
      <mesh
        position={[W * 0.5 - armW - 0.16, seatTopY + 0.16, mainBackZ + backFrameD + 0.22]}
        rotation={[1.22, -0.36, 0.18]}
        geometry={geos.throwP}
        material={mats.throwPillow}
        castShadow
      />
    </group>
  );
}

function ArmchairMesh({ W, H, D, mats }: SubMeshProps) {
  const legH = 0.19;
  const plinthH = 0.11;
  const seatH = 0.13;
  const seatTopY = legH + plinthH + seatH;
  const armW = Math.min(0.11, W * 0.15);
  const backThick = 0.13;
  const innerW = Math.max(0.24, W - armW * 2);
  const backH = Math.max(0.26, H - seatTopY + 0.05);

  const geos = useMemo(() => {
    const plinth = createBeveledBoxGeometry(W - 0.04, plinthH, D - 0.04, 0.014, 0.024, 2, 0.45, false);
    const seat = createBeveledBoxGeometry(innerW - 0.015, seatH, D - backThick - 0.03, 0.03, 0.05, 2, 0.42, false);
    const back = createBeveledBoxGeometry(W - 0.04, H - legH - plinthH * 0.5, backThick, 0.025, 0.045, 2, 0.45, false);
    const backCush = createBeveledBoxGeometry(innerW - 0.02, backH, 0.13, 0.032, 0.055, 2, 0.42, false);
    const arm = createBeveledBoxGeometry(armW, 0.27, D - 0.04, 0.022, 0.036, 2, 0.45, false);
    const pillow = createPlushPillowGeometry(Math.min(0.36, innerW * 0.64), 0.095, 0.24);
    return { plinth, seat, back, backCush, arm, pillow };
  }, [W, H, D, plinthH, innerW, seatH, backThick, backH, armW]);

  useEffect(
    () => () => disposeGeometries([geos.plinth, geos.seat, geos.back, geos.backCush, geos.arm, geos.pillow]),
    [geos],
  );

  const legMat = mats.isWoodPrimary ? mats.darkMetal : mats.woodAccent;
  const lx = W * 0.5 - 0.1;
  const lz = D * 0.5 - 0.1;

  return (
    <group>
      {/* 4 Tapered Splayed Legs */}
      {[
        { pos: [-lx, legH * 0.5, -lz], rot: [-0.08, 0, 0.08] },
        { pos: [lx, legH * 0.5, -lz], rot: [-0.08, 0, -0.08] },
        { pos: [-lx, legH * 0.5, lz], rot: [0.08, 0, 0.08] },
        { pos: [lx, legH * 0.5, lz], rot: [0.08, 0, -0.08] },
      ].map((leg, i) => (
        <mesh
          key={i}
          position={leg.pos as [number, number, number]}
          rotation={leg.rot as [number, number, number]}
          material={legMat}
          castShadow
        >
          <cylinderGeometry args={[0.022, 0.014, legH + 0.01, 12]} />
        </mesh>
      ))}
      <mesh position={[0, legH + plinthH * 0.5, 0]} geometry={geos.plinth} material={mats.primary} castShadow receiveShadow />
      <mesh position={[0, legH + plinthH + seatH * 0.5, backThick * 0.45]} geometry={geos.seat} material={mats.primary} castShadow receiveShadow />
      <mesh position={[0, legH + plinthH * 0.5 + (H - legH - plinthH * 0.5) * 0.5, -D * 0.5 + backThick * 0.5]} geometry={geos.back} material={mats.primary} castShadow receiveShadow />
      <mesh
        position={[0, seatTopY + backH * 0.44, -D * 0.5 + backThick + 0.075]}
        rotation={[-0.18, 0, 0]}
        geometry={geos.backCush}
        material={mats.primary}
        castShadow
      />
      <mesh position={[-W * 0.5 + armW * 0.5, legH + plinthH + 0.125, 0]} geometry={geos.arm} material={mats.primary} castShadow receiveShadow />
      <mesh position={[W * 0.5 - armW * 0.5, legH + plinthH + 0.125, 0]} geometry={geos.arm} material={mats.primary} castShadow receiveShadow />
      <mesh position={[0, seatTopY + 0.11, -D * 0.5 + backThick + 0.19]} rotation={[1.28, 0.08, 0]} geometry={geos.pillow} material={mats.throwPillow} castShadow />
    </group>
  );
}

function OfficeChairMesh({ W, H, D, mats, templateKey }: SubMeshProps) {
  const isHighBack = templateKey.includes('mesh');
  const seatY = 0.45;
  const spokeR = Math.min(W, D) * 0.44;
  const backH = Math.max(0.32, H - seatY - (isHighBack ? 0.14 : 0.04));

  const geos = useMemo(() => {
    const seat = createBeveledBoxGeometry(W * 0.76, 0.07, D * 0.74, 0.02, 0.05, 2, 0.4, false);
    const back = createBeveledBoxGeometry(W * 0.68, backH, 0.045, 0.014, 0.045, 2, 0.35, false);
    const headrest = isHighBack ? createBeveledBoxGeometry(W * 0.42, 0.11, 0.055, 0.018, 0.035, 2, 0.35, false) : null;
    const armPad = createBeveledBoxGeometry(0.065, 0.025, D * 0.42, 0.008, 0.015, 1, 0.35, false);
    return { seat, back, headrest, armPad };
  }, [W, D, backH, isHighBack]);

  useEffect(() => () => disposeGeometries([geos.seat, geos.back, geos.headrest, geos.armPad]), [geos]);

  const baseMat = mats.isMetalPrimary ? mats.primary : mats.darkMetal;

  return (
    <group>
      {/* 5-Star Swivel Base with Caster Wheels resting at Y = 0 */}
      {[0, 1, 2, 3, 4].map((i) => {
        const angle = (i * Math.PI * 2) / 5;
        return (
          <group key={i} rotation={[0, angle, 0]}>
            <mesh position={[spokeR * 0.5, 0.075, 0]} rotation={[0, 0, -0.14]} material={baseMat} castShadow>
              <boxGeometry args={[spokeR, 0.024, 0.028]} />
            </mesh>
            <mesh position={[spokeR * 0.94, 0.025, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.shadowGap} castShadow>
              <cylinderGeometry args={[0.024, 0.024, 0.022, 12]} />
            </mesh>
          </group>
        );
      })}
      {/* Pneumatic Center Column & Under-Seat Mechanism */}
      <mesh position={[0, 0.24, 0]} material={mats.darkMetal} castShadow>
        <cylinderGeometry args={[0.026, 0.032, 0.34, 16]} />
      </mesh>
      <mesh position={[0, seatY - 0.055, -0.02]} material={mats.darkMetal}>
        <boxGeometry args={[0.16, 0.05, 0.18]} />
      </mesh>
      {/* Sculpted Seat Cushion */}
      <mesh position={[0, seatY, 0.02]} geometry={geos.seat} material={mats.primary} castShadow receiveShadow />
      {/* Spine Bracket & Ergonomic Backrest */}
      <mesh position={[0, seatY + 0.08, -D * 0.34]} rotation={[-0.22, 0, 0]} material={baseMat} castShadow>
        <boxGeometry args={[0.06, 0.26, 0.028]} />
      </mesh>
      <mesh
        position={[0, seatY + backH * 0.5 + 0.05, -D * 0.35]}
        rotation={[-0.12, 0, 0]}
        geometry={geos.back}
        material={mats.primary}
        castShadow
        receiveShadow
      />
      {isHighBack && geos.headrest && (
        <mesh
          position={[0, H - 0.065, -D * 0.39]}
          rotation={[0.08, 0, 0]}
          geometry={geos.headrest}
          material={mats.primary}
          castShadow
        />
      )}
      {/* T-Armrests */}
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * (W * 0.42), seatY + 0.10, 0.02]} material={baseMat} castShadow>
            <boxGeometry args={[0.026, 0.20, 0.032]} />
          </mesh>
          <mesh position={[side * (W * 0.42), seatY + 0.205, 0.03]} geometry={geos.armPad} material={mats.darkMetal} castShadow />
        </group>
      ))}
    </group>
  );
}

function DiningChairMesh({ W, H, D, mats }: SubMeshProps) {
  const seatY = 0.45;
  const lx = W * 0.38;
  const lz = D * 0.38;

  const geos = useMemo(() => {
    const seat = createBeveledBoxGeometry(W * 0.88, 0.048, D * 0.86, 0.016, 0.04, 2, 0.45, false);
    const backRail = createBeveledBoxGeometry(W * 0.86, Math.max(0.14, (H - seatY) * 0.48), 0.032, 0.01, 0.025, 2, 0.45, false);
    return { seat, backRail };
  }, [W, H, D]);

  useEffect(() => () => disposeGeometries([geos.seat, geos.backRail]), [geos]);

  const legMat = mats.isWoodPrimary ? mats.primary : mats.woodAccent;

  return (
    <group>
      {/* 4 Slim Tapered Splayed Legs */}
      {[
        { pos: [-lx, seatY * 0.5, lz], rot: [0.06, 0, 0.06] },
        { pos: [lx, seatY * 0.5, lz], rot: [0.06, 0, -0.06] },
        { pos: [-lx, seatY * 0.5, -lz], rot: [-0.06, 0, 0.06] },
        { pos: [lx, seatY * 0.5, -lz], rot: [-0.06, 0, -0.06] },
      ].map((leg, i) => (
        <mesh key={i} position={leg.pos as [number, number, number]} rotation={leg.rot as [number, number, number]} material={legMat} castShadow>
          <cylinderGeometry args={[0.017, 0.012, seatY, 12]} />
        </mesh>
      ))}
      {/* Under-seat H-stretcher frame */}
      <mesh position={[0, seatY - 0.04, 0]} material={legMat}>
        <boxGeometry args={[lx * 1.9, 0.022, 0.024]} />
      </mesh>
      {/* Contoured Beveled Seat Pad */}
      <mesh position={[0, seatY + 0.02, 0.01]} geometry={geos.seat} material={mats.primary} castShadow receiveShadow />
      {/* Rear Angled Stiles rising to Backrest */}
      {[-lx * 0.92, lx * 0.92].map((sx, i) => (
        <mesh
          key={i}
          position={[sx, seatY + (H - seatY) * 0.48, -lz - 0.02]}
          rotation={[-0.1, 0, 0]}
          material={legMat}
          castShadow
        >
          <cylinderGeometry args={[0.015, 0.017, H - seatY, 12]} />
        </mesh>
      ))}
      {/* Sculpted Curved-Feel Backrest */}
      <mesh
        position={[0, H - Math.max(0.14, (H - seatY) * 0.48) * 0.52, -lz - 0.032]}
        rotation={[-0.12, 0, 0]}
        geometry={geos.backRail}
        material={mats.primary}
        castShadow
        receiveShadow
      />
    </group>
  );
}

// ─── 5. TABLES & DESKS (TOP SURFACE STRICTLY FLUSH AT Y = H) ──────────────────

function DeskMesh({ W, H, D, mats, templateKey }: SubMeshProps) {
  const isMinimalWhite = templateKey.includes('minimal_white');
  const topThick = isMinimalWhite ? 0.03 : 0.036;
  const underTopY = H - topThick;

  const geos = useMemo(() => {
    const top = createBeveledBoxGeometry(W, topThick, D, 0.005, 0.012, 2, 0.6, false);
    const apron = createBeveledBoxGeometry(W - 0.1, 0.048, D - 0.1, 0.003, 0.005, 1, 0.55, false);

    if (isMinimalWhite) {
      return {
        top,
        apron,
        pedestal: null as THREE.BufferGeometry | null,
        drawerFront: null as THREE.BufferGeometry | null,
        pedW: 0,
        pedH: 0,
        drawerH: 0,
      };
    }

    const pedW = Math.min(0.38, W * 0.30);
    const pedH = Math.max(0.22, underTopY - 0.09);
    const pedD = D - 0.06;
    const pedestal = createBeveledBoxGeometry(pedW, pedH, pedD, 0.005, 0.006, 1, 0.55, false);
    const drawerH = (pedH - 0.05) * 0.5;
    const drawerFront = createBeveledBoxGeometry(pedW - 0.024, drawerH - 0.01, 0.018, 0.003, 0.004, 1, 0.5, false);
    return { top, apron, pedestal, drawerFront, pedW, pedH, drawerH };
  }, [W, D, topThick, underTopY, isMinimalWhite]);

  useEffect(
    () => () => disposeGeometries([geos.top, geos.apron, geos.pedestal, geos.drawerFront]),
    [geos],
  );

  if (isMinimalWhite) {
    const frameMat = mats.isMetalPrimary ? mats.primary : mats.darkMetal;
    const topMat = mats.isWoodPrimary ? mats.primary : mats.whiteLacquer;
    const legX = W * 0.5 - 0.045;
    const legDepth = D * 0.86;
    const tube = 0.026;

    return (
      <group>
        {/* Crisp white beveled lacquer (or wood preset) desktop strictly flush at Y = H */}
        <mesh position={[0, H - topThick * 0.5, 0]} geometry={geos.top} material={topMat} castShadow receiveShadow />
        {/* Recessed steel under-apron tray */}
        <mesh position={[0, underTopY - 0.024, 0]} geometry={geos.apron} material={frameMat} />
        {/* Left & Right Architectural Sled Loop Frames (fixed steel tube profile) */}
        {[-legX, legX].map((sx, idx) => (
          <group key={idx} position={[sx, 0, 0]}>
            {/* Front & rear vertical steel legs */}
            <mesh position={[0, underTopY * 0.5, legDepth * 0.5 - tube * 0.5]} material={frameMat} castShadow>
              <boxGeometry args={[tube, underTopY, tube]} />
            </mesh>
            <mesh position={[0, underTopY * 0.5, -legDepth * 0.5 + tube * 0.5]} material={frameMat} castShadow>
              <boxGeometry args={[tube, underTopY, tube]} />
            </mesh>
            {/* Bottom floor runner sled */}
            <mesh position={[0, tube * 0.5, 0]} material={frameMat} castShadow receiveShadow>
              <boxGeometry args={[tube, tube, legDepth]} />
            </mesh>
            {/* Top stretcher rail */}
            <mesh position={[0, underTopY - tube * 0.5, 0]} material={frameMat}>
              <boxGeometry args={[tube, tube, legDepth]} />
            </mesh>
          </group>
        ))}
        {/* Rear structural cross bar */}
        <mesh position={[0, underTopY * 0.42, -legDepth * 0.5 + tube * 0.5]} material={frameMat} castShadow>
          <boxGeometry args={[W - 0.09, 0.022, 0.022]} />
        </mesh>
      </group>
    );
  }

  // Modern Wooden Study Desk with Tapered Left Legs + Right 2-Drawer Pedestal
  const legMat = mats.isWoodPrimary ? mats.darkMetal : mats.woodAccent;
  const leftLegX = -W * 0.5 + 0.065;
  const legZ = D * 0.5 - 0.075;
  const pedX = W * 0.5 - geos.pedW * 0.5 - 0.04;
  const pedBottomY = 0.09;
  const pedCenterY = pedBottomY + geos.pedH * 0.5;
  const frontZ = (D - 0.06) * 0.5 + 0.008;

  return (
    <group>
      {/* Beveled wooden desktop strictly flush at Y = H */}
      <mesh position={[0, H - topThick * 0.5, 0]} geometry={geos.top} material={mats.primary} castShadow receiveShadow />
      {/* Recessed under-apron */}
      <mesh position={[0, underTopY - 0.024, 0]} geometry={geos.apron} material={mats.shadowGap} />
      {/* Left tapered splayed legs + side rail */}
      {[
        [leftLegX, underTopY * 0.5, -legZ],
        [leftLegX, underTopY * 0.5, legZ],
      ].map((pos, i) => (
        <mesh key={i} position={pos as [number, number, number]} material={legMat} castShadow>
          <cylinderGeometry args={[0.023, 0.016, underTopY, 12]} />
        </mesh>
      ))}
      <mesh position={[leftLegX, underTopY * 0.24, 0]} material={legMat} castShadow>
        <boxGeometry args={[0.024, 0.026, legZ * 2]} />
      </mesh>
      {/* Right Pedestal Drawer Carcass on slim feet */}
      {[
        [pedX - geos.pedW * 0.36, pedBottomY * 0.5, -legZ + 0.03],
        [pedX + geos.pedW * 0.36, pedBottomY * 0.5, -legZ + 0.03],
        [pedX - geos.pedW * 0.36, pedBottomY * 0.5, legZ - 0.03],
        [pedX + geos.pedW * 0.36, pedBottomY * 0.5, legZ - 0.03],
      ].map((pos, i) => (
        <mesh key={i} position={pos as [number, number, number]} material={legMat} castShadow>
          <cylinderGeometry args={[0.018, 0.013, pedBottomY, 10]} />
        </mesh>
      ))}
      {geos.pedestal && (
        <mesh position={[pedX, pedCenterY, 0]} geometry={geos.pedestal} material={mats.primary} castShadow receiveShadow />
      )}
      {/* 2 Distinct Beveled Drawer Fronts with Shadow Reveals & Slim Recessed Handles */}
      {(() => {
        const drawerFrontGeom = geos.drawerFront;
        if (!drawerFrontGeom) return null;
        return [0, 1].map((idx) => {
          const dy = pedCenterY + (idx === 0 ? geos.drawerH * 0.52 : -geos.drawerH * 0.52);
          return (
            <group key={idx}>
              <mesh position={[pedX, dy, frontZ]} geometry={drawerFrontGeom} material={mats.primary} castShadow receiveShadow />
              {/* Recessed slim brushed metal pull bar */}
              <mesh position={[pedX, dy + geos.drawerH * 0.22, frontZ + 0.014]} material={mats.brass} castShadow>
                <boxGeometry args={[Math.min(0.11, geos.pedW * 0.36), 0.011, 0.014]} />
              </mesh>
            </group>
          );
        });
      })()}
    </group>
  );
}

function RoundDiningTableMesh({ W, H, D, mats }: SubMeshProps) {
  const radius = Math.min(W, D) * 0.5;
  const topThick = 0.038;
  const baseH = 0.042;
  const stemH = Math.max(0.1, H - topThick - baseH);

  const geos = useMemo(() => {
    // Beveled circular tabletop with crisp flat top strictly at Y = H
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, H - topThick),
      new THREE.Vector2(radius * 0.94, H - topThick),
      new THREE.Vector2(radius, H - topThick * 0.32),
      new THREE.Vector2(radius * 0.992, H),
      new THREE.Vector2(0.001, H),
    ];
    const top = new THREE.LatheGeometry(pts, 36);
    applyBoxUVs(top, 0.65);

    const basePts: THREE.Vector2[] = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(radius * 0.52, 0),
      new THREE.Vector2(radius * 0.50, baseH * 0.45),
      new THREE.Vector2(radius * 0.34, baseH),
      new THREE.Vector2(0.001, baseH),
    ];
    const base = new THREE.LatheGeometry(basePts, 32);
    applyBoxUVs(base, 0.55);
    return { top, base };
  }, [radius, H, topThick, baseH]);

  useEffect(() => () => disposeGeometries([geos.top, geos.base]), [geos]);

  const stemMat = mats.isWoodPrimary ? mats.primary : mats.woodAccent;

  return (
    <group>
      {/* Chamfered round tabletop strictly flush at Y = H */}
      <mesh geometry={geos.top} material={mats.primary} castShadow receiveShadow />
      {/* Subtle recessed under-table mounting apron ring */}
      <mesh position={[0, H - topThick - 0.012, 0]} material={mats.shadowGap}>
        <cylinderGeometry args={[radius * 0.36, radius * 0.34, 0.024, 24]} />
      </mesh>
      {/* Tapered architectural pedestal column */}
      <mesh position={[0, baseH + stemH * 0.5, 0]} material={stemMat} castShadow receiveShadow>
        <cylinderGeometry args={[Math.min(0.085, radius * 0.16), Math.min(0.13, radius * 0.24), stemH, 24]} />
      </mesh>
      {/* Weighted beveled circular base resting at Y = 0 */}
      <mesh geometry={geos.base} material={stemMat} castShadow receiveShadow />
    </group>
  );
}

function CoffeeTableMesh({ W, H, D, mats, templateKey }: SubMeshProps) {
  const isGlass = templateKey.includes('glass');
  const topThick = isGlass ? 0.014 : 0.032;
  const underTopY = H - topThick;
  const shelfY = Math.max(0.11, H * 0.32);

  const geos = useMemo(() => {
    const top = createBeveledBoxGeometry(W, topThick, D, isGlass ? 0.003 : 0.006, 0.018, 2, 0.6, false);
    const apron = createBeveledBoxGeometry(W - 0.09, 0.032, D - 0.09, 0.003, 0.006, 1, 0.55, false);
    const shelf = !isGlass ? createBeveledBoxGeometry(W - 0.12, 0.022, D - 0.12, 0.004, 0.008, 1, 0.55, false) : null;
    return { top, apron, shelf };
  }, [W, D, topThick, isGlass]);

  useEffect(() => () => disposeGeometries([geos.top, geos.apron, geos.shelf]), [geos]);

  const lx = W * 0.5 - 0.06;
  const lz = D * 0.5 - 0.06;

  if (isGlass) {
    const frameMat = mats.isMetalPrimary ? mats.primary : mats.brass;
    const tube = 0.018;
    const frameTopY = underTopY - 0.008;
    return (
      <group>
        {/* Beveled Tempered Glass Top strictly flush at Y = H */}
        <mesh position={[0, H - topThick * 0.5, 0]} geometry={geos.top} material={mats.temperedGlass} castShadow receiveShadow />
        {/* Sleek Geometric Metal Perimeter & Sled Base */}
        {[
          [-lx, frameTopY * 0.5, -lz],
          [lx, frameTopY * 0.5, -lz],
          [-lx, frameTopY * 0.5, lz],
          [lx, frameTopY * 0.5, lz],
        ].map((pos, i) => (
          <mesh key={i} position={pos as [number, number, number]} material={frameMat} castShadow>
            <boxGeometry args={[tube, frameTopY, tube]} />
          </mesh>
        ))}
        {/* Upper & lower perimeter rails */}
        {[frameTopY - tube * 0.5, tube * 0.5].map((ry, ri) => (
          <group key={ri}>
            <mesh position={[0, ry, -lz]} material={frameMat} castShadow>
              <boxGeometry args={[lx * 2 + tube, tube, tube]} />
            </mesh>
            <mesh position={[0, ry, lz]} material={frameMat} castShadow>
              <boxGeometry args={[lx * 2 + tube, tube, tube]} />
            </mesh>
            <mesh position={[-lx, ry, 0]} material={frameMat} castShadow>
              <boxGeometry args={[tube, tube, lz * 2]} />
            </mesh>
            <mesh position={[lx, ry, 0]} material={frameMat} castShadow>
              <boxGeometry args={[tube, tube, lz * 2]} />
            </mesh>
          </group>
        ))}
        {/* Subtle cross-brace tie bar */}
        <mesh position={[0, tube * 0.5, 0]} material={frameMat}>
          <boxGeometry args={[tube, tube * 0.85, lz * 2]} />
        </mesh>
      </group>
    );
  }

  const legMat = mats.isWoodPrimary ? mats.primary : mats.woodAccent;
  return (
    <group>
      {/* Beveled Timber Tabletop strictly flush at Y = H */}
      <mesh position={[0, H - topThick * 0.5, 0]} geometry={geos.top} material={mats.primary} castShadow receiveShadow />
      {/* Recessed Under-Apron */}
      <mesh position={[0, underTopY - 0.018, 0]} geometry={geos.apron} material={mats.shadowGap} />
      {/* Lower Magazine Shelf */}
      {geos.shelf && (
        <mesh position={[0, shelfY, 0]} geometry={geos.shelf} material={legMat} castShadow receiveShadow />
      )}
      {/* 4 Tapered Splayed Legs */}
      {[
        { pos: [-lx, underTopY * 0.5, -lz], rot: [-0.05, 0, 0.05] },
        { pos: [lx, underTopY * 0.5, -lz], rot: [-0.05, 0, -0.05] },
        { pos: [-lx, underTopY * 0.5, lz], rot: [0.05, 0, 0.05] },
        { pos: [lx, underTopY * 0.5, lz], rot: [0.05, 0, -0.05] },
      ].map((leg, i) => (
        <mesh key={i} position={leg.pos as [number, number, number]} rotation={leg.rot as [number, number, number]} material={legMat} castShadow>
          <cylinderGeometry args={[0.021, 0.014, underTopY, 12]} />
        </mesh>
      ))}
    </group>
  );
}

// ─── 6. WARDROBE, NIGHTSTAND, BOOKSHELF, TV CONSOLE ───────────────────────────

function WardrobeMesh({ W, H, D, mats }: SubMeshProps) {
  const plinthH = 0.075;
  const wallT = 0.024;
  const bodyH = Math.max(0.4, H - plinthH);
  const doorGap = 0.008;
  const doorW = Math.max(0.12, (W - wallT * 2 - doorGap * 3) * 0.5);
  const doorH = Math.max(0.2, bodyH - wallT * 2 - 0.012);
  const doorD = 0.022;
  const handleH = Math.min(0.36, doorH * 0.24);

  const geos = useMemo(() => {
    const plinth = createBeveledBoxGeometry(W - 0.036, plinthH, D - 0.04, 0.003, 0.004, 1, 0.6);
    const carcass = createBeveledBoxGeometry(W, bodyH, D - doorD, 0.005, 0.006, 1, 0.65, true);
    const door = createBeveledBoxGeometry(doorW, doorH, doorD, 0.004, 0.004, 1, 0.65, true);
    return { plinth, carcass, door };
  }, [W, D, plinthH, bodyH, doorW, doorH, doorD]);

  useEffect(() => () => disposeGeometries([geos.plinth, geos.carcass, geos.door]), [geos]);

  const frontZ = D * 0.5 - doorD * 0.5;
  const bodyCenterY = plinthH + bodyH * 0.5;

  return (
    <group>
      {/* Recessed Toe-Kick Plinth Base */}
      <mesh position={[0, plinthH * 0.5, -0.01]} geometry={geos.plinth} material={mats.shadowGap} receiveShadow />
      {/* Outer Cabinet Carcass */}
      <mesh position={[0, bodyCenterY, -doorD * 0.5]} geometry={geos.carcass} material={mats.primary} castShadow receiveShadow />
      {/* Dark Recessed Reveal Plane behind doors so gaps read as crisp shadows */}
      <mesh position={[0, bodyCenterY, D * 0.5 - doorD + 0.0008]} material={mats.shadowGap}>
        <planeGeometry args={[W - wallT * 1.4, bodyH - wallT * 1.4]} />
      </mesh>
      {/* Left & Right Distinct Beveled Doors with Vertical Grain */}
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh
            position={[side * (doorW * 0.5 + doorGap * 0.5), bodyCenterY, frontZ]}
            geometry={geos.door}
            material={mats.primary}
            castShadow
            receiveShadow
          />
          {/* Slim Metallic Bar Handle with Standoffs */}
          <mesh position={[side * 0.055, H * 0.51, D * 0.5 + 0.018]} material={mats.brass} castShadow>
            <boxGeometry args={[0.011, handleH, 0.01]} />
          </mesh>
          <mesh position={[side * 0.055, H * 0.51 + handleH * 0.36, D * 0.5 + 0.008]} material={mats.brass}>
            <boxGeometry args={[0.009, 0.01, 0.016]} />
          </mesh>
          <mesh position={[side * 0.055, H * 0.51 - handleH * 0.36, D * 0.5 + 0.008]} material={mats.brass}>
            <boxGeometry args={[0.009, 0.01, 0.016]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function NightstandMesh({ W, H, D, mats }: SubMeshProps) {
  const legH = Math.min(0.16, H * 0.30);
  const bodyH = Math.max(0.15, H - legH);
  const topSlabH = 0.022;
  const drawerAreaH = Math.max(0.1, bodyH - topSlabH - 0.024);
  const drawerGap = 0.008;
  const drawerH = (drawerAreaH - drawerGap) * 0.5;
  const drawerD = 0.018;

  const geos = useMemo(() => {
    const topSlab = createBeveledBoxGeometry(W, topSlabH, D, 0.004, 0.006, 2, 0.5, false);
    const carcass = createBeveledBoxGeometry(W - 0.01, bodyH - topSlabH, D - drawerD, 0.004, 0.005, 1, 0.5, false);
    const drawer = createBeveledBoxGeometry(W - 0.034, Math.max(0.04, drawerH), drawerD, 0.0035, 0.004, 1, 0.45, false);
    return { topSlab, carcass, drawer };
  }, [W, D, topSlabH, bodyH, drawerH, drawerD]);

  useEffect(() => () => disposeGeometries([geos.topSlab, geos.carcass, geos.drawer]), [geos]);

  const legMat = mats.isWoodPrimary ? mats.darkMetal : mats.woodAccent;
  const lx = W * 0.5 - 0.055;
  const lz = D * 0.5 - 0.055;
  const carcassCenterY = legH + (bodyH - topSlabH) * 0.5;

  return (
    <group>
      {/* 4 Slim Tapered Splayed Legs */}
      {[
        { pos: [-lx, legH * 0.5, -lz], rot: [-0.06, 0, 0.06] },
        { pos: [lx, legH * 0.5, -lz], rot: [-0.06, 0, -0.06] },
        { pos: [-lx, legH * 0.5, lz], rot: [0.06, 0, 0.06] },
        { pos: [lx, legH * 0.5, lz], rot: [0.06, 0, -0.06] },
      ].map((leg, i) => (
        <mesh key={i} position={leg.pos as [number, number, number]} rotation={leg.rot as [number, number, number]} material={legMat} castShadow>
          <cylinderGeometry args={[0.017, 0.011, legH, 12]} />
        </mesh>
      ))}
      {/* Beveled Top Surface strictly flush at Y = H for tabletop stacking */}
      <mesh position={[0, H - topSlabH * 0.5, 0]} geometry={geos.topSlab} material={mats.primary} castShadow receiveShadow />
      {/* Cabinet Carcass */}
      <mesh position={[0, carcassCenterY, -drawerD * 0.5]} geometry={geos.carcass} material={mats.primary} castShadow receiveShadow />
      {/* Shadow Reveal Backing */}
      <mesh position={[0, carcassCenterY, D * 0.5 - drawerD + 0.0008]} material={mats.shadowGap}>
        <planeGeometry args={[W - 0.028, bodyH - topSlabH - 0.014]} />
      </mesh>
      {/* 2 Distinct Beveled Drawers with Brushed Brass Knobs */}
      {[0, 1].map((idx) => {
        const dy = carcassCenterY + (idx === 0 ? (drawerH + drawerGap) * 0.5 : -(drawerH + drawerGap) * 0.5);
        return (
          <group key={idx}>
            <mesh position={[0, dy, D * 0.5 - drawerD * 0.5]} geometry={geos.drawer} material={mats.primary} castShadow receiveShadow />
            <mesh position={[0, dy, D * 0.5 + 0.01]} rotation={[Math.PI / 2, 0, 0]} material={mats.brass} castShadow>
              <cylinderGeometry args={[0.012, 0.007, 0.018, 14]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function BookshelfMesh({ W, H, D, mats }: SubMeshProps) {
  const plinthH = 0.055;
  const sideT = 0.026;
  const shelfT = 0.024;
  const tiers = 5;
  const usableH = Math.max(0.3, H - plinthH - shelfT);
  const tierStep = usableH / tiers;

  const geos = useMemo(() => {
    const plinth = createBeveledBoxGeometry(W - 0.03, plinthH, D - 0.03, 0.003, 0.004, 1, 0.55);
    const side = createBeveledBoxGeometry(sideT, H - plinthH, D, 0.004, 0.004, 1, 0.6, true);
    const shelf = createBeveledBoxGeometry(W - sideT * 2 + 0.004, shelfT, D - 0.006, 0.004, 0.004, 1, 0.6, false);
    const divider = createBeveledBoxGeometry(0.02, Math.max(0.05, tierStep - shelfT), D - 0.025, 0.003, 0.003, 1, 0.5, true);
    return { plinth, side, shelf, divider };
  }, [W, H, D, plinthH, sideT, shelfT, tierStep]);

  useEffect(() => () => disposeGeometries([geos.plinth, geos.side, geos.shelf, geos.divider]), [geos]);

  const innerW = W - sideT * 2;

  return (
    <group>
      {/* Recessed Plinth Base */}
      <mesh position={[0, plinthH * 0.5, 0]} geometry={geos.plinth} material={mats.shadowGap} receiveShadow />
      {/* Left & Right Outer Carcass Panels */}
      <mesh position={[-W * 0.5 + sideT * 0.5, plinthH + (H - plinthH) * 0.5, 0]} geometry={geos.side} material={mats.primary} castShadow receiveShadow />
      <mesh position={[W * 0.5 - sideT * 0.5, plinthH + (H - plinthH) * 0.5, 0]} geometry={geos.side} material={mats.primary} castShadow receiveShadow />
      {/* Thin Recessed Back Panel */}
      <mesh position={[0, plinthH + (H - plinthH) * 0.5, -D * 0.5 + 0.01]} material={mats.shadowGap} receiveShadow>
        <boxGeometry args={[W - sideT, H - plinthH - 0.02, 0.012]} />
      </mesh>
      {/* Horizontal Shelves (bottom + 5 levels including top cap) */}
      {Array.from({ length: tiers + 1 }).map((_, idx) => {
        const y = idx === tiers ? H - shelfT * 0.5 : plinthH + shelfT * 0.5 + idx * tierStep;
        return (
          <mesh key={idx} position={[0, y, 0]} geometry={geos.shelf} material={mats.primary} castShadow receiveShadow />
        );
      })}
      {/* Staggered Geometric Vertical Dividers */}
      {Array.from({ length: tiers }).map((_, idx) => {
        const divX = idx % 2 === 0 ? -innerW * 0.18 : innerW * 0.18;
        const divY = plinthH + shelfT + idx * tierStep + (tierStep - shelfT) * 0.5;
        return (
          <mesh key={idx} position={[divX, divY, 0]} geometry={geos.divider} material={mats.primary} castShadow receiveShadow />
        );
      })}
      {/* Subtle Curated Architectural Books on 2 Middle Shelves */}
      {[1, 3].map((tierIdx) => {
        const baseY = plinthH + shelfT + tierIdx * tierStep;
        const startX = tierIdx === 1 ? -innerW * 0.42 : innerW * 0.25;
        const bookH = Math.min(0.22, (tierStep - shelfT) * 0.72);
        return (
          <group key={tierIdx}>
            <mesh position={[startX, baseY + bookH * 0.5, 0.02]} material={mats.linen} castShadow>
              <boxGeometry args={[0.028, bookH, D * 0.62]} />
            </mesh>
            <mesh position={[startX + 0.032, baseY + bookH * 0.46, 0.02]} material={mats.throwPillow} castShadow>
              <boxGeometry args={[0.024, bookH * 0.92, D * 0.58]} />
            </mesh>
            <mesh position={[startX + 0.062, baseY + bookH * 0.52, 0.02]} material={mats.darkMetal} castShadow>
              <boxGeometry args={[0.026, bookH * 1.04, D * 0.6]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function TVConsoleMesh({ W, H, D, mats }: SubMeshProps) {
  const legH = 0.14;
  const cabH = Math.min(0.42, H * 0.40);
  const cabTopY = legH + cabH;
  const tvW = W * 0.78;
  const tvH = Math.max(0.24, H - cabTopY - 0.12);
  const tvCenterY = H - tvH * 0.5;

  const geos = useMemo(() => {
    const cab = createBeveledBoxGeometry(W, cabH, D - 0.015, 0.005, 0.008, 2, 0.6, false);
    const doorW = (W - 0.05) / 3;
    const door = createBeveledBoxGeometry(doorW - 0.008, cabH - 0.032, 0.016, 0.003, 0.004, 1, 0.55, false);
    const tvBezel = createBeveledBoxGeometry(tvW, tvH, 0.024, 0.003, 0.005, 1, 0.5);
    return { cab, door, tvBezel, doorW };
  }, [W, D, cabH, tvW, tvH]);

  useEffect(() => () => disposeGeometries([geos.cab, geos.door, geos.tvBezel]), [geos]);

  const lx = W * 0.5 - 0.08;
  const lz = D * 0.5 - 0.06;

  return (
    <group>
      {/* 4 Slim Metal Tapered Legs */}
      {[
        [-lx, legH * 0.5, -lz],
        [lx, legH * 0.5, -lz],
        [-lx, legH * 0.5, lz],
        [lx, legH * 0.5, lz],
      ].map((pos, i) => (
        <mesh key={i} position={pos as [number, number, number]} material={mats.darkMetal} castShadow>
          <cylinderGeometry args={[0.016, 0.011, legH, 10]} />
        </mesh>
      ))}
      {/* Low-Profile Media Credenza */}
      <mesh position={[0, legH + cabH * 0.5, -0.008]} geometry={geos.cab} material={mats.primary} castShadow receiveShadow />
      {/* 3 Beveled Credenza Doors with Shadow Reveals & Brass Pulls */}
      {[-1, 0, 1].map((idx) => (
        <group key={idx} position={[idx * geos.doorW, legH + cabH * 0.5, D * 0.5 - 0.008]}>
          <mesh geometry={geos.door} material={mats.primary} castShadow receiveShadow />
          <mesh position={[0, cabH * 0.30, 0.012]} material={mats.brass}>
            <boxGeometry args={[0.075, 0.009, 0.01]} />
          </mesh>
        </group>
      ))}
      {/* Sleek TV Pedestal Stand */}
      <mesh position={[0, cabTopY + 0.008, 0]} material={mats.darkMetal} castShadow>
        <boxGeometry args={[tvW * 0.36, 0.016, D * 0.54]} />
      </mesh>
      <mesh position={[0, cabTopY + 0.065, -0.02]} material={mats.darkMetal} castShadow>
        <boxGeometry args={[0.07, 0.12, 0.024]} />
      </mesh>
      {/* Slim Flat Screen TV with Glossy Glass (roughness: 0.12) */}
      <mesh position={[0, tvCenterY, -0.01]} geometry={geos.tvBezel} material={mats.darkMetal} castShadow />
      <mesh position={[0, tvCenterY, 0.004]} material={mats.tvGlass}>
        <boxGeometry args={[tvW - 0.024, tvH - 0.024, 0.004]} />
      </mesh>
    </group>
  );
}

// ─── Main ProceduralFurnitureMesh Dispatcher ──────────────────────────────────

export function ProceduralFurnitureMesh({
  templateId = 'sofa_three_seater',
  category,
  dimensions,
  colorTint,
  materialPreset = 'Oak Wood',
  materialType,
}: ProceduralFurnitureMeshProps) {
  const [W, H, D] = dimensions;

  // Resolve active preset cleanly
  const preset = useMemo(() => {
    if (materialPreset && MATERIAL_PRESETS[materialPreset]) {
      return MATERIAL_PRESETS[materialPreset];
    }
    if (materialType) {
      const m = materialType.toLowerCase();
      if (m.includes('leather')) return MATERIAL_PRESETS['Cognac Leather'];
      if (m.includes('metal')) return MATERIAL_PRESETS['Chrome Steel'];
      if (m.includes('fabric')) return MATERIAL_PRESETS['Grey Fabric'];
      if (m.includes('wood')) return MATERIAL_PRESETS['Oak Wood'];
    }
    return MATERIAL_PRESETS['Oak Wood'];
  }, [materialPreset, materialType]);

  const activeColor = useMemo(() => colorTint || preset.color, [colorTint, preset.color]);

  // Per-item PBR Material Bundle referencing singleton cached CanvasTextures.
  // Materials are NEVER shared across items so wall cutaway opacity fading stays isolated.
  const mats = useMemo<MaterialBundle>(() => {
    const woodTex = getWoodTextures();
    const fabricTex = getFabricTextures();
    const leatherTex = getLeatherTextures();
    const metalTex = getBrushedMetalTextures();
    const wallTex = getWallTextures();
    const rugTex = getRugTextures();
    const galleryTex = getGalleryArtTexture();

    // Determine effective physical surface class
    let surfaceClass = preset.category;
    if (!MATERIAL_PRESETS[materialPreset] && materialType) {
      const m = materialType.toLowerCase();
      if (m.includes('leather')) surfaceClass = 'leather';
      else if (m.includes('metal')) surfaceClass = 'metal';
      else if (m.includes('fabric')) surfaceClass = 'fabric';
      else if (m.includes('wood')) surfaceClass = 'wood';
    }

    const baseColor = new THREE.Color(activeColor);
    const hsl = { h: 0, s: 0, l: 0 };
    baseColor.getHSL(hsl);

    let primary: THREE.MeshStandardMaterial;
    if (surfaceClass === 'wood') {
      primary = new THREE.MeshStandardMaterial({
        color: baseColor,
        map: woodTex?.map ?? null,
        bumpMap: woodTex?.bumpMap ?? null,
        bumpScale: 0.008,
        roughnessMap: woodTex?.roughnessMap ?? null,
        roughness: preset.roughness,
        metalness: 0.04,
        envMapIntensity: 0.72,
      });
    } else if (surfaceClass === 'fabric') {
      primary = new THREE.MeshStandardMaterial({
        color: baseColor,
        map: fabricTex?.map ?? null,
        bumpMap: fabricTex?.bumpMap ?? null,
        bumpScale: 0.012,
        roughnessMap: fabricTex?.roughnessMap ?? null,
        roughness: Math.max(0.88, preset.roughness),
        metalness: 0.0,
        envMapIntensity: 0.35,
      });
    } else if (surfaceClass === 'leather') {
      primary = new THREE.MeshStandardMaterial({
        color: baseColor,
        map: leatherTex?.map ?? null,
        bumpMap: leatherTex?.bumpMap ?? null,
        bumpScale: 0.009,
        roughnessMap: leatherTex?.roughnessMap ?? null,
        roughness: 0.38,
        metalness: 0.06,
        envMapIntensity: 0.9,
      });
    } else if (surfaceClass === 'metal') {
      primary = new THREE.MeshStandardMaterial({
        color: baseColor,
        bumpMap: metalTex?.bumpMap ?? null,
        bumpScale: 0.003,
        roughnessMap: metalTex?.roughnessMap ?? null,
        roughness: preset.roughness,
        metalness: preset.metalness,
        envMapIntensity: 1.15,
      });
    } else {
      primary = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: preset.roughness,
        metalness: preset.metalness,
        envMapIntensity: 0.55,
      });
    }

    const woodAccent = new THREE.MeshStandardMaterial({
      color: new THREE.Color(hsl.l < 0.25 ? '#7E5A3C' : '#4A301F'),
      map: woodTex?.map ?? null,
      bumpMap: woodTex?.bumpMap ?? null,
      bumpScale: 0.007,
      roughnessMap: woodTex?.roughnessMap ?? null,
      roughness: 0.68,
      metalness: 0.04,
      envMapIntensity: 0.65,
    });

    const darkMetal = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#222428'),
      bumpMap: metalTex?.bumpMap ?? null,
      bumpScale: 0.0025,
      roughnessMap: metalTex?.roughnessMap ?? null,
      roughness: 0.42,
      metalness: 0.72,
      envMapIntensity: 0.95,
    });

    const brass = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#CFA94C'),
      bumpMap: metalTex?.bumpMap ?? null,
      bumpScale: 0.0025,
      roughnessMap: metalTex?.roughnessMap ?? null,
      roughness: 0.32,
      metalness: 0.86,
      envMapIntensity: 1.2,
    });

    const linen = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#F2ECE1'),
      map: fabricTex?.map ?? null,
      bumpMap: fabricTex?.bumpMap ?? null,
      bumpScale: 0.01,
      roughnessMap: fabricTex?.roughnessMap ?? null,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.32,
    });

    const throwPillow = new THREE.MeshStandardMaterial({
      color: new THREE.Color(deriveThrowAccentHex(activeColor)),
      map: fabricTex?.map ?? null,
      bumpMap: fabricTex?.bumpMap ?? null,
      bumpScale: 0.012,
      roughnessMap: fabricTex?.roughnessMap ?? null,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.32,
    });

    const ceramic = new THREE.MeshStandardMaterial({
      color: baseColor,
      bumpMap: wallTex?.bumpMap ?? null,
      bumpScale: 0.0028,
      roughnessMap: wallTex?.roughnessMap ?? null,
      roughness: 0.56,
      metalness: 0.04,
      envMapIntensity: 0.8,
    });

    const shade = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#FBF4E7'),
      map: fabricTex?.map ?? null,
      bumpMap: fabricTex?.bumpMap ?? null,
      bumpScale: 0.008,
      emissive: new THREE.Color('#FFE2AE'),
      emissiveIntensity: 0.46,
      roughness: 0.88,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });

    const foliage: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] = [
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#2E5F2C'),
        roughness: 0.64,
        metalness: 0.02,
        envMapIntensity: 0.45,
        side: THREE.DoubleSide,
      }),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#3D7537'),
        roughness: 0.60,
        metalness: 0.02,
        envMapIntensity: 0.45,
        side: THREE.DoubleSide,
      }),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#214822'),
        roughness: 0.68,
        metalness: 0.02,
        envMapIntensity: 0.4,
        side: THREE.DoubleSide,
      }),
    ];

    const soil = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#231B15'),
      bumpMap: wallTex?.bumpMap ?? null,
      bumpScale: 0.015,
      roughness: 0.98,
      metalness: 0.0,
    });

    const tvGlass = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#090B10'),
      roughness: 0.12,
      metalness: 0.48,
      envMapIntensity: 1.35,
    });

    const mirrorGlass = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#DCE5EE'),
      roughness: 0.04,
      metalness: 0.96,
      envMapIntensity: 1.55,
    });

    const temperedGlass = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#D4E6F0'),
      roughness: 0.08,
      metalness: 0.12,
      transparent: true,
      opacity: 0.44,
      envMapIntensity: 1.4,
    });

    const shadowGap = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#141312'),
      roughness: 0.95,
      metalness: 0.05,
    });

    const galleryArt = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#FFFFFF'),
      map: galleryTex ?? null,
      bumpMap: fabricTex?.bumpMap ?? null,
      bumpScale: 0.0025,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.35,
    });

    const matBoard = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#F5F2EA'),
      bumpMap: wallTex?.bumpMap ?? null,
      bumpScale: 0.0018,
      roughness: 0.9,
      metalness: 0.0,
    });

    const rug = new THREE.MeshStandardMaterial({
      color: baseColor,
      map: rugTex?.map ?? null,
      bumpMap: rugTex?.bumpMap ?? null,
      bumpScale: 0.015,
      roughnessMap: rugTex?.roughnessMap ?? null,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.25,
    });

    const whiteLacquer = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#F7F5F0'),
      roughness: 0.26,
      metalness: 0.04,
      envMapIntensity: 0.85,
    });

    const all = [
      primary,
      woodAccent,
      darkMetal,
      brass,
      linen,
      throwPillow,
      ceramic,
      shade,
      foliage[0],
      foliage[1],
      foliage[2],
      soil,
      tvGlass,
      mirrorGlass,
      temperedGlass,
      shadowGap,
      galleryArt,
      matBoard,
      rug,
      whiteLacquer,
    ];

    return {
      primary,
      woodAccent,
      darkMetal,
      brass,
      linen,
      throwPillow,
      ceramic,
      shade,
      foliage,
      soil,
      tvGlass,
      mirrorGlass,
      temperedGlass,
      shadowGap,
      galleryArt,
      matBoard,
      rug,
      whiteLacquer,
      isMetalPrimary: surfaceClass === 'metal',
      isWoodPrimary: surfaceClass === 'wood',
      isLightPrimary: hsl.l > 0.65,
      all,
    };
  }, [activeColor, preset, materialPreset, materialType]);

  // Dispose ONLY per-item materials on change/unmount (never shared singleton CanvasTextures)
  useEffect(() => {
    return () => {
      for (let i = 0; i < mats.all.length; i++) {
        mats.all[i].dispose();
      }
    };
  }, [mats]);

  const templateKey = (templateId || category).toLowerCase();
  const subProps: SubMeshProps = { W, H, D, mats, templateKey };

  // ── Wall-Mounted Fixtures ──
  if (templateKey.includes('wall_tv')) return <WallTVMesh {...subProps} />;
  if (templateKey.includes('wall_art')) return <WallArtMesh {...subProps} />;
  if (templateKey.includes('wall_mirror')) return <WallMirrorCircularMesh {...subProps} />;
  if (templateKey.includes('wall_clock')) return <WallClockMesh {...subProps} />;
  if (templateKey.includes('wall_shelf')) return <WallShelfFloatingMesh {...subProps} />;

  // ── Lighting ──
  if (templateKey.includes('lamp_floor_arc') || (templateKey.includes('lamp') && templateKey.includes('arc'))) {
    return <ArcFloorLampMesh {...subProps} />;
  }
  if (templateKey.includes('tripod') || templateKey === 'lamp_tripod_floor') {
    return <TripodFloorLampMesh {...subProps} />;
  }
  if (templateKey.includes('lamp') || templateKey.includes('light')) {
    return <TableLampMesh {...subProps} />;
  }

  // ── Greenery & Decor ──
  if (templateKey.includes('plant_table')) return <MiniTablePlantMesh {...subProps} />;
  if (templateKey.includes('snake')) return <SnakePlantMesh {...subProps} />;
  if (templateKey.includes('monstera') || templateKey.includes('plant') || templateKey.includes('greenery')) {
    return <MonsteraPlantMesh {...subProps} />;
  }
  if (templateKey.includes('mirror')) return <ArchedFloorMirrorMesh {...subProps} />;
  if (templateKey.includes('rug') || templateKey.includes('carpet')) return <AreaRugMesh {...subProps} />;
  if (templateKey.includes('pouf') || templateKey.includes('ottoman')) return <PoufOttomanMesh {...subProps} />;
  if (templateKey.includes('coat_rack')) return <CoatRackMesh {...subProps} />;

  // ── Storage & Media ──
  if (templateKey.includes('stand_tv_console') || templateKey.includes('console')) {
    return <TVConsoleMesh {...subProps} />;
  }
  if (templateKey.includes('wardrobe')) return <WardrobeMesh {...subProps} />;
  if (templateKey.includes('bookshelf')) return <BookshelfMesh {...subProps} />;
  if (templateKey.includes('nightstand')) return <NightstandMesh {...subProps} />;

  // ── Beds ──
  if (templateKey.includes('bed')) return <BedMesh {...subProps} />;

  // ── Seating ──
  if (templateKey.includes('armchair')) return <ArmchairMesh {...subProps} />;
  if (templateKey.includes('office')) return <OfficeChairMesh {...subProps} />;
  if (templateKey.includes('chair')) return <DiningChairMesh {...subProps} />;

  // ── Tables & Desks ──
  if (templateKey.includes('desk')) return <DeskMesh {...subProps} />;
  if (templateKey.includes('dining_round') || templateKey.includes('round')) {
    return <RoundDiningTableMesh {...subProps} />;
  }
  if (templateKey.includes('coffee') || templateKey.includes('table')) {
    return <CoffeeTableMesh {...subProps} />;
  }

  // ── Default: Sofas ──
  return <SofaMesh {...subProps} />;
}
