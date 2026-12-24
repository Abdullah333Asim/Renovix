"""
In-memory job registry + async pipeline orchestrator.

Coordinates multi-view Gemini Vision topological room analysis and the
deterministic 6-pass architectural spatial solver. Never silently falls back
to mock layouts when Vision analysis fails.
"""
from __future__ import annotations

import asyncio
import logging
import uuid
from pathlib import Path
from typing import Any, Optional

from app.schemas import (
    DetectionReviewItem,
    DetectionReviewPayload,
    JobStage,
    JobStatusResponse,
    RoomDimensions,
    SceneManifest,
    SceneTextures,
)

logger = logging.getLogger(__name__)


# ─── Job Record ───────────────────────────────────────────────────────────────

class Job:
    def __init__(
        self,
        job_id: str,
        dimensions: RoomDimensions,
        image_paths: list[Path],
        photo_angles: Optional[list[str]] = None,
        estimate_dimensions: bool = False,
        detect_door: bool = True,
    ):
        self.job_id = job_id
        self.dimensions = dimensions
        self.image_paths = image_paths
        self.photo_angles: list[str] = list(photo_angles) if photo_angles else []
        self.estimate_dimensions: bool = bool(estimate_dimensions)
        self.detect_door: bool = bool(detect_door)

        self.queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self.stage: JobStage = JobStage.QUEUED
        self.progress: int = 0
        self.message: str = "Queued"
        self.error: Optional[str] = None
        self.manifest: SceneManifest | None = None
        self.detections: list[DetectionReviewItem] = []
        self.review_payload: DetectionReviewPayload | None = None

    def _status(
        self,
        stage: JobStage,
        progress: int,
        message: str,
        error: str | None = None,
    ) -> dict[str, Any]:
        self.stage = stage
        self.progress = progress
        self.message = message
        self.error = error
        return JobStatusResponse(
            job_id=self.job_id,
            stage=stage,
            progress=progress,
            message=message,
            error=error,
            detections=self.detections,
        ).model_dump()

    async def push(
        self,
        stage: JobStage,
        progress: int,
        message: str,
        error: str | None = None,
    ) -> None:
        payload = self._status(stage, progress, message, error)
        logger.info(
            "[job %s] stage=%s progress=%d msg=%s%s",
            self.job_id[:8],
            stage.value,
            progress,
            message,
            f" error={error}" if error else "",
        )
        await self.queue.put(payload)

    async def push_detections_review(self, payload: DetectionReviewPayload) -> None:
        self.review_payload = payload
        self.detections = payload.detections
        await self.queue.put(
            {"__event__": "detections_reviewed", "data": payload.model_dump()}
        )

    async def push_manifest(self, manifest: SceneManifest) -> None:
        self.manifest = manifest
        logger.info("[job %s] manifest: %d items", self.job_id[:8], len(manifest.furniture))
        await self.queue.put({"__event__": "manifest", "data": manifest.model_dump()})


_JOBS: dict[str, Job] = {}


def create_job(
    dimensions: RoomDimensions,
    image_paths: list[Path],
    photo_angles: Optional[list[str]] = None,
    estimate_dimensions: bool = False,
    detect_door: bool = True,
) -> Job:
    job_id = str(uuid.uuid4())
    job = Job(
        job_id=job_id,
        dimensions=dimensions,
        image_paths=image_paths,
        photo_angles=photo_angles,
        estimate_dimensions=estimate_dimensions,
        detect_door=detect_door,
    )
    _JOBS[job_id] = job
    return job


def get_job(job_id: str) -> Optional[Job]:
    return _JOBS.get(job_id)


# ─── Pipeline Orchestrator ────────────────────────────────────────────────────

