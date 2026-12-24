/**
 * Client-side room photo compression using an offscreen `<canvas>`.
 *
 * Resizes each photo so its longest edge is at most 1280px and encodes as JPEG
 * (quality 0.82). If the combined payload exceeds 3.8 MB, steps quality down to
 * 0.72 (and further if needed) so uploads stay safely below Vercel's 4.5 MB
 * request body limit.
 */

export const MAX_IMAGE_EDGE_PX = 1280;
export const INITIAL_JPEG_QUALITY = 0.82;
export const STEPDOWN_JPEG_QUALITY = 0.72;
export const SAFE_TOTAL_PAYLOAD_BYTES = Math.floor(3.8 * 1024 * 1024);
const HARD_PAYLOAD_CEILING_BYTES = Math.floor(4.2 * 1024 * 1024);

export interface CompressedBatchResult {
  files: File[];
  originalBytes: number;
  compressedBytes: number;
  qualityUsed: number;
}

interface DecodedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

function toJpegFileName(originalName: string): string {
  const trimmed = originalName.trim() || 'room-photo.jpg';
  const base = trimmed.replace(/\.[^.]+$/, '');
  return `${base || 'room-photo'}.jpg`;
}

async function decodeImageFile(file: File): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall through to HTMLImageElement loader below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Unable to decode image "${file.name}".`));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function encodeCanvasAsJpeg(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Browser failed to encode compressed JPEG image.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Resize a single image via an unattached offscreen `<canvas>` so its longest
 * edge is <= `maxEdgePx` and export as `image/jpeg`.
 */
export async function compressImageFile(
  file: File,
  maxEdgePx: number = MAX_IMAGE_EDGE_PX,
  quality: number = INITIAL_JPEG_QUALITY,
): Promise<File> {
  const decoded = await decodeImageFile(file);
  try {
    const { source, width, height } = decoded;
    if (width <= 0 || height <= 0) {
      throw new Error(`Image "${file.name}" has invalid dimensions.`);
    }

    const longest = Math.max(width, height);
    const scale = longest > maxEdgePx ? maxEdgePx / longest : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to acquire 2D canvas context for image compression.');
    }

    // Paint white backdrop first so transparent PNG/WebP cutouts don't turn black in JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, targetW, targetH);

    const blob = await encodeCanvasAsJpeg(canvas, quality);

    // Release canvas backing buffer promptly
    canvas.width = 0;
    canvas.height = 0;

    return new File([blob], toJpegFileName(file.name), {
      type: 'image/jpeg',
      lastModified: file.lastModified || Date.now(),
    });
  } finally {
    decoded.cleanup();
  }
}

/**
 * Compress 1–4 room photos for upload, keeping total payload safely below
 * Vercel's 4.5 MB request body limit.
 */
export async function compressRoomImages(files: File[]): Promise<CompressedBatchResult> {
  const originalBytes = files.reduce((sum, f) => sum + f.size, 0);

  let qualityUsed = INITIAL_JPEG_QUALITY;
  let compressed = await Promise.all(
    files.map((file) => compressImageFile(file, MAX_IMAGE_EDGE_PX, INITIAL_JPEG_QUALITY)),
  );
  let compressedBytes = compressed.reduce((sum, f) => sum + f.size, 0);

  // Step down to 0.72 if the combined payload exceeds 3.8 MB
  if (compressedBytes > SAFE_TOTAL_PAYLOAD_BYTES) {
    qualityUsed = STEPDOWN_JPEG_QUALITY;
    compressed = await Promise.all(
      files.map((file) => compressImageFile(file, MAX_IMAGE_EDGE_PX, STEPDOWN_JPEG_QUALITY)),
    );
    compressedBytes = compressed.reduce((sum, f) => sum + f.size, 0);
  }

  // Final safeguard if 4 unusually high-entropy photos still approach 4.5 MB
  if (compressedBytes > HARD_PAYLOAD_CEILING_BYTES) {
    qualityUsed = 0.65;
    compressed = await Promise.all(
      files.map((file) => compressImageFile(file, 1024, 0.65)),
    );
    compressedBytes = compressed.reduce((sum, f) => sum + f.size, 0);
  }

  return {
    files: compressed,
    originalBytes,
    compressedBytes,
    qualityUsed,
  };
}
