# Renovix

A desktop 3D room planner and interior design studio built with React, Three.js, and FastAPI.

**Live:** [renovix3d.vercel.app](https://renovix3d.vercel.app)

## Features

- **Photo to 3D:** Upload 1 to 4 directional photos of a room to generate a 3D layout using Gemini Vision and a deterministic spatial solver.
- **Custom Room Shapes:** Configure rectangular rooms or draw custom polygon floorplans with adjustable dimensions, wall/floor colors, and doors.
- **Interactive 3D Editing:** Orbit, top-down, and walkthrough camera views with automatic wall cutaways, collision detection, grid snapping, and undo/redo.
- **Furniture & Custom Models:** 35 procedural furniture items (floor, wall-mounted, and stackable tabletop pieces) with material presets, plus local `.glb`/`.gltf` model import.
- **Save & Export:** Save and reload editable `.json` projects, export scenes as `.glb`, or capture `.png` snapshots.

## Tech Stack

- **Frontend:** React, TypeScript, Three.js (`@react-three/fiber`), Zustand, Tailwind CSS, Vite
- **Backend:** FastAPI, Pydantic, Pillow, Google Gemini Vision API

## Running Locally

### Backend

```bash
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1   # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env           # Add your GEMINI_API_KEY
uvicorn main:app --reload --port 8000
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. API requests automatically proxy to the local FastAPI server on port `8000`.

## License

This project is licensed under the [MIT License](LICENSE).
