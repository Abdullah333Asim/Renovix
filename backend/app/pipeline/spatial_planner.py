"""
High-Accuracy Multi-View Gemini Vision Topological Room Analyzer.

Sends 1-4 directional room photos (from in-memory bytes or paths) with explicit
camera-facing labels to Gemini Vision (`responseMimeType: application/json`,
low temperature) and extracts a strict topological room plan referencing the
exact 35-item catalog:
  - room_type & anchor-calibrated estimated_dimensions
  - white-balanced wall_color_hex & floor_color_hex (with pure-Pillow fallback)
  - door detection (wall, position_ratio, width_m, swing)
  - deduplicated furniture & wall/surface items with wall anchors, wall ratios,
    depth zones, facing, mount heights, and relative pairings.

Never silently falls back to mock room data: raises VisionAnalysisError on failure.
"""
from __future__ import annotations

import base64
import io
import json
import logging
import math
import os
import re
from collections.abc import Sequence
from pathlib import Path
from typing import Any, Literal, Optional, Union

import httpx
from PIL import Image, ImageOps, ImageStat
from pydantic import BaseModel, Field

from app.config import get_settings
from app.pipeline.catalog_registry import (
    MATERIAL_PRESETS,
    format_catalog_for_prompt,
    normalize_hex,
    resolve_material_preset,
    resolve_template_id,
)
from app.schemas import RoomDimensions

logger = logging.getLogger(__name__)

ImageInput = Union[bytes, Path]


# ─── Exceptions ───────────────────────────────────────────────────────────────

class VisionAnalysisError(RuntimeError):
    """Raised when Gemini Vision analysis fails so the UI receives an honest error."""


# ─── Strict Topological Output Schemas ────────────────────────────────────────

RoomTypeLiteral = Literal["bedroom", "living_room", "office", "dining", "studio"]
WallNameLiteral = Literal["front", "back", "left", "right"]
WallAnchorLiteral = Literal["back", "left", "right", "front", "center"]
DepthZoneLiteral = Literal["against_wall", "near_wall", "center"]
FacingLiteral = Literal[
    "into_room", "towards_back", "towards_left", "towards_right", "towards_front"
]
RelationLiteral = Literal[
    "in_front_of", "left_of", "right_of", "on_top_of", "underneath"
]
PlacementLiteral = Literal["floor", "wall", "surface"]


class EstimatedDimensions(BaseModel):
    width_m: float = Field(..., gt=0.5, le=30.0)
    length_m: float = Field(..., gt=0.5, le=30.0)
    height_m: float = Field(..., gt=1.5, le=10.0)


class DoorPlan(BaseModel):
    detected: bool = False
    wall: WallNameLiteral = "front"
    position_ratio: float = Field(0.5, ge=0.0, le=1.0)
    width_m: float = Field(0.9, ge=0.6, le=2.0)
    swing: Literal["inward", "outward"] = "inward"


class RelativePlacement(BaseModel):
    target_id: str
    relation: RelationLiteral


class TopologicalFurnitureItem(BaseModel):
    id: str
    template_id: str
    label: str
    placement_type: PlacementLiteral = "floor"
    color_hex: str = "#C49E6C"
    material_preset: str = "Oak Wood"
    wall_anchor: WallAnchorLiteral = "back"
    wall_position_ratio: float = Field(0.5, ge=0.0, le=1.0)
    depth_zone: DepthZoneLiteral = "against_wall"
    facing: FacingLiteral = "into_room"
    mount_height_m: Optional[float] = None
    relative_to: Optional[RelativePlacement] = None


class TopologicalRoomPlan(BaseModel):
    room_type: RoomTypeLiteral = "bedroom"
    estimated_dimensions: Optional[EstimatedDimensions] = None
    wall_color_hex: str = "#E8E2D9"
    floor_color_hex: str = "#C8BFB0"
    door: DoorPlan = Field(default_factory=DoorPlan)
    furniture: list[TopologicalFurnitureItem] = Field(default_factory=list)


# Backwards-compatibility aliases
SemanticFurnitureItem = TopologicalFurnitureItem
RoomDetectionResult = TopologicalRoomPlan


# ─── Model Priority & Directional Headers ─────────────────────────────────────

CANDIDATE_MODELS: list[tuple[str, str]] = [
    ("v1beta", "gemini-3-flash-preview"),
    ("v1beta", "gemini-2.5-flash"),
    ("v1beta", "gemini-2.5-pro"),
    ("v1beta", "gemini-flash-latest"),
]

