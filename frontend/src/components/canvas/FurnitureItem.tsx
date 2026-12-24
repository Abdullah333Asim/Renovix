import { useMemo, useRef, useState, useEffect, useCallback, Suspense } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { FurnitureItem as FurnitureItemType, WallAttachmentId } from '../../types/room';
import { useRoomStore } from '../../store/roomStore';
import { resolveItemPlacementMeta } from '../../catalog/furnitureCatalog';
import { ProceduralFurnitureMesh } from './ProceduralFurnitureMesh';
import { cloneCustomModelScene, getCustomModel } from '../../utils/customModelLoader';
import {
  GRID_SNAP_M,
  buildFloorObstaclesForSurfaceItem,
  buildSolidObstacles,
  buildStackedSiblingObstacles,
  findSupportingSurfaceAtRay,
  findSupportingSurfaceAtXZ,
  getSupportingParents,
  getWallObstaclesOnSegment,
  getWallSegmentById,
  getWallSegmentKey,
  isNonCollidingFloorItem,
  projectPointToWallSegment,
  raycastInteriorWallSegments,
  resolveFurnitureMove,
  resolveStackedSurfacePosition,
  resolveWallDragOnSegment,
  wallCoordsToWorld,
  type SolidObstacle,
} from '../../utils/geometry';
import { getWallCutawayState } from '../../utils/wallCutawayState';

interface FurnitureItemProps {
  item: FurnitureItemType;
}

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};
const DEFAULT_MESH_RAYCAST = THREE.Mesh.prototype.raycast;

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

