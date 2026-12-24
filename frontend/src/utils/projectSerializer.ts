import type {
  BoxWallId,
  DoorConfig,
  FurnitureItem,
  PlacementType,
  RoomDimensions,
  WallAttachmentId,
} from '../types/room';
import { getTemplateById } from '../catalog/furnitureCatalog';
import {
  encodeCustomModelForProject,
  getCustomModel,
  registerCustomModelFromBase64,
  type EncodedCustomModel,
} from './customModelLoader';

export const PROJECT_SCHEMA_VERSION = 1 as const;

export interface RenovixProjectFileV1 {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  savedAt: string;
  room: {
    shapeMode: 'box' | 'polygon';
    width_m: number;
    length_m: number;
    height_m: number;
    polygonVertices?: [number, number][];
    wallColor: string;
    floorColor: string;
    door?: DoorConfig;
  };
  furniture: FurnitureItem[];
  embeddedModels?: Record<string, EncodedCustomModel>;
}

export interface ProjectSerializationResult {
  project: RenovixProjectFileV1;
  omittedOversizedModels: string[];
}

export interface HydratedProjectData {
  dimensions: RoomDimensions;
  wallColor: string;
  floorColor: string;
  furniture: FurnitureItem[];
  missingExternalModels: string[];
}

const VALID_WALLS: readonly BoxWallId[] = ['front', 'back', 'left', 'right'];
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function isValidNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isVec3(v: unknown): v is [number, number, number] {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    isValidNumber(v[0]) &&
    isValidNumber(v[1]) &&
    isValidNumber(v[2])
  );
}

function isBoxWall(v: unknown): v is BoxWallId {
  return typeof v === 'string' && (VALID_WALLS as readonly string[]).includes(v);
}

/**
 * Serialize full editable room state into a versioned v1 JSON object.
 * Embeds custom .glb models <= 5 MB as base64; flags larger models so the UI can notify cleanly.
 */
export function serializeProject(
  dimensions: RoomDimensions,
  wallColor: string,
  floorColor: string,
  furniture: FurnitureItem[],
): ProjectSerializationResult {
  const isPolygon =
    dimensions.shapeType === 'custom_polygon' &&
    Boolean(dimensions.polygonVertices && dimensions.polygonVertices.length >= 3);

  const embeddedModels: Record<string, EncodedCustomModel> = {};
  const omittedOversizedModels: string[] = [];

  for (const item of furniture) {
    if (!item.isCustomModel || !item.customModelId) continue;
    if (embeddedModels[item.customModelId]) continue;

    const encoded = encodeCustomModelForProject(item.customModelId);
    if (encoded.status === 'embedded') {
      embeddedModels[item.customModelId] = encoded.data;
    } else if (encoded.status === 'oversized') {
      omittedOversizedModels.push(encoded.fileName);
    }
  }

  const cleanFurniture: FurnitureItem[] = furniture.map((item) => ({
    id: item.id,
    label: item.label,
    glbUrl: item.glbUrl || '',
    dimensions: [item.dimensions[0], item.dimensions[1], item.dimensions[2]],
    position: [item.position[0], item.position[1], item.position[2]],
    rotationY: item.rotationY,
    dominantColor: item.dominantColor,
    materialType: item.materialType,
    templateId: item.templateId,
    colorTint: item.colorTint,
    materialPreset: item.materialPreset,
    meshSource: item.meshSource,
    placement: item.placement,
    placementType: item.placementType,
    isRug: item.isRug,
    supportsStacking: item.supportsStacking,
    parentId: item.parentId ?? null,
    attachedWall: item.attachedWall,
    isCustomModel: item.isCustomModel,
    customModelId: item.customModelId,
    customModelName: item.customModelName,
    customModelBaseDims: item.customModelBaseDims
      ? [
          item.customModelBaseDims[0],
          item.customModelBaseDims[1],
          item.customModelBaseDims[2],
        ]
      : undefined,
  }));

  const project: RenovixProjectFileV1 = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    room: {
      shapeMode: isPolygon ? 'polygon' : 'box',
      width_m: Number(dimensions.widthM.toFixed(3)),
      length_m: Number(dimensions.lengthM.toFixed(3)),
      height_m: Number(dimensions.heightM.toFixed(3)),
      ...(isPolygon && dimensions.polygonVertices
        ? {
            polygonVertices: dimensions.polygonVertices.map(
              ([x, z]) => [Number(x.toFixed(3)), Number(z.toFixed(3))] as [number, number],
            ),
          }
        : {}),
      wallColor: HEX_RE.test(wallColor) ? wallColor.toUpperCase() : '#E8E2D9',
      floorColor: HEX_RE.test(floorColor) ? floorColor.toUpperCase() : '#C8BFB0',
      ...(dimensions.door
        ? {
            door: {
              wall: dimensions.door.wall,
              position: Number(dimensions.door.position.toFixed(3)),
              widthM: Number(dimensions.door.widthM.toFixed(3)),
              heightM: Number(dimensions.door.heightM.toFixed(3)),
              swing: dimensions.door.swing === 'outward' ? 'outward' : 'inward',
              ...(dimensions.door.segmentIndex !== undefined
                ? { segmentIndex: dimensions.door.segmentIndex }
                : {}),
            },
          }
        : {}),
    },
    furniture: cleanFurniture,
    ...(Object.keys(embeddedModels).length > 0 ? { embeddedModels } : {}),
  };

  return { project, omittedOversizedModels };
}

