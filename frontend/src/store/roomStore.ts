import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import type {
  RoomDimensions,
  JobStatus,
  SceneManifest,
  MeasurementUnit,
  DetectionReviewItem,
  FurnitureItem,
  DoorConfig,
  WallAttachmentId,
} from '../types/room';
import {
  getTemplateById,
  CATALOG_ITEMS,
  MATERIAL_PRESETS,
  resolveItemPlacementMeta,
} from '../catalog/furnitureCatalog';
import {
  buildSolidObstacles,
  buildStackedSiblingObstacles,
  clampOBBToRoom,
  createOBB,
  findNearestWallSegment,
  findOpenSpawnPosition,
  findOpenWallMountPosition,
  getDefaultBackWallSegment,
  getWallObstaclesOnSegment,
  getWallSegmentById,
  isNonCollidingFloorItem,
  isOBBInsideRoom,
  projectPointToWallSegment,
  resolveStackedSurfacePosition,
  resolveStaticPlacement,
  resolveWallDragOnSegment,
  transformStackedChildWithParent,
  wallCoordsToWorld,
} from '../utils/geometry';

const MAX_HISTORY = 50;

function cloneFurniture(items: FurnitureItem[]): FurnitureItem[] {
  return items.map((f) => ({
    ...f,
    dimensions: [f.dimensions[0], f.dimensions[1], f.dimensions[2]] as [number, number, number],
    position: [f.position[0], f.position[1], f.position[2]] as [number, number, number],
  }));
}

