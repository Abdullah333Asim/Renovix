import { useCallback, useEffect, useRef, useState } from 'react';
import { useRoomStore } from '../store/roomStore';
import { getTemplateById } from '../catalog/furnitureCatalog';
import {
  streamGenerateRoom,
  type GenerateRoomRequest,
  type StreamGenerateResult,
} from '../services/api';
import type {
  BoxWallId,
  DetectionReviewItem,
  DoorConfig,
  FurnitureItem,
  JobStatus,
  PlacementType,
  SceneManifest,
} from '../types/room';

const VALID_BOX_WALLS: readonly BoxWallId[] = ['front', 'back', 'left', 'right'];

function isBoxWallId(value: unknown): value is BoxWallId {
  return typeof value === 'string' && (VALID_BOX_WALLS as readonly string[]).includes(value);
}

/**
 * Maps a raw snake_case SSE status payload from FastAPI into the camelCase
 * JobStatus shape expected by the Zustand store.
 */
export function parseStatusEvent(raw: Record<string, unknown>, fallbackJobId = ''): JobStatus {
  return {
    jobId: (raw.job_id as string) || fallbackJobId,
    stage: (raw.stage as JobStatus['stage']) ?? 'queued',
    progress: typeof raw.progress === 'number' ? raw.progress : 0,
    message: (raw.message as string) ?? '',
    error: raw.error as string | undefined,
  };
}

/**
 * Maps a raw snake_case detection review payload into camelCase.
 */
export function parseDetectionReview(raw: Record<string, unknown>): DetectionReviewItem[] {
  const detectionsRaw = (raw.detections as Record<string, unknown>[]) ?? [];
  return detectionsRaw.map((d) => ({
    itemId: d.item_id as string,
    label: d.label as string,
    confidence: (d.confidence as number) ?? 0,
    bboxNormalized: (d.bbox_normalized as [number, number, number, number]) ?? [0, 0, 1, 1],
    previewUrl: d.preview_url as string,
    dimensionsEstimated: (d.dimensions_estimated as [number, number, number]) ?? [1, 1, 1],
  }));
}

/**
 * Normalizes and extracts DoorConfig from backend payload shapes
 * (preserving wall, position, widthM, heightM, swing, and segmentIndex).
 */
function parseDoor(rawDoor: unknown): DoorConfig | undefined {
  if (!rawDoor || typeof rawDoor !== 'object') return undefined;
  const d = rawDoor as Record<string, unknown>;
  const rawWall = String(d.wall || 'front').toLowerCase().trim();
  const wall: DoorConfig['wall'] = isBoxWallId(rawWall) ? rawWall : 'front';

  const position = typeof d.position === 'number'
    ? d.position
    : typeof d.offset_m === 'number'
      ? d.offset_m
      : typeof d.offset === 'number'
        ? d.offset
        : 0.0;

  const widthM = typeof d.widthM === 'number'
    ? d.widthM
    : typeof d.width_m === 'number'
      ? d.width_m
      : typeof d.width === 'number'
        ? d.width
        : 0.9;

  const heightM = typeof d.heightM === 'number'
    ? d.heightM
    : typeof d.height_m === 'number'
      ? d.height_m
      : typeof d.height === 'number'
        ? d.height
        : 2.1;

  const rawSwing = String(d.swing || 'inward').toLowerCase().trim();
  const swing: 'inward' | 'outward' = rawSwing === 'outward' ? 'outward' : 'inward';

  const segmentIndex =
    typeof d.segmentIndex === 'number'
      ? d.segmentIndex
      : typeof d.segment_index === 'number'
        ? d.segment_index
        : 0;

  return {
    wall,
    position: Number.isFinite(position) ? position : 0.0,
    widthM: Number.isFinite(widthM) && widthM > 0 ? widthM : 0.9,
    heightM: Number.isFinite(heightM) && heightM > 0 ? heightM : 2.1,
    swing,
    segmentIndex,
  };
}

function parsePlacementType(
  rawType: unknown,
  fallbackLegacy: 'floor' | 'wall',
  templatePlacement?: PlacementType,
): PlacementType {
  if (rawType === 'floor' || rawType === 'wall' || rawType === 'surface') {
    return rawType;
  }
  return templatePlacement ?? fallbackLegacy;
}

/**
 * Maps a raw snake_case manifest payload from FastAPI into the typed
 * camelCase SceneManifest including Phase 3 & 5A placement/stacking metadata.
 */