export function downloadProjectJson(project: RenovixProjectFileV1): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const fileName = `renovix-room-${stamp}.renovix.json`;

  const json = JSON.stringify(project, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
  return fileName;
}

/**
 * Strictly parse and validate a .json project file before hydrating it into roomStore.
 */
export function parseProjectJson(rawText: string): RenovixProjectFileV1 {
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid project file structure.');
  }

  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported project schemaVersion (${String(obj.schemaVersion ?? 'missing')}). Expected version ${PROJECT_SCHEMA_VERSION}.`,
    );
  }

  if (!obj.room || typeof obj.room !== 'object' || Array.isArray(obj.room)) {
    throw new Error('Project file is missing room configuration.');
  }

  const room = obj.room as Record<string, unknown>;
  const widthM = room.width_m;
  const lengthM = room.length_m;
  const heightM = room.height_m;
  if (
    !isValidNumber(widthM) ||
    widthM < 0.5 ||
    widthM > 50 ||
    !isValidNumber(lengthM) ||
    lengthM < 0.5 ||
    lengthM > 50 ||
    !isValidNumber(heightM) ||
    heightM < 1 ||
    heightM > 20
  ) {
    throw new Error('Project file has invalid room dimensions.');
  }

  const shapeMode: 'box' | 'polygon' = room.shapeMode === 'polygon' ? 'polygon' : 'box';
  let polygonVertices: [number, number][] | undefined;
  if (shapeMode === 'polygon') {
    if (!Array.isArray(room.polygonVertices) || room.polygonVertices.length < 3) {
      throw new Error('Polygon room project must include at least 3 floorplan vertices.');
    }
    polygonVertices = room.polygonVertices.map((pt, idx) => {
      if (!Array.isArray(pt) || pt.length !== 2 || !isValidNumber(pt[0]) || !isValidNumber(pt[1])) {
        throw new Error(`Invalid polygon vertex at index ${idx}.`);
      }
      return [pt[0], pt[1]] as [number, number];
    });
  }

  const wallColor =
    typeof room.wallColor === 'string' && HEX_RE.test(room.wallColor.trim())
      ? room.wallColor.trim().toUpperCase()
      : '#E8E2D9';
  const floorColor =
    typeof room.floorColor === 'string' && HEX_RE.test(room.floorColor.trim())
      ? room.floorColor.trim().toUpperCase()
      : '#C8BFB0';

  let door: DoorConfig | undefined;
  if (room.door !== undefined && room.door !== null) {
    if (typeof room.door !== 'object' || Array.isArray(room.door)) {
      throw new Error('Project file contains an invalid door configuration.');
    }
    const d = room.door as Record<string, unknown>;
    door = {
      wall: isBoxWall(d.wall) ? d.wall : 'front',
      position: isValidNumber(d.position) ? d.position : 0,
      widthM: isValidNumber(d.widthM) && d.widthM > 0.3 && d.widthM < 4 ? d.widthM : 0.9,
      heightM: isValidNumber(d.heightM) && d.heightM > 1 && d.heightM < 5 ? d.heightM : 2.1,
      swing: d.swing === 'outward' ? 'outward' : 'inward',
      segmentIndex: isValidNumber(d.segmentIndex) && d.segmentIndex >= 0 ? Math.floor(d.segmentIndex) : 0,
    };
  }

  if (!Array.isArray(obj.furniture)) {
    throw new Error('Project file is missing the furniture array.');
  }

  const furniture: FurnitureItem[] = obj.furniture.map((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`Invalid furniture entry at index ${idx}.`);
    }
    const f = entry as Record<string, unknown>;
    if (typeof f.id !== 'string' || !f.id.trim()) {
      throw new Error(`Furniture entry ${idx} is missing a valid id.`);
    }
    if (!isVec3(f.dimensions) || f.dimensions.some((n) => n <= 0 || n > 25)) {
      throw new Error(`Furniture entry "${f.id}" has invalid dimensions.`);
    }
    if (!isVec3(f.position)) {
      throw new Error(`Furniture entry "${f.id}" has an invalid position.`);
    }

    const templateId = typeof f.templateId === 'string' && f.templateId ? f.templateId : undefined;
    const tpl = templateId ? getTemplateById(templateId) : undefined;
    const isCustomModel = Boolean(f.isCustomModel && typeof f.customModelId === 'string');

    let placementType: PlacementType = 'floor';
    if (f.placementType === 'floor' || f.placementType === 'wall' || f.placementType === 'surface') {
      placementType = f.placementType;
    } else if (tpl) {
      placementType = tpl.placementType;
    } else if (f.placement === 'wall') {
      placementType = 'wall';
    }

    let attachedWall: WallAttachmentId | undefined;
    if (isBoxWall(f.attachedWall)) {
      attachedWall = f.attachedWall;
    } else if (isValidNumber(f.attachedWall) && f.attachedWall >= 0) {
      attachedWall = Math.floor(f.attachedWall);
    }

    const parentId =
      typeof f.parentId === 'string' && f.parentId.trim() ? f.parentId.trim() : null;

    return {
      id: f.id.trim(),
      label: typeof f.label === 'string' && f.label.trim() ? f.label.trim() : tpl?.name ?? 'Furniture',
      glbUrl: typeof f.glbUrl === 'string' ? f.glbUrl : '',
      dimensions: [f.dimensions[0], f.dimensions[1], f.dimensions[2]],
      position: [f.position[0], f.position[1], f.position[2]],
      rotationY: isValidNumber(f.rotationY) ? f.rotationY : 0,
      dominantColor: typeof f.dominantColor === 'string' ? f.dominantColor : undefined,
      materialType: typeof f.materialType === 'string' ? f.materialType : undefined,
      templateId,
      colorTint: typeof f.colorTint === 'string' ? f.colorTint : undefined,
      materialPreset: typeof f.materialPreset === 'string' ? f.materialPreset : undefined,
      meshSource: isCustomModel
        ? 'custom_glb'
        : f.meshSource === 'reconstruction'
          ? 'reconstruction'
          : 'template',
      placement: placementType === 'wall' ? 'wall' : 'floor',
      placementType,
      isRug: typeof f.isRug === 'boolean' ? f.isRug : tpl?.isRug,
      supportsStacking:
        typeof f.supportsStacking === 'boolean' ? f.supportsStacking : tpl?.supportsStacking,
      parentId,
      attachedWall: placementType === 'wall' ? attachedWall : undefined,
      isCustomModel: isCustomModel || undefined,
      customModelId: isCustomModel ? (f.customModelId as string) : undefined,
      customModelName:
        isCustomModel && typeof f.customModelName === 'string' ? f.customModelName : undefined,
      customModelBaseDims: isCustomModel && isVec3(f.customModelBaseDims)
        ? [f.customModelBaseDims[0], f.customModelBaseDims[1], f.customModelBaseDims[2]]
        : isCustomModel
          ? [f.dimensions[0], f.dimensions[1], f.dimensions[2]]
          : undefined,
    };
  });

  // Validate embedded models map if present
  let embeddedModels: Record<string, EncodedCustomModel> | undefined;
  if (obj.embeddedModels !== undefined) {
    if (!obj.embeddedModels || typeof obj.embeddedModels !== 'object' || Array.isArray(obj.embeddedModels)) {
      throw new Error('Project file contains an invalid embeddedModels table.');
    }
    embeddedModels = {};
    for (const [key, val] of Object.entries(obj.embeddedModels as Record<string, unknown>)) {
      if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
      const m = val as Record<string, unknown>;
      if (typeof m.base64 === 'string' && typeof m.fileName === 'string') {
        embeddedModels[key] = {
          fileName: m.fileName,
          mimeType: typeof m.mimeType === 'string' ? m.mimeType : 'model/gltf-binary',
          byteLength: isValidNumber(m.byteLength) ? m.byteLength : 0,
          base64: m.base64,
        };
      }
    }
  }

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    room: {
      shapeMode,
      width_m: widthM,
      length_m: lengthM,
      height_m: heightM,
      polygonVertices,
      wallColor,
      floorColor,
      door,
    },
    furniture,
    embeddedModels,
  };
}

/**
 * Restore embedded custom models from a parsed project file and return ready-to-load room state.
 */
export async function hydrateProjectFile(
  project: RenovixProjectFileV1,
): Promise<HydratedProjectData> {
  const missingExternalModels: string[] = [];

  if (project.embeddedModels) {
    for (const [modelId, encoded] of Object.entries(project.embeddedModels)) {
      try {
        await registerCustomModelFromBase64(modelId, encoded);
      } catch {
        missingExternalModels.push(encoded.fileName);
      }
    }
  }

  const hydratedFurniture: FurnitureItem[] = [];
  for (const item of project.furniture) {
    if (item.isCustomModel && item.customModelId) {
      const reg = getCustomModel(item.customModelId);
      if (!reg) {
        missingExternalModels.push(item.customModelName || item.label);
        continue;
      }
      hydratedFurniture.push({
        ...item,
        customModelBaseDims: item.customModelBaseDims ?? [...reg.baseDimensions],
      });
    } else {
      hydratedFurniture.push(item);
    }
  }

  const dimensions: RoomDimensions = {
    widthM: project.room.width_m,
    lengthM: project.room.length_m,
    heightM: project.room.height_m,
    shapeType: project.room.shapeMode === 'polygon' ? 'custom_polygon' : 'rectangle',
    polygonVertices: project.room.polygonVertices,
    wallColor: project.room.wallColor,
    floorColor: project.room.floorColor,
    door: project.room.door,
  };

  return {
    dimensions,
    wallColor: project.room.wallColor,
    floorColor: project.room.floorColor,
    furniture: hydratedFurniture,
    missingExternalModels,
  };
}
