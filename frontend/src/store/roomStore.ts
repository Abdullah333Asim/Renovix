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
  StudioNotice,
  WallAttachmentId,
} from '../types/room';
import {
  clearAllCustomModels,
  pruneUnusedCustomModels,
  type ImportedCustomModelResult,
} from '../utils/customModelLoader';
import type { HydratedProjectData } from '../utils/projectSerializer';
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

interface SceneHistorySnapshot {
  furniture: FurnitureItem[];
  dimensions?: RoomDimensions;
  wallColor?: string;
  floorColor?: string;
}

function cloneDimensions(d: RoomDimensions): RoomDimensions {
  return {
    ...d,
    polygonVertices: d.polygonVertices
      ? d.polygonVertices.map(([x, z]) => [x, z] as [number, number])
      : undefined,
    door: d.door ? { ...d.door } : undefined,
  };
}

function cloneFurniture(items: FurnitureItem[]): FurnitureItem[] {
  return items.map((f) => ({
    ...f,
    dimensions: [f.dimensions[0], f.dimensions[1], f.dimensions[2]] as [number, number, number],
    position: [f.position[0], f.position[1], f.position[2]] as [number, number, number],
    ...(f.customModelBaseDims
      ? {
          customModelBaseDims: [
            f.customModelBaseDims[0],
            f.customModelBaseDims[1],
            f.customModelBaseDims[2],
          ] as [number, number, number],
        }
      : {}),
  }));
}

function collectRetainedCustomModelIds(
  current: FurnitureItem[],
  past: SceneHistorySnapshot[],
  future: SceneHistorySnapshot[],
): Set<string> {
  const retained = new Set<string>();
  const scan = (list: FurnitureItem[]) => {
    for (const item of list) {
      if (item.customModelId) retained.add(item.customModelId);
    }
  };
  scan(current);
  past.forEach((snap) => scan(snap.furniture));
  future.forEach((snap) => scan(snap.furniture));
  return retained;
}

