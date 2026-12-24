import { useMemo } from 'react';
import { ArrowLeft, RotateCw, RotateCcw, Trash2, Check } from 'lucide-react';
import { useRoomStore } from '../../store/roomStore';
import {
  CATALOG_ITEMS,
  getTemplatesForCategory,
  MATERIAL_PRESETS,
  resolveItemPlacementMeta,
} from '../../catalog/furnitureCatalog';
import {
  WALL_CLEARANCE_M,
  getRoomWallSegments,
  getRotatedHalfExtents,
  getWallMountHeightBounds,
} from '../../utils/geometry';
import type { BoxWallId, WallAttachmentId } from '../../types/room';

const BOX_WALL_OPTIONS: { id: BoxWallId; label: string }[] = [
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'front', label: 'Front' },
];

export function FurnitureInspector() {
  const {
    selectedId,
    setSelectedId,
    manifest,
    updateFurnitureItem,
    removeFurnitureItem,
    pushHistorySnapshot,
    dimensions: roomDims,
  } = useRoomStore();

  const selectedItem = useMemo(() => {
    if (!selectedId || !manifest) return null;
    return manifest.furniture.find((f) => f.id === selectedId) || null;
  }, [selectedId, manifest]);

  if (!selectedItem) return null;

  const placementMeta = resolveItemPlacementMeta(selectedItem);
  const isCustomModel = Boolean(selectedItem.isCustomModel);
  const isWallItem = !isCustomModel && placementMeta.placementType === 'wall';
  const isCustomPoly =
    roomDims.shapeType === 'custom_polygon' &&
    Boolean(roomDims.polygonVertices && roomDims.polygonVertices.length >= 3);
  const wallSegments = useMemo(() => getRoomWallSegments(roomDims), [roomDims]);

  // Keep template options compatible with the item's placement type (wall vs floor/surface)
  const categoryTemplates = useMemo(() => {
    if (isCustomModel) return [];
    if (isWallItem) {
      return CATALOG_ITEMS.filter((t) => t.placementType === 'wall');
    }
    const raw = getTemplatesForCategory(selectedItem.label);
    const filtered = raw.filter((t) => t.placementType !== 'wall');
    return filtered.length > 0 ? filtered : raw;
  }, [isCustomModel, isWallItem, selectedItem.label]);

  const activeTemplateId = selectedItem.templateId || categoryTemplates[0]?.id;
  const activePreset = selectedItem.materialPreset || 'Oak Wood';
  const activePresetMeta = MATERIAL_PRESETS[activePreset];
  const activeColor = selectedItem.colorTint || selectedItem.dominantColor || '#C49E6C';

  const [w, h, d] = selectedItem.dimensions;
  const rotationDeg = Math.round((((selectedItem.rotationY * 180) / Math.PI) % 360 + 360) % 360);
  const mountBounds = getWallMountHeightBounds(h, roomDims.heightM);

  const parentItem = selectedItem.parentId
    ? manifest?.furniture.find((f) => f.id === selectedItem.parentId) ?? null
    : null;

  const handleRotate = (angleDelta: number) => {
    const newRot = (selectedItem.rotationY + angleDelta) % (Math.PI * 2);
    updateFurnitureItem(selectedItem.id, { rotationY: newRot });
  };

  const handleAlignToWall = (wall: BoxWallId) => {
    const margin = WALL_CLEARANCE_M + 0.02;
    let newX = selectedItem.position[0];
    let newZ = selectedItem.position[2];
    let newRot = selectedItem.rotationY;

    if (wall === 'left') {
      newRot = Math.PI / 2;
      const [hx] = getRotatedHalfExtents(w, d, newRot);
      newX = -roomDims.widthM / 2 + hx + margin;
    } else if (wall === 'right') {
      newRot = -Math.PI / 2;
      const [hx] = getRotatedHalfExtents(w, d, newRot);
      newX = roomDims.widthM / 2 - hx - margin;
    } else if (wall === 'front') {
      newRot = Math.PI;
      const [, hz] = getRotatedHalfExtents(w, d, newRot);
      newZ = roomDims.lengthM / 2 - hz - margin;
    } else if (wall === 'back') {
      newRot = 0;
      const [, hz] = getRotatedHalfExtents(w, d, newRot);
      newZ = -roomDims.lengthM / 2 + hz + margin;
    }

    updateFurnitureItem(selectedItem.id, {
      position: [newX, selectedItem.position[1], newZ],
      rotationY: newRot,
    });
  };

  const handleSwitchAttachedWall = (wallId: WallAttachmentId) => {
    updateFurnitureItem(selectedItem.id, { attachedWall: wallId });
  };

  const handleMountHeightChange = (nextY: number) => {
    updateFurnitureItem(
      selectedItem.id,
      {
        position: [selectedItem.position[0], nextY, selectedItem.position[2]],
      },
      { recordHistory: false },
    );
  };

  const handleDelete = () => {
    removeFurnitureItem(selectedItem.id);
  };

  return (
    <div className="dock-panel dock-panel-fade" id="furniture-inspector">
      {/* Header: ← Catalog on left, category tag on right */}
      <div className="dock-header">
        <button
          type="button"
          className="dock-back-btn"
          onClick={() => setSelectedId(null)}
          title="Back to Catalog (Esc)"
        >
          <ArrowLeft size={13} aria-hidden="true" />
          <span>Catalog</span>
        </button>
        <span className="inspector-badge">
          {isCustomModel ? '3D Model' : isWallItem ? 'Wall Mount' : selectedItem.label}
        </span>
      </div>

      <div className="inspector-content">
        {/* Custom Imported Model Metadata */}
        {isCustomModel && (
          <section className="inspector-section">
            <div className="inspector-section-header">
              <span className="inspector-section-title">Imported Model</span>
              <span className="inspector-active-meta">GLB</span>
            </div>
            <div className="inspector-model-meta" title={selectedItem.customModelName || selectedItem.label}>
              {selectedItem.customModelName || selectedItem.label}
            </div>
          </section>
        )}

        {/* 1. Template Selector (procedural catalog items only) */}
        {!isCustomModel && categoryTemplates.length > 0 && (
          <section className="inspector-section">
            <div className="inspector-section-header">
              <span className="inspector-section-title">Template</span>
            </div>
            <div className="template-list">
              {categoryTemplates.map((tpl) => {
                const isSelected = activeTemplateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    aria-pressed={isSelected}
                    className={`template-option ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      updateFurnitureItem(selectedItem.id, {
                        templateId: tpl.id,
                        dimensions: tpl.defaultDimensions,
                        meshSource: 'template',
                        placementType: tpl.placementType,
                        isRug: tpl.isRug,
                        supportsStacking: tpl.supportsStacking,
                      });
                    }}
                  >
                    <span className="truncate">{tpl.name}</span>
                    {isSelected && <Check size={12} className="template-check" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 2. Material Swatch Grid + Custom Hex (procedural catalog items only) */}
        {!isCustomModel && (
        <section className="inspector-section">
          <div className="inspector-section-header">
            <span className="inspector-section-title">Material</span>
            <span className="inspector-active-meta">
              {activePresetMeta?.name ?? activePreset}
            </span>
          </div>

          <div className="material-swatch-grid" role="group" aria-label="Material presets">
            {Object.entries(MATERIAL_PRESETS).map(([name, p]) => {
              const isSelected = activePreset === name;
              return (
                <button
                  key={name}
                  type="button"
                  aria-label={`${p.name} (${p.category})`}
                  aria-pressed={isSelected}
                  title={`${p.name} · ${p.category}`}
                  className={`material-swatch-dot ${isSelected ? 'active' : ''}`}
                  style={{ backgroundColor: p.color }}
                  onClick={() => {
                    updateFurnitureItem(selectedItem.id, {
                      materialPreset: name,
                      colorTint: p.color,
                    });
                  }}
                />
              );
            })}
          </div>

          <div className="custom-color-row">
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-stone-400">Custom</span>
              {selectedItem.dominantColor && (
                <button
                  type="button"
                  className="sampled-chip-btn"
                  title={`Apply photo color ${selectedItem.dominantColor}`}
                  onClick={() =>
                    updateFurnitureItem(selectedItem.id, {
                      colorTint: selectedItem.dominantColor,
                    })
                  }
                >
                  <span
                    className="sampled-chip-dot"
                    style={{ backgroundColor: selectedItem.dominantColor }}
                  />
                  <span>Sample</span>
                </button>
              )}
            </div>

            <div className="color-picker-wrap">
              <input
                type="color"
                aria-label="Custom material color"
                value={activeColor.startsWith('#') ? activeColor : '#C49E6C'}
                onChange={(e) =>
                  updateFurnitureItem(selectedItem.id, { colorTint: e.target.value })
                }
                className="native-color-picker"
              />
              <input
                type="text"
                aria-label="Custom material hex code"
                value={activeColor}
                onChange={(e) =>
                  updateFurnitureItem(selectedItem.id, { colorTint: e.target.value })
                }
                className="hex-text-input"
                maxLength={7}
              />
            </div>
          </div>
        </section>
        )}

        {/* 3. Dimensions */}
        <section className="inspector-section">
          <div className="inspector-section-header">
            <span className="inspector-section-title">Dimensions</span>
          </div>

          <div className="dim-sliders-wrap">
            <div className="slider-row">
              <div className="slider-meta">
                <span className="dim-axis">Width (X)</span>
                <span className="dim-val">{w.toFixed(2)} m</span>
              </div>
              <input
                type="range"
                aria-label="Object width"
                min="0.20"
                max="4.00"
                step="0.05"
                value={w}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  updateFurnitureItem(
                    selectedItem.id,
                    { dimensions: [val, h, d] },
                    { recordHistory: false },
                  );
                }}
                className="range-slider"
              />
            </div>

            <div className="slider-row">
              <div className="slider-meta">
                <span className="dim-axis">Height (Y)</span>
                <span className="dim-val">{h.toFixed(2)} m</span>
              </div>
              <input
                type="range"
                aria-label="Object height"
                min="0.05"
                max="3.00"
                step="0.05"
                value={h}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  updateFurnitureItem(
                    selectedItem.id,
                    { dimensions: [w, val, d] },
                    { recordHistory: false },
                  );
                }}
                className="range-slider"
              />
            </div>

            <div className="slider-row">
              <div className="slider-meta">
                <span className="dim-axis">Depth (Z)</span>
                <span className="dim-val">{d.toFixed(2)} m</span>
              </div>
              <input
                type="range"
                aria-label="Object depth"
                min="0.02"
                max="4.00"
                step="0.02"
                value={d}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  updateFurnitureItem(
                    selectedItem.id,
                    { dimensions: [w, h, val] },
                    { recordHistory: false },
                  );
                }}
                className="range-slider"
              />
            </div>
          </div>
        </section>

        {/* 4. Wall Placement Controls OR Floor/Surface Placement Controls */}
        {isWallItem ? (
          <section className="inspector-section">
            <div className="inspector-section-header">
              <span className="inspector-section-title">Wall Mount</span>
              <span className="inspector-active-meta font-mono" id="inspector-mount-height">
                {selectedItem.position[1].toFixed(2)} m
              </span>
            </div>

            <div className="slider-row">
              <div className="slider-meta">
                <span className="dim-axis">Mount Height (Y)</span>
                <span className="dim-val">{selectedItem.position[1].toFixed(2)} m</span>
              </div>
              <input
                type="range"
                aria-label="Mount height"
                min={mountBounds.minY}
                max={mountBounds.maxY}
                step="0.05"
                value={selectedItem.position[1]}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) => handleMountHeightChange(parseFloat(e.target.value))}
                className="range-slider"
              />
            </div>

            {!isCustomPoly ? (
              <div className="wall-align-grid" role="group" aria-label="Attached wall">
                {BOX_WALL_OPTIONS.map((opt) => {
                  const active = selectedItem.attachedWall === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      className={`wall-align-btn ${active ? 'active' : ''}`}
                      onClick={() => handleSwitchAttachedWall(opt.id)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="wall-align-grid" role="group" aria-label="Attached wall segment">
                {wallSegments.map((seg) => {
                  const active = selectedItem.attachedWall === seg.id;
                  return (
                    <button
                      key={seg.key}
                      type="button"
                      aria-pressed={active}
                      className={`wall-align-btn ${active ? 'active' : ''}`}
                      onClick={() => handleSwitchAttachedWall(seg.id)}
                    >
                      W{typeof seg.id === 'number' ? seg.id + 1 : seg.id}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <section className="inspector-section">
            <div className="inspector-section-header">
              <span className="inspector-section-title">Placement</span>
              <span className="inspector-active-meta font-mono" id="inspector-rotation-deg">
                {rotationDeg}°
              </span>
            </div>

            {parentItem && (
              <div className="control-row-between">
                <span className="text-[11px] text-stone-400">
                  Stacked · Y {selectedItem.position[1].toFixed(2)} m
                </span>
                <button
                  type="button"
                  className="wall-align-btn px-2"
                  onClick={() =>
                    updateFurnitureItem(selectedItem.id, {
                      parentId: null,
                      position: [selectedItem.position[0], 0, selectedItem.position[2]],
                    })
                  }
                >
                  Drop to Floor
                </button>
              </div>
            )}

            <div className="quick-actions-row">
              <button
                type="button"
                className="action-btn"
                onClick={() => handleRotate(-Math.PI / 2)}
                title="Rotate 90° counter-clockwise"
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>-90°</span>
              </button>
              <button
                type="button"
                className="action-btn"
                onClick={() => handleRotate(Math.PI / 2)}
                title="Rotate 90° clockwise"
              >
                <RotateCw size={12} aria-hidden="true" />
                <span>+90°</span>
              </button>
            </div>

            {!parentItem && (
              <div className="wall-align-grid" role="group" aria-label="Snap to wall">
                <button
                  type="button"
                  className="wall-align-btn"
                  onClick={() => handleAlignToWall('back')}
                >
                  Back
                </button>
                <button
                  type="button"
                  className="wall-align-btn"
                  onClick={() => handleAlignToWall('left')}
                >
                  Left
                </button>
                <button
                  type="button"
                  className="wall-align-btn"
                  onClick={() => handleAlignToWall('right')}
                >
                  Right
                </button>
                <button
                  type="button"
                  className="wall-align-btn"
                  onClick={() => handleAlignToWall('front')}
                >
                  Front
                </button>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Footer: Remove Object */}
      <div className="inspector-footer">
        <button
          type="button"
          className="delete-item-btn"
          onClick={handleDelete}
        >
          <Trash2 size={13} aria-hidden="true" />
          <span>Remove Object</span>
        </button>
      </div>
    </div>
  );
}
