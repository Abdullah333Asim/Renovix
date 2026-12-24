# Renovix

Live application: [https://renovix3d.vercel.app](https://renovix3d.vercel.app)

Renovix is a desktop 3D room planner and interior staging studio built with React, Three.js (React Three Fiber), and FastAPI. Users can construct rectangular or custom-polygon rooms, generate initial 3D room layouts from 1 to 4 directional room photos via Gemini Vision and a deterministic 6-pass spatial solver, import custom `.glb`/`.gltf` models, and edit furniture placement, finishes, and lighting directly in the browser.

## Features

- **Photo-to-3D Room Generation**: Upload 1 to 4 directional room photos (Back, Left, Right, Front walls). Photos are resized and JPEG-compressed in the browser via an offscreen `<canvas>` (max 1280px edge, automatically staying below Vercel's 4.5 MB request limit), analyzed in memory by Gemini Vision against a 35-item furniture catalog, and positioned by a deterministic 6-pass 2D OBB spatial solver.
- **Stateless Single-Request SSE Streaming**: `POST /api/v1/rooms/generate` processes uploads strictly in memory with zero disk writes and streams live `status`, `manifest`, `done`, and `error` Server-Sent Events directly over the response body, with client-side `AbortController` cancellation.
- **Parametric Room & Custom Floorplans**: Configure rectangular room dimensions in metric or imperial units, draw custom polygon floorplans, adjust wall and floor colors, and configure door wall, offset, width, and swing direction.
- **Interactive 3D Viewport**: Orbit, top-down, and walkthrough camera modes, wall cutaway visibility, snapping and collision clamping for floor, wall-mounted, and stackable tabletop items, plus undo/redo history and JSON project save/load.
- **Furniture Catalog & Custom Models**: 35 procedural furniture templates with 13 material presets, custom color tinting, and local `.glb`/`.gltf` model import.

## Architecture

```text
Renovix/
├── api/
│   └── index.py                     # Vercel Python entrypoint exporting FastAPI `app`
├── backend/
│   ├── app/
│   │   ├── api/endpoints.py         # POST /api/v1/rooms/generate (in-memory SSE)
│   │   ├── core/job_manager.py      # Stateless async SSE pipeline orchestrator
│   │   ├── pipeline/
│   │   │   ├── catalog_registry.py  # 35 furniture templates + 13 material presets
│   │   │   ├── spatial_planner.py   # Gemini Vision client + pure-Pillow color fallback
│   │   │   └── spatial_solver.py    # Deterministic 6-pass 2D OBB layout solver
│   │   ├── config.py                # Environment & CORS configuration
│   │   └── schemas.py               # Pydantic request/response and manifest contracts
│   ├── data/test/test_room.jpg      # Sample test photo for verification
│   ├── tests/test_spatial_solver.py # Catalog sync, solver, SSE, and live Vision tests
│   ├── main.py                      # FastAPI app, CORS, /health & /api/health
│   └── requirements.txt             # Local backend Python dependencies
├── frontend/
│   ├── public/                      # Favicon, robots.txt, sitemap.xml
│   ├── src/
│   │   ├── catalog/                 # 35 procedural templates & material presets
│   │   ├── components/
│   │   │   ├── canvas/              # Three.js / R3F viewport, room shell, meshes
│   │   │   └── ui/                  # Toolbar, panels, inspector, photo & floorplan modals
│   │   ├── hooks/useSSE.ts          # Single-request fetch stream hook & manifest hydration
│   │   ├── services/api.ts          # Same-origin SSE fetch client
│   │   ├── store/roomStore.ts       # Zustand scene state, physics clamping, history
│   │   └── utils/                   # Canvas image compressor, OBB geometry, serializers
│   ├── index.html                   # Metadata, Open Graph, Twitter Card, JSON-LD
│   └── vite.config.ts               # Dev server proxy (/api and /health -> 127.0.0.1:8000)
├── .python-version                  # Pinned Python 3.12 runtime for Vercel
├── requirements.txt                 # Minimal serverless runtime dependencies for Vercel
└── vercel.json                      # Unified Vite static build + Python serverless rewrites
```

## Local Development

### Prerequisites

- Python 3.12+ (3.10+ supported)
- Node.js 20+ and npm
- A Google AI Studio API key (`GEMINI_API_KEY`) for photo-to-3D generation

### 1. Backend

```bash
cd backend
python -m venv .venv

# Windows (PowerShell)
.\.venv\Scripts\Activate.ps1

# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
# Edit backend/.env and set GEMINI_API_KEY

uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Health checks:
- `http://127.0.0.1:8000/health`
- `http://127.0.0.1:8000/api/health`
- OpenAPI docs: `http://127.0.0.1:8000/docs`

### 2. Frontend

```bash
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/health` to `http://127.0.0.1:8000`, so no `VITE_API_BASE_URL` override is needed during local development.

## API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/v1/rooms/generate` | Accepts multipart form data (`width_m`, `length_m`, `height_m`, `estimate_dimensions`, `detect_door`, `photo_angles`, and 1–4 `images`) and streams `text/event-stream` SSE events (`status`, `manifest`, `done`, or `error`). |
| `GET` | `/health` | Returns service status JSON (`200 OK`). |
| `GET` | `/api/health` | Same health check under the `/api` prefix (`200 OK`). |

## Vercel Deployment

Renovix deploys both the React/Vite frontend and the FastAPI backend inside a single Vercel project using the root `vercel.json`, `api/index.py`, `requirements.txt`, and `.python-version`:

1. Import the repository into Vercel with the repository root as the Project Root Directory.
2. Add the environment variable `GEMINI_API_KEY` in **Project Settings -> Environment Variables**.
3. Deploy. Vercel runs `cd frontend && npm ci && npm run build`, publishes static assets from `frontend/dist`, deploys `api/index.py` as a Python serverless function (`maxDuration: 300`, excluding frontend/test/data files), and routes `/api/*` and `/health` to FastAPI while serving the SPA from `/index.html`.

## Verification

### Backend

```bash
# Verify Vercel entrypoint imports cleanly from repo root
python -c "from api.index import app; print(app.title)"

# Run catalog sync, spatial solver, streaming SSE, Pillow fallback, and live Vision tests
backend/.venv/Scripts/python.exe backend/tests/test_spatial_solver.py
```

### Frontend

```bash
cd frontend
npx tsc --noEmit
npx tsc --noEmit -p tsconfig.app.json
npm run build
```

## License

MIT
