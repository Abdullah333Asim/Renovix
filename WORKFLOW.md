# Renovix Processing Workflow

This document outlines the stateless request lifecycle executed by Renovix when converting 1 to 4 directional room photos into an interactive 3D room layout.

```mermaid
flowchart TD
    A["PhotoWizardModal (Browser)"] -->|1. Offscreen Canvas Resize & JPEG Compress| B["POST /api/v1/rooms/generate (multipart/form-data)"]
    B -->|2. In-Memory Validation & Read| C["stream_room_generation (Stateless SSE Generator)"]
    C -->|3. status: queued & segmenting| A
    C -->|4. Directional Prompts + Base64 Images| D["Gemini Vision API (gemini-3-flash-preview / fallback)"]
    D -->|5. Validated TopologicalRoomPlan + Pillow Color Fallback| E["6-Pass Deterministic Spatial Solver"]
    E -->|6. status: optimizing & ready + manifest + done| A
    A -->|7. loadGeneratedScene Atomic Hydration| F["Three.js / React Three Fiber Viewport"]
```

## Pipeline Stages

1. **Client-Side Compression (`frontend/src/utils/imageCompressor.ts`)**
   - Decodes each uploaded image in the browser and resizes it via an offscreen `<canvas>` so its longest edge is at most `1280px`.
   - Encodes as `image/jpeg` at quality `0.82` and steps down to `0.72` (and lower if needed) when combined payloads exceed `3.8 MB` so requests stay safely under Vercel's `4.5 MB` body limit.

2. **In-Memory Request Ingestion (`backend/app/api/endpoints.py`)**
   - Validates room dimensions, image count (1 to 4), MIME types (`image/jpeg`, `image/png`, `image/webp`), and directional `photo_angles`.
   - Reads uploaded bytes purely in memory (`await upload.read()`) without writing to disk.
   - Returns a FastAPI `StreamingResponse` with `media_type="text/event-stream"`, `Cache-Control: no-cache, no-transform`, and `X-Accel-Buffering: no`.

3. **Topological Vision Analysis (`backend/app/pipeline/spatial_planner.py`)**
   - Sends labeled directional photos to Gemini Vision in JSON mode (`gemini-3-flash-preview` first, falling back to `gemini-2.5-flash` / `gemini-2.5-pro` / `gemini-flash-latest` on retryable status codes).
   - Validates all returned `template_id` and `material_preset` fields against the synchronized 35-item catalog and 13 presets (`catalog_registry.py`).
   - Uses a pure-Pillow gray-world white-balanced median-cut sampler (`sample_wall_and_floor_colors_pillow`) as fallback if wall or floor hex colors are missing.
   - Raises `VisionAnalysisError` on failure so the SSE stream emits an explicit `error` event rather than silently falling back to mock data.

4. **Deterministic 6-Pass Spatial Solver (`backend/app/pipeline/spatial_solver.py`)**
   - Pass 1: Resolves door configuration and floor/wall clearance zones.
   - Pass 2: Places primary floor anchors and wall-snapped items.
   - Pass 3: Resolves relative placements (`left_of`, `right_of`, `in_front_of`, `underneath`).
   - Pass 4: Mounts wall items flush against walls while avoiding doors and siblings.
   - Pass 5: Stacks tabletop items (`placement_type == "surface"`) onto supporting surfaces.
   - Pass 6: Iteratively resolves 2D OBB overlaps, enforces room bounds and door clearance, and synchronizes stacked children.

5. **Client Stream Consumption & Scene Hydration (`frontend/src/services/api.ts`, `frontend/src/hooks/useSSE.ts`)**
   - Reads SSE chunks incrementally from `fetch().body.getReader()` using a streaming `TextDecoder`.
   - Supports immediate cancellation via `AbortController` when the user cancels or closes the wizard.
   - Hydrates the Zustand room store atomically via `loadGeneratedScene` upon receiving the `manifest` event.