export function parseManifest(raw: Record<string, unknown>): SceneManifest {
  const dim = (raw.room_dimensions || {}) as Record<string, unknown>;
  const door = parseDoor(dim.door);
  const furnitureRaw = (raw.furniture as Record<string, unknown>[]) ?? [];

  const wallColor =
    (typeof dim.wall_color === 'string' && dim.wall_color) ||
    (typeof dim.wallColor === 'string' && dim.wallColor) ||
    (typeof raw.wall_color === 'string' && raw.wall_color) ||
    (typeof raw.wallColor === 'string' && raw.wallColor) ||
    '#e8e2d9';
  const floorColor =
    (typeof dim.floor_color === 'string' && dim.floor_color) ||
    (typeof dim.floorColor === 'string' && dim.floorColor) ||
    (typeof raw.floor_color === 'string' && raw.floor_color) ||
    (typeof raw.floorColor === 'string' && raw.floorColor) ||
    '#c8bfb0';

  const furniture: FurnitureItem[] = furnitureRaw.map((f) => {
    const templateId =
      (typeof f.template_id === 'string' && f.template_id) ||
      (typeof f.templateId === 'string' && f.templateId) ||
      undefined;
    const tpl = templateId ? getTemplateById(templateId) : undefined;
    const legacyPlacement: 'floor' | 'wall' =
      (f.placement as string) === 'wall' || (f.placement_type as string) === 'wall'
        ? 'wall'
        : 'floor';
    const placementType = parsePlacementType(
      f.placement_type ?? f.placementType,
      legacyPlacement,
      tpl?.placementType,
    );

    const rawWall =
      typeof f.attached_wall === 'string'
        ? f.attached_wall.toLowerCase().trim()
        : typeof f.attachedWall === 'string'
          ? f.attachedWall.toLowerCase().trim()
          : undefined;
    const attachedWall = isBoxWallId(rawWall) ? rawWall : undefined;

    const rawParentId =
      typeof f.parent_id === 'string' && f.parent_id.trim()
        ? f.parent_id.trim()
        : typeof f.parentId === 'string' && f.parentId.trim()
          ? f.parentId.trim()
          : null;

    const dims = Array.isArray(f.dimensions) && f.dimensions.length === 3
      ? ([Number(f.dimensions[0]), Number(f.dimensions[1]), Number(f.dimensions[2])] as [number, number, number])
      : (tpl?.defaultDimensions ?? ([1, 1, 1] as [number, number, number]));

    const pos = Array.isArray(f.position) && f.position.length === 3
      ? ([Number(f.position[0]), Number(f.position[1]), Number(f.position[2])] as [number, number, number])
      : ([0, 0, 0] as [number, number, number]);

    const colorTint =
      (typeof f.color_tint === 'string' && f.color_tint) ||
      (typeof f.colorTint === 'string' && f.colorTint) ||
      (typeof f.dominant_color === 'string' && f.dominant_color) ||
      (typeof f.dominantColor === 'string' && f.dominantColor) ||
      undefined;

    return {
      id: String(f.id ?? ''),
      label: String(f.label ?? tpl?.name ?? 'Furniture'),
      glbUrl: String(f.glb_url ?? f.glbUrl ?? ''),
      dimensions: dims,
      position: pos,
      rotationY: typeof f.rotation_y === 'number' ? f.rotation_y : (typeof f.rotationY === 'number' ? f.rotationY : 0),
      dominantColor: (typeof f.dominant_color === 'string' ? f.dominant_color : undefined) ?? colorTint,
      materialType: typeof f.material_type === 'string' ? f.material_type : undefined,
      templateId,
      colorTint,
      materialPreset: typeof f.material_preset === 'string' ? f.material_preset : (typeof f.materialPreset === 'string' ? f.materialPreset : undefined),
      meshSource: ((f.mesh_source as string) === 'reconstruction' ? 'reconstruction' : 'template') as 'template' | 'reconstruction',
      placement: placementType === 'wall' ? 'wall' : 'floor',
      placementType,
      isRug: tpl?.isRug,
      supportsStacking: tpl?.supportsStacking,
      parentId: rawParentId,
      attachedWall,
    };
  });

  return {
    jobId: (raw.job_id as string) || '',
    roomDimensions: {
      widthM: typeof dim.width_m === 'number' ? dim.width_m : (typeof dim.widthM === 'number' ? dim.widthM : 4),
      lengthM: typeof dim.length_m === 'number' ? dim.length_m : (typeof dim.lengthM === 'number' ? dim.lengthM : 5),
      heightM: typeof dim.height_m === 'number' ? dim.height_m : (typeof dim.heightM === 'number' ? dim.heightM : 2.7),
      shapeType: (dim.shape_type as SceneManifest['roomDimensions']['shapeType']) || (dim.shapeType as SceneManifest['roomDimensions']['shapeType']) || 'rectangle',
      polygonVertices: (dim.polygon_vertices as [number, number][] | undefined) || (dim.polygonVertices as [number, number][] | undefined),
      door,
      wallColor,
      floorColor,
    },
    textures: (raw.textures as SceneManifest['textures']) ?? {},
    furniture,
  };
}

