"""
Pydantic schemas for all API request / response bodies.
"""
from __future__ import annotations
from enum import Enum
from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator


# ─── Enums ────────────────────────────────────────────────────────────────────

class JobStage(str, Enum):
    QUEUED = "queued"
    SEGMENTING = "segmenting"
    INPAINTING = "inpainting"
    GENERATING_3D = "generating_3d"
    OPTIMIZING = "optimizing"
    READY = "ready"
    ERROR = "error"


# ─── Room & Furniture ─────────────────────────────────────────────────────────

class DoorConfig(BaseModel):
    wall: str = Field("front", description="Wall location: front, back, left, right")
    position: float = Field(0.0, description="Metric offset along wall relative to wall center (meters)")
    widthM: float = Field(0.9, alias="width_m", description="Door width in meters")
    heightM: float = Field(2.1, alias="height_m", description="Door height in meters")
    swing: Literal["inward", "outward"] = Field("inward", description="Door swing direction: 'inward' or 'outward'")
    segmentIndex: Optional[int] = Field(0, alias="segment_index", description="Perimeter wall segment index for polygon rooms")

    @field_validator("swing", mode="before")
    @classmethod
    def _normalize_swing(cls, v: object) -> str:
        if isinstance(v, str) and v.strip().lower() in ("inward", "outward"):
            return v.strip().lower()
        return "inward"

    model_config = {
        "populate_by_name": True,
        "serialize_by_alias": False,
    }


class RoomDimensions(BaseModel):
    width_m: float = Field(..., gt=0, le=50, description="Room width in metres (X-axis)")
    length_m: float = Field(..., gt=0, le=50, description="Room length in metres (Z-axis)")
    height_m: float = Field(..., gt=1, le=20, description="Room height in metres (Y-axis)")
    shape_type: Optional[str] = Field(None, description="'rectangle' or 'custom_polygon'")
    polygon_vertices: Optional[list[list[float]]] = Field(
        None,
        description="2D floor polygon vertices [[x,z], ...] in metres, centred at [0,0]. Only set when shape_type='custom_polygon'."
    )
    door: Optional[DoorConfig] = None
    wall_color: Optional[str] = Field("#e8e2d9", description="Dominant wall paint color hex sampled from photos")
    floor_color: Optional[str] = Field("#c8bfb0", description="Dominant floor surface color hex sampled from photos")


class FurnitureItem(BaseModel):
    id: str
    label: str
    glb_url: str
    dimensions: list[float] = Field(
        ..., min_length=3, max_length=3,
        description="Real-world bounding box [w, h, d] in metres"
    )
    position: list[float] = Field(
        ..., min_length=3, max_length=3,
        description="Initial position [x, y, z] in scene units"
    )
    rotation_y: float = Field(0.0, description="Y-axis rotation in radians")
    dominant_color: Optional[str] = Field(None, description="Dominant sampled hex color (e.g. #4A3525)")
    material_type: Optional[str] = Field(None, description="Estimated material type (wood, fabric, leather, metal)")
    template_id: Optional[str] = Field(None, description="Curated 3D template identifier")
    color_tint: Optional[str] = Field(None, description="Active PBR color tint hex")
    material_preset: Optional[str] = Field(None, description="Active material preset name")
    placement: str = Field("floor", description="'floor' for floor items, 'wall' for wall-mounted items")
    placement_type: Literal["floor", "wall", "surface"] = Field(
        "floor",
        description="Phase 3 placement mode: 'floor' | 'wall' | 'surface'"
    )
    attached_wall: Optional[Literal["front", "back", "left", "right"]] = Field(
        None,
        description="Attached room wall for wall-mounted items ('front' | 'back' | 'left' | 'right')"
    )
    parent_id: Optional[str] = Field(
        None,
        description="Parent furniture ID when this item is stacked on a supporting surface"
    )
    mesh_source: str = Field("template", description="Active mesh source: 'template' | 'reconstruction'")


class SceneTextures(BaseModel):
    floor: Optional[str] = None
    walls: list[str] = []


class SceneManifest(BaseModel):
    job_id: str
    room_dimensions: RoomDimensions
    textures: SceneTextures = SceneTextures()
    furniture: list[FurnitureItem] = []



# ─── Detection Review ─────────────────────────────────────────────────────────

class DetectionReviewItem(BaseModel):
    item_id: str
    label: str
    confidence: float
    bbox_normalized: list[float] = Field(
        ..., min_length=4, max_length=4,
        description="[x_min, y_min, x_max, y_max] in normalized (0..1) coordinates"
    )
    preview_url: str = Field(..., description="URL to transparent RGBA cutout PNG")
    dimensions_estimated: list[float] = Field(
        ..., min_length=3, max_length=3,
        description="Estimated real-world [w, h, d] in metres"
    )
    dominant_color: Optional[str] = None
    material_type: Optional[str] = None


class DetectionReviewPayload(BaseModel):
    job_id: str
    photo_count: int
    detected_count: int
    detections: list[DetectionReviewItem] = []


# ─── Job Status ───────────────────────────────────────────────────────────────

class JobStatusResponse(BaseModel):
    job_id: str
    stage: JobStage
    progress: int = Field(..., ge=0, le=100)
    message: str
    error: Optional[str] = None
    detections: list[DetectionReviewItem] = []


# ─── API Responses ────────────────────────────────────────────────────────────

class GenerateResponse(BaseModel):
    job_id: str
    status: str = "queued"
    stream_url: str


class ErrorResponse(BaseModel):
    detail: str
    code: Optional[str] = None