async def run_pipeline(job: Job, pipeline_mode: str, storage_dir: Path) -> None:
    logger.info(
        "[PIPELINE START] Job: %s | Images: %s | Angles: %s | EstimateDims: %s | DetectDoor: %s",
        job.job_id,
        [p.name for p in job.image_paths],
        job.photo_angles,
        job.estimate_dimensions,
        job.detect_door,
    )
    if not job.image_paths:
        await job.push(
            JobStage.ERROR,
            0,
            "No uploaded room photos found",
            "At least one photo is required.",
        )
        return
    try:
        await _run_real_pipeline(job, storage_dir)
    except Exception as exc:
        logger.exception("Pipeline failed for job %s", job.job_id)
        await job.push(JobStage.ERROR, 0, "Room analysis failed", str(exc))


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
        "[PIPELINE] Adopted Gemini estimated dimensions: %.2fm × %.2fm × %.2fm (submitted: %.2fm × %.2fm × %.2fm)",
        est_w,
        est_l,
        est_h,
        submitted.width_m,
        submitted.length_m,
        submitted.height_m,
    )
    return est_w, est_l, est_h


async def _run_real_pipeline(job: Job, storage_dir: Path) -> None:
    from app.pipeline.spatial_planner import analyze_room_photos
    from app.pipeline.spatial_solver import solve_spatial_layout

    dim = job.dimensions
    loop = asyncio.get_running_loop()

    # Step 1: Multi-View Gemini Vision Topological Analysis
    await job.push(
        JobStage.SEGMENTING,
        20,
        f"Analyzing {len(job.image_paths)} room photo(s) with Gemini Vision...",
    )
    plan = await loop.run_in_executor(
        None,
        lambda: analyze_room_photos(
            image_paths=job.image_paths,
            photo_angles=job.photo_angles,
            room_dimensions=dim,
            estimate_dimensions=job.estimate_dimensions,
            detect_door=job.detect_door,
        ),
    )

    resolved_w, resolved_l, resolved_h = _resolve_room_dimensions(
        submitted=dim,
        estimated=plan.estimated_dimensions,
        estimate_dimensions=job.estimate_dimensions,
    )

    floor_count = sum(1 for it in plan.furniture if it.placement_type == "floor")
    wall_count = sum(1 for it in plan.furniture if it.placement_type == "wall")
    surface_count = sum(1 for it in plan.furniture if it.placement_type == "surface")
    item_labels = [it.label for it in plan.furniture]
    await job.push(
        JobStage.SEGMENTING,
        55,
        (
            f"Identified {plan.room_type.replace('_', ' ')} with {len(plan.furniture)} item(s): "
            f"{', '.join(item_labels) if item_labels else 'empty room'}"
        ),
    )

    # Step 2: Deterministic Architectural 6-Pass Spatial Solver
    await job.push(
        JobStage.OPTIMIZING,
        75,
        "Solving deterministic wall, door, stacking & non-overlapping 3D layout...",
    )
    furniture_items, resolved_door = solve_spatial_layout(
        plan=plan,
        room_width_m=resolved_w,
        room_length_m=resolved_l,
        room_height_m=resolved_h,
        detect_door=job.detect_door,
        fallback_door=dim.door,
    )

    # Step 3: Assemble and push SceneManifest
    await job.push(JobStage.OPTIMIZING, 90, "Assembling 3D scene manifest...")
    manifest = SceneManifest(
        job_id=job.job_id,
        room_dimensions=RoomDimensions(
            width_m=resolved_w,
            length_m=resolved_l,
            height_m=resolved_h,
            shape_type=dim.shape_type or "rectangle",
            polygon_vertices=dim.polygon_vertices,
            wall_color=plan.wall_color_hex,
            floor_color=plan.floor_color_hex,
            door=resolved_door,
        ),
        textures=SceneTextures(),
        furniture=furniture_items,
    )

    await job.push(
        JobStage.READY,
        100,
        (
            f"Room ready! Placed {floor_count} floor, {wall_count} wall, "
            f"and {surface_count} tabletop item(s)."
        ),
    )
    await job.push_manifest(manifest)
    logger.info(
        "[PIPELINE SUCCESS] Job %s: %d item(s) | dims=%.2fx%.2fx%.2f | door=%s@%.2f(%s) | wall=%s floor=%s",
        job.job_id,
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
