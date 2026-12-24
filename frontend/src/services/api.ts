import type { RoomDimensions } from '../types/room';

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';

export type PhotoAngle = 'back' | 'left' | 'right' | 'front' | 'general';

export interface GenerateRoomRequest {
  dimensions: Pick<RoomDimensions, 'widthM' | 'lengthM' | 'heightM'>;
  images: File[];
  photoAngles: PhotoAngle[];
  estimateDimensions: boolean;
  detectDoor: boolean;
}

export interface GenerateJobResponse {
  jobId: string;
  status: string;
  streamUrl: string;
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

/**
 * Submit 1–4 directional room photos and room configuration to Phase 5A
 * POST /api/v1/rooms/generate.
 */
export async function generateRoom(req: GenerateRoomRequest): Promise<GenerateJobResponse> {
  const form = new FormData();
  form.append('width_m', String(req.dimensions.widthM));
  form.append('length_m', String(req.dimensions.lengthM));
  form.append('height_m', String(req.dimensions.heightM));
  form.append('estimate_dimensions', req.estimateDimensions ? 'true' : 'false');
  form.append('detect_door', req.detectDoor ? 'true' : 'false');
  form.append('photo_angles', JSON.stringify(req.photoAngles));

  req.images.forEach((file) => {
    form.append('images', file);
  });

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/v1/rooms/generate`, {
      method: 'POST',
      body: form,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Network error';
    throw new Error(
      `Unable to reach the room generation server (${API_BASE}). ${msg}`,
    );
  }

  if (!res.ok) {
    const detail = await parseErrorDetail(res);
    throw new Error(detail);
  }

  const raw = (await res.json()) as {
    job_id: string;
    status: string;
    stream_url: string;
  };

  return {
    jobId: raw.job_id,
    status: raw.status,
    streamUrl: raw.stream_url,
  };
}
