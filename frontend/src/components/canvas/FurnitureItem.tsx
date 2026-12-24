import { useMemo, useRef, useState, useEffect, useCallback, Suspense } from 'react';
import { useGLTF } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { FurnitureItem as FurnitureItemType } from '../../types/room';
import { useRoomStore } from '../../store/roomStore';
import { ProceduralFurnitureMesh } from './ProceduralFurnitureMesh';
import {
  GRID_SNAP_M,
  buildSolidObstacles,
  isNonCollidingFloorItem,
  resolveFurnitureMove,
  type SolidObstacle,
} from '../../utils/geometry';

interface FurnitureItemProps {
  item: FurnitureItemType;
}

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};

function RawGLTFModel({ item }: { item: FurnitureItemType }) {
  const glbUrl = useMemo(() => {
    if (item.glbUrl.startsWith('/data')) {
      return `${API_BASE}${item.glbUrl}`;
    }
    return item.glbUrl;
  }, [item.glbUrl]);

  const { scene } = useGLTF(glbUrl);

  const clonedScene = useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (item.colorTint && mesh.material) {
          const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
          mat.color = new THREE.Color(item.colorTint);
          mesh.material = mat;
        }
      }
    });
    return clone;
  }, [scene, item.colorTint]);

  return <primitive object={clonedScene} />;
}

/**
 * Crisp, thin amber architectural floor footprint outline for the selected object.
 * Non-raycastable and low-profile so it never obscures small items.
 */
