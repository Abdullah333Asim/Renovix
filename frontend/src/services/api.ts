import type { RoomDimensions } from '../types/room';
import {
  compressRoomImages,
  type CompressedBatchResult,
} from '../utils/imageCompressor';

/**
 * Same-origin API base URL by default ('' -> `/api/v1/...` on Vercel and via
 * Vite's dev proxy locally). Set `VITE_API_BASE_URL` only when targeting an
 * external backend origin.
 */
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export type PhotoAngle = 'back' | 'left' | 'right' | 'front' | 'general';

export interface GenerateRoomRequest {
  dimensions: Pick<RoomDimensions, 'widthM' | 'lengthM' | 'heightM'>;
  images: File[];
  photoAngles: PhotoAngle[];
  estimateDimensions: boolean;
  detectDoor: boolean;
  signal?: AbortSignal;
}

export interface RoomGenerationStreamCallbacks {
  onPhaseChange?: (
    phase: 'compressing' | 'uploading',
    compression?: CompressedBatchResult,
  ) => void;
  onStatus?: (raw: Record<string, unknown>) => void;
  onDetections?: (raw: Record<string, unknown>) => void;
  onManifest?: (raw: Record<string, unknown>) => void;
  onDone?: (raw: Record<string, unknown>) => void;
  onError?: (message: string, raw?: Record<string, unknown>) => void;
}

export interface StreamGenerateResult {
  outcome: 'ready' | 'error' | 'aborted';
  error?: string;
}

interface ParsedSSEFrame {
  event: string;
  data: string;
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof DOMException && err.name === 'AbortError';
}

async function parseErrorDetail(res: Response): Promise<string> {
  const rawText = await res.text();
  if (!rawText) return `Server returned HTTP ${res.status}`;
  try {
    const parsed = JSON.parse(rawText) as { detail?: unknown; message?: unknown };
    if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
      return parsed.detail.trim();
    }
    if (Array.isArray(parsed.detail) && parsed.detail.length > 0) {
      const first = parsed.detail[0] as { msg?: string; loc?: unknown[] };
      if (first?.msg) return first.msg;
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim();
    }
  } catch {
    // Fall back to plain text below
  }
  return rawText.slice(0, 240);
}

function parseSSEFrame(rawFrame: string): ParsedSSEFrame | null {
  const lines = rawFrame.split(/\r?\n/);
  let event = 'message';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    const colonIdx = line.indexOf(':');
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
    if (value.startsWith(' ')) value = value.slice(1);

    if (field === 'event') {
      event = value.trim() || 'message';
    } else if (field === 'data') {
      dataLines.push(value);
    }
  }

  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join('\n') };
}

/**
 * Compress 1–4 directional room photos in the browser, submit them in a single
 * POST `/api/v1/rooms/generate` request, and read SSE frames incrementally via
 * `response.body.getReader()` with full `AbortController` cancellation support.
 */
export async function streamGenerateRoom(
  req: GenerateRoomRequest,
  callbacks: RoomGenerationStreamCallbacks,
): Promise<StreamGenerateResult> {
  if (req.signal?.aborted) {
    return { outcome: 'aborted' };
  }

  callbacks.onPhaseChange?.('compressing');
  let compressed: CompressedBatchResult;
  try {
    compressed = await compressRoomImages(req.images);
  } catch (err: unknown) {
    if (isAbortError(err, req.signal)) {
      return { outcome: 'aborted' };
    }
    const msg =
      err instanceof Error ? err.message : 'Failed to compress room photos before upload.';
    callbacks.onError?.(msg);
    return { outcome: 'error', error: msg };
  }

  if (req.signal?.aborted) {
    return { outcome: 'aborted' };
  }

  const form = new FormData();
  form.append('width_m', String(req.dimensions.widthM));
  form.append('length_m', String(req.dimensions.lengthM));
  form.append('height_m', String(req.dimensions.heightM));
  form.append('estimate_dimensions', req.estimateDimensions ? 'true' : 'false');
  form.append('detect_door', req.detectDoor ? 'true' : 'false');
  form.append('photo_angles', JSON.stringify(req.photoAngles));

  compressed.files.forEach((file) => {
    form.append('images', file);
  });

  callbacks.onPhaseChange?.('uploading', compressed);

  const endpointUrl = `${API_BASE_URL}/api/v1/rooms/generate`;
  let res: Response;
  try {
    res = await fetch(endpointUrl, {
      method: 'POST',
      body: form,
      headers: {
        Accept: 'text/event-stream',
      },
      signal: req.signal,
    });
  } catch (err: unknown) {
    if (isAbortError(err, req.signal)) {
      return { outcome: 'aborted' };
    }
    const detail = err instanceof Error ? err.message : 'Network error';
    const target = API_BASE_URL || 'same-origin API';
    const message = `Unable to reach the room generation server (${target}). ${detail}`;
    callbacks.onError?.(message);
    return { outcome: 'error', error: message };
  }

  if (!res.ok) {
    const detail = await parseErrorDetail(res);
    callbacks.onError?.(detail);
    return { outcome: 'error', error: detail };
  }

  if (!res.body) {
    const message = 'Room generation server did not return a readable event stream.';
    callbacks.onError?.(message);
    return { outcome: 'error', error: message };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedManifest = false;
  let terminalError: string | null = null;

  const dispatchFrame = (rawFrame: string) => {
    const frame = parseSSEFrame(rawFrame);
    if (!frame) return;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(frame.data) as Record<string, unknown>;
    } catch {
      return;
    }

    if (frame.event === 'manifest') {
      receivedManifest = true;
      callbacks.onManifest?.(parsed);
      return;
    }

    if (frame.event === 'done') {
      callbacks.onDone?.(parsed);
      return;
    }

    if (frame.event === 'detections_reviewed') {
      callbacks.onDetections?.(parsed);
      return;
    }

    if (frame.event === 'error' || parsed.stage === 'error') {
      const msg =
        (typeof parsed.error === 'string' && parsed.error.trim()) ||
        (typeof parsed.message === 'string' && parsed.message.trim()) ||
        'Room analysis failed.';
      terminalError = msg;
      callbacks.onError?.(msg, parsed);
      return;
    }

    if (frame.event === 'status' || frame.event === 'message') {
      if ('connected' in parsed) return;
      callbacks.onStatus?.(parsed);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? '';

      for (const part of parts) {
        if (part.trim()) {
          dispatchFrame(part);
        }
      }

      if (terminalError !== null) {
        break;
      }
    }

    if (buffer.trim() && terminalError === null) {
      dispatchFrame(buffer);
    }
  } catch (err: unknown) {
    if (isAbortError(err, req.signal)) {
      return { outcome: 'aborted' };
    }
    const detail = err instanceof Error ? err.message : 'Connection interrupted';
    const message = `Lost connection to the room generation stream. ${detail}`;
    callbacks.onError?.(message);
    return { outcome: 'error', error: message };
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel errors on already-closed streams
    }
    reader.releaseLock();
  }

  if (req.signal?.aborted) {
    return { outcome: 'aborted' };
  }
  if (terminalError !== null) {
    return { outcome: 'error', error: terminalError };
  }
  if (!receivedManifest) {
    const message =
      'The room generation stream ended before a scene manifest was received. Please retry.';
    callbacks.onError?.(message);
    return { outcome: 'error', error: message };
  }

  return { outcome: 'ready' };
}
