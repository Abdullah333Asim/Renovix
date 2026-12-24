"""
Vercel Serverless Function entry point for the Renovix FastAPI backend.

Adds `backend/` to `sys.path` and re-exports the ASGI `app` instance from
`backend/main.py`.
"""
from __future__ import annotations

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from main import app  # noqa: E402, F401