FALLBACK_HTTP_STATUSES = {404, 429, 500, 502, 503, 504}

_ANGLE_DESCRIPTIONS: dict[str, str] = {
    "back": (
        "View looking straight toward the BACK wall from the front of the room "
        "(LEFT wall is on the left edge, RIGHT wall is on the right edge)."
    ),
    "left": (
        "View looking toward the LEFT wall from inside the room "
        "(FRONT wall is toward the left edge, BACK wall is toward the right edge)."
    ),
    "right": (
        "View looking toward the RIGHT wall from inside the room "
        "(BACK wall is toward the left edge, FRONT wall is toward the right edge)."
    ),
    "front": (
        "View looking toward the FRONT wall (entrance side) from inside the room "
        "(RIGHT wall is toward the left edge, LEFT wall is toward the right edge)."
    ),
    "general": (
        "General overview photo of the room "
        "(treat the main wall facing the camera as the BACK wall, with LEFT wall on your left and RIGHT wall on your right)."
    ),
}


# ─── In-Memory Image Loading & Encoding ──────────────────────────────────────

def _open_image_rgb(source: ImageInput) -> Image.Image:
    """Open an image from raw bytes or a filesystem Path, normalize EXIF orientation, and return RGB."""
    if isinstance(source, (bytes, bytearray)):
        with Image.open(io.BytesIO(source)) as raw:
            transposed = ImageOps.exif_transpose(raw)
            return transposed.convert("RGB")
    with Image.open(source) as raw:
        transposed = ImageOps.exif_transpose(raw)
        return transposed.convert("RGB")


def _encode_image_b64(source: ImageInput, max_dim: int = 1280) -> tuple[str, str]:
    """Resize preserving aspect ratio and JPEG-encode an image in memory for Gemini inline_data."""
    img = _open_image_rgb(source)
    try:
        w, h = img.size
        if max(w, h) > max_dim:
            scale = max_dim / float(max(w, h))
            img = img.resize(
                (max(1, int(w * scale)), max(1, int(h * scale))),
                Image.Resampling.LANCZOS,
            )
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=85)
        b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
        return b64, "image/jpeg"
    finally:
        img.close()


# ─── Pure-Pillow Wall & Floor Color Fallback ─────────────────────────────────

def _white_balance_rgb_pillow(img: Image.Image) -> Image.Image:
    """Apply mild gray-world white balance purely with Pillow LUTs."""
    stat = ImageStat.Stat(img)
    means = stat.mean[:3]
    if len(means) < 3:
        return img
    r_mean, g_mean, b_mean = (float(means[0]) + 1e-5, float(means[1]) + 1e-5, float(means[2]) + 1e-5)
    gray_mean = (r_mean + g_mean + b_mean) / 3.0

    # Dampened gains (0.65 strength) prevent over-correcting colorful rooms
    lut: list[int] = []
    for ch_mean in (r_mean, g_mean, b_mean):
        raw_gain = gray_mean / ch_mean
        gain = 1.0 + 0.65 * (max(0.6, min(1.6, raw_gain)) - 1.0)
        lut.extend(min(255, max(0, int(round(v * gain)))) for v in range(256))
    return img.point(lut)


def _pillow_dominant_hex(strips: list[Image.Image], default_hex: str, colors: int = 3) -> str:
    """Quantize combined RGB strips using Pillow median-cut and return the dominant hex color."""
    if not strips:
        return default_hex

    tile_w, tile_h = 64, 32
    composite = Image.new("RGB", (tile_w, tile_h * len(strips)))
    try:
        for idx, strip in enumerate(strips):
            resized = strip.resize((tile_w, tile_h), Image.Resampling.BILINEAR)
            composite.paste(resized, (0, idx * tile_h))

        quantized = composite.quantize(colors=max(1, colors), method=Image.Quantize.MEDIANCUT)
        color_counts = quantized.getcolors(maxcolors=256)
        palette = quantized.getpalette()
        if not color_counts or not palette:
            return default_hex

        _, dom_idx = max(color_counts, key=lambda pair: pair[0])
        base = dom_idx * 3
        if base + 2 >= len(palette):
            return default_hex
        r, g, b = palette[base], palette[base + 1], palette[base + 2]
        return f"#{r:02X}{g:02X}{b:02X}"
    finally:
        composite.close()