function pushPast(
  past: SceneHistorySnapshot[],
  snapshot: FurnitureItem[],
  roomState?: { dimensions: RoomDimensions; wallColor: string; floorColor: string },
): SceneHistorySnapshot[] {
  const entry: SceneHistorySnapshot = {
    furniture: cloneFurniture(snapshot),
    ...(roomState
      ? {
          dimensions: cloneDimensions(roomState.dimensions),
          wallColor: roomState.wallColor,
          floorColor: roomState.floorColor,
        }
      : {}),
  };
  const next = [...past, entry];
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

export type DirectionalPhotoAngle = 'back' | 'left' | 'right' | 'front';
export type PhotoSlotMap = Partial<Record<DirectionalPhotoAngle, File>>;
const SLOT_ORDER: readonly DirectionalPhotoAngle[] = ['back', 'left', 'right', 'front'];

interface LoadGeneratedSceneOptions {
  detectDoor?: boolean;
}

interface ActiveJobOptions {
  detectDoor: boolean;
  estimateDimensions: boolean;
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
  photoSlots: PhotoSlotMap;
  setPhotoSlot: (angle: DirectionalPhotoAngle, file: File | null) => void;
  clearPhotoSlots: () => void;
  photoWizardOpen: boolean;
  setPhotoWizardOpen: (open: boolean) => void;
  activeJobOptions: ActiveJobOptions;
  setActiveJobOptions: (opts: Partial<ActiveJobOptions>) => void;
  jobStatus: JobStatus | null;
  setJobStatus: (s: JobStatus | null) => void;
  detections: DetectionReviewItem[];
  setDetections: (items: DetectionReviewItem[]) => void;
  manifest: SceneManifest | null;
  setManifest: (m: SceneManifest | null) => void;
  loadGeneratedScene: (manifest: SceneManifest, options?: LoadGeneratedSceneOptions) => void;
  loadProjectFile: (data: HydratedProjectData) => void;
  studioNotice: StudioNotice | null;
  showNotice: (tone: StudioNotice['tone'], message: string) => void;
  dismissNotice: () => void;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  isDraggingGizmo: boolean;
  setIsDraggingGizmo: (val: boolean) => void;
  hoveredStackParentId: string | null;
  setHoveredStackParentId: (id: string | null) => void;
  lastDragEndAt: number;
  markDragEnded: () => void;
  historyPast: SceneHistorySnapshot[];
  historyFuture: SceneHistorySnapshot[];
  pushHistorySnapshot: () => void;
  undo: () => void;
  redo: () => void;
  addFurnitureItem: (
    templateId: string,
    customPosition?: [number, number, number],
    options?: AddFurnitureOptions,
  ) => void;
  addCustomModelItem: (model: ImportedCustomModelResult) => void;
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
      photoSlots: {},
      setPhotoSlot: (angle, file) =>
        set((s) => {
          const nextSlots: PhotoSlotMap = { ...s.photoSlots };
          if (file) {
            nextSlots[angle] = file;
          } else {
            delete nextSlots[angle];
          }
          const ordered = SLOT_ORDER.map((a) => nextSlots[a]).filter(
            (f): f is File => Boolean(f),
          );
          return { photoSlots: nextSlots, photos: ordered };
        }),
      clearPhotoSlots: () => set({ photoSlots: {}, photos: [] }),
      photoWizardOpen: false,
      setPhotoWizardOpen: (open) => set({ photoWizardOpen: open }),
      activeJobOptions: { detectDoor: true, estimateDimensions: false },
      setActiveJobOptions: (opts) =>
        set((s) => ({
          activeJobOptions: { ...s.activeJobOptions, ...opts },
        })),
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
      loadGeneratedScene: (incoming, options) =>
        set((s) => {
          const detectDoor = options?.detectDoor ?? true;
          const priorFurniture = s.manifest?.furniture ?? [];
          const nextPast = pushPast(s.historyPast, priorFurniture, {
            dimensions: s.dimensions,
            wallColor: s.wallColor,
            floorColor: s.floorColor,
          });

          const widthM =
            Number.isFinite(incoming.roomDimensions.widthM) && incoming.roomDimensions.widthM > 0
              ? incoming.roomDimensions.widthM
              : s.dimensions.widthM;
          const lengthM =
            Number.isFinite(incoming.roomDimensions.lengthM) && incoming.roomDimensions.lengthM > 0
              ? incoming.roomDimensions.lengthM
              : s.dimensions.lengthM;
          const heightM =
            Number.isFinite(incoming.roomDimensions.heightM) && incoming.roomDimensions.heightM > 0
              ? incoming.roomDimensions.heightM
              : s.dimensions.heightM;

          const nextWallColor = incoming.roomDimensions.wallColor || s.wallColor || '#e8e2d9';
          const nextFloorColor = incoming.roomDimensions.floorColor || s.floorColor || '#c8bfb0';

          // Resolve door: use backend-detected door when detectDoor is true, else preserve user's door
          let nextDoor: DoorConfig | undefined;
          if (detectDoor && incoming.roomDimensions.door) {
            const d = incoming.roomDimensions.door;
            nextDoor = {
              wall: d.wall || 'front',
              position: Number.isFinite(d.position) ? d.position : 0,
              widthM: Number.isFinite(d.widthM) && d.widthM > 0 ? d.widthM : 0.9,
              heightM: Number.isFinite(d.heightM) && d.heightM > 0 ? d.heightM : 2.1,
              swing: d.swing === 'outward' ? 'outward' : 'inward',
              segmentIndex: 0,
            };
          } else if (s.dimensions.door) {
            const prev = s.dimensions.door;
            const span = prev.wall === 'front' || prev.wall === 'back' ? widthM : lengthM;
            const maxOff = Math.max(0, span / 2 - prev.widthM / 2 - 0.08);
            nextDoor = {
              ...prev,
              position: Number(Math.max(-maxOff, Math.min(maxOff, prev.position)).toFixed(2)),
              segmentIndex: 0,
            };
          } else {
            nextDoor = {
              wall: 'front',
              position: 0,
              widthM: 0.9,
              heightM: 2.1,
              swing: 'inward',
              segmentIndex: 0,
            };
          }

          // 1. Reset to standard rectangular box mode with hydrated dimensions, colors & door
          const nextDimensions: RoomDimensions = {
            widthM,
            lengthM,
            heightM,
            shapeType: 'rectangle',
            polygonVertices: undefined,
            wallColor: nextWallColor,
            floorColor: nextFloorColor,
            door: nextDoor,
          };

          // 2. Map every generated furniture item preserving Phase 3 & 5A metadata
          const mappedFurniture: FurnitureItem[] = incoming.furniture.map((item) => {
            const tpl = item.templateId ? getTemplateById(item.templateId) : undefined;
            const meta = resolveItemPlacementMeta(item);
            const placementType = item.placementType ?? meta.placementType;
            const defaultPreset = tpl?.compatiblePresets?.[0] ?? 'Oak Wood';
            const preset = item.materialPreset || defaultPreset;
            const colorTint =
              item.colorTint ||
              item.dominantColor ||
              MATERIAL_PRESETS[preset]?.color ||
              '#C49E6C';

            return {
              id: item.id,
              label: item.label || tpl?.name || 'Furniture',
              glbUrl: item.glbUrl || '',
              dimensions: [
                item.dimensions[0],
                item.dimensions[1],
                item.dimensions[2],
              ] as [number, number, number],
              position: [
                item.position[0],
                item.position[1],
                item.position[2],
              ] as [number, number, number],
              rotationY: Number.isFinite(item.rotationY) ? item.rotationY : 0,
              dominantColor: item.dominantColor || colorTint,
              materialType: item.materialType || MATERIAL_PRESETS[preset]?.category,
              templateId: item.templateId ?? tpl?.id,
              colorTint,
              materialPreset: preset,
              meshSource: item.meshSource === 'reconstruction' ? 'reconstruction' : 'template',
              placement: placementType === 'wall' ? 'wall' : 'floor',
              placementType,
              isRug: item.isRug ?? tpl?.isRug,
              supportsStacking: item.supportsStacking ?? tpl?.supportsStacking,
              parentId: item.parentId ?? null,
              attachedWall: placementType === 'wall' ? item.attachedWall : undefined,
            };
          });

          // 3. Synchronize wall fixtures, stacked children & floor items with Phase 2/3 physics
          const reclampedFurniture = reclampFurnitureToRoom(mappedFurniture, nextDimensions);

          const hydratedManifest: SceneManifest = {
            jobId: incoming.jobId,
            roomDimensions: nextDimensions,
            textures: incoming.textures ?? {},
            furniture: reclampedFurniture,
          };

          pruneUnusedCustomModels(
            collectRetainedCustomModelIds(reclampedFurniture, nextPast, []),
          );

          return {
            historyPast: nextPast,
            historyFuture: [],
            dimensions: nextDimensions,
            wallColor: nextWallColor,
            floorColor: nextFloorColor,
            manifest: hydratedManifest,
            selectedId: null,
            hoveredStackParentId: null,
          };
        }),
      loadProjectFile: (data) =>
        set((s) => {
          const priorFurniture = s.manifest?.furniture ?? [];
          const nextPast = pushPast(s.historyPast, priorFurniture, {
            dimensions: s.dimensions,
            wallColor: s.wallColor,
            floorColor: s.floorColor,
          });

          const nextDimensions: RoomDimensions = {
            ...cloneDimensions(data.dimensions),
            wallColor: data.wallColor,
            floorColor: data.floorColor,
          };

          const reclamped = reclampFurnitureToRoom(data.furniture, nextDimensions);
          const nextManifest: SceneManifest = {
            jobId: `project_${Date.now()}`,
            roomDimensions: nextDimensions,
            textures: {},
            furniture: reclamped,
          };

          pruneUnusedCustomModels(
            collectRetainedCustomModelIds(reclamped, nextPast, []),
          );

          return {
            historyPast: nextPast,
            historyFuture: [],
            dimensions: nextDimensions,
            wallColor: data.wallColor,
            floorColor: data.floorColor,
            manifest: nextManifest,
            selectedId: null,
            hoveredStackParentId: null,
          };
        }),
      studioNotice: null,
      showNotice: (tone, message) =>
        set({
          studioNotice: {
            id: `notice_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            tone,
            message,
          },
        }),
      dismissNotice: () => set({ studioNotice: null }),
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
          const hasRoomSnapshot = previous.dimensions !== undefined;
          const currentSnap: SceneHistorySnapshot = {
            furniture: cloneFurniture(currentFurniture),
            ...(hasRoomSnapshot
              ? {
                  dimensions: cloneDimensions(s.dimensions),
                  wallColor: s.wallColor,
                  floorColor: s.floorColor,
                }
              : {}),
          };
          const nextFuture = [currentSnap, ...s.historyFuture].slice(0, MAX_HISTORY);

          const nextDimensions = previous.dimensions
            ? cloneDimensions(previous.dimensions)
            : s.dimensions;
          const nextWallColor = previous.wallColor ?? s.wallColor;
          const nextFloorColor = previous.floorColor ?? s.floorColor;

          const baseManifest = s.manifest || {
            jobId: 'custom_room',
            roomDimensions: nextDimensions,
            textures: {},
            furniture: [],
          };

          const restored = cloneFurniture(previous.furniture);
          let nextSelectedId = s.selectedId;
          if (nextSelectedId && !restored.some((f) => f.id === nextSelectedId)) {
            nextSelectedId = null;
          } else if (!nextSelectedId && restored.length > currentFurniture.length) {
            const currentIds = new Set(currentFurniture.map((f) => f.id));
            const reappeared = restored.find((f) => !currentIds.has(f.id));
            if (reappeared) nextSelectedId = reappeared.id;
          }

          return {
            dimensions: nextDimensions,
            wallColor: nextWallColor,
            floorColor: nextFloorColor,
            manifest: {
              ...baseManifest,
              roomDimensions: nextDimensions,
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
          const hasRoomSnapshot = nextState.dimensions !== undefined;
          const nextPast = pushPast(
            s.historyPast,
            currentFurniture,
            hasRoomSnapshot
              ? {
                  dimensions: s.dimensions,
                  wallColor: s.wallColor,
                  floorColor: s.floorColor,
                }
              : undefined,
          );

          const nextDimensions = nextState.dimensions
            ? cloneDimensions(nextState.dimensions)
            : s.dimensions;
          const nextWallColor = nextState.wallColor ?? s.wallColor;
          const nextFloorColor = nextState.floorColor ?? s.floorColor;

          const baseManifest = s.manifest || {
            jobId: 'custom_room',
            roomDimensions: nextDimensions,
            textures: {},
            furniture: [],
          };

          const restored = cloneFurniture(nextState.furniture);
          let nextSelectedId = s.selectedId;
          if (nextSelectedId && !restored.some((f) => f.id === nextSelectedId)) {
            nextSelectedId = null;
          } else if (!nextSelectedId && restored.length > currentFurniture.length) {
            const currentIds = new Set(currentFurniture.map((f) => f.id));
            const readded = restored.find((f) => !currentIds.has(f.id));
            if (readded) nextSelectedId = readded.id;
          }

          return {
            dimensions: nextDimensions,
            wallColor: nextWallColor,
            floorColor: nextFloorColor,
            manifest: {
              ...baseManifest,
              roomDimensions: nextDimensions,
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

          const nextPast = pushPast(s.historyPast, existingFurniture);
          const nextFurniture = [...existingFurniture, newItem];
          pruneUnusedCustomModels(collectRetainedCustomModelIds(nextFurniture, nextPast, []));

          return {
            historyPast: nextPast,
            historyFuture: [],
            manifest: {
              ...currentManifest,
              furniture: nextFurniture,
            },
            selectedId: uniqueId,
          };
        }),
      addCustomModelItem: (model) =>
        set((s) => {
          const uniqueId = `item_glb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const existingFurniture = s.manifest?.furniture ?? [];
          const [w, h, d] = model.dimensions;

          const [spawnX, spawnZ] = findOpenSpawnPosition(
            [0, 0],
            w,
            d,
            0,
            s.dimensions,
            existingFurniture,
            false,
          );

          const newItem: FurnitureItem = {
            id: uniqueId,
            label: model.label,
            glbUrl: '',
            dimensions: [w, h, d],
            position: [spawnX, 0, spawnZ],
            rotationY: 0,
            meshSource: 'custom_glb',
            placement: 'floor',
            placementType: 'floor',
            parentId: null,
            isCustomModel: true,
            customModelId: model.modelId,
            customModelName: model.fileName,
            customModelBaseDims: [w, h, d],
          };

          const currentManifest = s.manifest || {
            jobId: 'custom_room',
            roomDimensions: s.dimensions,
            textures: {},
            furniture: [],
          };

          const nextPast = pushPast(s.historyPast, existingFurniture);
          const nextFurniture = [...existingFurniture, newItem];
          pruneUnusedCustomModels(collectRetainedCustomModelIds(nextFurniture, nextPast, []));

          return {
            historyPast: nextPast,
            historyFuture: [],
            manifest: {
              ...currentManifest,
              furniture: nextFurniture,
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
          const nextPast = pushPast(s.historyPast, s.manifest.furniture, {
            dimensions: s.dimensions,
            wallColor: s.wallColor,
            floorColor: s.floorColor,
          });
          pruneUnusedCustomModels(collectRetainedCustomModelIds([], nextPast, []));
          return {
            historyPast: nextPast,
            historyFuture: [],
            manifest: {
              ...s.manifest,
              furniture: [],
            },
            selectedId: null,
            hoveredStackParentId: null,
          };
        }),
      reset: () => {
        clearAllCustomModels();
        set({
          dimensions: DEFAULT_DIMENSIONS,
          wallColor: DEFAULT_DIMENSIONS.wallColor || '#e8e2d9',
          floorColor: DEFAULT_DIMENSIONS.floorColor || '#c8bfb0',
          cameraMode: '3d',
          photos: [],
          photoSlots: {},
          photoWizardOpen: false,
          activeJobOptions: { detectDoor: true, estimateDimensions: false },
          jobStatus: null,
          detections: [],
          manifest: null,
          studioNotice: null,
          selectedId: null,
          isDraggingGizmo: false,
          hoveredStackParentId: null,
          historyPast: [],
          historyFuture: [],
        });
      },
    }),
    { name: 'room-store' }
  )
);
