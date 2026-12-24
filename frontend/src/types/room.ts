// ─── Shared TypeScript Interfaces ──────────────────────────────────────────────

export type MeasurementUnit = 'metric' | 'imperial';

export type RoomShapeType = 'rectangle' | 'custom_polygon';

export type PlacementType = 'floor' | 'wall' | 'surface';

export type BoxWallId = 'front' | 'back' | 'left' | 'right';

export type WallAttachmentId = BoxWallId | number;

export interface DoorConfig {
  wall: 'front' | 'back' | 'left' | 'right';
  position: number; // Center position / metric offset along the selected wall
  widthM: number;
  heightM: number;
  swing?: 'inward' | 'outward';
  segmentIndex?: number;
}

export interface RoomDimensions {
  widthM: number;       // Bounding-box width
  lengthM: number;      // Bounding-box length
  heightM: number;      // Wall height
  shapeType?: RoomShapeType;
  polygonVertices?: [number, number][]; // 2-D floor points in metres, centroid at [0,0]
  door?: DoorConfig;
  wallColor?: string;   // Dominant wall paint color hex (auto-sampled from photos)
  floorColor?: string;  // Dominant floor surface color hex (auto-sampled from photos)
}

export interface FurnitureItem {
  id: string;
  label: string;
  glbUrl: string;
  dimensions: [number, number, number];
  position: [number, number, number];
  rotationY: number;
  dominantColor?: string;
  materialType?: string;
  templateId?: string;
  colorTint?: string;
  materialPreset?: string;
  meshSource?: 'template' | 'reconstruction' | 'custom_glb';
  placement?: 'floor' | 'wall';
  placementType?: PlacementType;
  isRug?: boolean;
  supportsStacking?: boolean;
  parentId?: string | null;
  attachedWall?: WallAttachmentId;
  isCustomModel?: boolean;
  customModelId?: string;
  customModelName?: string;
  customModelBaseDims?: [number, number, number];
}

export interface StudioNotice {
  id: string;
  tone: 'info' | 'warning' | 'error';
  message: string;
}

export interface DetectionReviewItem {
  itemId: string;
  label: string;
  confidence: number;
  bboxNormalized: [number, number, number, number];
  previewUrl: string;
  dimensionsEstimated: [number, number, number];
  dominantColor?: string;
  materialType?: string;
}

export interface DetectionReviewPayload {
  jobId: string;
  photoCount: number;
  detectedCount: number;
  detections: DetectionReviewItem[];
}

export type JobStage =
  | 'idle'
  | 'queued'
  | 'segmenting'
  | 'inpainting'
  | 'generating_3d'
  | 'optimizing'
  | 'ready'
  | 'error';

export interface JobStatus {
  jobId: string;
  stage: JobStage;
  progress: number;
  message: string;
  error?: string;
  detections?: DetectionReviewItem[];
}

export interface SceneManifest {
  jobId: string;
  roomDimensions: RoomDimensions;
  textures: {
    floor?: string;
    walls?: string[];
  };
  furniture: FurnitureItem[];
}