def sample_wall_and_floor_colors_pillow(images: Sequence[ImageInput]) -> tuple[str, str]:
    """
    Pure-Pillow fallback sampler using mild gray-world white balance and median-cut
    quantization on upper wall (top 5%-35%) and lower floor (bottom 20%) strips.
    """
    wall_strips: list[Image.Image] = []
    floor_strips: list[Image.Image] = []

    try:
        for idx, source in enumerate(images):
            try:
                img = _open_image_rgb(source)
                try:
                    w, h = img.size
                    if h < 10 or w < 10:
                        continue
                    # Downscale before white-balance for speed and minimal memory usage
                    if max(w, h) > 256:
                        scale = 256.0 / float(max(w, h))
                        img = img.resize(
                            (max(10, int(w * scale)), max(10, int(h * scale))),
                            Image.Resampling.BILINEAR,
                        )
                    balanced = _white_balance_rgb_pillow(img)
                    bw, bh = balanced.size
                    x0 = int(bw * 0.05)
                    x1 = max(x0 + 1, int(bw * 0.95))
                    wall_y0 = int(bh * 0.05)
                    wall_y1 = max(wall_y0 + 1, int(bh * 0.35))
                    floor_y0 = min(bh - 1, int(bh * 0.80))

                    wall_strips.append(balanced.crop((x0, wall_y0, x1, wall_y1)))
                    floor_strips.append(balanced.crop((x0, floor_y0, x1, bh)))
                finally:
                    img.close()
            except Exception as exc:
                logger.warning("[COLOR_FALLBACK] Failed reading image #%d: %s", idx + 1, exc)

        wall_hex = _pillow_dominant_hex(wall_strips, "#E8E2D9")
        floor_hex = _pillow_dominant_hex(floor_strips, "#C8BFB0")
        logger.info(
            "[COLOR_FALLBACK] Pillow sampled wall=%s floor=%s from %d image(s)",
            wall_hex,
            floor_hex,
            len(images),
        )
        return wall_hex, floor_hex
    finally:
        for strip in wall_strips:
            strip.close()
        for strip in floor_strips:
            strip.close()


# Alias for direct callers
sample_wall_and_floor_colors = sample_wall_and_floor_colors_pillow


# ─── Prompt Builder ───────────────────────────────────────────────────────────

