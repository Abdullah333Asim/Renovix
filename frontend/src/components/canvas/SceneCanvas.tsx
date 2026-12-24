import { Suspense, useEffect, useMemo, useState, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  OrbitControls,
  Environment,
  ContactShadows,
  Preload,
  Html,
  useProgress,
} from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { RoomShell } from './RoomShell';
import { FloorGrid } from './FloorGrid';
import { FurnitureItem } from './FurnitureItem';
import { useRoomStore } from '../../store/roomStore';
import type { RoomDimensions } from '../../types/room';
import { getTemplateById, resolveItemPlacementMeta } from '../../catalog/furnitureCatalog';
import {
  GRID_SNAP_M,
  clampToPolygon,
  findSupportingSurfaceAtRay,
  getSupportingParents,
  getSupportingSurfaceTopY,
  raycastInteriorWallSegments,
  wallCoordsToWorld,
} from '../../utils/geometry';

function Loader() {
  const { progress } = useProgress();
  return (
    <Html center>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
          color: 'white',
        }}
      >
        <div
          style={{
            width: 160,
            height: 3,
            background: 'rgba(255,255,255,0.15)',
            borderRadius: 100,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${progress}%`,
              height: '100%',
              background: '#e5a13d',
              transition: 'width 0.3s',
            }}
          />
        </div>
        <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>
          {Math.round(progress)}%
        </span>
      </div>
    </Html>
  );
}

function CameraRig({ dimensions }: { dimensions: RoomDimensions }) {
  const { widthM, lengthM, heightM } = dimensions;
  const cameraMode = useRoomStore((s) => s.cameraMode);
  const isDraggingGizmo = useRoomStore((s) => s.isDraggingGizmo);
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();

  useEffect(() => {
    if (!controlsRef.current) return;
    if (cameraMode === 'top_down') {
      const topY = Math.max(widthM, lengthM) * 1.6;
      camera.position.set(0, topY, 0.001);
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    } else if (cameraMode === 'walkthrough') {
      camera.position.set(0, 1.6, lengthM / 2 - 0.4);
      controlsRef.current.target.set(0, 1.4, 0);
      controlsRef.current.update();
    } else {
      camera.position.set(widthM * 0.8, heightM * 0.9, lengthM * 1.2);
      controlsRef.current.target.set(0, heightM / 3, 0);
      controlsRef.current.update();
    }
  }, [cameraMode, widthM, lengthM, heightM, camera]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enablePan
      enableZoom
      enableRotate={cameraMode !== 'top_down'}
      minDistance={0.5}
      maxDistance={Math.max(widthM, lengthM, heightM) * 4}
      maxPolarAngle={cameraMode === 'top_down' ? 0.02 : Math.PI / 2 - 0.05}
      minPolarAngle={cameraMode === 'top_down' ? 0 : 0.05}
      target={[0, heightM / 3, 0]}
      dampingFactor={0.08}
      enableDamping
      enabled={!isDraggingGizmo}
    />
  );
}

function SceneLighting({
  dimensions,
  layoutSignature,
}: {
  dimensions: RoomDimensions;
  layoutSignature: string;
}) {
  const { widthM, lengthM, heightM } = dimensions;
  const keyLightRef = useRef<THREE.DirectionalLight>(null);

  const maxSpan = Math.max(widthM, lengthM, heightM);
  const shadowFrustum = Math.max(3.2, maxSpan * 0.85 + 0.9);
  const shadowFar = maxSpan * 4 + 8;

  // Keep directional shadow camera frustum tightly fitted whenever room resizes
  useEffect(() => {
    const light = keyLightRef.current;
    if (!light) return;
    const cam = light.shadow.camera;
    cam.left = -shadowFrustum;
    cam.right = shadowFrustum;
    cam.top = shadowFrustum;
    cam.bottom = -shadowFrustum;
    cam.near = 0.5;
    cam.far = shadowFar;
    cam.updateProjectionMatrix();
    light.shadow.needsUpdate = true;
  }, [shadowFrustum, shadowFar, widthM, lengthM, heightM]);

  return (
    <>
      {/* Soft warm architectural hemisphere fill */}
      <hemisphereLight args={['#fffcf5', '#2c2825', 0.85]} />

      {/* Subtle warm ambient bounce to prevent harsh black creases */}
      <ambientLight intensity={0.18} color="#fff9f0" />

      {/* Single soft-shadow directional studio key light with tight room frustum */}
      <directionalLight
        ref={keyLightRef}
        position={[widthM * 0.85 + 1.8, heightM * 1.9 + 1.5, lengthM * 0.75 + 1.6]}
        intensity={1.55}
        color="#fff8ec"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-shadowFrustum}
        shadow-camera-right={shadowFrustum}
        shadow-camera-top={shadowFrustum}
        shadow-camera-bottom={-shadowFrustum}
        shadow-camera-near={0.5}
        shadow-camera-far={shadowFar}
        shadow-bias={-0.00035}
        shadow-normalBias={0.025}
        shadow-radius={3}
      />

      {/* Subtle opposite fill light (shadowless) for crisp bevel/cushion separation */}
      <directionalLight
        position={[-widthM - 1.5, heightM * 1.15, -lengthM - 1.2]}
        intensity={0.32}
        color="#e9eff8"
      />

      {/* Low-cost baked floor ambient grounding (re-bakes 1 frame on layout commit, 0 cost during orbit/drag) */}
      <ContactShadows
        position={[0, 0.0018, 0]}
        opacity={0.34}
        scale={Math.max(widthM, lengthM) * 1.38}
        blur={2.2}
        far={0.95}
        color="#1f1a16"
        resolution={256}
        frames={1}
        name={`contact-shadows-${layoutSignature.length}`}
      />
    </>
  );
}

function CanvasDropHandler() {
  const { camera, gl } = useThree();
  const dimensions = useRoomStore((s) => s.dimensions);
  const addFurnitureItem = useRoomStore((s) => s.addFurnitureItem);
  const [dragCursor, setDragCursor] = useState<[number, number, number] | null>(null);

  useEffect(() => {
    const canvasEl = gl.domElement;

    const buildDropRay = (e: DragEvent) => {
      const rect = canvasEl.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, camera);
      return raycaster;
    };

    const projectToFloor = (e: DragEvent): [number, number] | null => {
      const raycaster = buildDropRay(e);
      const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const intersection = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(groundPlane, intersection)) return null;

      let cx = e.shiftKey ? intersection.x : Math.round(intersection.x / GRID_SNAP_M) * GRID_SNAP_M;
      let cz = e.shiftKey ? intersection.z : Math.round(intersection.z / GRID_SNAP_M) * GRID_SNAP_M;

      const { widthM, lengthM, shapeType, polygonVertices } = dimensions;
      if (shapeType === 'custom_polygon' && polygonVertices && polygonVertices.length >= 3) {
        [cx, cz] = clampToPolygon([cx, cz], polygonVertices);
      } else {
        cx = Math.max(-widthM / 2 + 0.1, Math.min(widthM / 2 - 0.1, cx));
        cz = Math.max(-lengthM / 2 + 0.1, Math.min(lengthM / 2 - 0.1, cz));
      }
      return [cx, cz];
    };

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
      const pt = projectToFloor(e);
      if (pt) {
        setDragCursor([pt[0], 0.02, pt[1]]);
      }
    };

    const handleDragLeave = () => {
      setDragCursor(null);
    };

    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      setDragCursor(null);

      const templateId =
        e.dataTransfer?.getData('application/renovix-template') ||
        e.dataTransfer?.getData('text/plain');

      if (!templateId) return;

      const template = getTemplateById(templateId);
      const raycaster = buildDropRay(e);
      const { origin, direction } = raycaster.ray;
      const rayOrigin: [number, number, number] = [origin.x, origin.y, origin.z];
      const rayDir: [number, number, number] = [direction.x, direction.y, direction.z];

      // 1. Wall-mounted drop: attach directly to the hit interior wall
      if (template?.placementType === 'wall') {
        const wallHit = raycastInteriorWallSegments(rayOrigin, rayDir, dimensions);
        if (wallHit) {
          const pos = wallCoordsToWorld(
            wallHit.segment,
            wallHit.u,
            template.defaultMountHeight ?? wallHit.y,
            template.defaultDimensions[2],
          );
          addFurnitureItem(templateId, pos, { attachedWall: wallHit.segment.id });
          return;
        }
        const floorPt = projectToFloor(e);
        addFurnitureItem(
          templateId,
          floorPt ? [floorPt[0], template.defaultMountHeight ?? 1.45, floorPt[1]] : undefined,
        );
        return;
      }

      // 2. Stackable surface drop: snap onto any supporting tabletop under the cursor
      if (template?.placementType === 'surface') {
        const existing = useRoomStore.getState().manifest?.furniture ?? [];
        const supportingParents = getSupportingParents(existing);
        const surfaceHit = findSupportingSurfaceAtRay(rayOrigin, rayDir, supportingParents);
        if (surfaceHit) {
          const topY = getSupportingSurfaceTopY(surfaceHit.parent);
          addFurnitureItem(
            templateId,
            [surfaceHit.hitXZ[0], topY, surfaceHit.hitXZ[1]],
            { parentId: surfaceHit.parent.id },
          );
          return;
        }
      }

      // 3. Floor item drop
      const pt = projectToFloor(e);
      if (pt) {
        addFurnitureItem(templateId, [pt[0], 0, pt[1]]);
      } else {
        addFurnitureItem(templateId, [0, 0, 0]);
      }
    };

    canvasEl.addEventListener('dragover', handleDragOver);
    canvasEl.addEventListener('dragleave', handleDragLeave);
    canvasEl.addEventListener('drop', handleDrop);

    return () => {
      canvasEl.removeEventListener('dragover', handleDragOver);
      canvasEl.removeEventListener('dragleave', handleDragLeave);
      canvasEl.removeEventListener('drop', handleDrop);
    };
  }, [camera, gl, dimensions, addFurnitureItem]);

  if (!dragCursor) return null;

  return (
    <group position={dragCursor}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.22, 0.28, 32]} />
        <meshBasicMaterial color="#e5a13d" transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.21, 32]} />
        <meshBasicMaterial color="#e5a13d" transparent opacity={0.16} depthWrite={false} />
      </mesh>
    </group>
  );
}

function SceneExporterBridge() {
  const { scene } = useThree();
  useEffect(() => {
    (window as unknown as { __renovix_three_scene?: THREE.Scene }).__renovix_three_scene = scene;
  }, [scene]);
  return null;
}

/**
 * Global keyboard shortcuts for furniture editing & undo/redo:
 * - R / E: Rotate +15° | Shift+R / Q: Rotate -15° (floor & surface items)
 * - Delete / Backspace: Remove selected item
 * - Escape: Deselect item
 * - Ctrl+Z / Cmd+Z: Undo | Ctrl+Y / Ctrl+Shift+Z / Cmd+Shift+Z: Redo
 */
function useStudioKeyboardShortcuts() {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('.fp-modal-backdrop') || document.querySelector('dialog[open]')) {
        return;
      }

      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      const isTextInput =
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tag === 'INPUT' &&
          ['text', 'number', 'search', 'email', 'password', 'url', 'range'].includes(
            (active as HTMLInputElement).type,
          ));

      if (e.key === 'Escape') {
        if (isTextInput && active) {
          active.blur();
          return;
        }
        const { selectedId, setSelectedId } = useRoomStore.getState();
        if (selectedId) {
          setSelectedId(null);
        }
        return;
      }

      if (isTextInput) return;

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          useRoomStore.getState().redo();
        } else {
          useRoomStore.getState().undo();
        }
        return;
      }

      if (mod && key === 'y') {
        e.preventDefault();
        useRoomStore.getState().redo();
        return;
      }

      if (mod || e.altKey) return;

      const state = useRoomStore.getState();
      const { selectedId, manifest } = state;
      if (!selectedId || !manifest) return;

      const selectedItem = manifest.furniture.find((f) => f.id === selectedId);
      if (!selectedItem) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        state.removeFurnitureItem(selectedId);
        return;
      }

      // Wall-mounted items always stay oriented flush inward from their attached wall
      const meta = resolveItemPlacementMeta(selectedItem);
      if (meta.placementType === 'wall') return;

      const step = Math.PI / 12; // 15°
      const isR = key === 'r' || e.code === 'KeyR';
      const isE = key === 'e' || e.code === 'KeyE';
      const isQ = key === 'q' || e.code === 'KeyQ';

      if ((isR && !e.shiftKey) || isE) {
        e.preventDefault();
        state.updateFurnitureItem(selectedId, {
          rotationY: selectedItem.rotationY + step,
        });
        return;
      }

      if ((isR && e.shiftKey) || isQ) {
        e.preventDefault();
        state.updateFurnitureItem(selectedId, {
          rotationY: selectedItem.rotationY - step,
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}

export function SceneCanvas({
  canvasRef,
}: {
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
}) {
  const dimensions = useRoomStore((s) => s.dimensions);
  const manifest = useRoomStore((s) => s.manifest);

  useStudioKeyboardShortcuts();

  // Lightweight layout signature so ContactShadows (frames={1}) rebakes cleanly
  // after furniture commits/resizes without running per-frame during 60fps orbit/drag
  const layoutSignature = useMemo(() => {
    const items = manifest?.furniture ?? [];
    return items
      .map(
        (f) =>
          `${f.id}:${f.position[0].toFixed(2)},${f.position[1].toFixed(2)},${f.position[2].toFixed(2)}:${f.rotationY.toFixed(2)}:${f.dimensions[0].toFixed(2)},${f.dimensions[2].toFixed(2)}`,
      )
      .join('|');
  }, [manifest?.furniture]);

  return (
    <Canvas
      ref={canvasRef}
      shadows
      dpr={[1, 1.5]}
      gl={{
        powerPreference: 'high-performance',
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.05,
        preserveDrawingBuffer: true,
        stencil: false,
        depth: true,
      }}
      onPointerMissed={() => {
        const state = useRoomStore.getState();
        if (!state.isDraggingGizmo && performance.now() - state.lastDragEndAt > 150) {
          state.setSelectedId(null);
        }
      }}
      camera={{
        fov: 55,
        near: 0.1,
        far: 200,
        position: [
          dimensions.widthM * 0.8,
          dimensions.heightM * 0.9,
          dimensions.lengthM * 1.2,
        ],
      }}
      style={{ background: 'transparent' }}
    >
      <Environment preset="apartment" background={false} environmentIntensity={0.45} />
      <Suspense fallback={<Loader />}>
        <SceneLighting dimensions={dimensions} layoutSignature={layoutSignature} />
        <RoomShell dimensions={dimensions} />
        <FloorGrid widthM={dimensions.widthM} lengthM={dimensions.lengthM} />
        <CanvasDropHandler />
        <SceneExporterBridge />

        {manifest?.furniture.map((item) => (
          <FurnitureItem key={item.id} item={item} />
        ))}

        <Preload all />
      </Suspense>
      <CameraRig dimensions={dimensions} />
    </Canvas>
  );
}
