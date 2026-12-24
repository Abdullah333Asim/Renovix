"""
Renovix FastAPI Application Entry Point (Stateless / Zero Disk Writes)
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.endpoints import router as rooms_router
from app.config import get_settings

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    logger.info("Renovix API startup (pipeline_mode=%s, stateless=true)", settings.pipeline_mode)
    yield
    logger.info("Renovix API shutdown complete.")


app = FastAPI(
    title="Renovix API",
    description="3D Room Digital Twin & Spatial Interior Staging Engine",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(rooms_router)


@app.get("/health", tags=["system"], summary="Health check")
@app.get("/api/health", tags=["system"], summary="Health check (API prefix)")
async def health():
    return {
        "status": "ok",
        "version": "1.0.0",
        "pipeline_mode": settings.pipeline_mode,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