def _build_vision_prompt(
    image_count: int,
    room_dimensions: Optional[RoomDimensions],
    estimate_dimensions: bool,
    detect_door: bool,
) -> str:
    catalog_block = format_catalog_for_prompt()

    if room_dimensions and not estimate_dimensions:
        dim_context = (
            f"KNOWN ROOM DIMENSIONS (ground truth): "
            f"width (left-to-right along BACK wall) = {room_dimensions.width_m:.2f}m, "
            f"length (front-to-back) = {room_dimensions.length_m:.2f}m, "
            f"ceiling height = {room_dimensions.height_m:.2f}m. "
            f"Use these known dimensions to calibrate `wall_position_ratio` and `door.position_ratio` accurately, "
            f"and still return realistic `estimated_dimensions`."
        )
    else:
        dim_context = (
            "ESTIMATE ROOM DIMENSIONS carefully using real-world visual scale anchors: "
            "standard double/queen bed ≈ 1.6-1.8m wide x 2.0-2.1m long, "
            "standard interior doorway ≈ 2.1m tall x 0.85-0.95m wide, "
            "standard study desk ≈ 0.75m tall x 1.2-1.5m wide, "
            "standard 3-seat sofa ≈ 2.0-2.2m wide, ceiling typically 2.4-3.0m tall."
        )

    door_instruction = (
        "Inspect ALL images carefully for an interior room entrance door or doorway. "
        "If a door is visible, set `door.detected = true`, identify its exact wall (`front`, `back`, `left`, `right`), "
        "`position_ratio` (0.0 = left corner, 1.0 = right corner when standing inside the room facing that wall), "
        "realistic `width_m` (~0.85-1.0m), and `swing` (`inward` if hinges/leaf open into the room, else `outward`). "
        "If NO door is visible in any image (for example, the photographer stood in the doorway), set `door.detected = false`."
        if detect_door
        else "Door detection is disabled by the user; set `door.detected = false`."
    )

    multi_view_rule = (
        f"You are examining {image_count} labeled photo(s) of the SAME room taken from different viewing directions. "
        "Synthesize ALL views into ONE unified room layout. "
        "DEDUPLICATE every physical object that appears in multiple photos so each real furniture piece is listed ONLY ONCE, "
        "anchored to its true room wall according to the camera-direction headers."
        if image_count > 1
        else "You are examining 1 photo of a room. List ONLY items actually visible in the photo — never invent unseen furniture."
    )

    return f"""You are an expert architectural interior analyst converting room photo(s) into a precise topological 3D room plan.

### ROOM COORDINATE CONVENTION (CRITICAL)
- Stand inside the room at the **FRONT** wall looking straight across toward the **BACK** wall:
  - **BACK** wall is straight ahead of you.
  - **LEFT** wall is on your left.
  - **RIGHT** wall is on your right.
  - **FRONT** wall is behind you.
- For ANY wall (`back`, `left`, `right`, `front`), `wall_position_ratio` and `door.position_ratio` are measured from **0.0 at the LEFT corner to 1.0 at the RIGHT corner** when standing INSIDE the room facing that specific wall (`0.5` is the exact horizontal center of that wall).
- Do NOT output raw XYZ coordinates in meters — output clean topological anchors, ratios, and relative pairings.

### MULTI-VIEW & FIDELITY RULES
- {multi_view_rule}
- {dim_context}
- {door_instruction}
- **LIGHTING-COMPENSATED COLORS (CRITICAL):** White-balance the scene mentally! Compensate for warm yellow/tungsten indoor lamps, cool blue daylight, and dim corners/shadows so white, off-white, ivory, or cream walls report accurate light neutral hex codes (e.g. `#F2EFEA`, `#E8E3DC`, `#DCD6CC`) instead of muddy brown or dark grey. Apply the same lighting compensation to `floor_color_hex` and every item's `color_hex`.
- **STRICT CATALOG SELECTION:** Every detected object MUST use an exact `template_id` from the 35-item catalog below and an exact `material_preset` from the 13 presets below.
- **STACKED SURFACE ITEMS:** If a table lamp (`lamp_table_modern`) or small potted plant (`plant_table_mini`) sits on top of a nightstand, desk, coffee table, dining table, or TV console, set `placement_type: "surface"` and `relative_to: {{"target_id": "<parent_id>", "relation": "on_top_of"}}`.
- **NATURAL PAIRINGS (`relative_to`):** Use `relative_to` whenever an object is clearly paired with another:
  - Nightstand beside bed -> `left_of` or `right_of` the bed (left/right as seen from inside the room facing the bed's wall).
  - Office chair / dining chair at desk or table -> `in_front_of` the desk/table.
  - Coffee table in front of sofa -> `in_front_of` the sofa.
  - Area rug under bed / sofa / dining table -> `underneath` that anchor item.
  - Table lamp or mini plant on nightstand/desk/table -> `on_top_of` that surface item.
  - Only reference an `id` that actually exists in your `furniture` list, and never form circular references.
- **WALL-MOUNTED ITEMS:** For wall TVs (`wall_tv_flat`), framed art (`wall_art_canvas`), wall mirrors (`wall_mirror_circular`), clocks (`wall_clock_minimal`), or floating shelves (`wall_shelf_floating`), set `placement_type: "wall"`, anchor to the exact wall (`back`/`left`/`right`/`front`), set accurate `wall_position_ratio`, and provide `mount_height_m` (center height in meters, typically `1.45`-`1.60`).

{catalog_block}

### REQUIRED JSON OUTPUT SCHEMA
Return ONLY a valid JSON object matching this exact structure:
{{
  "room_type": "bedroom" | "living_room" | "office" | "dining" | "studio",
  "estimated_dimensions": {{
    "width_m": 4.0,
    "length_m": 5.0,
    "height_m": 2.7
  }},
  "wall_color_hex": "#EFECE6",
  "floor_color_hex": "#B89772",
  "door": {{
    "detected": false,
    "wall": "front",
    "position_ratio": 0.5,
    "width_m": 0.9,
    "swing": "inward"
  }},
  "furniture": [
    {{
      "id": "bed_1",
      "template_id": "bed_modern_double",
      "label": "Modern Double Bed",
      "placement_type": "floor",
      "color_hex": "#D8CEBE",
      "material_preset": "Warm Beige",
      "wall_anchor": "back",
      "wall_position_ratio": 0.5,
      "depth_zone": "against_wall",
      "facing": "into_room",
      "mount_height_m": null,
      "relative_to": null
    }},
    {{
      "id": "nightstand_1",
      "template_id": "nightstand_modern",
      "label": "Bedside Nightstand",
      "placement_type": "floor",
      "color_hex": "#C49E6C",
      "material_preset": "Oak Wood",
      "wall_anchor": "back",
      "wall_position_ratio": 0.25,
      "depth_zone": "against_wall",
      "facing": "into_room",
      "mount_height_m": null,
      "relative_to": {{ "target_id": "bed_1", "relation": "left_of" }}
    }},
    {{
      "id": "table_lamp_1",
      "template_id": "lamp_table_modern",
      "label": "Ceramic Table Lamp",
      "placement_type": "surface",
      "color_hex": "#E6DFD3",
      "material_preset": "Warm Beige",
      "wall_anchor": "back",
      "wall_position_ratio": 0.25,
      "depth_zone": "against_wall",
      "facing": "into_room",
      "mount_height_m": null,
      "relative_to": {{ "target_id": "nightstand_1", "relation": "on_top_of" }}
    }}
  ]
}}
"""


