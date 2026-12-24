import { useMemo, useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { RoomDimensions } from '../../types/room';
import { useRoomStore } from '../../store/roomStore';
import { isPointInPolygon, polygonSignedArea } from '../../utils/geometry';

interface RoomShellProps {
  dimensions: RoomDimensions;
}

interface WallSegmentDef {
  key: string;
  length: number;
  midX: number;
  midZ: number;
  rotY: number;
  nx: number; // Unit outward normal X (pointing away from interior)
  nz: number; // Unit outward normal Z (pointing away from interior)
}

const CUTAWAY_OPACITY = 0.15;
const CUTAWAY_THRESHOLD_M = 0.05;
const WALL_THICKNESS = 0.03;
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};
const DEFAULT_MESH_RAYCAST = THREE.Mesh.prototype.raycast;

export function RoomShell({ dimensions }: RoomShellProps) {
  const { widthM: W, lengthM: L, heightM: H, door, shapeType, polygonVertices } = dimensions;

  const storeWallColor = useRoomStore((s) => s.wallColor);
  const storeFloorColor = useRoomStore((s) => s.floorColor);
  const wallColor = storeWallColor || dimensions.wallColor || '#e8e2d9';
  const floorColor = storeFloorColor || dimensions.floorColor || '#c8bfb0';
  const isCustom =
    shapeType === 'custom_polygon' && Boolean(polygonVertices && polygonVertices.length >= 3);

  // Refs for zero-re-render 60fps opacity & raycast updates
  const wallMeshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const baseboardMeshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const wallOpacitiesRef = useRef<number[]>([]);
  const doorGroupRef = useRef<THREE.Group | null>(null);

  // Unified wall segment definitions with outward unit normals
  const wallSegments = useMemo<WallSegmentDef[]>(() => {
    if (isCustom && polygonVertices && polygonVertices.length >= 3) {
      const n = polygonVertices.length;
      const winding = polygonSignedArea(polygonVertices) >= 0 ? 1 : -1;
      const segs: WallSegmentDef[] = [];
      for (let i = 0; i < n; i++) {
        const [x1, z1] = polygonVertices[i];
        const [x2, z2] = polygonVertices[(i + 1) % n];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const length = Math.hypot(dx, dz);
        if (length < 1e-4) continue;
        const angle = Math.atan2(dz, dx);
        segs.push({
          key: `custom-wall-${i}`,
          length,
          midX: (x1 + x2) / 2,
          midZ: (z1 + z2) / 2,
          rotY: -angle,
          nx: (winding * dz) / length,
          nz: (-winding * dx) / length,
        });
      }
      return segs;
    }

    // Standard rectangular box walls (outward normals point away from [0, 0])
    return [
      { key: 'back', length: W, midX: 0, midZ: L / 2, rotY: 0, nx: 0, nz: 1 },
      { key: 'front', length: W, midX: 0, midZ: -L / 2, rotY: Math.PI, nx: 0, nz: -1 },
      { key: 'left', length: L, midX: -W / 2, midZ: 0, rotY: Math.PI / 2, nx: -1, nz: 0 },
      { key: 'right', length: L, midX: W / 2, midZ: 0, rotY: -Math.PI / 2, nx: 1, nz: 0 },
    ];
  }, [isCustom, polygonVertices, W, L]);

  // Keep opacity tracking buffer aligned with segment count
  useEffect(() => {
    wallMeshRefs.current = wallMeshRefs.current.slice(0, wallSegments.length);
    baseboardMeshRefs.current = baseboardMeshRefs.current.slice(0, wallSegments.length);
    wallOpacitiesRef.current = wallSegments.map((_, i) => wallOpacitiesRef.current[i] ?? 1.0);
  }, [wallSegments]);

  // Custom Floor Shape
  const customFloorShape = useMemo(() => {
    if (!polygonVertices || polygonVertices.length < 3) return null;
    const shape = new THREE.Shape();
    shape.moveTo(polygonVertices[0][0], -polygonVertices[0][1]);
    for (let i = 1; i < polygonVertices.length; i++) {
      shape.lineTo(polygonVertices[i][0], -polygonVertices[i][1]);
    }
    shape.closePath();
    return shape;
  }, [polygonVertices]);

  // Edges geometry for rectangular room outline
  const boxEdgesGeometry = useMemo(() => {
    const box = new THREE.BoxGeometry(W, H, L);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    return edges;
  }, [W, H, L]);

  useEffect(() => {
    return () => {
      boxEdgesGeometry.dispose();
    };
  }, [boxEdgesGeometry]);

  // Determine which wall segment hosts the door
  const doorWallIndex = useMemo(() => {
    if (!door || wallSegments.length === 0) return -1;
    if (isCustom) {
      const idx = door.segmentIndex !== undefined && door.segmentIndex >= 0 ? door.segmentIndex : 0;
      return idx % wallSegments.length;
    }
    const targetKey = door.wall || 'front';
    return wallSegments.findIndex((s) => s.key === targetKey);
  }, [door, isCustom, wallSegments]);

  // Dynamic camera-facing wall cutaway, depthWrite, click-through raycast, and door sync
  useFrame(({ camera }, delta) => {
    const cameraMode = useRoomStore.getState().cameraMode;
    const camPos = camera.position;

    // Keep all walls opaque when standing inside the room (walkthrough) or viewing top-down
    const isCameraInside =
      camPos.y > 0 &&
      camPos.y < H - 0.05 &&
      (isCustom && polygonVertices && polygonVertices.length >= 3
        ? isPointInPolygon([camPos.x, camPos.z], polygonVertices)
        : Math.abs(camPos.x) < W / 2 - 0.05 && Math.abs(camPos.z) < L / 2 - 0.05);

    const forceOpaque = cameraMode === 'top_down' || isCameraInside;
    const lerpFactor = 1 - Math.exp(-12 * Math.min(delta, 0.05));

    let doorParentOpacity = 1.0;
    let doorParentCutaway = false;

    for (let i = 0; i < wallSegments.length; i++) {
      const seg = wallSegments[i];
      // Signed perpendicular distance from wall plane to camera along outward normal
      const signedDist = (camPos.x - seg.midX) * seg.nx + (camPos.z - seg.midZ) * seg.nz;
      const isCutaway = !forceOpaque && signedDist > CUTAWAY_THRESHOLD_M;
      const targetOpacity = isCutaway ? CUTAWAY_OPACITY : 1.0;

      let curOpacity = wallOpacitiesRef.current[i] ?? 1.0;
      curOpacity = THREE.MathUtils.lerp(curOpacity, targetOpacity, lerpFactor);
      if (Math.abs(curOpacity - targetOpacity) < 0.004) {
        curOpacity = targetOpacity;
      }
      wallOpacitiesRef.current[i] = curOpacity;

      const isFullyOpaque = curOpacity >= 0.995;
      const isClickThrough = isCutaway || curOpacity < 0.55;

      if (i === doorWallIndex) {
        doorParentOpacity = curOpacity;
        doorParentCutaway = isClickThrough;
      }

      // Apply to wall mesh
      const wallMesh = wallMeshRefs.current[i];
      if (wallMesh) {
        const mat = wallMesh.material as THREE.MeshStandardMaterial;
        if (mat) {
          const wantTransparent = !isFullyOpaque;
          if (mat.transparent !== wantTransparent) {
            mat.transparent = wantTransparent;
            mat.needsUpdate = true;
          }
          mat.opacity = curOpacity;
          mat.depthWrite = isFullyOpaque;
        }
        wallMesh.renderOrder = isFullyOpaque ? 0 : 10;
        wallMesh.castShadow = !isClickThrough;
        wallMesh.raycast = isClickThrough ? NOOP_RAYCAST : DEFAULT_MESH_RAYCAST;
      }

      // Apply to matching baseboard mesh
      const bbMesh = baseboardMeshRefs.current[i];
      if (bbMesh) {
        const mat = bbMesh.material as THREE.MeshStandardMaterial;
        if (mat) {
          const wantTransparent = !isFullyOpaque;
          if (mat.transparent !== wantTransparent) {
            mat.transparent = wantTransparent;
            mat.needsUpdate = true;
          }
          mat.opacity = curOpacity;
          mat.depthWrite = isFullyOpaque;
        }
        bbMesh.renderOrder = isFullyOpaque ? 0 : 10;
        bbMesh.raycast = isClickThrough ? NOOP_RAYCAST : DEFAULT_MESH_RAYCAST;
      }
    }

    // Fade door proportionally with its parent wall and match click-through state
    if (doorGroupRef.current) {
      doorGroupRef.current.traverse((child) => {
        if (!(child as THREE.Mesh).isMesh) return;
        const mesh = child as THREE.Mesh;
        const baseOpacity =
          typeof mesh.userData.baseOpacity === 'number' ? mesh.userData.baseOpacity : 1.0;
        const effOpacity = baseOpacity * doorParentOpacity;
        const isFullyOpaque = baseOpacity >= 1.0 && doorParentOpacity >= 0.995;

        const mat = mesh.material as THREE.Material & {
          opacity: number;
          transparent: boolean;
          depthWrite: boolean;
        };
        if (mat) {
          const wantTransparent = !isFullyOpaque;
          if (mat.transparent !== wantTransparent) {
            mat.transparent = wantTransparent;
            mat.needsUpdate = true;
          }
          mat.opacity = effOpacity;
          mat.depthWrite = baseOpacity >= 1.0 && doorParentOpacity >= 0.85;
        }
        mesh.renderOrder = isFullyOpaque ? 0 : 11;
        mesh.castShadow = baseOpacity >= 1.0 && !doorParentCutaway;
        mesh.raycast = doorParentCutaway ? NOOP_RAYCAST : DEFAULT_MESH_RAYCAST;
      });
    }
  });

  // Standard Rectangular Door
  const renderRectDoor = () => {
    if (!door) return null;
    const wall = door.wall || 'front';
    const widthM = Number.isFinite(door.widthM) && door.widthM > 0 ? door.widthM : 0.9;
    const heightM = Number.isFinite(door.heightM) && door.heightM > 0 ? door.heightM : 2.1;
    const swing = door.swing || 'inward';

    const wallLen = wall === 'front' || wall === 'back' ? W : L;
    const maxOffset = Math.max(0, wallLen / 2 - widthM / 2 - 0.06);
    const rawPos = Number.isFinite(door.position) ? door.position : 0;
    const position = Math.max(-maxOffset, Math.min(maxOffset, rawPos));

    let doorPos: [number, number, number] = [0, 0, 0];
    let doorRot: [number, number, number] = [0, 0, 0];

    if (wall === 'front') {
      doorPos = [position, 0, -L / 2];
      doorRot = [0, Math.PI, 0];
    } else if (wall === 'back') {
      doorPos = [position, 0, L / 2];
      doorRot = [0, 0, 0];
    } else if (wall === 'left') {
      doorPos = [-W / 2, 0, position];
      doorRot = [0, Math.PI / 2, 0];
    } else if (wall === 'right') {
      doorPos = [W / 2, 0, position];
      doorRot = [0, -Math.PI / 2, 0];
    }

    const swingAngle = swing === 'outward' ? Math.PI / 4 : -Math.PI / 4;
    const arcAngle = Math.abs(swingAngle);

    return (
      <group ref={doorGroupRef} position={doorPos} rotation={doorRot}>
        <mesh position={[0, heightM / 2, 0.02]} castShadow receiveShadow userData={{ baseOpacity: 1.0 }}>
          <boxGeometry args={[widthM + 0.1, heightM + 0.05, 0.05]} />
          <meshStandardMaterial color="#332a24" roughness={0.9} />
        </mesh>
        <group
          position={[-widthM / 2, 0, swing === 'outward' ? -0.04 : 0.04]}
          rotation={[0, swingAngle, 0]}
        >
          <mesh position={[widthM / 2, heightM / 2, 0]} castShadow receiveShadow userData={{ baseOpacity: 1.0 }}>
            <boxGeometry args={[widthM, heightM, 0.04]} />
            <meshStandardMaterial color="#5c4033" roughness={0.8} />
          </mesh>
          <mesh position={[widthM - 0.08, heightM / 2, 0.03]} userData={{ baseOpacity: 1.0 }}>
            <sphereGeometry args={[0.03, 16, 16]} />
            <meshStandardMaterial color="#d4af37" metalness={0.8} roughness={0.2} />
          </mesh>
          <mesh position={[widthM - 0.08, heightM / 2, -0.03]} userData={{ baseOpacity: 1.0 }}>
            <sphereGeometry args={[0.03, 16, 16]} />
            <meshStandardMaterial color="#d4af37" metalness={0.8} roughness={0.2} />
          </mesh>
        </group>
        <mesh
          position={[-widthM / 2, 0.01, swing === 'outward' ? -0.04 : 0.04]}
          rotation={[-Math.PI / 2, 0, swing === 'outward' ? 0 : -arcAngle]}
          userData={{ baseOpacity: 0.3 }}
        >
          <ringGeometry args={[widthM - 0.02, widthM, 32, 1, 0, arcAngle]} />
          <meshBasicMaterial color="#a8a29e" transparent opacity={0.3} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      </group>
    );
  };

  // Polygon Perimeter Door
  const renderPolygonDoor = () => {
    if (!door || !polygonVertices || polygonVertices.length < 2) return null;
    const n = polygonVertices.length;
    const segIdx =
      door.segmentIndex !== undefined && door.segmentIndex >= 0 ? door.segmentIndex % n : 0;
    const [x1, z1] = polygonVertices[segIdx];
    const [x2, z2] = polygonVertices[(segIdx + 1) % n];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1e-4) return null;

    const angle = Math.atan2(dz, dx);
    const unitX = dx / segLen;
    const unitZ = dz / segLen;

    const widthM = Number.isFinite(door.widthM) && door.widthM > 0 ? door.widthM : 0.9;
    const heightM = Number.isFinite(door.heightM) && door.heightM > 0 ? door.heightM : 2.1;
    const safeWidth = Math.min(widthM, segLen * 0.85);

    const maxOffset = Math.max(0, segLen / 2 - safeWidth / 2 - 0.06);
    const rawPos = Number.isFinite(door.position) ? door.position : 0;
    const clampedOffset = Math.max(-maxOffset, Math.min(maxOffset, rawPos));

    const midX = (x1 + x2) / 2 + unitX * clampedOffset;
    const midZ = (z1 + z2) / 2 + unitZ * clampedOffset;
    const swing = door.swing || 'inward';
    const swingAngle = swing === 'outward' ? Math.PI / 4 : -Math.PI / 4;
    const arcAngle = Math.abs(swingAngle);

    return (
      <group ref={doorGroupRef} position={[midX, 0, midZ]} rotation={[0, -angle, 0]}>
        <mesh position={[0, heightM / 2, 0.02]} castShadow receiveShadow userData={{ baseOpacity: 1.0 }}>
          <boxGeometry args={[safeWidth + 0.1, heightM + 0.05, 0.05]} />
          <meshStandardMaterial color="#332a24" roughness={0.9} />
        </mesh>
        <group
          position={[-safeWidth / 2, 0, swing === 'outward' ? -0.04 : 0.04]}
          rotation={[0, swingAngle, 0]}
        >
          <mesh position={[safeWidth / 2, heightM / 2, 0]} castShadow receiveShadow userData={{ baseOpacity: 1.0 }}>
            <boxGeometry args={[safeWidth, heightM, 0.04]} />
            <meshStandardMaterial color="#5c4033" roughness={0.8} />
          </mesh>
          <mesh position={[safeWidth - 0.08, heightM / 2, 0.03]} userData={{ baseOpacity: 1.0 }}>
            <sphereGeometry args={[0.03, 16, 16]} />
            <meshStandardMaterial color="#d4af37" metalness={0.8} roughness={0.2} />
          </mesh>
          <mesh position={[safeWidth - 0.08, heightM / 2, -0.03]} userData={{ baseOpacity: 1.0 }}>
            <sphereGeometry args={[0.03, 16, 16]} />
            <meshStandardMaterial color="#d4af37" metalness={0.8} roughness={0.2} />
          </mesh>
        </group>
        <mesh
          position={[-safeWidth / 2, 0.01, swing === 'outward' ? -0.04 : 0.04]}
          rotation={[-Math.PI / 2, 0, swing === 'outward' ? 0 : -arcAngle]}
          userData={{ baseOpacity: 0.3 }}
        >
          <ringGeometry args={[safeWidth - 0.02, safeWidth, 32, 1, 0, arcAngle]} />
          <meshBasicMaterial color="#a8a29e" transparent opacity={0.3} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      </group>
    );
  };

  return (
    <group name="room-shell">
      {/* ── Floor Mesh ── */}
      {isCustom && customFloorShape ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
          <shapeGeometry args={[customFloorShape]} />
          <meshStandardMaterial
            color={floorColor}
            roughness={0.55}
            metalness={0.15}
            envMapIntensity={0.6}
            side={THREE.DoubleSide}
          />
        </mesh>
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
          <planeGeometry args={[W, L]} />
          <meshStandardMaterial
            color={floorColor}
            roughness={0.55}
            metalness={0.15}
            envMapIntensity={0.6}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* ── Ceiling (subtle click-through preview) ── */}
      {isCustom && customFloorShape ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, H, 0]} raycast={NOOP_RAYCAST}>
          <shapeGeometry args={[customFloorShape]} />
          <meshStandardMaterial
            color={wallColor}
            side={THREE.DoubleSide}
            transparent
            opacity={0.08}
            depthWrite={false}
            roughness={0.9}
          />
        </mesh>
      ) : (
        <mesh position={[0, H, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
          <planeGeometry args={[W, L]} />
          <meshStandardMaterial
            color={wallColor}
            side={THREE.DoubleSide}
            transparent
            opacity={0.08}
            depthWrite={false}
            roughness={0.9}
          />
        </mesh>
      )}

      {/* ── Dynamic Cutaway Walls & Baseboards ── */}
      {wallSegments.map((seg, i) => (
        <group key={seg.key} name={`wall-group-${seg.key}`}>
          <mesh
            ref={(el) => {
              wallMeshRefs.current[i] = el;
            }}
            name={`wall-mesh-${seg.key}`}
            position={[
              seg.midX + seg.nx * (WALL_THICKNESS / 2),
              H / 2,
              seg.midZ + seg.nz * (WALL_THICKNESS / 2),
            ]}
            rotation={[0, seg.rotY, 0]}
            receiveShadow
            castShadow
          >
            <boxGeometry args={[seg.length, H, WALL_THICKNESS]} />
            <meshStandardMaterial
              color={wallColor}
              roughness={0.88}
              metalness={0.02}
              side={THREE.DoubleSide}
            />
          </mesh>

          <mesh
            ref={(el) => {
              baseboardMeshRefs.current[i] = el;
            }}
            name={`baseboard-${seg.key}`}
            position={[
              seg.midX - seg.nx * 0.01,
              0.05,
              seg.midZ - seg.nz * 0.01,
            ]}
            rotation={[0, seg.rotY, 0]}
            receiveShadow
          >
            <boxGeometry args={[seg.length, 0.1, 0.018]} />
            <meshStandardMaterial color="#FAF9F6" roughness={0.7} metalness={0.05} />
          </mesh>
        </group>
      ))}

      {/* ── Rectangular Architectural Wireframe Edges (non-raycastable) ── */}
      {!isCustom && (
        <lineSegments position={[0, H / 2, 0]} geometry={boxEdgesGeometry} raycast={NOOP_RAYCAST}>
          <lineBasicMaterial color="#78716c" transparent opacity={0.22} />
        </lineSegments>
      )}

      {/* ── Door (fades proportionally with parent wall) ── */}
      {isCustom ? renderPolygonDoor() : renderRectDoor()}
    </group>
  );
}
