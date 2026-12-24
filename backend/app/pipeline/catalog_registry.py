"""
Synchronized backend registry of all 35 curated frontend 3D furniture templates
and 13 interior material presets (mirroring frontend/src/catalog/furnitureCatalog.ts).
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Literal, Optional

PlacementType = Literal["floor", "wall", "surface"]
MaterialCategory = Literal["wood", "fabric", "leather", "metal", "greenery"]

HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


@dataclass(frozen=True)
class MaterialPresetSpec:
    preset_name: str
    id: str
    display_name: str
    category: MaterialCategory
    color: str
    roughness: float
    metalness: float


@dataclass(frozen=True)
class CatalogTemplateSpec:
    template_id: str
    name: str
    category: str
    description: str
    placement_type: PlacementType
    default_dimensions: tuple[float, float, float]  # [W, H, D] in metres
    compatible_presets: tuple[str, ...]
    is_rug: bool = False
    supports_stacking: bool = False
    default_mount_height: Optional[float] = None
    tags: tuple[str, ...] = ()


# ─── 13 Material Presets (exact keys matching frontend MATERIAL_PRESETS) ─────

MATERIAL_PRESETS: dict[str, MaterialPresetSpec] = {
    "Oak Wood": MaterialPresetSpec(
        preset_name="Oak Wood",
        id="oak_wood",
        display_name="Natural Oak",
        category="wood",
        color="#C49E6C",
        roughness=0.72,
        metalness=0.05,
    ),
    "Dark Walnut": MaterialPresetSpec(
        preset_name="Dark Walnut",
        id="dark_walnut",
        display_name="Dark Walnut",
        category="wood",
        color="#3B2317",
        roughness=0.65,
        metalness=0.05,
    ),
    "Scandi Ash": MaterialPresetSpec(
        preset_name="Scandi Ash",
        id="scandi_ash",
        display_name="Bleached Ash",
        category="wood",
        color="#E8DEC8",
        roughness=0.80,
        metalness=0.02,
    ),
    "Grey Fabric": MaterialPresetSpec(
        preset_name="Grey Fabric",
        id="grey_fabric",
        display_name="Linen Grey",
        category="fabric",
        color="#7E8287",
        roughness=0.95,
        metalness=0.0,
    ),
    "Navy Velvet": MaterialPresetSpec(
        preset_name="Navy Velvet",
        id="navy_velvet",
        display_name="Midnight Velvet",
        category="fabric",
        color="#1E293B",
        roughness=0.88,
        metalness=0.0,
    ),
    "Warm Beige": MaterialPresetSpec(
        preset_name="Warm Beige",
        id="warm_beige",
        display_name="Oatmeal Bouclé",
        category="fabric",
        color="#D8CEBE",
        roughness=0.96,
        metalness=0.0,
    ),
    "Terracotta": MaterialPresetSpec(
        preset_name="Terracotta",
        id="terracotta",
        display_name="Earthy Terracotta",
        category="fabric",
        color="#C86D51",
        roughness=0.92,
        metalness=0.0,
    ),
    "Ivory Leather": MaterialPresetSpec(
        preset_name="Ivory Leather",
        id="ivory_leather",
        display_name="Ivory Leather",
        category="leather",
        color="#EDE8DF",
        roughness=0.45,
        metalness=0.08,
    ),
    "Cognac Leather": MaterialPresetSpec(
        preset_name="Cognac Leather",
        id="cognac_leather",
        display_name="Cognac Saddle",
        category="leather",
        color="#8D401D",
        roughness=0.48,
        metalness=0.06,
    ),
    "Matte Black": MaterialPresetSpec(
        preset_name="Matte Black",
        id="matte_black",
        display_name="Matte Charcoal",
        category="metal",
        color="#1E2024",
        roughness=0.85,
        metalness=0.25,
    ),
    "Brushed Brass": MaterialPresetSpec(
        preset_name="Brushed Brass",
        id="brushed_brass",
        display_name="Brushed Brass",
        category="metal",
        color="#D4AF37",
        roughness=0.35,
        metalness=0.85,
    ),
    "Chrome Steel": MaterialPresetSpec(
        preset_name="Chrome Steel",
        id="chrome_steel",
        display_name="Chrome Steel",
        category="metal",
        color="#E0E2EC",
        roughness=0.15,
        metalness=0.95,
    ),
    "Emerald Leaf": MaterialPresetSpec(
        preset_name="Emerald Leaf",
        id="emerald_leaf",
        display_name="Emerald Foliage",
        category="greenery",
        color="#2D5A27",
        roughness=0.90,
        metalness=0.0,
    ),
}

VALID_MATERIAL_PRESETS: tuple[str, ...] = tuple(MATERIAL_PRESETS.keys())

_PRESET_LOOKUP_LOWER: dict[str, str] = {
    name.lower(): name for name in VALID_MATERIAL_PRESETS
}
for _spec in MATERIAL_PRESETS.values():
    _PRESET_LOOKUP_LOWER[_spec.id.lower()] = _spec.preset_name
    _PRESET_LOOKUP_LOWER[_spec.display_name.lower()] = _spec.preset_name


# ─── 35 Curated Catalog Templates (exact mirror of frontend CATALOG_ITEMS) ───

_TEMPLATE_LIST: tuple[CatalogTemplateSpec, ...] = (
    # ── 1. Beds (4) ──
    CatalogTemplateSpec(
        template_id="bed_modern_double",
        name="Modern Double Bed",
        category="bed",
        description="Contemporary upholstered bed with dual plush pillows & duvet",
        placement_type="floor",
        default_dimensions=(1.8, 1.1, 2.1),
        compatible_presets=("Warm Beige", "Navy Velvet", "Grey Fabric", "Dark Walnut"),
        tags=("bed", "double", "bedroom", "mattress", "sleeping", "queen", "king"),
    ),
    CatalogTemplateSpec(
        template_id="bed_minimalist",
        name="Minimalist Platform Bed",
        category="bed",
        description="Low-profile wooden platform bed with floating side rails",
        placement_type="floor",
        default_dimensions=(1.6, 0.75, 2.05),
        compatible_presets=("Oak Wood", "Scandi Ash", "Dark Walnut", "Matte Black"),
        tags=("bed", "wood", "platform", "scandi", "minimalist", "single"),
    ),
    CatalogTemplateSpec(
        template_id="bed_upholstered_fabric",
        name="Upholstered Fabric Bed",
        category="bed",
        description="Soft fabric upholstered bed with padded cushioned headboard",
        placement_type="floor",
        default_dimensions=(1.8, 1.15, 2.1),
        compatible_presets=("Warm Beige", "Navy Velvet", "Grey Fabric"),
        tags=("bed", "upholstered", "fabric", "bedroom", "padded"),
    ),
    CatalogTemplateSpec(
        template_id="bed_platform_wood",
        name="Natural Wood Platform Bed",
        category="bed",
        description="Minimalist solid wood platform bed frame with integrated low headboard",
        placement_type="floor",
        default_dimensions=(1.6, 0.8, 2.05),
        compatible_presets=("Oak Wood", "Dark Walnut", "Scandi Ash"),
        tags=("bed", "wood", "platform", "scandi", "timber"),
    ),

    # ── 2. Seating: Sofas, Armchairs, Chairs, Poufs (8) ──
    CatalogTemplateSpec(
        template_id="sofa_three_seater",
        name="Contemporary 3-Seater Sofa",
        category="sofa",
        description="Plush three-seater sofa with structured armrests & lumbar cushions",
        placement_type="floor",
        default_dimensions=(2.1, 0.85, 0.95),
        compatible_presets=("Grey Fabric", "Navy Velvet", "Warm Beige", "Cognac Leather"),
        tags=("sofa", "couch", "living room", "seating", "loveseat"),
    ),
    CatalogTemplateSpec(
        template_id="sofa_leather_dark",
        name="Dark Leather 3-Seater Sofa",
        category="sofa",
        description="Supple dark leather sofa with structured silhouette and polished sheen",
        placement_type="floor",
        default_dimensions=(2.15, 0.85, 0.95),
        compatible_presets=("Cognac Leather", "Dark Walnut", "Matte Black"),
        tags=("sofa", "leather", "dark leather", "couch", "living room"),
    ),
    CatalogTemplateSpec(
        template_id="sofa_sectional",
        name="L-Shaped Sectional Sofa",
        category="sofa",
        description="Spacious sectional sofa with reversible chaise lounge",
        placement_type="floor",
        default_dimensions=(2.6, 0.85, 1.6),
        compatible_presets=("Grey Fabric", "Warm Beige", "Navy Velvet", "Ivory Leather"),
        tags=("sofa", "sectional", "l-shaped", "couch", "corner"),
    ),
    CatalogTemplateSpec(
        template_id="armchair_lounge",
        name="Lounge Accent Armchair",
        category="armchair",
        description="Deep lounge armchair with curved backrest and tapered wooden legs",
        placement_type="floor",
        default_dimensions=(0.85, 0.90, 0.85),
        compatible_presets=("Navy Velvet", "Cognac Leather", "Warm Beige", "Grey Fabric"),
        tags=("chair", "armchair", "lounge", "accent", "seating", "recliner"),
    ),
    CatalogTemplateSpec(
        template_id="chair_dining",
        name="Scandi Dining Chair",
        category="chair",
        description="Minimalist dining chair with upholstered seat pad & angled legs",
        placement_type="floor",
        default_dimensions=(0.55, 0.85, 0.55),
        compatible_presets=("Oak Wood", "Grey Fabric", "Matte Black", "Scandi Ash"),
        tags=("chair", "dining", "scandi", "kitchen", "table chair", "side chair"),
    ),
    CatalogTemplateSpec(
        template_id="chair_office",
        name="Ergonomic Office Chair",
        category="chair",
        description="Executive swivel mesh chair with 5-star base & armrests",
        placement_type="floor",
        default_dimensions=(0.65, 1.05, 0.65),
        compatible_presets=("Matte Black", "Chrome Steel", "Grey Fabric", "Ivory Leather"),
        tags=("chair", "office", "desk chair", "swivel", "study", "gaming chair"),
    ),
    CatalogTemplateSpec(
        template_id="chair_office_mesh",
        name="High-Back Mesh Office Chair",
        category="chair",
        description="Ergonomic high-back office chair with breathable black mesh and lumbar support",
        placement_type="floor",
        default_dimensions=(0.65, 1.15, 0.65),
        compatible_presets=("Matte Black", "Chrome Steel"),
        tags=("chair", "office", "mesh", "desk chair", "swivel", "ergonomic"),
    ),
    CatalogTemplateSpec(
        template_id="pouf_ottoman_round",
        name="Round Bouclé Pouf Ottoman",
        category="pouf",
        description="Soft upholstered circular ottoman / footstool with piped seam detail",
        placement_type="floor",
        default_dimensions=(0.55, 0.42, 0.55),
        compatible_presets=("Warm Beige", "Terracotta", "Grey Fabric", "Navy Velvet"),
        tags=("pouf", "ottoman", "footstool", "stool", "seating", "decor"),
    ),

    # ── 3. Tables & Desks — Stacking Surfaces (5) ──
    CatalogTemplateSpec(
        template_id="desk_wooden",
        name="Modern Study Desk",
        category="desk",
        description="Clean workstation with dual storage drawers & cable pass",
        placement_type="floor",
        default_dimensions=(1.4, 0.75, 0.70),
        compatible_presets=("Oak Wood", "Dark Walnut", "Scandi Ash", "Matte Black"),
        supports_stacking=True,
        tags=("desk", "workstation", "office", "table", "study", "computer desk"),
    ),
    CatalogTemplateSpec(
        template_id="desk_minimal_white",
        name="Minimal White Workstation",
        category="desk",
        description="Sleek white lacquer desktop with slim powder-coated steel legs",
        placement_type="floor",
        default_dimensions=(1.3, 0.75, 0.65),
        compatible_presets=("Chrome Steel", "Matte Black", "Scandi Ash"),
        supports_stacking=True,
        tags=("desk", "workstation", "minimal", "white", "modern"),
    ),
    CatalogTemplateSpec(
        template_id="table_coffee",
        name="Two-Tier Coffee Table",
        category="table",
        description="Low minimalist living room coffee table with lower magazine shelf",
        placement_type="floor",
        default_dimensions=(1.1, 0.45, 0.60),
        compatible_presets=("Oak Wood", "Dark Walnut", "Brushed Brass", "Matte Black"),
        supports_stacking=True,
        tags=("table", "coffee table", "living room", "center table", "side table"),
    ),
    CatalogTemplateSpec(
        template_id="table_coffee_glass",
        name="Tempered Glass Coffee Table",
        category="table",
        description="Floating tempered glass top coffee table with polished geometric metal frame",
        placement_type="floor",
        default_dimensions=(1.1, 0.42, 0.60),
        compatible_presets=("Chrome Steel", "Brushed Brass", "Matte Black"),
        supports_stacking=True,
        tags=("table", "coffee table", "glass", "modern", "living room"),
    ),
    CatalogTemplateSpec(
        template_id="table_dining_round",
        name="Round Dining Table",
        category="table",
        description="Mid-century modern round dining table with pedestal base",
        placement_type="floor",
        default_dimensions=(1.2, 0.76, 1.2),
        compatible_presets=("Dark Walnut", "Oak Wood", "Scandi Ash", "Matte Black"),
        supports_stacking=True,
        tags=("table", "dining", "round table", "kitchen", "dining table"),
    ),

    # ── 4. Storage, Stands & Media (5) ──
    CatalogTemplateSpec(
        template_id="wardrobe_two_door",
        name="Two-Door Wardrobe",
        category="wardrobe",
        description="Modern full-height double-door wardrobe with metal handles",
        placement_type="floor",
        default_dimensions=(1.2, 2.0, 0.60),
        compatible_presets=("Dark Walnut", "Oak Wood", "Matte Black", "Scandi Ash"),
        tags=("wardrobe", "closet", "cupboard", "storage", "bedroom", "armoire", "dresser", "cabinet"),
    ),
    CatalogTemplateSpec(
        template_id="bookshelf_tall",
        name="5-Tier Geometric Bookshelf",
        category="bookshelf",
        description="Tall open-back display shelving unit with staggered dividers",
        placement_type="floor",
        default_dimensions=(0.90, 1.85, 0.35),
        compatible_presets=("Oak Wood", "Dark Walnut", "Matte Black", "Brushed Brass"),
        tags=("bookshelf", "bookcase", "shelves", "storage", "display", "shelving"),
    ),
    CatalogTemplateSpec(
        template_id="nightstand_modern",
        name="Modern Bedside Nightstand",
        category="nightstand",
        description="Bedside drawer unit with brass knob & splayed legs",
        placement_type="floor",
        default_dimensions=(0.50, 0.55, 0.45),
        compatible_presets=("Oak Wood", "Dark Walnut", "Scandi Ash", "Matte Black"),
        supports_stacking=True,
        tags=("nightstand", "bedside", "bedside table", "end table", "storage", "drawer"),
    ),
    CatalogTemplateSpec(
        template_id="stand_tv_console",
        name="Media Console & Mounted TV",
        category="storage",
        description="Low-profile media credenza with slat doors and mounted flat screen",
        placement_type="floor",
        default_dimensions=(1.6, 1.05, 0.40),
        compatible_presets=("Dark Walnut", "Oak Wood", "Scandi Ash", "Matte Black"),
        supports_stacking=True,
        tags=("tv", "television", "media", "console", "credenza", "stand", "tv stand", "sideboard", "chest of drawers"),
    ),
    CatalogTemplateSpec(
        template_id="stand_coat_rack",
        name="Nordic Timber Coat Rack",
        category="storage",
        description="Vertical wooden coat tree with heavy base and staggered angled pegs",
        placement_type="floor",
        default_dimensions=(0.40, 1.75, 0.40),
        compatible_presets=("Oak Wood", "Dark Walnut", "Scandi Ash", "Matte Black"),
        tags=("coat rack", "stand", "clothes", "hallway", "entryway", "hang", "clothes rack"),
    ),

    # ── 5. Lighting Fixtures (3) ──
    CatalogTemplateSpec(
        template_id="lamp_floor_arc",
        name="Curved Arc Floor Lamp",
        category="lighting",
        description="Modern curved arc floor lamp with heavy stone base, brass rod & dome shade",
        placement_type="floor",
        default_dimensions=(0.45, 1.80, 0.90),
        compatible_presets=("Brushed Brass", "Matte Black", "Chrome Steel"),
        tags=("lamp", "floor lamp", "light", "lighting", "arc lamp", "standing lamp"),
    ),
    CatalogTemplateSpec(
        template_id="lamp_table_modern",
        name="Ceramic Table Lamp",
        category="lighting",
        description="Cylinder ceramic base with soft fabric drum shade & warm illumination",
        placement_type="surface",
        default_dimensions=(0.35, 0.55, 0.35),
        compatible_presets=("Warm Beige", "Terracotta", "Matte Black", "Brushed Brass"),
        tags=("lamp", "table lamp", "desk lamp", "bedside lamp", "light", "lighting"),
    ),
    CatalogTemplateSpec(
        template_id="lamp_tripod_floor",
        name="Tripod Timber Floor Lamp",
        category="lighting",
        description="Nordic 3-leg timber tripod floor lamp with linen drum diffuser",
        placement_type="floor",
        default_dimensions=(0.50, 1.45, 0.50),
        compatible_presets=("Oak Wood", "Dark Walnut", "Scandi Ash", "Matte Black"),
        tags=("lamp", "tripod", "floor lamp", "light", "nordic", "timber"),
    ),

    # ── 6. Decor & Greenery (5) ──
    CatalogTemplateSpec(
        template_id="plant_potted_monstera",
        name="Potted Monstera Deliciosa",
        category="decor",
        description="Ceramic floor planter with multi-stem broad green Swiss cheese leaves",
        placement_type="floor",
        default_dimensions=(0.60, 1.10, 0.60),
        compatible_presets=("Warm Beige", "Ivory Leather", "Matte Black", "Terracotta"),
        tags=("plant", "monstera", "indoor plant", "greenery", "pot", "decor", "floor plant", "tree"),
    ),
    CatalogTemplateSpec(
        template_id="plant_snake_tall",
        name="Tall Sansevieria Snake Plant",
        category="decor",
        description="Minimalist fluted cylinder pot with tall upright architectural foliage",
        placement_type="floor",
        default_dimensions=(0.35, 0.95, 0.35),
        compatible_presets=("Warm Beige", "Matte Black", "Terracotta", "Ivory Leather"),
        tags=("plant", "snake plant", "sansevieria", "greenery", "pot", "decor"),
    ),
    CatalogTemplateSpec(
        template_id="plant_table_mini",
        name="Tabletop Potted Plant",
        category="decor",
        description="Compact ceramic planter with sculpted greenery for desks and nightstands",
        placement_type="surface",
        default_dimensions=(0.24, 0.34, 0.24),
        compatible_presets=("Warm Beige", "Terracotta", "Matte Black", "Ivory Leather"),
        tags=("plant", "tabletop", "small plant", "mini plant", "succulent", "desk plant", "greenery"),
    ),
    CatalogTemplateSpec(
        template_id="mirror_arched_floor",
        name="Full-Length Arched Mirror",
        category="decor",
        description="Full-length leaning floor mirror with thin metal frame & crystal reflection",
        placement_type="floor",
        default_dimensions=(0.65, 1.70, 0.10),
        compatible_presets=("Brushed Brass", "Matte Black", "Chrome Steel"),
        tags=("mirror", "floor mirror", "full length mirror", "reflection", "decor", "arched"),
    ),
    CatalogTemplateSpec(
        template_id="rug_area_large",
        name="Textured Wool Area Rug",
        category="decor",
        description="Low-profile textured floor area rug with subtle Scandinavian woven border",
        placement_type="floor",
        default_dimensions=(2.0, 0.015, 2.8),
        compatible_presets=("Warm Beige", "Grey Fabric", "Navy Velvet", "Terracotta"),
        is_rug=True,
        tags=("rug", "carpet", "mat", "floor rug", "area rug", "wool", "decor"),
    ),

    # ── 7. Wall-Mounted Items (5) ──
    CatalogTemplateSpec(
        template_id="wall_tv_flat",
        name="Wall-Mounted Flat Screen TV",
        category="storage",
        description="Ultra-slim wall-mounted flat screen television with thin black bezel",
        placement_type="wall",
        default_dimensions=(1.4, 0.80, 0.05),
        compatible_presets=("Matte Black", "Chrome Steel"),
        default_mount_height=1.45,
        tags=("tv", "wall tv", "television", "wall mounted", "screen", "display", "monitor"),
    ),
    CatalogTemplateSpec(
        template_id="wall_art_canvas",
        name="Framed Canvas Art",
        category="decor",
        description="Abstract or landscape framed canvas print with thin outer border",
        placement_type="wall",
        default_dimensions=(1.0, 0.75, 0.03),
        compatible_presets=("Dark Walnut", "Oak Wood", "Matte Black"),
        default_mount_height=1.45,
        tags=("art", "wall art", "painting", "canvas", "frame", "picture", "poster", "artwork", "decor"),
    ),
    CatalogTemplateSpec(
        template_id="wall_mirror_circular",
        name="Circular Wall Mirror",
        category="decor",
        description="Round framed wall mirror with brass or black metal surround",
        placement_type="wall",
        default_dimensions=(0.8, 0.80, 0.03),
        compatible_presets=("Brushed Brass", "Matte Black", "Chrome Steel"),
        default_mount_height=1.55,
        tags=("mirror", "wall mirror", "circular", "round mirror", "reflection", "decor"),
    ),
    CatalogTemplateSpec(
        template_id="wall_clock_minimal",
        name="Minimalist Wall Clock",
        category="decor",
        description="Clean circular face with slim metal indicators and minimal design",
        placement_type="wall",
        default_dimensions=(0.4, 0.40, 0.03),
        compatible_presets=("Matte Black", "Brushed Brass", "Chrome Steel"),
        default_mount_height=1.55,
        tags=("clock", "wall clock", "time", "minimal", "decor"),
    ),
    CatalogTemplateSpec(
        template_id="wall_shelf_floating",
        name="Floating Wall Shelf",
        category="storage",
        description="Minimalist cantilevered timber shelf mounted flush to interior walls",
        placement_type="wall",
        default_dimensions=(1.0, 0.08, 0.24),
        compatible_presets=("Oak Wood", "Dark Walnut", "Scandi Ash", "Matte Black"),
        default_mount_height=1.50,
        tags=("shelf", "wall shelf", "floating shelf", "wall mounted", "storage", "ledge"),
    ),
)

CATALOG_TEMPLATES: dict[str, CatalogTemplateSpec] = {
    t.template_id: t for t in _TEMPLATE_LIST
}

VALID_TEMPLATE_IDS: tuple[str, ...] = tuple(CATALOG_TEMPLATES.keys())

# Common LLM drift aliases -> canonical template_id
_TEMPLATE_ALIASES: dict[str, str] = {
    "sofa_sectional_l": "sofa_sectional",
    "chair_office_ergonomic": "chair_office",
    "desk_wood_minimal": "desk_wooden",
    "table_coffee_wood": "table_coffee",
    "pouf_boucle_round": "pouf_ottoman_round",
    "bed_double": "bed_modern_double",
    "bed_queen": "bed_modern_double",
    "bed_king": "bed_modern_double",
    "sofa_3_seater": "sofa_three_seater",
    "tv_stand": "stand_tv_console",
    "tv_console": "stand_tv_console",
    "wall_tv": "wall_tv_flat",
    "wall_art": "wall_art_canvas",
    "wall_mirror": "wall_mirror_circular",
    "wall_clock": "wall_clock_minimal",
    "wall_shelf": "wall_shelf_floating",
    "floating_shelf": "wall_shelf_floating",
    "table_lamp": "lamp_table_modern",
    "desk_lamp": "lamp_table_modern",
    "floor_lamp": "lamp_floor_arc",
    "mini_plant": "plant_table_mini",
    "table_plant": "plant_table_mini",
    "area_rug": "rug_area_large",
}


# ─── Lookup & Validation Helpers ─────────────────────────────────────────────

def is_valid_hex(color: Optional[str]) -> bool:
    return bool(color and isinstance(color, str) and HEX_COLOR_RE.match(color.strip()))


def normalize_hex(color: Optional[str]) -> Optional[str]:
    if is_valid_hex(color):
        return color.strip().upper()  # type: ignore[union-attr]
    return None


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _rgb_distance(c1: str, c2: str) -> float:
    r1, g1, b1 = _hex_to_rgb(c1)
    r2, g2, b2 = _hex_to_rgb(c2)
    return math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2)


def get_template(template_id: Optional[str]) -> Optional[CatalogTemplateSpec]:
    if not template_id:
        return None
    norm = template_id.strip().lower()
    if norm in CATALOG_TEMPLATES:
        return CATALOG_TEMPLATES[norm]
    if norm in _TEMPLATE_ALIASES:
        return CATALOG_TEMPLATES[_TEMPLATE_ALIASES[norm]]
    return None


def resolve_template_id(
    template_id: Optional[str],
    label: Optional[str] = None,
    placement_type: Optional[str] = None,
) -> CatalogTemplateSpec:
    """
    Resolves an exact CatalogTemplateSpec from template_id, alias, or label+placement_type.
    Always returns one of the 35 registered catalog templates.
    """
    direct = get_template(template_id)
    if direct is not None:
        return direct

    norm_label = (label or "").lower().strip()
    norm_placement = (placement_type or "").lower().strip()

    # Check exact alias on label
    label_snake = norm_label.replace(" ", "_").replace("-", "_")
    if label_snake in _TEMPLATE_ALIASES:
        return CATALOG_TEMPLATES[_TEMPLATE_ALIASES[label_snake]]

    # Score all 35 templates against label tokens and placement_type
    best_tpl: Optional[CatalogTemplateSpec] = None
    best_score = -1

    for tpl in _TEMPLATE_LIST:
        score = 0
        if norm_placement and tpl.placement_type == norm_placement:
            score += 3

        if norm_label:
            if norm_label == tpl.category or norm_label == tpl.name.lower():
                score += 10
            for tag in tpl.tags:
                if tag == norm_label:
                    score += 9
                elif tag in norm_label:
                    score += 5 + len(tag) // 4
                elif norm_label in tag and len(norm_label) >= 3:
                    score += 4

        if score > best_score:
            best_score = score
            best_tpl = tpl

    if best_tpl is not None and best_score >= 4:
        return best_tpl

    # Safe fallback respecting placement_type
    if norm_placement == "wall":
        return CATALOG_TEMPLATES["wall_art_canvas"]
    if norm_placement == "surface":
        return CATALOG_TEMPLATES["lamp_table_modern"]
    return CATALOG_TEMPLATES["chair_dining"]


def resolve_material_preset(
    preset_name: Optional[str],
    template: CatalogTemplateSpec,
    color_hex: Optional[str] = None,
) -> str:
    """
    Returns an exact valid preset name from VALID_MATERIAL_PRESETS.
    Prefers exact/case-insensitive match; otherwise picks closest compatible preset by color.
    """
    if preset_name and isinstance(preset_name, str):
        norm = preset_name.strip().lower()
        if norm in _PRESET_LOOKUP_LOWER:
            return _PRESET_LOOKUP_LOWER[norm]

    clean_hex = normalize_hex(color_hex)
    candidates = template.compatible_presets or VALID_MATERIAL_PRESETS
    if clean_hex:
        return min(
            candidates,
            key=lambda p: _rgb_distance(clean_hex, MATERIAL_PRESETS[p].color),
        )
    return candidates[0]


def get_material_type(preset_name: str, template: CatalogTemplateSpec) -> str:
    spec = MATERIAL_PRESETS.get(preset_name)
    if spec is not None:
        return spec.category
    if template.template_id.startswith("plant_"):
        return "greenery"
    return "wood"


def format_catalog_for_prompt() -> str:
    """
    Formats all 35 templates (grouped by placement_type) and 13 material presets
    into a concise reference block for Gemini Vision prompt injection.
    """
    lines: list[str] = []

    groups: list[tuple[str, PlacementType]] = [
        ("FLOOR FURNITURE (placement_type = 'floor')", "floor"),
        ("TABLETOP / STACKABLE SURFACE ITEMS (placement_type = 'surface')", "surface"),
        ("WALL-MOUNTED ITEMS (placement_type = 'wall')", "wall"),
    ]

    for heading, ptype in groups:
        lines.append(f"### {heading}")
        for tpl in _TEMPLATE_LIST:
            if tpl.placement_type != ptype:
                continue
            w, h, d = tpl.default_dimensions
            flags: list[str] = []
            if tpl.supports_stacking:
                flags.append("supports_stacking")
            if tpl.is_rug:
                flags.append("rug")
            if tpl.default_mount_height is not None:
                flags.append(f"default_mount_y={tpl.default_mount_height:.2f}m")
            flag_str = f" [{', '.join(flags)}]" if flags else ""
            lines.append(
                f"- `{tpl.template_id}` ({tpl.name}, {w:.2f}×{h:.2f}×{d:.2f}m{flag_str}): {tpl.description}"
            )
        lines.append("")

    lines.append("### VALID MATERIAL PRESETS (choose exact string for `material_preset`)")
    preset_entries = [
        f'"{spec.preset_name}" ({spec.category}, {spec.color})'
        for spec in MATERIAL_PRESETS.values()
    ]
    lines.append(", ".join(preset_entries))
    return "\n".join(lines)