# ─── Gemini API Caller ────────────────────────────────────────────────────────

def _extract_response_text(data: dict[str, Any]) -> str:
    candidates = data.get("candidates") or []
    if not candidates:
        block_reason = (data.get("promptFeedback") or {}).get("blockReason")
        raise VisionAnalysisError(
            f"Gemini returned no candidates (blockReason={block_reason or 'unknown'})."
        )

    parts = (candidates[0].get("content") or {}).get("parts") or []
    # Thinking models may emit thought parts with {"thought": true, "text": "..."}
    text_chunks = [
        p["text"]
        for p in parts
        if isinstance(p, dict) and isinstance(p.get("text"), str) and not p.get("thought")
    ]
    if not text_chunks:
        text_chunks = [
            p["text"]
            for p in parts
            if isinstance(p, dict) and isinstance(p.get("text"), str)
        ]

    raw_text = "\n".join(text_chunks).strip()
    if not raw_text:
        finish_reason = candidates[0].get("finishReason", "unknown")
        raise VisionAnalysisError(
            f"Gemini returned empty text content (finishReason={finish_reason})."
        )

    raw_text = re.sub(r"^```(?:json)?\s*", "", raw_text, flags=re.IGNORECASE)
    raw_text = re.sub(r"\s*```$", "", raw_text)
    return raw_text.strip()


def _call_gemini_vision(
    images: Sequence[ImageInput],
    photo_angles: list[str],
    prompt_text: str,
    api_key: str,
) -> dict[str, Any]:
    """
    Call Gemini Vision REST API with interleaved directional headers + inline images
    and structured JSON mode. Falls back across active models only on 404/429/5xx.
    """
    parts: list[dict[str, Any]] = [{"text": prompt_text}]

    for idx, source in enumerate(images):
        angle = photo_angles[idx] if idx < len(photo_angles) else "general"
        angle_desc = _ANGLE_DESCRIPTIONS.get(angle, _ANGLE_DESCRIPTIONS["general"])
        parts.append({"text": f"Image {idx + 1} — {angle_desc}"})
        try:
            b64_data, mime = _encode_image_b64(source)
        except Exception as exc:
            raise VisionAnalysisError(f"Failed to decode uploaded image #{idx + 1}: {exc}") from exc
        parts.append({"inline_data": {"mime_type": mime, "data": b64_data}})

    payload = {
        "contents": [{"parts": parts}],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
            "maxOutputTokens": 8192,
        },
    }

    errors: list[str] = []
    logger.info(
        "[SPATIAL_PLANNER] Calling Gemini Vision with %d labeled photo(s) (angles=%s)...",
        len(images),
        photo_angles,
    )

    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }

    with httpx.Client(timeout=60.0) as client:
        for ver, model in CANDIDATE_MODELS:
            url = (
                f"https://generativelanguage.googleapis.com/{ver}/models/"
                f"{model}:generateContent"
            )
            try:
                logger.info("[SPATIAL_PLANNER] Trying model: %s/%s", ver, model)
                resp = client.post(url, json=payload, headers=headers)

                if resp.status_code == 200:
                    data = resp.json()
                    raw_text = _extract_response_text(data)
                    parsed = json.loads(raw_text)
                    if not isinstance(parsed, dict):
                        raise VisionAnalysisError(
                            f"Gemini ({model}) returned non-object JSON: {type(parsed).__name__}"
                        )
                    logger.info(
                        "[SPATIAL_PLANNER] Gemini (%s) succeeded (%d furniture item(s) raw)",
                        model,
                        len(parsed.get("furniture") or []),
                    )
                    return parsed

                err_snippet = resp.text[:240].replace("\n", " ")
                msg = f"{model} HTTP {resp.status_code}: {err_snippet}"
                logger.warning("[SPATIAL_PLANNER] %s", msg)
                errors.append(msg)

                if resp.status_code not in FALLBACK_HTTP_STATUSES:
                    # Non-retryable client/auth error (400, 401, 403)
                    raise VisionAnalysisError(f"Gemini API error ({msg})")

            except VisionAnalysisError:
                raise
            except json.JSONDecodeError as jde:
                msg = f"{model} returned invalid JSON: {jde}"
                logger.warning("[SPATIAL_PLANNER] %s", msg)
                errors.append(msg)
            except httpx.HTTPError as he:
                msg = f"{model} network error: {he}"
                logger.warning("[SPATIAL_PLANNER] %s", msg)
                errors.append(msg)

    raise VisionAnalysisError(
        "All Gemini Vision models failed: " + " | ".join(errors[-3:])
    )