function pushPast(past: FurnitureItem[][], snapshot: FurnitureItem[]): FurnitureItem[][] {
  const next = [...past, cloneFurniture(snapshot)];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

/**
 * Re-clamps all furniture cleanly into updated room dimensions / custom polygon:
 * 1. Wall-mounted items re-snap flush onto valid wall segments without overlap.
 * 2. Floor & unstacked surface items re-clamp inside the new room bounds.
 * 3. Stacked surface children stay attached and follow their parent's updated transform.
 */
export function reclampFurnitureToRoom(
  items: FurnitureItem[],
  roomDims: RoomDimensions,
): FurnitureItem[] {
  const oldById = new Map<string, FurnitureItem>();
  items.forEach((it) => oldById.set(it.id, it));

  const nextById = new Map<string, FurnitureItem>();
  const placedWalls: FurnitureItem[] = [];
  const placedFloor: FurnitureItem[] = [];

  // Pass 1: Wall-mounted items
  for (const item of items) {
    const meta = resolveItemPlacementMeta(item);
    if (meta.placementType !== 'wall') continue;

    const existingSeg = getWallSegmentById(item.attachedWall, roomDims);
    const targetSeg =
      existingSeg ?? findNearestWallSegment([item.position[0], item.position[2]], roomDims);
    const preferredU = existingSeg
      ? projectPointToWallSegment(item.position[0], item.position[2], existingSeg)
      : 0;

    const wallPlace = findOpenWallMountPosition(
      targetSeg.id,
      preferredU,
      item.position[1],
      item.dimensions,
      roomDims,
      placedWalls,
      item.id,
    );

    const updated: FurnitureItem = {
      ...item,
      position: wallPlace.position,
      rotationY: wallPlace.rotationY,
      attachedWall: wallPlace.attachedWall,
      placement: 'wall',
      placementType: 'wall',
    };
    placedWalls.push(updated);
    nextById.set(item.id, updated);
  }

  // Pass 2: Root floor & unstacked surface items
  for (const item of items) {
    const meta = resolveItemPlacementMeta(item);
    if (meta.placementType === 'wall') continue;
    if (item.parentId && oldById.has(item.parentId)) continue;

    const [w, , d] = item.dimensions;
    const obb = createOBB(item.position[0], item.position[2], w, d, item.rotationY);
    if (isOBBInsideRoom(obb, roomDims)) {
      const kept: FurnitureItem = { ...item, parentId: null };
      placedFloor.push(kept);
      nextById.set(item.id, kept);
      continue;
    }

    const nonColliding = meta.isRug;
    const [nx, nz] = findOpenSpawnPosition(
      [item.position[0], item.position[2]],
      w,
      d,
      item.rotationY,
      roomDims,
      placedFloor,
      nonColliding,
    );
    const updated: FurnitureItem = {
      ...item,
      parentId: null,
      position: [nx, item.position[1], nz],
    };
    placedFloor.push(updated);
    nextById.set(item.id, updated);
  }

  // Pass 3: Stacked children follow their re-clamped parent
  for (const item of items) {
    if (!item.parentId) continue;
    const oldParent = oldById.get(item.parentId);
    const newParent = nextById.get(item.parentId);

    if (oldParent && newParent) {
      const transformed = transformStackedChildWithParent(item, oldParent, newParent);
      nextById.set(item.id, {
        ...item,
        position: transformed.position,
        rotationY: transformed.rotationY,
      });
    } else {
      // Orphaned parent missing — drop cleanly to floor
      const [nx, nz] = findOpenSpawnPosition(
        [item.position[0], item.position[2]],
        item.dimensions[0],
        item.dimensions[2],
        item.rotationY,
        roomDims,
        placedFloor,
        false,
      );
      const dropped: FurnitureItem = {
        ...item,
        parentId: null,
        position: [nx, 0, nz],
      };
      placedFloor.push(dropped);
      nextById.set(item.id, dropped);
    }
  }

  return items.map((it) => nextById.get(it.id) ?? it);
}

interface UpdateOptions {
  recordHistory?: boolean;
  skipClamp?: boolean;
}

interface AddFurnitureOptions {
  attachedWall?: WallAttachmentId;
  parentId?: string | null;
}

interface RoomStore {
  unit: MeasurementUnit;
  setUnit: (u: MeasurementUnit) => void;
  dimensions: RoomDimensions;
  setDimensions: (d: Partial<RoomDimensions>) => void;
  setDoor: (door: Partial<DoorConfig> | undefined) => void;
  setCustomPolygon: (vertices: [number, number][]) => void;
  resetToRectangular: () => void;
  wallColor: string;
  floorColor: string;
  setWallColor: (color: string) => void;
  setFloorColor: (color: string) => void;
  cameraMode: '3d' | 'top_down' | 'walkthrough';
  setCameraMode: (mode: '3d' | 'top_down' | 'walkthrough') => void;
  photos: File[];
  setPhotos: (files: File[]) => void;
  jobStatus: JobStatus | null;
  setJobStatus: (s: JobStatus | null) => void;
  detections: DetectionReviewItem[];
  setDetections: (items: DetectionReviewItem[]) => void;
  manifest: SceneManifest | null;
  setManifest: (m: SceneManifest | null) => void;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  isDraggingGizmo: boolean;
  setIsDraggingGizmo: (val: boolean) => void;
  hoveredStackParentId: string | null;
  setHoveredStackParentId: (id: string | null) => void;
  lastDragEndAt: number;
  markDragEnded: () => void;
  historyPast: FurnitureItem[][];
  historyFuture: FurnitureItem[][];
  pushHistorySnapshot: () => void;
  undo: () => void;
  redo: () => void;
  addFurnitureItem: (
    templateId: string,
    customPosition?: [number, number, number],
    options?: AddFurnitureOptions,
  ) => void;
  removeFurnitureItem: (id: string) => void;
  updateFurnitureItem: (id: string, updates: Partial<FurnitureItem>, options?: UpdateOptions) => void;
  clearScene: () => void;
  reset: () => void;
}

const DEFAULT_DIMENSIONS: RoomDimensions = {
  widthM: 4,
  lengthM: 5,
  heightM: 2.7,
  shapeType: 'rectangle',
  wallColor: '#e8e2d9',
  floorColor: '#c8bfb0',
  door: {
    wall: 'front',
    position: 0,
    widthM: 0.9,
    heightM: 2.1,
    swing: 'inward',
  },
};

export const useRoomStore = create<RoomStore>()(
  devtools(
    (set) => ({
      unit: 'metric',
      setUnit: (u) => set({ unit: u }),
      dimensions: DEFAULT_DIMENSIONS,
      wallColor: DEFAULT_DIMENSIONS.wallColor || '#e8e2d9',
      floorColor: DEFAULT_DIMENSIONS.floorColor || '#c8bfb0',
      cameraMode: '3d',
      setCameraMode: (mode) => set({ cameraMode: mode }),
      setDimensions: (d) =>
        set((s) => {
          const nextWallColor = d.wallColor ?? s.wallColor;
          const nextFloorColor = d.floorColor ?? s.floorColor;
          const nextDimensions: RoomDimensions = {
            ...s.dimensions,
            ...d,
            wallColor: nextWallColor,
            floorColor: nextFloorColor,
            door: d.door !== undefined ? d.door : s.dimensions.door,
          };
          const resized =
            (d.widthM !== undefined && d.widthM !== s.dimensions.widthM) ||
            (d.lengthM !== undefined && d.lengthM !== s.dimensions.lengthM) ||
            (d.heightM !== undefined && d.heightM !== s.dimensions.heightM);
          return {
            wallColor: nextWallColor,
            floorColor: nextFloorColor,
            dimensions: nextDimensions,
            manifest: s.manifest
              ? {
                  ...s.manifest,
                  roomDimensions: {
                    ...s.manifest.roomDimensions,
                    ...d,
                    wallColor: nextWallColor,
                    floorColor: nextFloorColor,
                  },
                  furniture: resized
                    ? reclampFurnitureToRoom(s.manifest.furniture, nextDimensions)
                    : s.manifest.furniture,
                }
              : s.manifest,
          };
        }),
      setDoor: (door) =>
        set((s) => ({
          dimensions: {
            ...s.dimensions,
            door: door
              ? {
                  ...(s.dimensions.door || {
                    wall: 'front',
                    position: 0,
                    widthM: 0.9,
                    heightM: 2.1,
                    swing: 'inward',
                  }),
                  ...door,
                }
              : undefined,
          },
        })),
      setCustomPolygon: (vertices) =>
        set((s) => {
          if (vertices.length < 3) return s;
          const cx = vertices.reduce((a, v) => a + v[0], 0) / vertices.length;
          const cz = vertices.reduce((a, v) => a + v[1], 0) / vertices.length;
          const normalised: [number, number][] = vertices.map(([x, z]) => [x - cx, z - cz]);
          const xs = normalised.map(([x]) => x);
          const zs = normalised.map(([, z]) => z);
          const widthM = Math.max(...xs) - Math.min(...xs);
          const lengthM = Math.max(...zs) - Math.min(...zs);
          const nextDimensions: RoomDimensions = {
            ...s.dimensions,
            shapeType: 'custom_polygon',
            polygonVertices: normalised,
            widthM: Math.max(widthM, 0.5),
            lengthM: Math.max(lengthM, 0.5),
          };
          return {
            dimensions: nextDimensions,
            manifest: s.manifest
              ? {
                  ...s.manifest,
                  roomDimensions: nextDimensions,
                  furniture: reclampFurnitureToRoom(s.manifest.furniture, nextDimensions),
                }
              : s.manifest,
          };
        }),
      resetToRectangular: () =>
        set((s) => {
          const nextDimensions: RoomDimensions = {
            ...s.dimensions,
            shapeType: 'rectangle',
            polygonVertices: undefined,
          };
          return {
            dimensions: nextDimensions,
            manifest: s.manifest
              ? {
                  ...s.manifest,
                  roomDimensions: nextDimensions,
                  furniture: reclampFurnitureToRoom(s.manifest.furniture, nextDimensions),
                }
              : s.manifest,
          };
        }),
      setWallColor: (color) =>
        set((s) => ({
          wallColor: color,
          dimensions: { ...s.dimensions, wallColor: color },
          manifest: s.manifest
            ? {
                ...s.manifest,
                roomDimensions: { ...s.manifest.roomDimensions, wallColor: color },
              }
            : s.manifest,
        })),
      setFloorColor: (color) =>
        set((s) => ({
          floorColor: color,
          dimensions: { ...s.dimensions, floorColor: color },
          manifest: s.manifest
            ? {
                ...s.manifest,
                roomDimensions: { ...s.manifest.roomDimensions, floorColor: color },
              }
            : s.manifest,
        })),
      photos: [],
      setPhotos: (files) => set({ photos: files }),
      jobStatus: null,
      setJobStatus: (s) => set({ jobStatus: s }),
      detections: [],
      setDetections: (items) => set({ detections: items }),
      manifest: null,
      setManifest: (m) =>
        set((s) => {
          if (!m) return { manifest: null, historyPast: [], historyFuture: [] };
          const wc = m.roomDimensions.wallColor || s.wallColor;
          const fc = m.roomDimensions.floorColor || s.floorColor;
          return {
            manifest: m,
            wallColor: wc,
            floorColor: fc,
            dimensions: {
              ...s.dimensions,
              ...m.roomDimensions,
              wallColor: wc,
              floorColor: fc,
            },
          };
        }),
      selectedId: null,
      setSelectedId: (id) => set({ selectedId: id }),
      isDraggingGizmo: false,
      setIsDraggingGizmo: (val) => set({ isDraggingGizmo: val }),
      hoveredStackParentId: null,
      setHoveredStackParentId: (id) => set({ hoveredStackParentId: id }),
      lastDragEndAt: 0,
      markDragEnded: () => set({ lastDragEndAt: performance.now() }),
      historyPast: [],
      historyFuture: [],
      pushHistorySnapshot: () =>
        set((s) => ({
          historyPast: pushPast(s.historyPast, s.manifest?.furniture ?? []),
          historyFuture: [],
        })),
      undo: () =>
        set((s) => {
          if (s.historyPast.length === 0) return s;
          const previous = s.historyPast[s.historyPast.length - 1];
          const nextPast = s.historyPast.slice(0, -1);
          const currentFurniture = s.manifest?.furniture ?? [];
          const nextFuture = [cloneFurniture(currentFurniture), ...s.historyFuture].slice(
            0,
            MAX_HISTORY,
          );

          const baseManifest = s.manifest || {
            jobId: 'custom_room',
            roomDimensions: s.dimensions,
            textures: {},
            furniture: [],
          };

          const restored = cloneFurniture(previous);
          let nextSelectedId = s.selectedId;
          if (nextSelectedId && !restored.some((f) => f.id === nextSelectedId)) {
            nextSelectedId = null;
          } else if (!nextSelectedId && restored.length > currentFurniture.length) {
            const currentIds = new Set(currentFurniture.map((f) => f.id));
            const reappeared = restored.find((f) => !currentIds.has(f.id));
            if (reappeared) nextSelectedId = reappeared.id;
          }

          return {
            manifest: {
              ...baseManifest,
              furniture: restored,
            },
            selectedId: nextSelectedId,
            hoveredStackParentId: null,
            historyPast: nextPast,
            historyFuture: nextFuture,
          };
        }),
      redo: () =>
        set((s) => {
          if (s.historyFuture.length === 0) return s;
          const nextState = s.historyFuture[0];
          const remainingFuture = s.historyFuture.slice(1);
          const currentFurniture = s.manifest?.furniture ?? [];
          const nextPast = pushPast(s.historyPast, currentFurniture);

          const baseManifest = s.manifest || {
            jobId: 'custom_room',
            roomDimensions: s.dimensions,
            textures: {},
            furniture: [],
          };

          const restored = cloneFurniture(nextState);
          let nextSelectedId = s.selectedId;
          if (nextSelectedId && !restored.some((f) => f.id === nextSelectedId)) {
            nextSelectedId = null;
          } else if (!nextSelectedId && restored.length > currentFurniture.length) {
            const currentIds = new Set(currentFurniture.map((f) => f.id));
            const readded = restored.find((f) => !currentIds.has(f.id));
            if (readded) nextSelectedId = readded.id;
          }

          return {
            manifest: {
              ...baseManifest,
              furniture: restored,
            },
            selectedId: nextSelectedId,
            hoveredStackParentId: null,
            historyPast: nextPast,
            historyFuture: remainingFuture,
          };
        }),
      addFurnitureItem: (templateId, customPosition, options) =>
        set((s) => {
          const template = getTemplateById(templateId) || CATALOG_ITEMS[0];
          const uniqueId = `item_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const defaultPreset = template.compatiblePresets?.[0] || 'Oak Wood';
          const defaultColor = MATERIAL_PRESETS[defaultPreset]?.color || '#C49E6C';
          const placementType = template.placementType;
          const existingFurniture = s.manifest?.furniture ?? [];

          let position: [number, number, number] = [0, 0, 0];
          let rotationY = 0;
          let attachedWall: WallAttachmentId | undefined;
          let parentId: string | null = null;

          if (placementType === 'wall') {
            const defaultY = template.defaultMountHeight ?? 1.45;
            let preferredWallId = options?.attachedWall;
            let preferredU = 0;
            let preferredY = defaultY;

            if (preferredWallId === undefined) {
              if (customPosition) {
                const nearest = findNearestWallSegment(
                  [customPosition[0], customPosition[2]],
                  s.dimensions,
                );
                preferredWallId = nearest.id;
                preferredU = projectPointToWallSegment(
                  customPosition[0],
                  customPosition[2],
                  nearest,
                );
                if (customPosition[1] > 0.25) {
                  preferredY = customPosition[1];
                }
              } else {
                preferredWallId = getDefaultBackWallSegment(s.dimensions).id;
              }
            } else if (customPosition) {
              const targetSeg = getWallSegmentById(preferredWallId, s.dimensions);
              if (targetSeg) {
                preferredU = projectPointToWallSegment(
                  customPosition[0],
                  customPosition[2],
                  targetSeg,
                );
              }
              if (customPosition[1] > 0.25) {
                preferredY = customPosition[1];
              }
            }

            const wallPlacement = findOpenWallMountPosition(
              preferredWallId,
              preferredU,
              preferredY,
              template.defaultDimensions,
              s.dimensions,
              existingFurniture,
            );
            position = wallPlacement.position;
            rotationY = wallPlacement.rotationY;
            attachedWall = wallPlacement.attachedWall;
          } else if (placementType === 'surface') {
            const explicitParent = options?.parentId
              ? existingFurniture.find((f) => f.id === options.parentId)
              : undefined;

            if (explicitParent) {
              const siblings = buildStackedSiblingObstacles(existingFurniture, explicitParent.id);
              const preferredXZ: [number, number] = customPosition
                ? [customPosition[0], customPosition[2]]
                : [explicitParent.position[0], explicitParent.position[2]];
              const stacked = resolveStackedSurfacePosition(
                [explicitParent.position[0], explicitParent.position[2]],
                preferredXZ,
                template.defaultDimensions[0],
                template.defaultDimensions[2],
                0,
                explicitParent,
                siblings,
              );
              position = stacked.position;
              parentId = explicitParent.id;
            } else {
              // Spawn cleanly on nearest open floor spot (non-overlapping with floor furniture)
              const preferredXZ: [number, number] = customPosition
                ? [customPosition[0], customPosition[2]]
                : [0, 0];
              const [spawnX, spawnZ] = findOpenSpawnPosition(
                preferredXZ,
                template.defaultDimensions[0],
                template.defaultDimensions[2],
                0,
                s.dimensions,
                existingFurniture,
                false,
              );
              position = [spawnX, 0, spawnZ];
              parentId = null;
            }
          } else {
            // Standard floor item (or flat floor rug)
            const preferredXZ: [number, number] = customPosition
              ? [customPosition[0], customPosition[2]]
              : [0, 0];
            const [spawnX, spawnZ] = findOpenSpawnPosition(
              preferredXZ,
              template.defaultDimensions[0],
              template.defaultDimensions[2],
              0,
              s.dimensions,
              existingFurniture,
              Boolean(template.isRug),
            );
            position = [spawnX, 0, spawnZ];
          }

          const newItem: FurnitureItem = {
            id: uniqueId,
            label: template.category,
            glbUrl: '',
            dimensions: [...template.defaultDimensions],
            position,
            rotationY,
            templateId: template.id,
            colorTint: defaultColor,
            materialPreset: defaultPreset,
            meshSource: 'template',
            placement: placementType === 'wall' ? 'wall' : 'floor',
            placementType,
            isRug: template.isRug,
            supportsStacking: template.supportsStacking,
            parentId,
            attachedWall,
          };

          const currentManifest = s.manifest || {
            jobId: 'custom_room',
            roomDimensions: s.dimensions,
            textures: {},
            furniture: [],
          };

          return {
            historyPast: pushPast(s.historyPast, existingFurniture),
            historyFuture: [],
            manifest: {
              ...currentManifest,
              furniture: [...existingFurniture, newItem],
            },
            selectedId: uniqueId,
          };
        }),
      removeFurnitureItem: (id) =>
        set((s) => {
          if (!s.manifest) return s;
          if (!s.manifest.furniture.some((f) => f.id === id)) return s;

          const remainingBase = s.manifest.furniture.filter((f) => f.id !== id && f.parentId !== id);
          const orphanedChildren = s.manifest.furniture.filter((f) => f.parentId === id);

          // Drop any stacked children cleanly to Y = 0 and resolve floor collisions
          const placedAfterDrop: FurnitureItem[] = [...remainingBase];
          const droppedById = new Map<string, FurnitureItem>();

          for (const child of orphanedChildren) {
            const [fx, fz] = findOpenSpawnPosition(
              [child.position[0], child.position[2]],
              child.dimensions[0],
              child.dimensions[2],
              child.rotationY,
              s.dimensions,
              placedAfterDrop,
              false,
            );
            const dropped: FurnitureItem = {
              ...child,
              parentId: null,
              position: [fx, 0, fz],
            };
            placedAfterDrop.push(dropped);
            droppedById.set(child.id, dropped);
          }

          const nextFurniture = s.manifest.furniture
            .filter((f) => f.id !== id)
            .map((f) => droppedById.get(f.id) ?? f);

          return {
            historyPast: pushPast(s.historyPast, s.manifest.furniture),
            historyFuture: [],
            manifest: {
              ...s.manifest,
              furniture: nextFurniture,
            },
            selectedId: s.selectedId === id ? null : s.selectedId,
            hoveredStackParentId: s.hoveredStackParentId === id ? null : s.hoveredStackParentId,
          };
        }),
      updateFurnitureItem: (id, updates, options) =>
        set((s) => {
          if (!s.manifest) return s;
          const idx = s.manifest.furniture.findIndex((f) => f.id === id);
          if (idx === -1) return s;

          const existing = s.manifest.furniture[idx];
          const recordHistory = options?.recordHistory ?? true;
          const skipClamp = options?.skipClamp ?? false;

          let merged: FurnitureItem = { ...existing, ...updates };
          const meta = resolveItemPlacementMeta(merged);

          if (
            !skipClamp &&
            (updates.position !== undefined ||
              updates.rotationY !== undefined ||
              updates.dimensions !== undefined ||
              updates.attachedWall !== undefined)
          ) {
            if (meta.placementType === 'wall') {
              const wallChanged =
                updates.attachedWall !== undefined && updates.attachedWall !== existing.attachedWall;
              const targetSeg =
                getWallSegmentById(merged.attachedWall, s.dimensions) ??
                findNearestWallSegment([merged.position[0], merged.position[2]], s.dimensions);

              if (wallChanged) {
                const wallPlace = findOpenWallMountPosition(
                  targetSeg.id,
                  0,
                  merged.position[1],
                  merged.dimensions,
                  s.dimensions,
                  s.manifest.furniture,
                  id,
                );
                merged = {
                  ...merged,
                  position: wallPlace.position,
                  rotationY: wallPlace.rotationY,
                  attachedWall: wallPlace.attachedWall,
                };
              } else {
                const obstacles = getWallObstaclesOnSegment(s.manifest.furniture, targetSeg, id);
                const prevU = projectPointToWallSegment(
                  existing.position[0],
                  existing.position[2],
                  targetSeg,
                );
                const targetU = projectPointToWallSegment(
                  merged.position[0],
                  merged.position[2],
                  targetSeg,
                );
                const resolved = resolveWallDragOnSegment(
                  prevU,
                  existing.position[1],
                  targetU,
                  merged.position[1],
                  merged.dimensions,
                  targetSeg,
                  s.dimensions,
                  obstacles,
                );
                merged = {
                  ...merged,
                  position: wallCoordsToWorld(
                    targetSeg,
                    resolved.u,
                    resolved.y,
                    merged.dimensions[2],
                  ),
                  rotationY: targetSeg.mountRotY,
                  attachedWall: targetSeg.id,
                };
              }
            } else if (merged.parentId) {
              const parent = s.manifest.furniture.find((f) => f.id === merged.parentId);
              if (parent) {
                const siblings = buildStackedSiblingObstacles(
                  s.manifest.furniture,
                  parent.id,
                  id,
                );
                const resolved = resolveStackedSurfacePosition(
                  [existing.position[0], existing.position[2]],
                  [merged.position[0], merged.position[2]],
                  merged.dimensions[0],
                  merged.dimensions[2],
                  merged.rotationY,
                  parent,
                  siblings,
                );
                merged = {
                  ...merged,
                  position: resolved.position,
                };
              }
            } else {
              const [w, , d] = merged.dimensions;
              const rotY = merged.rotationY;
              const nonColliding = isNonCollidingFloorItem(merged);

              if (
                updates.position !== undefined &&
                updates.rotationY === undefined &&
                updates.dimensions === undefined
              ) {
                const [cx, cz] = clampOBBToRoom(
                  [merged.position[0], merged.position[2]],
                  w,
                  d,
                  rotY,
                  s.dimensions,
                  [existing.position[0], existing.position[2]],
                );
                merged = {
                  ...merged,
                  position: [Number(cx.toFixed(3)), merged.position[1], Number(cz.toFixed(3))],
                };
              } else {
                const obstacles = nonColliding ? [] : buildSolidObstacles(s.manifest.furniture, id);
                const [rx, rz] = resolveStaticPlacement(
                  [merged.position[0], merged.position[2]],
                  w,
                  d,
                  rotY,
                  s.dimensions,
                  obstacles,
                  nonColliding,
                );
                merged = {
                  ...merged,
                  position: [Number(rx.toFixed(3)), merged.position[1], Number(rz.toFixed(3))],
                };
              }
            }
          }

          // Parent-child cascade: move, rotate, and re-elevate all stacked children atomically
          const parentTransformChanged =
            existing.position[0] !== merged.position[0] ||
            existing.position[1] !== merged.position[1] ||
            existing.position[2] !== merged.position[2] ||
            existing.rotationY !== merged.rotationY ||
            existing.dimensions[0] !== merged.dimensions[0] ||
            existing.dimensions[1] !== merged.dimensions[1] ||
            existing.dimensions[2] !== merged.dimensions[2];

          const nextFurniture = s.manifest.furniture.map((f) => {
            if (f.id === id) return merged;
            if (parentTransformChanged && f.parentId === id) {
              const transformed = transformStackedChildWithParent(f, existing, merged);
              return {
                ...f,
                position: transformed.position,
                rotationY: transformed.rotationY,
              };
            }
            return f;
          });

          return {
            ...(recordHistory
              ? {
                  historyPast: pushPast(s.historyPast, s.manifest.furniture),
                  historyFuture: [],
                }
              : {}),
            manifest: {
              ...s.manifest,
              furniture: nextFurniture,
            },
          };
        }),
      clearScene: () =>
        set((s) => {
          if (!s.manifest || s.manifest.furniture.length === 0) return s;
          return {
            historyPast: pushPast(s.historyPast, s.manifest.furniture),
            historyFuture: [],
            manifest: {
              ...s.manifest,
              furniture: [],
            },
            selectedId: null,
            hoveredStackParentId: null,
          };
        }),
      reset: () =>
        set({
          dimensions: DEFAULT_DIMENSIONS,
          wallColor: DEFAULT_DIMENSIONS.wallColor || '#e8e2d9',
          floorColor: DEFAULT_DIMENSIONS.floorColor || '#c8bfb0',
          cameraMode: '3d',
          photos: [],
          jobStatus: null,
          detections: [],
          manifest: null,
          selectedId: null,
          isDraggingGizmo: false,
          hoveredStackParentId: null,
          historyPast: [],
          historyFuture: [],
        }),
    }),
    { name: 'room-store' }
  )
);
