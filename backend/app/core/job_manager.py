"""
Stateless async SSE pipeline orchestrator for room generation.

Processes uploaded in-memory image bytes within a single HTTP request,
streaming structured Server-Sent Events (`status`, `manifest`, `done`, `error`)
with zero disk writes and zero cross-request in-memory state.
"""
from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import AsyncGenerator
from typing import Any, Optional

from app.schemas import (
    JobStage,
    JobStatusResponse,
    RoomDimensions,
    SceneManifest,
    SceneTextures,
)

logger = logging.getLogger(__name__)


def format_sse_event(event: str, data: dict[str, Any]) -> str:
    """Serialize a named SSE event frame."""
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


def _status_payload(
    job_id: str,
    stage: JobStage,
    progress: int,
    message: str,
    error: Optional[str] = None,
) -> dict[str, Any]:
    return JobStatusResponse(
        job_id=job_id,
        stage=stage,
        progress=progress,
        message=message,
        error=error,
        detections=[],
    ).model_dump()


def _resolve_room_dimensions(
    submitted: RoomDimensions,
    estimated: Any,
    estimate_dimensions: bool,
) -> tuple[float, float, float]:
    """
    When estimate_dimensions is False, treat submitted width/length/height as exact ground truth.
    When estimate_dimensions is True, adopt Gemini's anchor-calibrated estimate clamped to sane bounds.
    """
    if not estimate_dimensions or estimated is None:
        return submitted.width_m, submitted.length_m, submitted.height_m

    def _clamp(val: float, lo: float, hi: float) -> float:
        return round(max(lo, min(hi, float(val))), 2)

    est_w = _clamp(estimated.width_m, 2.0, 15.0)
    est_l = _clamp(estimated.length_m, 2.0, 15.0)
    est_h = _clamp(estimated.height_m, 2.2, 5.0)
    logger.info(
        "[PIPELINE] Adopted Gemini estimated dimensions: %.2fm x %.2fm x %.2fm (submitted: %.2fm x %.2fm x %.2fm)",
        est_w,
        est_l,
        est_h,
        submitted.width_m,
        submitted.length_m,
        submitted.height_m,
    )
    return est_w, est_l, est_h


async def stream_room_generation(
    dimensions: RoomDimensions,
    image_bytes: list[bytes],
    photo_angles: list[str],
    estimate_dimensions: bool = False,
    detect_door: bool = True,
    job_id: Optional[str] = None,
) -> AsyncGenerator[str, None]:
    """
    Run the full Gemini Vision -> 6-pass spatial solver pipeline inside one
    stateless async generator and yield SSE frames directly to the client.
    """
    from app.pipeline.spatial_planner import analyze_room_photos
    from app.pipeline.spatial_solver import solve_spatial_layout

    run_id = job_id or str(uuid.uuid4())
    logger.info(
        "[PIPELINE START] Run: %s | Photos: %d | Angles: %s | EstimateDims: %s | DetectDoor: %s",
        run_id,
        len(image_bytes),
        photo_angles,
        estimate_dimensions,
        detect_door,
    )

    if not image_bytes:
        yield format_sse_event(
            "error",
            _status_payload(
                run_id,
                JobStage.ERROR,
                0,
                "No uploaded room photos found",
                "At least one photo is required.",
            ),
        )
        return

    try:
        yield format_sse_event(
            "status",
            _status_payload(
                run_id,
                JobStage.QUEUED,
                5,
                "Preparing room photos...",
            ),
        )

        yield format_sse_event(
            "status",
            _status_payload(
                run_id,
                JobStage.SEGMENTING,
                20,
                f"Analyzing {len(image_bytes)} room photo(s) with Gemini Vision...",
            ),
        )

        plan = await asyncio.to_thread(
            analyze_room_photos,
            images=image_bytes,
            photo_angles=photo_angles,
            room_dimensions=dimensions,
            estimate_dimensions=estimate_dimensions,
            detect_door=detect_door,
        )

        resolved_w, resolved_l, resolved_h = _resolve_room_dimensions(
            submitted=dimensions,
            estimated=plan.estimated_dimensions,
            estimate_dimensions=estimate_dimensions,
        )

        floor_count = sum(1 for it in plan.furniture if it.placement_type == "floor")
        wall_count = sum(1 for it in plan.furniture if it.placement_type == "wall")
        surface_count = sum(1 for it in plan.furniture if it.placement_type == "surface")
        item_labels = [it.label for it in plan.furniture]

        yield format_sse_event(
            "status",
            _status_payload(
                run_id,
                JobStage.SEGMENTING,
                55,
                (
                    f"Identified {plan.room_type.replace('_', ' ')} with {len(plan.furniture)} item(s): "
                    f"{', '.join(item_labels) if item_labels else 'empty room'}"
                ),
            ),
        )

        yield format_sse_event(
            "status",
            _status_payload(
                run_id,
                JobStage.OPTIMIZING,
                75,
                "Solving deterministic wall, door, stacking & non-overlapping 3D layout...",
            ),
        )

        furniture_items, resolved_door = solve_spatial_layout(
            plan=plan,
            room_width_m=resolved_w,
            room_length_m=resolved_l,
            room_height_m=resolved_h,
            detect_door=detect_door,
            fallback_door=dimensions.door,
        )

        yield format_sse_event(
            "status",
            _status_payload(
                run_id,
                JobStage.OPTIMIZING,
                90,
                "Assembling 3D scene manifest...",
            ),
        )

        manifest = SceneManifest(
            job_id=run_id,
            room_dimensions=RoomDimensions(
                width_m=resolved_w,
                length_m=resolved_l,
                height_m=resolved_h,
                shape_type=dimensions.shape_type or "rectangle",
                polygon_vertices=dimensions.polygon_vertices,
                wall_color=plan.wall_color_hex,
                floor_color=plan.floor_color_hex,
                door=resolved_door,
            ),
            textures=SceneTextures(),
            furniture=furniture_items,
        )

        yield format_sse_event(
            "status",
            _status_payload(
                run_id,
                JobStage.READY,
                100,
                (
                    f"Room ready! Placed {floor_count} floor, {wall_count} wall, "
                    f"and {surface_count} tabletop item(s)."
                ),
            ),
        )
        yield format_sse_event("manifest", manifest.model_dump())
        yield format_sse_event("done", {"job_id": run_id, "status": "completed"})

        logger.info(
            "[PIPELINE SUCCESS] Run %s: %d item(s) | dims=%.2fx%.2fx%.2f | door=%s@%.2f(%s) | wall=%s floor=%s",
            run_id,
            len(furniture_items),
            resolved_w,
            resolved_l,
            resolved_h,
            resolved_door.wall,
            resolved_door.position,
            resolved_door.swing,
            plan.wall_color_hex,
            plan.floor_color_hex,
        )
    except asyncio.CancelledError:
        logger.info("[PIPELINE CANCELLED] Run %s cancelled by client.", run_id)
        raise
    except Exception as exc:
        logger.exception("Pipeline failed for run %s", run_id)
        yield format_sse_event(
            "error",
            _status_payload(
                run_id,
                JobStage.ERROR,
                0,
                "Room analysis failed",
                str(exc),
            ),
        )