# ─── Plan Sanitization & Validation ───────────────────────────────────────────

_VALID_ROOM_TYPES = {"bedroom", "living_room", "office", "dining", "studio"}
_VALID_WALLS = {"front", "back", "left", "right"}
_VALID_WALL_ANCHORS = {"back", "left", "right", "front", "center"}
_VALID_DEPTH_ZONES = {"against_wall", "near_wall", "center"}
_VALID_FACING = {
    "into_room",
    "towards_back",
    "towards_left",
    "towards_right",
    "towards_front",
}
_VALID_RELATIONS = {"in_front_of", "left_of", "right_of", "on_top_of", "underneath"}


def _clamp_float(val: Any, default: float, lo: float, hi: float) -> float:
    try:
        f = float(val)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(f):
        return default
    return max(lo, min(hi, f))


def _break_relation_cycles(items: list[TopologicalFurnitureItem]) -> None:
    """Remove any relative_to link that references a missing ID, itself, or forms a cycle."""
    by_id = {it.id: it for it in items}
    for it in items:
        if it.relative_to is None:
            continue
        tid = it.relative_to.target_id
        if tid not in by_id or tid == it.id:
            it.relative_to = None
            continue

    for start in items:
        visited: set[str] = {start.id}
        curr = start
        while curr.relative_to is not None:
            nxt_id = curr.relative_to.target_id
            if nxt_id in visited:
                curr.relative_to = None
                break
            visited.add(nxt_id)
            curr = by_id[nxt_id]


