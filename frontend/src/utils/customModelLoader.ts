import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const MAX_EMBED_GLB_BYTES = 5 * 1024 * 1024; // 5 MB base64 embed limit in .json projects
export const MAX_IMPORT_GLB_BYTES = 50 * 1024 * 1024; // 50 MB import safety limit

const MIN_NORMALIZED_SPAN_M = 0.4;
const MAX_NORMALIZED_SPAN_M = 2.2;
const TARGET_LARGE_SPAN_M = 1.6;
const TARGET_SMALL_SPAN_M = 0.65;

export interface RegisteredCustomModel {
  id: string;
  fileName: string;
  mimeType: string;
  byteLength: number;
  normalizedScene: THREE.Group;
  baseDimensions: [number, number, number]; // Normalized intrinsic [W, H, D] in metres
  rawBuffer: ArrayBuffer | null;
}

export interface ImportedCustomModelResult {
  modelId: string;
  fileName: string;
  label: string;
  dimensions: [number, number, number];
  byteLength: number;
  wasRescaled: boolean;
}

export interface EncodedCustomModel {
  fileName: string;
  mimeType: string;
  byteLength: number;
  base64: string;
}

const modelRegistry = new Map<string, RegisteredCustomModel>();
const gltfLoader = new GLTFLoader();

function deriveCleanLabel(fileName: string): string {
  const withoutExt = fileName.replace(/\.(glb|gltf)$/i, '').trim();
  const spaced = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!spaced) return 'Imported Model';
  return spaced
    .split(' ')
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
    .join(' ')
    .slice(0, 48);
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      for (const value of Object.values(mat as unknown as Record<string, unknown>)) {
        if (value && typeof value === 'object' && 'isTexture' in value) {
          (value as THREE.Texture).dispose();
        }
      }
      mat.dispose();
    }
  });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function isJsonGltfBuffer(buffer: ArrayBuffer, fileName: string): boolean {
  if (/\.gltf$/i.test(fileName)) return true;
  const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  // Binary GLB starts with ASCII "glTF" (0x67 0x6C 0x54 0x46)
  if (head.length === 4 && head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46) {
    return false;
  }
  const textHead = new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(32, buffer.byteLength))).trimStart();
  return textHead.startsWith('{');
}

async function parseBufferToNormalizedModel(
  buffer: ArrayBuffer,
  fileName: string,
  mimeType: string,
  modelId: string,
): Promise<{ record: RegisteredCustomModel; wasRescaled: boolean }> {
  let gltf;
  try {
    if (isJsonGltfBuffer(buffer, fileName)) {
      const jsonText = new TextDecoder().decode(buffer);
      const parsed = JSON.parse(jsonText) as { buffers?: Array<{ uri?: string }> };
      const hasExternalBins = (parsed.buffers ?? []).some(
        (b) => typeof b.uri === 'string' && !b.uri.startsWith('data:'),
      );
      if (hasExternalBins) {
        throw new Error(
          'This .gltf file references external binary files. Export it as a self-contained .glb file and try again.',
        );
      }
      gltf = await gltfLoader.parseAsync(jsonText, '');
    } else {
      gltf = await gltfLoader.parseAsync(buffer.slice(0), '');
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('external binary')) {
      throw err;
    }
    const detail = err instanceof Error ? err.message : 'Invalid 3D file';
    throw new Error(`Could not load "${fileName}". Ensure it is a valid .glb or embedded .gltf file. (${detail})`);
  }

  const rawScene = gltf.scene;
  rawScene.updateMatrixWorld(true);

  const initialBox = new THREE.Box3().setFromObject(rawScene);
  if (initialBox.isEmpty()) {
    disposeObjectTree(rawScene);
    throw new Error(`"${fileName}" contains no renderable 3D geometry.`);
  }

  const rawSize = new THREE.Vector3();
  initialBox.getSize(rawSize);
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
  if (!Number.isFinite(maxDim) || maxDim <= 1e-6) {
    disposeObjectTree(rawScene);
    throw new Error(`"${fileName}" has invalid geometry dimensions.`);
  }

  // Normalize outlier unit scales (e.g. mm/cm exports) while preserving aspect ratio
  let scaleFactor = 1.0;
  let wasRescaled = false;
  if (maxDim > MAX_NORMALIZED_SPAN_M) {
    scaleFactor = TARGET_LARGE_SPAN_M / maxDim;
    wasRescaled = true;
  } else if (maxDim < MIN_NORMALIZED_SPAN_M) {
    scaleFactor = TARGET_SMALL_SPAN_M / maxDim;
    wasRescaled = true;
  }

  const innerPivot = new THREE.Group();
  rawScene.scale.multiplyScalar(scaleFactor);
  innerPivot.add(rawScene);
  innerPivot.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(innerPivot);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  scaledBox.getCenter(center);
  scaledBox.getSize(size);

  // Center X/Z at origin and shift lowest point flush to Y = 0
  rawScene.position.x -= center.x;
  rawScene.position.z -= center.z;
  rawScene.position.y -= scaledBox.min.y;

  // Enable shadows across every imported sub-mesh
  rawScene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });

  innerPivot.updateMatrixWorld(true);

  const baseDimensions: [number, number, number] = [
    Number(Math.max(0.05, size.x).toFixed(3)),
    Number(Math.max(0.05, size.y).toFixed(3)),
    Number(Math.max(0.05, size.z).toFixed(3)),
  ];

  // Dispose any prior entry with the same ID before replacing
  const existing = modelRegistry.get(modelId);
  if (existing) {
    disposeObjectTree(existing.normalizedScene);
  }

  const record: RegisteredCustomModel = {
    id: modelId,
    fileName,
    mimeType,
    byteLength: buffer.byteLength,
    normalizedScene: innerPivot,
    baseDimensions,
    rawBuffer: buffer.byteLength <= MAX_EMBED_GLB_BYTES ? buffer.slice(0) : null,
  };
  modelRegistry.set(modelId, record);

  return { record, wasRescaled };
}