function CustomGLBModel({ item }: { item: FurnitureItemType }) {
  const clonedScene = useMemo(() => {
    return cloneCustomModelScene(item.customModelId);
  }, [item.customModelId]);

  const baseDims = useMemo<[number, number, number]>(() => {
    if (item.customModelBaseDims && item.customModelBaseDims.every((n) => n > 1e-4)) {
      return item.customModelBaseDims;
    }
    const reg = getCustomModel(item.customModelId);
    if (reg) return reg.baseDimensions;
    return item.dimensions;
  }, [item.customModelBaseDims, item.customModelId, item.dimensions]);

  const scaleX = baseDims[0] > 1e-4 ? item.dimensions[0] / baseDims[0] : 1;
  const scaleY = baseDims[1] > 1e-4 ? item.dimensions[1] / baseDims[1] : 1;
  const scaleZ = baseDims[2] > 1e-4 ? item.dimensions[2] / baseDims[2] : 1;

  if (!clonedScene) {
    return (
      <mesh position={[0, item.dimensions[1] / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[item.dimensions[0], item.dimensions[1], item.dimensions[2]]} />
        <meshStandardMaterial color="#78716c" roughness={0.85} />
      </mesh>
    );
  }

  return (
    <group scale={[scaleX, scaleY, scaleZ]}>
      <primitive object={clonedScene} />
    </group>
  );
}

/**
 * Crisp, thin amber architectural floor/tabletop footprint outline for floor & surface items.
 */
function SelectionFootprint({
  width,
  depth,
  blocked,
}: {
  width: number;
  depth: number;
  blocked: boolean;
}) {
  const pad = 0.04;
  const fw = width + pad * 2;
  const fd = depth + pad * 2;
  const stroke = 0.016;
  const color = blocked ? '#ef4444' : '#e5a13d';
  const y = 0.013;

  return (
    <group position={[0, y, 0]} name="selection-footprint">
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

/**
 * Crisp, thin amber wall-plane frame for selected wall-mounted items.
 */
function SelectionWallFrame({
  width,
  height,
  depth,
  blocked,
}: {
  width: number;
  height: number;
  depth: number;
  blocked: boolean;
}) {
  const pad = 0.035;
  const fw = width + pad * 2;
  const fh = height + pad * 2;
  const stroke = 0.015;
  const color = blocked ? '#ef4444' : '#e5a13d';
  const z = -depth / 2 - 0.002;

  return (
    <group position={[0, 0, z]} name="selection-wall-frame">
      <mesh position={[0, fh / 2, 0]} raycast={NOOP_RAYCAST} renderOrder={4}>
        <planeGeometry args={[fw + stroke, stroke]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -fh / 2, 0]} raycast={NOOP_RAYCAST} renderOrder={4}>
        <planeGeometry args={[fw + stroke, stroke]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[-fw / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={4}>
        <planeGeometry args={[stroke, fh + stroke]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[fw / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={4}>
        <planeGeometry args={[stroke, fh + stroke]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/**
 * Subtle amber tabletop edge highlight shown on a supporting furniture surface
 * while a stackable item hovers over it.
 */
function StackTargetHighlight({
  width,
  height,
  depth,
}: {
  width: number;
  height: number;
  depth: number;
}) {
  const stroke = 0.018;
  const y = height + 0.007;

  return (
    <group position={[0, y, 0]} name="stack-target-highlight">
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.001, 0]} raycast={NOOP_RAYCAST} renderOrder={5}>
        <planeGeometry args={[width, depth]} />
        <meshBasicMaterial color="#e5a13d" transparent opacity={0.14} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, depth / 2]} raycast={NOOP_RAYCAST} renderOrder={6}>
        <planeGeometry args={[width + stroke, stroke]} />
        <meshBasicMaterial color="#f5b855" transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -depth / 2]} raycast={NOOP_RAYCAST} renderOrder={6}>
        <planeGeometry args={[width + stroke, stroke]} />
        <meshBasicMaterial color="#f5b855" transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-width / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={6}>
        <planeGeometry args={[stroke, depth + stroke]} />
        <meshBasicMaterial color="#f5b855" transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[width / 2, 0, 0]} raycast={NOOP_RAYCAST} renderOrder={6}>
        <planeGeometry args={[stroke, depth + stroke]} />
        <meshBasicMaterial color="#f5b855" transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

export function FurnitureItem({ item }: FurnitureItemProps) {
  const { camera, gl, scene } = useThree();
  const selectedId = useRoomStore((s) => s.selectedId);
  const setSelectedId = useRoomStore((s) => s.setSelectedId);
  const updateFurnitureItem = useRoomStore((s) => s.updateFurnitureItem);
  const setIsDraggingGizmo = useRoomStore((s) => s.setIsDraggingGizmo);
  const hoveredStackParentId = useRoomStore((s) => s.hoveredStackParentId);
  const setHoveredStackParentId = useRoomStore((s) => s.setHoveredStackParentId);
  const markDragEnded = useRoomStore((s) => s.markDragEnded);

  const placementMeta = useMemo(() => resolveItemPlacementMeta(item), [item]);
  const isWallItem = placementMeta.placementType === 'wall';
  const isSurfaceItem = placementMeta.placementType === 'surface';
  const isSelected = selectedId === item.id;
  const isStackTarget = hoveredStackParentId === item.id;

  const groupRef = useRef<THREE.Group>(null);
  const meshGroupRef = useRef<THREE.Group>(null);
  const [isBlocked, setIsBlocked] = useState(false);

  const itemRef = useRef(item);
  itemRef.current = item;

  // Reusable math objects (zero allocations inside 60fps pointermove)
  const raycasterRef = useRef(new THREE.Raycaster());
  const ndcRef = useRef(new THREE.Vector2());
  const dragPlaneRef = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
  const hitPointRef = useRef(new THREE.Vector3());

  // Drag session refs
  const isDraggingRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, z: 0 });
  const dragStartPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const lastValidPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const activeWallIdRef = useRef<WallAttachmentId | undefined>(item.attachedWall);
  const liveWallKeyRef = useRef<string | null>(null);
  const activeParentIdRef = useRef<string | null>(item.parentId ?? null);
  const lastWallOpacityRef = useRef<number>(-1);
  const lastWallClickThroughRef = useRef<boolean>(false);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  // Keep Three.js transform synced when updated externally (undo/redo, inspector, shortcuts)
  useEffect(() => {
    if (groupRef.current && !isDraggingRef.current) {
      groupRef.current.position.set(item.position[0], item.position[1], item.position[2]);
      groupRef.current.rotation.set(0, item.rotationY, 0);
      activeWallIdRef.current = item.attachedWall;
      activeParentIdRef.current = item.parentId ?? null;
    }
  }, [item.position, item.rotationY, item.attachedWall, item.parentId]);

  // Reset cached opacity signature when template/material swaps so cutaway sync re-applies cleanly
  useEffect(() => {
    lastWallOpacityRef.current = -1;
  }, [item.templateId, item.materialPreset, item.colorTint]);

  // Sync wall-mounted item opacity & click-through state with its parent cutaway wall
  useFrame(() => {
    if (!isWallItem || !meshGroupRef.current) return;

    const roomDims = useRoomStore.getState().dimensions;
    const wallKey =
      (isDraggingRef.current && liveWallKeyRef.current) ||
      getWallSegmentKey(itemRef.current.attachedWall, roomDims);

    const wallState = wallKey ? getWallCutawayState(wallKey) : undefined;
    const targetOpacity = wallState ? wallState.opacity : 1.0;
    const clickThrough = wallState ? wallState.clickThrough : false;

    if (
      Math.abs(targetOpacity - lastWallOpacityRef.current) < 0.002 &&
      clickThrough === lastWallClickThroughRef.current
    ) {
      return;
    }

    lastWallOpacityRef.current = targetOpacity;
    lastWallClickThroughRef.current = clickThrough;

    const isFullyOpaque = targetOpacity >= 0.995;

    meshGroupRef.current.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      const mat = mesh.material as THREE.Material & {
        opacity: number;
        transparent: boolean;
        depthWrite: boolean;
      };
      if (mat && typeof mat.opacity === 'number') {
        if (typeof mesh.userData.baseOpacity !== 'number') {
          mesh.userData.baseOpacity = mat.opacity;
          mesh.userData.baseTransparent = mat.transparent;
        }
        const baseOpacity = mesh.userData.baseOpacity as number;
        const baseTransparent = Boolean(mesh.userData.baseTransparent);
        const effOpacity = baseOpacity * targetOpacity;
        const wantTransparent = baseTransparent || !isFullyOpaque;

        if (mat.transparent !== wantTransparent) {
          mat.transparent = wantTransparent;
          mat.needsUpdate = true;
        }
        mat.opacity = effOpacity;
        mat.depthWrite = !baseTransparent && targetOpacity >= 0.85;
      }

      mesh.renderOrder = isFullyOpaque ? 0 : 11;
      mesh.castShadow = !clickThrough;
      // Never block dragging while this item itself is being dragged
      mesh.raycast = clickThrough && !isDraggingRef.current ? NOOP_RAYCAST : DEFAULT_MESH_RAYCAST;
    });
  });

  // Clean up window listeners & OrbitControls guard on unmount
  useEffect(() => {
    return () => {
      if (isDraggingRef.current) {
        cleanupListenersRef.current?.();
        cleanupListenersRef.current = null;
        isDraggingRef.current = false;
        const st = useRoomStore.getState();
        st.setIsDraggingGizmo(false);
        st.setHoveredStackParentId(null);
        document.body.style.cursor = '';
      }
    };
  }, []);

  const buildRayFromClient = useCallback(
    (clientX: number, clientY: number): { origin: [number, number, number]; dir: [number, number, number] } | null => {
      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndcRef.current.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycasterRef.current.setFromCamera(ndcRef.current, camera);
      const { origin, direction } = raycasterRef.current.ray;
      return {
        origin: [origin.x, origin.y, origin.z],
        dir: [direction.x, direction.y, direction.z],
      };
    },
    [camera, gl],
  );

  const intersectHorizontalPlane = useCallback(
    (clientX: number, clientY: number, planeY: number): THREE.Vector3 | null => {
      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndcRef.current.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycasterRef.current.setFromCamera(ndcRef.current, camera);
      dragPlaneRef.current.set(new THREE.Vector3(0, 1, 0), -planeY);
      const hit = raycasterRef.current.ray.intersectPlane(dragPlaneRef.current, hitPointRef.current);
      return hit ? hitPointRef.current : null;
    },
    [camera, gl],
  );

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    setSelectedId(item.id);

    const store = useRoomStore.getState();
    const curItem = itemRef.current;
    const roomDims = store.dimensions;
    const allFurniture = store.manifest?.furniture ?? [];
    const curX = groupRef.current ? groupRef.current.position.x : curItem.position[0];
    const curY = groupRef.current ? groupRef.current.position.y : curItem.position[1];
    const curZ = groupRef.current ? groupRef.current.position.z : curItem.position[2];

    dragStartPosRef.current = [curX, curY, curZ];
    lastValidPosRef.current = [curX, curY, curZ];
    isDraggingRef.current = true;
    setIsDraggingGizmo(true);
    document.body.style.cursor = 'grabbing';

    // ── MODE 1: WALL-MOUNTED DRAG ─────────────────────────────────────────────
    if (isWallItem) {
      const startWallId = curItem.attachedWall;
      activeWallIdRef.current = startWallId;
      const startSeg = getWallSegmentById(startWallId, roomDims);
      liveWallKeyRef.current = startSeg?.key ?? null;

      let curU = startSeg ? projectPointToWallSegment(curX, curZ, startSeg) : 0;
      let curWallY = curY;
      let uOffset = 0;
      let yOffset = 0;
      let currentRotY = curItem.rotationY;

      const startRay = buildRayFromClient(e.clientX, e.clientY);
      if (startRay && startSeg) {
        const startHit = raycastInteriorWallSegments(
          startRay.origin,
          startRay.dir,
          roomDims,
          startSeg.id,
        );
        if (startHit && startHit.segment.id === startSeg.id) {
          uOffset = curU - startHit.u;
          yOffset = curWallY - startHit.y;
        }
      }

      const onWallPointerMove = (ev: PointerEvent) => {
        if (!isDraggingRef.current || !groupRef.current) return;
        const ray = buildRayFromClient(ev.clientX, ev.clientY);
        if (!ray) return;

        const latestStore = useRoomStore.getState();
        const latestDims = latestStore.dimensions;
        const latestItems = latestStore.manifest?.furniture ?? [];
        const latestItem = itemRef.current;

        const hit = raycastInteriorWallSegments(
          ray.origin,
          ray.dir,
          latestDims,
          activeWallIdRef.current,
        );
        if (!hit) return;

        // If dragged smoothly around a corner onto an adjacent wall, center cleanly on cursor
        const switchedWall = hit.segment.id !== activeWallIdRef.current;
        if (switchedWall) {
          uOffset = 0;
          activeWallIdRef.current = hit.segment.id;
          liveWallKeyRef.current = hit.segment.key;
          curU = hit.u;
        }

        const rawU = hit.u + uOffset;
        const rawY = hit.y + yOffset;
        const targetU = ev.shiftKey ? rawU : Math.round(rawU / GRID_SNAP_M) * GRID_SNAP_M;
        const targetY = ev.shiftKey ? rawY : Math.round(rawY / GRID_SNAP_M) * GRID_SNAP_M;

        const wallObs = getWallObstaclesOnSegment(latestItems, hit.segment, latestItem.id);
        const resolved = resolveWallDragOnSegment(
          curU,
          curWallY,
          targetU,
          targetY,
          latestItem.dimensions,
          hit.segment,
          latestDims,
          wallObs,
        );

        curU = resolved.u;
        curWallY = resolved.y;
        currentRotY = hit.segment.mountRotY;

        const worldPos = wallCoordsToWorld(
          hit.segment,
          resolved.u,
          resolved.y,
          latestItem.dimensions[2],
        );
        lastValidPosRef.current = worldPos;
        groupRef.current.position.set(worldPos[0], worldPos[1], worldPos[2]);
        groupRef.current.rotation.set(0, currentRotY, 0);
        setIsBlocked(resolved.blocked);
      };

      const finishWallDrag = () => {
        if (!isDraggingRef.current) return;
        cleanupListenersRef.current?.();
        cleanupListenersRef.current = null;
        isDraggingRef.current = false;
        liveWallKeyRef.current = null;
        setIsDraggingGizmo(false);
        setIsBlocked(false);
        markDragEnded();
        document.body.style.cursor = '';

        const [fx, fy, fz] = lastValidPosRef.current;
        const [sx, sy, sz] = dragStartPosRef.current;
        const moved =
          Math.hypot(fx - sx, fy - sy, fz - sz) > 0.001 ||
          activeWallIdRef.current !== startWallId;

        if (moved) {
          updateFurnitureItem(
            itemRef.current.id,
            {
              position: [fx, fy, fz],
              rotationY: currentRotY,
              attachedWall: activeWallIdRef.current,
            },
            { recordHistory: true, skipClamp: true },
          );
        }
      };

      window.addEventListener('pointermove', onWallPointerMove);
      window.addEventListener('pointerup', finishWallDrag);
      window.addEventListener('pointercancel', finishWallDrag);
      window.addEventListener('blur', finishWallDrag);

      cleanupListenersRef.current = () => {
        window.removeEventListener('pointermove', onWallPointerMove);
        window.removeEventListener('pointerup', finishWallDrag);
        window.removeEventListener('pointercancel', finishWallDrag);
        window.removeEventListener('blur', finishWallDrag);
      };
      return;
    }

    // ── MODE 2: STACKABLE SURFACE DRAG ────────────────────────────────────────
    if (isSurfaceItem) {
      const startParentId = curItem.parentId ?? null;
      activeParentIdRef.current = startParentId;

      const supportingParents = getSupportingParents(allFurniture, curItem.id);
      const floorObstacles = buildFloorObstaclesForSurfaceItem(allFurniture, curItem.id);

      const startPlaneHit = intersectHorizontalPlane(e.clientX, e.clientY, curY);
      dragOffsetRef.current = startPlaneHit
        ? { x: curX - startPlaneHit.x, z: curZ - startPlaneHit.z }
        : { x: 0, z: 0 };

      let lastHoveredId: string | null = null;

      const onSurfacePointerMove = (ev: PointerEvent) => {
        if (!isDraggingRef.current || !groupRef.current) return;
        const ray = buildRayFromClient(ev.clientX, ev.clientY);
        if (!ray) return;

        const latestStore = useRoomStore.getState();
        const latestDims = latestStore.dimensions;
        const latestItems = latestStore.manifest?.furniture ?? [];
        const latestItem = itemRef.current;

        // 1. Raycast elevated tabletop planes first for parallax-free snapping
        const raySurfaceHit = findSupportingSurfaceAtRay(ray.origin, ray.dir, supportingParents);

        let targetParent = raySurfaceHit?.parent ?? null;
        let rawXZ: [number, number] | null = null;

        if (raySurfaceHit) {
          const sameStartParent = raySurfaceHit.parent.id === startParentId;
          rawXZ = [
            raySurfaceHit.hitXZ[0] + (sameStartParent ? dragOffsetRef.current.x : 0),
            raySurfaceHit.hitXZ[1] + (sameStartParent ? dragOffsetRef.current.z : 0),
          ];
        } else {
          const floorHit = intersectHorizontalPlane(ev.clientX, ev.clientY, 0);
          if (!floorHit) return;
          const useOffset = startParentId === null;
          rawXZ = [
            floorHit.x + (useOffset ? dragOffsetRef.current.x : 0),
            floorHit.z + (useOffset ? dragOffsetRef.current.z : 0),
          ];

          // Also snap onto tabletop if sliding horizontally over a supporting surface
          const xzParent = findSupportingSurfaceAtXZ(rawXZ, supportingParents, 0.01);
          if (xzParent) {
            targetParent = xzParent;
          }
        }

        const targetX = ev.shiftKey ? rawXZ[0] : Math.round(rawXZ[0] / GRID_SNAP_M) * GRID_SNAP_M;
        const targetZ = ev.shiftKey ? rawXZ[1] : Math.round(rawXZ[1] / GRID_SNAP_M) * GRID_SNAP_M;

        if (targetParent) {
          const siblingObs = buildStackedSiblingObstacles(latestItems, targetParent.id, latestItem.id);
          const stacked = resolveStackedSurfacePosition(
            [lastValidPosRef.current[0], lastValidPosRef.current[2]],
            [targetX, targetZ],
            latestItem.dimensions[0],
            latestItem.dimensions[2],
            latestItem.rotationY,
            targetParent,
            siblingObs,
          );

          activeParentIdRef.current = targetParent.id;
          lastValidPosRef.current = stacked.position;
          groupRef.current.position.set(
            stacked.position[0],
            stacked.position[1],
            stacked.position[2],
          );
          setIsBlocked(stacked.blocked);

          if (lastHoveredId !== targetParent.id) {
            lastHoveredId = targetParent.id;
            setHoveredStackParentId(targetParent.id);
          }
        } else {
          const resolved = resolveFurnitureMove(
            [lastValidPosRef.current[0], lastValidPosRef.current[2]],
            [targetX, targetZ],
            latestItem.dimensions[0],
            latestItem.dimensions[2],
            latestItem.rotationY,
            latestDims,
            floorObstacles,
            false,
          );

          activeParentIdRef.current = null;
          lastValidPosRef.current = [resolved.position[0], 0, resolved.position[1]];
          groupRef.current.position.set(resolved.position[0], 0, resolved.position[1]);
          setIsBlocked(resolved.blocked);

          if (lastHoveredId !== null) {
            lastHoveredId = null;
            setHoveredStackParentId(null);
          }
        }
      };

      const finishSurfaceDrag = () => {
        if (!isDraggingRef.current) return;
        cleanupListenersRef.current?.();
        cleanupListenersRef.current = null;
        isDraggingRef.current = false;
        setIsDraggingGizmo(false);
        setHoveredStackParentId(null);
        setIsBlocked(false);
        markDragEnded();
        document.body.style.cursor = '';

        const [fx, fy, fz] = lastValidPosRef.current;
        const [sx, sy, sz] = dragStartPosRef.current;
        const changed =
          Math.hypot(fx - sx, fy - sy, fz - sz) > 0.001 ||
          activeParentIdRef.current !== startParentId;

        if (changed) {
          updateFurnitureItem(
            itemRef.current.id,
            {
              position: [Number(fx.toFixed(3)), Number(fy.toFixed(3)), Number(fz.toFixed(3))],
              parentId: activeParentIdRef.current,
            },
            { recordHistory: true, skipClamp: true },
          );
        }
      };

      window.addEventListener('pointermove', onSurfacePointerMove);
      window.addEventListener('pointerup', finishSurfaceDrag);
      window.addEventListener('pointercancel', finishSurfaceDrag);
      window.addEventListener('blur', finishSurfaceDrag);

      cleanupListenersRef.current = () => {
        window.removeEventListener('pointermove', onSurfacePointerMove);
        window.removeEventListener('pointerup', finishSurfaceDrag);
        window.removeEventListener('pointercancel', finishSurfaceDrag);
        window.removeEventListener('blur', finishSurfaceDrag);
      };
      return;
    }

    // ── MODE 3: FLOOR ITEM DRAG (WITH LIVE 60FPS STACKED CHILDREN) ────────────
    const planeHit = intersectHorizontalPlane(e.clientX, e.clientY, curY);
    dragOffsetRef.current = planeHit
      ? { x: curX - planeHit.x, z: curZ - planeHit.z }
      : { x: curX - e.point.x, z: curZ - e.point.z };

    const nonColliding = isNonCollidingFloorItem(curItem);
    const obstacles: SolidObstacle[] = nonColliding
      ? []
      : buildSolidObstacles(allFurniture, curItem.id);

    // Grab stacked children's Three.js groups so they glide seamlessly with the parent at 60fps
    const childDragRefs = allFurniture
      .filter((c) => c.parentId === curItem.id)
      .map((c) => ({
        obj: scene.getObjectByName(`furniture-${c.id}`),
        startPos: [c.position[0], c.position[1], c.position[2]] as [number, number, number],
      }))
      .filter((entry) => Boolean(entry.obj));

    const onFloorPointerMove = (ev: PointerEvent) => {
      if (!isDraggingRef.current || !groupRef.current) return;
      const hit = intersectHorizontalPlane(ev.clientX, ev.clientY, dragStartPosRef.current[1]);
      if (!hit) return;

      const rawX = hit.x + dragOffsetRef.current.x;
      const rawZ = hit.z + dragOffsetRef.current.z;

      const targetX = ev.shiftKey ? rawX : Math.round(rawX / GRID_SNAP_M) * GRID_SNAP_M;
      const targetZ = ev.shiftKey ? rawZ : Math.round(rawZ / GRID_SNAP_M) * GRID_SNAP_M;

      const latestItem = itemRef.current;
      const latestDims = useRoomStore.getState().dimensions;

      const { position: resolved, blocked } = resolveFurnitureMove(
        [lastValidPosRef.current[0], lastValidPosRef.current[2]],
        [targetX, targetZ],
        latestItem.dimensions[0],
        latestItem.dimensions[2],
        latestItem.rotationY,
        latestDims,
        obstacles,
        nonColliding,
      );

      lastValidPosRef.current = [resolved[0], dragStartPosRef.current[1], resolved[1]];
      groupRef.current.position.set(resolved[0], dragStartPosRef.current[1], resolved[1]);

      // Move any stacked children in lockstep at 60fps
      const dx = resolved[0] - dragStartPosRef.current[0];
      const dz = resolved[1] - dragStartPosRef.current[2];
      for (let i = 0; i < childDragRefs.length; i++) {
        const entry = childDragRefs[i];
        entry.obj?.position.set(entry.startPos[0] + dx, entry.startPos[1], entry.startPos[2] + dz);
      }

      setIsBlocked(blocked);
    };

    const finishFloorDrag = () => {
      if (!isDraggingRef.current) return;
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
      isDraggingRef.current = false;
      setIsDraggingGizmo(false);
      setIsBlocked(false);
      markDragEnded();
      document.body.style.cursor = '';

      const [fx, fy, fz] = lastValidPosRef.current;
      const [sx, , sz] = dragStartPosRef.current;

      if (Math.hypot(fx - sx, fz - sz) > 0.001) {
        updateFurnitureItem(
          itemRef.current.id,
          {
            position: [Number(fx.toFixed(3)), fy, Number(fz.toFixed(3))],
          },
          { recordHistory: true, skipClamp: true },
        );
      }
    };

    window.addEventListener('pointermove', onFloorPointerMove);
    window.addEventListener('pointerup', finishFloorDrag);
    window.addEventListener('pointercancel', finishFloorDrag);
    window.addEventListener('blur', finishFloorDrag);

    cleanupListenersRef.current = () => {
      window.removeEventListener('pointermove', onFloorPointerMove);
      window.removeEventListener('pointerup', finishFloorDrag);
      window.removeEventListener('pointercancel', finishFloorDrag);
      window.removeEventListener('blur', finishFloorDrag);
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

  const isCustomGlb = Boolean(item.isCustomModel && item.customModelId);
  const isTemplateMode = !isCustomGlb && item.meshSource !== 'reconstruction';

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
      {/* ── 3D Mesh Content (cutaway synced for wall-mounted items) ── */}
      <group ref={meshGroupRef}>
        {isCustomGlb ? (
          <CustomGLBModel item={item} />
        ) : isTemplateMode ? (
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
      </group>

      {/* ── Tactile Tabletop Highlight When Hovering a Stackable Item Over This Surface ── */}
      {isStackTarget && placementMeta.supportsStacking && (
        <StackTargetHighlight
          width={item.dimensions[0]}
          height={item.dimensions[1]}
          depth={item.dimensions[2]}
        />
      )}

      {/* ── Selection Outline (Wall Frame for wall items; Footprint for floor/surface items) ── */}
      {isSelected &&
        (isWallItem ? (
          <SelectionWallFrame
            width={item.dimensions[0]}
            height={item.dimensions[1]}
            depth={item.dimensions[2]}
            blocked={isBlocked}
          />
        ) : (
          <SelectionFootprint
            width={item.dimensions[0]}
            depth={item.dimensions[2]}
            blocked={isBlocked}
          />
        ))}
    </group>
  );
}