def _parse_and_validate_plan(
    raw: dict[str, Any],
    images: Sequence[ImageInput],
    detect_door: bool,
) -> TopologicalRoomPlan:
    # 1. Room type
    raw_room_type = str(raw.get("room_type") or "bedroom").lower().strip()
    if raw_room_type == "dining_room":
        raw_room_type = "dining"
    room_type: RoomTypeLiteral = (
        raw_room_type if raw_room_type in _VALID_ROOM_TYPES else "bedroom"  # type: ignore[assignment]
    )

    # 2. Estimated dimensions
    est_dims: Optional[EstimatedDimensions] = None
    raw_est = raw.get("estimated_dimensions")
    if isinstance(raw_est, dict):
        w = _clamp_float(raw_est.get("width_m"), 4.0, 1.5, 20.0)
        l = _clamp_float(raw_est.get("length_m"), 5.0, 1.5, 20.0)
        h = _clamp_float(raw_est.get("height_m"), 2.7, 2.0, 6.0)
        est_dims = EstimatedDimensions(
            width_m=round(w, 2), length_m=round(l, 2), height_m=round(h, 2)
        )

    # 3. Wall & floor colors (pure-Pillow fallback only if Gemini omits/invalidates hex)
    wall_hex = normalize_hex(raw.get("wall_color_hex"))
    floor_hex = normalize_hex(raw.get("floor_color_hex"))
    if wall_hex is None or floor_hex is None:
        pil_wall, pil_floor = sample_wall_and_floor_colors_pillow(images)
        wall_hex = wall_hex or pil_wall
        floor_hex = floor_hex or pil_floor

    # 4. Door plan
    raw_door = raw.get("door") if isinstance(raw.get("door"), dict) else {}
    door_detected = bool(raw_door.get("detected", False)) and detect_door
    door_wall_raw = str(raw_door.get("wall") or "front").lower().strip()
    door_wall: WallNameLiteral = (
        door_wall_raw if door_wall_raw in _VALID_WALLS else "front"  # type: ignore[assignment]
    )
    door_ratio = _clamp_float(raw_door.get("position_ratio"), 0.5, 0.0, 1.0)
    door_width = _clamp_float(raw_door.get("width_m"), 0.9, 0.65, 1.8)
    door_swing_raw = str(raw_door.get("swing") or "inward").lower().strip()
    door_swing: Literal["inward", "outward"] = (
        "outward" if door_swing_raw == "outward" else "inward"
    )
    door_plan = DoorPlan(
        detected=door_detected,
        wall=door_wall,
        position_ratio=round(door_ratio, 3),
        width_m=round(door_width, 2),
        swing=door_swing,
    )

    # 5. Furniture list (validated strictly against the 35-item catalog)
    raw_furniture = raw.get("furniture")
    if not isinstance(raw_furniture, list):
        raw_furniture = []

    items: list[TopologicalFurnitureItem] = []
    used_ids: set[str] = set()
    raw_id_map: dict[str, str] = {}

    for idx, entry in enumerate(raw_furniture):
        if not isinstance(entry, dict):
            continue

        raw_tpl_id = entry.get("template_id") or entry.get("sub_variant")
        raw_label = str(entry.get("label") or "").strip()
        raw_placement = str(entry.get("placement_type") or entry.get("placement") or "").lower().strip()

        tpl = resolve_template_id(
            template_id=str(raw_tpl_id).strip() if raw_tpl_id else None,
            label=raw_label,
            placement_type=raw_placement or None,
        )

        # Unique semantic ID
        raw_id_str = str(entry.get("id") or f"{tpl.category}_{idx + 1}").strip()
        base_id = re.sub(r"[^a-zA-Z0-9_\-]", "_", raw_id_str)
        if not base_id:
            base_id = f"{tpl.category}_{idx + 1}"
        item_id = base_id
        suffix = 2
        while item_id in used_ids:
            item_id = f"{base_id}_{suffix}"
            suffix += 1
        used_ids.add(item_id)
        if raw_id_str and raw_id_str not in raw_id_map:
            raw_id_map[raw_id_str] = item_id

        label = raw_label if raw_label else tpl.name
        placement_type: PlacementLiteral = tpl.placement_type

        raw_color = normalize_hex(entry.get("color_hex") or entry.get("dominant_color_hex"))
        preset = resolve_material_preset(
            preset_name=entry.get("material_preset"),
            template=tpl,
            color_hex=raw_color,
        )
        color_hex = raw_color or MATERIAL_PRESETS[preset].color

        wall_anchor_raw = str(entry.get("wall_anchor") or "back").lower().strip()
        wall_anchor: WallAnchorLiteral = (
            wall_anchor_raw if wall_anchor_raw in _VALID_WALL_ANCHORS else "back"  # type: ignore[assignment]
        )
        if placement_type == "wall" and wall_anchor == "center":
            wall_anchor = "back"

        wall_ratio = _clamp_float(entry.get("wall_position_ratio"), 0.5, 0.0, 1.0)

        depth_raw = str(entry.get("depth_zone") or "against_wall").lower().strip()
        depth_zone: DepthZoneLiteral = (
            depth_raw if depth_raw in _VALID_DEPTH_ZONES else "against_wall"  # type: ignore[assignment]
        )
        if wall_anchor == "center" and depth_zone == "against_wall":
            depth_zone = "center"

        facing_raw = str(entry.get("facing") or "into_room").lower().strip()
        facing: FacingLiteral = (
            facing_raw if facing_raw in _VALID_FACING else "into_room"  # type: ignore[assignment]
        )

        mount_height_m: Optional[float] = None
        if placement_type == "wall":
            default_mh = tpl.default_mount_height if tpl.default_mount_height is not None else 1.45
            raw_mh = entry.get("mount_height_m")
            if raw_mh is None:
                raw_mh = entry.get("height_m")
            mount_height_m = round(_clamp_float(raw_mh, default_mh, 0.45, 2.60), 2)

        rel_obj: Optional[RelativePlacement] = None
        raw_rel = entry.get("relative_to")
        if isinstance(raw_rel, dict):
            tid = str(raw_rel.get("target_id") or "").strip()
            rel_name = str(raw_rel.get("relation") or "").lower().strip()
            if tid and rel_name in _VALID_RELATIONS:
                rel_obj = RelativePlacement(
                    target_id=tid,
                    relation=rel_name,  # type: ignore[arg-type]
                )

        items.append(
            TopologicalFurnitureItem(
                id=item_id,
                template_id=tpl.template_id,
                label=label,
                placement_type=placement_type,
                color_hex=color_hex,
                material_preset=preset,
                wall_anchor=wall_anchor,
                wall_position_ratio=round(wall_ratio, 3),
                depth_zone=depth_zone,
                facing=facing,
                mount_height_m=mount_height_m,
                relative_to=rel_obj,
            )
        )

    # Remap any raw target_id strings to sanitized IDs before cycle check
    for it in items:
        if it.relative_to is not None:
            raw_tid = it.relative_to.target_id
            mapped_tid = raw_id_map.get(raw_tid, re.sub(r"[^a-zA-Z0-9_\-]", "_", raw_tid))
            it.relative_to = RelativePlacement(
                target_id=mapped_tid,
                relation=it.relative_to.relation,
            )

    _break_relation_cycles(items)

    plan = TopologicalRoomPlan(
        room_type=room_type,
        estimated_dimensions=est_dims,
        wall_color_hex=wall_hex,
        floor_color_hex=floor_hex,
        door=door_plan,
        furniture=items,
    )
    logger.info(
        "[SPATIAL_PLANNER] Validated plan: room_type=%s | wall=%s floor=%s | door=(detected=%s, %s@%.2f) | %d item(s)",
        plan.room_type,
        plan.wall_color_hex,
        plan.floor_color_hex,
        plan.door.detected,
        plan.door.wall,
        plan.door.position_ratio,
        len(plan.furniture),
    )
    for it in plan.furniture:
        rel_str = (
            f"{it.relative_to.relation}:{it.relative_to.target_id}"
            if it.relative_to
            else "none"
        )
        logger.info(
            "  -> [%s] %s (%s) | preset='%s' color=%s | wall=%s@%.2f zone=%s facing=%s rel=%s mh=%s",
            it.placement_type,
            it.id,
            it.template_id,
            it.material_preset,
            it.color_hex,
            it.wall_anchor,
            it.wall_position_ratio,
            it.depth_zone,
            it.facing,
            rel_str,
            it.mount_height_m,
        )
    return plan