/**
 * Import a local .glb or self-contained .gltf file into the in-memory model registry.
 */
export async function importCustomModelFile(file: File): Promise<ImportedCustomModelResult> {
  if (!/\.(glb|gltf)$/i.test(file.name)) {
    throw new Error('Unsupported file type. Select a .glb or .gltf 3D model.');
  }
  if (file.size === 0) {
    throw new Error(`"${file.name}" is empty.`);
  }
  if (file.size > MAX_IMPORT_GLB_BYTES) {
    throw new Error(`"${file.name}" exceeds the 50 MB import limit.`);
  }

  const buffer = await file.arrayBuffer();
  const modelId = `custom_glb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const mimeType = file.type || (/\.gltf$/i.test(file.name) ? 'model/gltf+json' : 'model/gltf-binary');

  const { record, wasRescaled } = await parseBufferToNormalizedModel(
    buffer,
    file.name,
    mimeType,
    modelId,
  );

  return {
    modelId: record.id,
    fileName: record.fileName,
    label: deriveCleanLabel(record.fileName),
    dimensions: [...record.baseDimensions] as [number, number, number],
    byteLength: record.byteLength,
    wasRescaled,
  };
}

/**
 * Restore an embedded base64 custom model from a saved .json project under its original ID.
 */
export async function registerCustomModelFromBase64(
  modelId: string,
  encoded: EncodedCustomModel,
): Promise<RegisteredCustomModel> {
  const buffer = base64ToArrayBuffer(encoded.base64);
  const { record } = await parseBufferToNormalizedModel(
    buffer,
    encoded.fileName,
    encoded.mimeType || 'model/gltf-binary',
    modelId,
  );
  return record;
}

export function getCustomModel(modelId: string | undefined): RegisteredCustomModel | undefined {
  if (!modelId) return undefined;
  return modelRegistry.get(modelId);
}

/**
 * Clone a registered normalized model scene for safe mounting inside a FurnitureItem instance.
 */
export function cloneCustomModelScene(modelId: string | undefined): THREE.Group | null {
  const record = getCustomModel(modelId);
  if (!record) return null;
  const cloned = record.normalizedScene.clone(true);
  cloned.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
  return cloned;
}

/**
 * Encode a custom model to base64 for embedding inside a saved .json project.
 * Returns { status: 'embedded', data } when <= 5 MB, or { status: 'oversized', fileName } when > 5 MB.
 */
export function encodeCustomModelForProject(
  modelId: string,
):
  | { status: 'embedded'; data: EncodedCustomModel }
  | { status: 'oversized'; fileName: string }
  | { status: 'missing' } {
  const record = modelRegistry.get(modelId);
  if (!record) return { status: 'missing' };
  if (!record.rawBuffer || record.byteLength > MAX_EMBED_GLB_BYTES) {
    return { status: 'oversized', fileName: record.fileName };
  }
  return {
    status: 'embedded',
    data: {
      fileName: record.fileName,
      mimeType: record.mimeType,
      byteLength: record.byteLength,
      base64: arrayBufferToBase64(record.rawBuffer),
    },
  };
}

/**
 * Dispose any registered custom models no longer referenced by the active scene or undo/redo stacks.
 */
export function pruneUnusedCustomModels(retainedIds: Set<string>): void {
  for (const [id, record] of modelRegistry.entries()) {
    if (!retainedIds.has(id)) {
      disposeObjectTree(record.normalizedScene);
      modelRegistry.delete(id);
    }
  }
}

export function clearAllCustomModels(): void {
  for (const record of modelRegistry.values()) {
    disposeObjectTree(record.normalizedScene);
  }
  modelRegistry.clear();
}
