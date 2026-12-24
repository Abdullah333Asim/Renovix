"""
Application settings loaded from environment variables and optional `.env` files.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parent.parent

DEFAULT_CORS_ORIGINS: tuple[str, ...] = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "https://renovix3d.vercel.app",
)

PRODUCTION_ORIGIN = "https://renovix3d.vercel.app"


class Settings(BaseSettings):
    # Comma-separated CORS origins (merged with production origin)
    cors_origins_str: str = ",".join(DEFAULT_CORS_ORIGINS)

    # Pipeline mode identifier reported by health check
    pipeline_mode: str = "real"

    # Gemini API key for Vision room analysis
    gemini_api_key: str = ""

    model_config = SettingsConfigDict(
        env_file=(_BACKEND_DIR / ".env", ".env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    def get_cors_origins(self) -> list[str]:
        """Return deduplicated CORS origins including the production domain."""
        origins = [o.strip().rstrip("/") for o in self.cors_origins_str.split(",") if o.strip()]
        for required in DEFAULT_CORS_ORIGINS:
            if required not in origins:
                origins.append(required)
        if PRODUCTION_ORIGIN not in origins:
            origins.append(PRODUCTION_ORIGIN)
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