function SelectionFootprint({
  width,
  depth,
  elevationOffset,
  blocked,
}: {
  width: number;
  depth: number;
  elevationOffset: number;
  blocked: boolean;
}) {
  const pad = 0.05;
  const fw = width + pad * 2;
  const fd = depth + pad * 2;
  const stroke = 0.018;
  const color = blocked ? '#ef4444' : '#e5a13d';
  const y = -elevationOffset + 0.014;

  return (
    <group position={[0, y, 0]} name="selection-footprint">
      {/* Subtle translucent floor fill */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.001, 0]} raycast={NOOP_RAYCAST} renderOrder={2}>
        <planeGeometry args={[fw, fd]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={blocked ? 0.14 : 0.07}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Four crisp thin perimeter strips (consistent thickness across all GPUs) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, fd / 2]} raycast={NOOP_RAYCAST} renderOrder={3}>
        <planeGeometry args={[fw + stroke, stroke]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -fd / 2]} raycast={NOOP_RAYCAST} renderOrder={3}>
        <planeGeometry args={[fw + stroke, stroke]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-fw / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={3}>
        <planeGeometry args={[stroke, fd + stroke]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[fw / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={3}>
        <planeGeometry args={[stroke, fd + stroke]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>

      {/* Subtle front-facing orientation tick along +Z */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.001, fd / 2 + stroke * 1.4]}
        raycast={NOOP_RAYCAST}
        renderOrder={3}
      >
        <planeGeometry args={[Math.min(0.14, fw * 0.25), stroke * 1.1]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

export function FurnitureItem({ item }: FurnitureItemProps) {
  const { camera, gl } = useThree();
  const selectedId = useRoomStore((s) => s.selectedId);
  const setSelectedId = useRoomStore((s) => s.setSelectedId);
  const updateFurnitureItem = useRoomStore((s) => s.updateFurnitureItem);
  const setIsDraggingGizmo = useRoomStore((s) => s.setIsDraggingGizmo);
  const markDragEnded = useRoomStore((s) => s.markDragEnded);

  const isSelected = selectedId === item.id;
  const groupRef = useRef<THREE.Group>(null);
  const [isBlocked, setIsBlocked] = useState(false);

  // Latest item ref so window drag listeners always see up-to-date dimensions/rotation
  const itemRef = useRef(item);
  itemRef.current = item;

  // Reusable math objects (zero GC allocations during 60fps drag)
  const raycasterRef = useRef(new THREE.Raycaster());
  const ndcRef = useRef(new THREE.Vector2());
  const dragPlaneRef = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
  const hitPointRef = useRef(new THREE.Vector3());

  // Drag session refs
  const isDraggingRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, z: 0 });
  const dragStartPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const lastValidXZRef = useRef<[number, number]>([0, 0]);
  const obstaclesRef = useRef<SolidObstacle[]>([]);
  const nonCollidingRef = useRef(false);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  // Sync Three.js transform when changed externally (undo/redo, inspector, shortcuts)
  useEffect(() => {
    if (groupRef.current && !isDraggingRef.current) {
      groupRef.current.position.set(item.position[0], item.position[1], item.position[2]);
      groupRef.current.rotation.set(0, item.rotationY, 0);
    }
  }, [item.position, item.rotationY]);

  const finishDrag = useCallback(() => {
    if (!isDraggingRef.current) return;

    cleanupListenersRef.current?.();
    cleanupListenersRef.current = null;

    isDraggingRef.current = false;
    setIsDraggingGizmo(false);
    setIsBlocked(false);
    markDragEnded();
    document.body.style.cursor = '';

    const curItem = itemRef.current;
    const [fx, fz] = lastValidXZRef.current;
    const [sx, sy, sz] = dragStartPosRef.current;

    if (Math.hypot(fx - sx, fz - sz) > 0.001) {
      updateFurnitureItem(
        curItem.id,
        {
          position: [Number(fx.toFixed(3)), sy, Number(fz.toFixed(3))],
        },
        { recordHistory: true, skipClamp: true },
      );
    }
  }, [markDragEnded, setIsDraggingGizmo, updateFurnitureItem]);

  // Ensure OrbitControls and window listeners are always cleaned up on unmount
  useEffect(() => {
    return () => {
      if (isDraggingRef.current) {
        cleanupListenersRef.current?.();
        cleanupListenersRef.current = null;
        isDraggingRef.current = false;
        useRoomStore.getState().setIsDraggingGizmo(false);
        document.body.style.cursor = '';
      }
    };
  }, []);

  const intersectDragPlane = useCallback(
    (clientX: number, clientY: number): THREE.Vector3 | null => {
      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndcRef.current.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycasterRef.current.setFromCamera(ndcRef.current, camera);
      const hit = raycasterRef.current.ray.intersectPlane(dragPlaneRef.current, hitPointRef.current);
      return hit ? hitPointRef.current : null;
    },
    [camera, gl],
  );

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    // Only drag on primary mouse button
    if (e.button !== 0) return;
    e.stopPropagation();

    setSelectedId(item.id);

    const store = useRoomStore.getState();
    const curItem = itemRef.current;
    const curX = groupRef.current ? groupRef.current.position.x : curItem.position[0];
    const curY = curItem.position[1];
    const curZ = groupRef.current ? groupRef.current.position.z : curItem.position[2];

    dragPlaneRef.current.set(new THREE.Vector3(0, 1, 0), -curY);
    const planeHit = intersectDragPlane(e.clientX, e.clientY);

    dragOffsetRef.current = planeHit
      ? { x: curX - planeHit.x, z: curZ - planeHit.z }
      : { x: curX - e.point.x, z: curZ - e.point.z };
    dragStartPosRef.current = [curX, curY, curZ];
    lastValidXZRef.current = [curX, curZ];

    const nonColliding = isNonCollidingFloorItem(curItem);
    nonCollidingRef.current = nonColliding;
    obstaclesRef.current = nonColliding
      ? []
      : buildSolidObstacles(store.manifest?.furniture ?? [], curItem.id);

    isDraggingRef.current = true;
    setIsDraggingGizmo(true);
    document.body.style.cursor = 'grabbing';

    const onWindowPointerMove = (ev: PointerEvent) => {
      if (!isDraggingRef.current || !groupRef.current) return;
      const hit = intersectDragPlane(ev.clientX, ev.clientY);
      if (!hit) return;

      const rawX = hit.x + dragOffsetRef.current.x;
      const rawZ = hit.z + dragOffsetRef.current.z;

      // 5 cm grid snap by default; hold Shift for free micro-positioning
      const targetX = ev.shiftKey ? rawX : Math.round(rawX / GRID_SNAP_M) * GRID_SNAP_M;
      const targetZ = ev.shiftKey ? rawZ : Math.round(rawZ / GRID_SNAP_M) * GRID_SNAP_M;

      const latestItem = itemRef.current;
      const roomDims = useRoomStore.getState().dimensions;

      const { position: resolved, blocked } = resolveFurnitureMove(
        lastValidXZRef.current,
        [targetX, targetZ],
        latestItem.dimensions[0],
        latestItem.dimensions[2],
        latestItem.rotationY,
        roomDims,
        obstaclesRef.current,
        nonCollidingRef.current,
      );

      lastValidXZRef.current = resolved;
      groupRef.current.position.set(resolved[0], dragStartPosRef.current[1], resolved[1]);
      setIsBlocked(blocked);
    };

    const onWindowPointerUp = () => {
      finishDrag();
    };

    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);
    window.addEventListener('blur', onWindowPointerUp);

    cleanupListenersRef.current = () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
      window.removeEventListener('blur', onWindowPointerUp);
    };
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (!isDraggingRef.current) {
      document.body.style.cursor = 'grab';
    }
  };

  const handlePointerOut = () => {
    if (!isDraggingRef.current) {
      document.body.style.cursor = '';
    }
  };

  const isTemplateMode = item.meshSource !== 'reconstruction';

  return (
    <group
      ref={groupRef}
      name={`furniture-${item.id}`}
      position={item.position}
      rotation={[0, item.rotationY, 0]}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* ── 3D Geometry ── */}
      {isTemplateMode ? (
        <ProceduralFurnitureMesh
          templateId={item.templateId}
          category={item.label}
          dimensions={item.dimensions}
          colorTint={item.colorTint || item.dominantColor}
          materialPreset={item.materialPreset}
          materialType={item.materialType}
        />
      ) : (
        <Suspense
          fallback={
            <ProceduralFurnitureMesh
              templateId={item.templateId}
              category={item.label}
              dimensions={item.dimensions}
              colorTint={item.colorTint || item.dominantColor}
              materialPreset={item.materialPreset}
              materialType={item.materialType}
            />
          }
        >
          <RawGLTFModel item={item} />
        </Suspense>
      )}

      {/* ── Crisp Thin Amber Floor Footprint Outline ── */}
      {isSelected && (
        <SelectionFootprint
          width={item.dimensions[0]}
          depth={item.dimensions[2]}
          elevationOffset={item.position[1]}
          blocked={isBlocked}
        />
      )}
    </group>
  );
}
