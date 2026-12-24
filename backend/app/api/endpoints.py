"""
API Router — /api/v1/rooms/

Routes
------
POST /api/v1/rooms/generate
    Accept multipart form: room dimensions + 1-4 images (read strictly in memory).
    Processes everything inside a single stateless request and returns a
    Server-Sent Events StreamingResponse (`status` -> `manifest` -> `done`, or `error`).
"""
from __future__ import annotations

import json
import logging
import mimetypes
from typing import Optional

from fastapi import (
    APIRouter,
    File,
    Form,
    HTTPException,
    UploadFile,
)
from fastapi.responses import StreamingResponse

from app.core.job_manager import stream_room_generation
from app.schemas import ErrorResponse, RoomDimensions

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/rooms", tags=["rooms"])

ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}
VALID_PHOTO_ANGLES = {"back", "left", "right", "front", "general"}
MAX_IMAGES = 4
MAX_IMAGE_BYTES = 20 * 1024 * 1024  # 20 MB per file


def _parse_photo_angles(raw_angles: Optional[list[str]], image_count: int) -> list[str]:
    """
    Parse `photo_angles` accepted as either:
      - omitted / None -> ["general"] * image_count
      - JSON array string (e.g. '["back", "left"]')
      - repeated form fields (e.g. photo_angles=back&photo_angles=left)
    Aligns output list by index with `images`.
    """
    if not raw_angles:
        return ["general"] * image_count

    expanded: list[str] = []
    for entry in raw_angles:
        val = (entry or "").strip()
        if not val:
            expanded.append("general")
            continue
        if val.startswith("["):
            try:
                parsed = json.loads(val)
            except json.JSONDecodeError as exc:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid JSON in photo_angles: {exc}",
                )
            if not isinstance(parsed, list):
                raise HTTPException(
                    status_code=400,
                    detail="photo_angles JSON must be an array of strings.",
                )
            for item in parsed:
                expanded.append(str(item or "general").strip().lower())
        elif "," in val and len(raw_angles) == 1:
            for part in val.split(","):
                expanded.append(part.strip().lower() or "general")
        else:
            expanded.append(val.lower())

    normalized: list[str] = []
    for angle in expanded:
        if not angle:
            normalized.append("general")
            continue
        if angle not in VALID_PHOTO_ANGLES:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Invalid photo angle '{angle}'. "
                    f"Must be one of: {', '.join(sorted(VALID_PHOTO_ANGLES))}."
                ),
            )
        normalized.append(angle)

    if len(normalized) < image_count:
        normalized.extend(["general"] * (image_count - len(normalized)))
    return normalized[:image_count]


@router.post(
    "/generate",
    response_class=StreamingResponse,
    responses={400: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
    summary="Analyze room photos and stream 3D layout generation via SSE",
)
async def generate_room(
    width_m: float = Form(4.0),
    length_m: float = Form(5.0),
    height_m: float = Form(2.7),
    images: list[UploadFile] = File(...),
    photo_angles: Optional[list[str]] = Form(None),
    estimate_dimensions: bool = Form(False),
    detect_door: bool = Form(True),
):
    # 1. Validate dimensions
    try:
        dimensions = RoomDimensions(width_m=width_m, length_m=length_m, height_m=height_m)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid dimensions: {exc}")

    # 2. Validate uploaded images and read purely in memory (zero disk writes)
    if not images or len(images) > MAX_IMAGES:
        raise HTTPException(
            status_code=400,
            detail=f"Provide between 1 and {MAX_IMAGES} images.",
        )

    image_bytes: list[bytes] = []
    for idx, img in enumerate(images):
        mime = (img.content_type or mimetypes.guess_type(img.filename or "")[0] or "").lower()
        if mime not in ALLOWED_MIME:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported image type '{mime}'. Use JPEG, PNG, or WebP.",
            )
        raw = await img.read()
        if not raw:
            raise HTTPException(
                status_code=400,
                detail=f"Image {idx + 1} is empty.",
            )
        if len(raw) > MAX_IMAGE_BYTES:
            raise HTTPException(
                status_code=400,
                detail=f"Image {idx + 1} exceeds the 20 MB limit.",
            )
        image_bytes.append(raw)

    # 3. Parse and align directional photo angles
    resolved_angles = _parse_photo_angles(photo_angles, len(image_bytes))

    logger.info(
        "Streaming room generation (photos=%d, total_bytes=%d, angles=%s, estimate_dims=%s, detect_door=%s)",
        len(image_bytes),
        sum(len(b) for b in image_bytes),
        resolved_angles,
        estimate_dimensions,
        detect_door,
    )

    return StreamingResponse(
        stream_room_generation(
            dimensions=dimensions,
            image_bytes=image_bytes,
            photo_angles=resolved_angles,
            estimate_dimensions=estimate_dimensions,
            detect_door=detect_door,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )
