import { useMemo } from 'react';
import { ArrowLeft, RotateCw, RotateCcw, Trash2, Check } from 'lucide-react';
import { useRoomStore } from '../../store/roomStore';
import {
  getTemplatesForCategory,
  MATERIAL_PRESETS,
} from '../../catalog/furnitureCatalog';
import { WALL_CLEARANCE_M, getRotatedHalfExtents } from '../../utils/geometry';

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

  const categoryTemplates = getTemplatesForCategory(selectedItem.label);
  const activeTemplateId = selectedItem.templateId || categoryTemplates[0]?.id;
  const activePreset = selectedItem.materialPreset || 'Oak Wood';
  const activePresetMeta = MATERIAL_PRESETS[activePreset];
  const activeColor = selectedItem.colorTint || selectedItem.dominantColor || '#C49E6C';

  const [w, h, d] = selectedItem.dimensions;
  const rotationDeg = Math.round((((selectedItem.rotationY * 180) / Math.PI) % 360 + 360) % 360);

  const handleRotate = (angleDelta: number) => {
    const newRot = (selectedItem.rotationY + angleDelta) % (Math.PI * 2);
    updateFurnitureItem(selectedItem.id, { rotationY: newRot });
  };

  const handleAlignToWall = (wall: 'back' | 'front' | 'left' | 'right') => {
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
        <span className="inspector-badge">{selectedItem.label}</span>
      </div>

      <div className="inspector-content">
        {/* 1. Template Selector */}
        {categoryTemplates.length > 0 && (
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

        {/* 2. Material Swatch Grid + Custom Hex */}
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
                min="0.30"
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
                min="0.20"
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
                min="0.30"
                max="4.00"
                step="0.05"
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

        {/* 4. Rotate & Wall Snap */}
        <section className="inspector-section">
          <div className="inspector-section-header">
            <span className="inspector-section-title">Placement</span>
            <span className="inspector-active-meta font-mono" id="inspector-rotation-deg">
              {rotationDeg}°
            </span>
          </div>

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
        </section>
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