export interface UseRoomGenerationStreamReturn {
  startGeneration: (req: Omit<GenerateRoomRequest, 'signal'>) => Promise<StreamGenerateResult>;
  cancelGeneration: () => void;
  isStreaming: boolean;
}

/**
 * Hook that drives the single-request POST `/api/v1/rooms/generate` SSE stream,
 * updating Zustand progress stages, atomically hydrating `loadGeneratedScene`,
 * and cancelling cleanly via `AbortController` if the user cancels or closes.
 */
export function useRoomGenerationStream(): UseRoomGenerationStreamReturn {
  const setJobStatus = useRoomStore((s) => s.setJobStatus);
  const setDetections = useRoomStore((s) => s.setDetections);
  const setActiveJobOptions = useRoomStore((s) => s.setActiveJobOptions);
  const loadGeneratedScene = useRoomStore((s) => s.loadGeneratedScene);

  const controllerRef = useRef<AbortController | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);

  const cancelGeneration = useCallback(() => {
    const controller = controllerRef.current;
    if (controller) {
      controllerRef.current = null;
      controller.abort();
    }
    setIsStreaming(false);

    const current = useRoomStore.getState().jobStatus;
    if (current && !['idle', 'ready', 'error'].includes(current.stage)) {
      setJobStatus(null);
    }
  }, [setJobStatus]);

  // Abort any in-flight generation stream when the caller unmounts
  useEffect(() => {
    return () => {
      const controller = controllerRef.current;
      if (controller) {
        controllerRef.current = null;
        controller.abort();
      }
    };
  }, []);

  const startGeneration = useCallback(
    async (req: Omit<GenerateRoomRequest, 'signal'>): Promise<StreamGenerateResult> => {
      // Abort any previous in-flight run
      if (controllerRef.current) {
        controllerRef.current.abort();
      }

      const controller = new AbortController();
      controllerRef.current = controller;
      setIsStreaming(true);

      const clientRunId = `run_${Date.now()}`;
      setActiveJobOptions({
        detectDoor: req.detectDoor,
        estimateDimensions: req.estimateDimensions,
      });

      let hydratedManifestError: string | null = null;

      try {
        const result = await streamGenerateRoom(
          { ...req, signal: controller.signal },
          {
            onPhaseChange: (phase) => {
              if (controller.signal.aborted) return;
              if (phase === 'compressing') {
                setJobStatus({
                  jobId: clientRunId,
                  stage: 'queued',
                  progress: 3,
                  message: 'Compressing photos…',
                });
              } else {
                setJobStatus({
                  jobId: clientRunId,
                  stage: 'queued',
                  progress: 8,
                  message: 'Uploading compressed photos…',
                });
              }
            },
            onStatus: (raw) => {
              if (controller.signal.aborted) return;
              setJobStatus(parseStatusEvent(raw, clientRunId));
            },
            onDetections: (raw) => {
              if (controller.signal.aborted) return;
              setDetections(parseDetectionReview(raw));
            },
            onManifest: (raw) => {
              if (controller.signal.aborted) return;
              try {
                const manifest = parseManifest(raw);
                loadGeneratedScene(manifest, {
                  detectDoor: req.detectDoor,
                });
                setJobStatus({
                  jobId: manifest.jobId || clientRunId,
                  stage: 'ready',
                  progress: 100,
                  message: `Room ready (${manifest.furniture.length} items placed)`,
                });
              } catch (err) {
                const errMsg =
                  err instanceof Error
                    ? err.message
                    : 'Failed to parse generated room manifest.';
                hydratedManifestError = errMsg;
                setJobStatus({
                  jobId: clientRunId,
                  stage: 'error',
                  progress: 0,
                  message: 'Manifest error',
                  error: errMsg,
                });
              }
            },
            onError: (message, raw) => {
              if (controller.signal.aborted) return;
              const errJobId =
                raw && typeof raw.job_id === 'string' ? raw.job_id : clientRunId;
              setJobStatus({
                jobId: errJobId,
                stage: 'error',
                progress: 0,
                message: 'Room analysis failed',
                error: message,
              });
            },
          },
        );

        if (hydratedManifestError) {
          return { outcome: 'error', error: hydratedManifestError };
        }
        return result;
      } finally {
        if (controllerRef.current === controller) {
          controllerRef.current = null;
        }
        setIsStreaming(false);
      }
    },
    [setActiveJobOptions, setJobStatus, setDetections, loadGeneratedScene],
  );

  return {
    startGeneration,
    cancelGeneration,
    isStreaming,
  };
}
