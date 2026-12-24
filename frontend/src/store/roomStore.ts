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
} from '../types/room';
import { getTemplateById, CATALOG_ITEMS, MATERIAL_PRESETS } from '../catalog/furnitureCatalog';
import {
  buildSolidObstacles,
  clampOBBToRoom,
  createOBB,
  findOpenSpawnPosition,
  isNonCollidingFloorItem,
  isOBBInsideRoom,
  resolveStaticPlacement,
} from '../utils/geometry';

const MAX_HISTORY = 50;

function reclampFurnitureToRoom(
  items: FurnitureItem[],
  roomDims: RoomDimensions,
): FurnitureItem[] {
  const placed: FurnitureItem[] = [];
  for (const item of items) {
    const [w, , d] = item.dimensions;
    const obb = createOBB(item.position[0], item.position[2], w, d, item.rotationY);
    if (isOBBInsideRoom(obb, roomDims)) {
      placed.push(item);
      continue;
    }
    const nonColliding = isNonCollidingFloorItem(item);
    const [nx, nz] = findOpenSpawnPosition(
      [item.position[0], item.position[2]],
      w,
      d,
      item.rotationY,
      roomDims,
      placed,
      nonColliding,
    );
    placed.push({
      ...item,
      position: [nx, item.position[1], nz],
    });
  }
  return placed;
}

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

interface UpdateOptions {
  recordHistory?: boolean;
  skipClamp?: boolean;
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
  lastDragEndAt: number;
  markDragEnded: () => void;
  historyPast: FurnitureItem[][];
  historyFuture: FurnitureItem[][];
  pushHistorySnapshot: () => void;
  undo: () => void;
  redo: () => void;
  addFurnitureItem: (templateId: string, customPosition?: [number, number, number]) => void;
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
            (d.lengthM !== undefined && d.lengthM !== s.dimensions.lengthM);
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
          const nextFuture = [cloneFurniture(currentFurniture), ...s.historyFuture].slice(0, MAX_HISTORY);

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
            historyPast: nextPast,
            historyFuture: remainingFuture,
          };
        }),
      addFurnitureItem: (templateId, customPosition) =>
        set((s) => {
          const template = getTemplateById(templateId) || CATALOG_ITEMS[0];
          const uniqueId = `item_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const defaultPreset = template.compatiblePresets?.[0] || 'Oak Wood';
          const defaultColor = MATERIAL_PRESETS[defaultPreset]?.color || '#C49E6C';
          const placement: 'floor' | 'wall' = template.id.startsWith('wall_') ? 'wall' : 'floor';
          const defaultY = placement === 'wall' ? Math.min(1.4, s.dimensions.heightM * 0.55) : 0.0;

          const existingFurniture = s.manifest?.furniture ?? [];
          const preferredXZ: [number, number] = customPosition
            ? [customPosition[0], customPosition[2]]
            : [0.0, 0.0];

          const isNonColliding = isNonCollidingFloorItem({
            label: template.category,
            templateId: template.id,
            dimensions: template.defaultDimensions,
            placement,
            position: [preferredXZ[0], customPosition ? customPosition[1] : defaultY, preferredXZ[1]],
          });

          const [spawnX, spawnZ] = findOpenSpawnPosition(
            preferredXZ,
            template.defaultDimensions[0],
            template.defaultDimensions[2],
            0.0,
            s.dimensions,
            existingFurniture,
            isNonColliding,
          );

          const newItem: FurnitureItem = {
            id: uniqueId,
            label: template.category,
            glbUrl: '',
            dimensions: [...template.defaultDimensions],
            position: [spawnX, customPosition ? customPosition[1] : defaultY, spawnZ],
            rotationY: 0.0,
            templateId: template.id,
            colorTint: defaultColor,
            materialPreset: defaultPreset,
            meshSource: 'template',
            placement,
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
          return {
            historyPast: pushPast(s.historyPast, s.manifest.furniture),
            historyFuture: [],
            manifest: {
              ...s.manifest,
              furniture: s.manifest.furniture.filter((f) => f.id !== id),
            },
            selectedId: s.selectedId === id ? null : s.selectedId,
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

          // Ensure rotated/resized/repositioned items stay cleanly inside the room
          // and don't clip into walls or overlap solid neighbors on rotation/resize
          if (
            !skipClamp &&
            (updates.position !== undefined ||
              updates.rotationY !== undefined ||
              updates.dimensions !== undefined)
          ) {
            const [w, , d] = merged.dimensions;
            const rotY = merged.rotationY;
            const nonColliding = isNonCollidingFloorItem(merged);

            if (updates.position !== undefined && updates.rotationY === undefined && updates.dimensions === undefined) {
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

          const nextFurniture = s.manifest.furniture.map((f) => (f.id === id ? merged : f));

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
          historyPast: [],
          historyFuture: [],
        }),
    }),
    { name: 'room-store' }
  )
);