# ─── Public Entry Points ──────────────────────────────────────────────────────

def analyze_room_photos(
    images: Optional[Sequence[ImageInput]] = None,
    photo_angles: Optional[list[str]] = None,
    room_dimensions: Optional[RoomDimensions] = None,
    estimate_dimensions: bool = False,
    detect_door: bool = True,
    *,
    image_paths: Optional[Sequence[ImageInput]] = None,
) -> TopologicalRoomPlan:
    """
    Analyze 1-4 directional room photos (bytes or Paths) with Gemini Vision and return
    a validated TopologicalRoomPlan. Raises VisionAnalysisError on failure.
    """
    resolved_images = list(images if images is not None else (image_paths or []))
    if not resolved_images:
        raise VisionAnalysisError("At least one room photo is required for analysis.")

    settings = get_settings()
    gemini_key = (
        (settings.gemini_api_key or os.environ.get("GEMINI_API_KEY", ""))
        .strip()
        .strip('"')
        .strip("'")
    )
    if not gemini_key:
        raise VisionAnalysisError(
            "GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in environment variables or backend/.env to analyze room photos."
        )

    aligned_angles = list(photo_angles or [])
    if len(aligned_angles) < len(resolved_images):
        aligned_angles.extend(["general"] * (len(resolved_images) - len(aligned_angles)))
    aligned_angles = aligned_angles[: len(resolved_images)]

    prompt_text = _build_vision_prompt(
        image_count=len(resolved_images),
        room_dimensions=room_dimensions,
        estimate_dimensions=estimate_dimensions,
        detect_door=detect_door,
    )

    raw_payload = _call_gemini_vision(
        images=resolved_images,
        photo_angles=aligned_angles,
        prompt_text=prompt_text,
        api_key=gemini_key,
    )
    return _parse_and_validate_plan(
        raw=raw_payload,
        images=resolved_images,
        detect_door=detect_door,
    )


def detect_room_contents(
    images: Optional[Sequence[ImageInput]] = None,
    photo_angles: Optional[list[str]] = None,
    room_dimensions: Optional[RoomDimensions] = None,
    estimate_dimensions: bool = False,
    detect_door: bool = True,
    *,
    image_paths: Optional[Sequence[ImageInput]] = None,
) -> TopologicalRoomPlan:
    """Compatibility alias for analyze_room_photos."""
    return analyze_room_photos(
        images=images,
        photo_angles=photo_angles,
        room_dimensions=room_dimensions,
        estimate_dimensions=estimate_dimensions,
        detect_door=detect_door,
        image_paths=image_paths,
    )
