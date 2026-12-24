import { useState, useEffect } from 'react';
import { Camera } from 'lucide-react';
import { useRoomStore } from '../../store/roomStore';
import { FloorplanDrawerModal } from './FloorplanDrawerModal';
import type { DoorConfig } from '../../types/room';

const FT_TO_M = 0.3048;
const M_TO_FT = 1 / FT_TO_M;
const IN_TO_M = 0.0254;
const MAX_PHOTOS = 4;

function ftIn_to_m(ftStr: string, inStr: string): number {
  return (parseFloat(ftStr) || 0) * FT_TO_M + (parseFloat(inStr) || 0) * IN_TO_M;
}

// ─── Direct Numeric Input with Text Buffer ────────────────────────────────────

interface NumericInputProps {
  id?: string;
  value: number;
  min?: number;
  max?: number;
  decimals?: number;
  onChange: (val: number) => void;
  className?: string;
}

function NumericInput({
  id,
  value,
  min = 0,
  max = 100,
  decimals = 2,
  onChange,
  className = 'dim-input',
}: NumericInputProps) {
  const [text, setText] = useState<string>(value.toFixed(decimals));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setText(value.toFixed(decimals));
    }
  }, [value, decimals, isFocused]);

  const commit = () => {
    setIsFocused(false);
    const parsed = parseFloat(text);
    if (!isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      onChange(Number(clamped.toFixed(decimals)));
      setText(clamped.toFixed(decimals));
    } else {
      setText(value.toFixed(decimals));
    }
  };

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      value={text}
      onFocus={() => setIsFocused(true)}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={className}
    />
  );
}

// ─── Imperial Input with Local Buffering ──────────────────────────────────────

function ImperialInput({
  valueM,
  min = 1,
  max = 30,
  onChange,
}: {
  valueM: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
}) {
  const totalFt = valueM * M_TO_FT;
  const initFt = Math.floor(totalFt);
  const initIn = Math.round((totalFt - initFt) * 12);

  const [ftText, setFtText] = useState(String(initFt));
  const [inText, setInText] = useState(String(initIn));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      const curFt = Math.floor(valueM * M_TO_FT);
      const curIn = Math.round((valueM * M_TO_FT - curFt) * 12);
      setFtText(String(curFt));
      setInText(String(curIn));
    }
  }, [valueM, isFocused]);

  const commit = () => {
    setIsFocused(false);
    const m = ftIn_to_m(ftText, inText);
    const clamped = Math.max(min, Math.min(max, m));
    onChange(Number(clamped.toFixed(2)));
    const cFt = Math.floor(clamped * M_TO_FT);
    const cIn = Math.round((clamped * M_TO_FT - cFt) * 12);
    setFtText(String(cFt));
    setInText(String(cIn));
  };

  return (
    <div className="dim-imperial-wrap">
      <div className="dim-input-wrap">
        <input
          type="text"
          inputMode="numeric"
          value={ftText}
          onFocus={() => setIsFocused(true)}
          onChange={(e) => setFtText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          className="dim-input dim-input-imperial"
        />
        <span className="dim-unit">ft</span>
      </div>
      <div className="dim-input-wrap">
        <input
          type="text"
          inputMode="numeric"
          value={inText}
          onFocus={() => setIsFocused(true)}
          onChange={(e) => setInText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          className="dim-input dim-input-imperial"
        />
        <span className="dim-unit">in</span>
      </div>
    </div>
  );
}

// ─── DimRow Component ─────────────────────────────────────────────────────────

interface DimRowProps {
  label: string;
  axis: string;
  valueM: number;
  unit: 'metric' | 'imperial';
  onChange: (m: number) => void;
  min?: number;
  max?: number;
}

function DimRow({ label, axis, valueM, unit, onChange, min = 1, max = 30 }: DimRowProps) {
  if (unit === 'metric') {
    return (
      <div className="dim-row">
        <span className="dim-label">
          <span className="axis-tag">{axis}</span>
          <span>{label}</span>
        </span>
        <div className="dim-input-wrap">
          <NumericInput
            id={`dim-${label.toLowerCase()}-metric`}
            value={valueM}
            min={min}
            max={max}
            decimals={2}
            onChange={onChange}
          />
          <span className="dim-unit">m</span>
        </div>
      </div>
    );
  }

  return (
    <div className="dim-row">
      <span className="dim-label">
        <span className="axis-tag">{axis}</span>
        <span>{label}</span>
      </span>
      <ImperialInput valueM={valueM} min={min} max={max} onChange={onChange} />
    </div>
  );
}

// ─── Main DimensionPanel (Collapsible Accordion Sidebar) ─────────────────────

export function DimensionPanel() {
  const {
    dimensions,
    setDimensions,
    setDoor,
    unit,
    setUnit,
    resetToRectangular,
    wallColor: storeWallColor,
    floorColor: storeFloorColor,
    setWallColor,
    setFloorColor,
    photos,
    photoSlots,
    setPhotoWizardOpen,
    jobStatus,
  } = useRoomStore();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openSections, setOpenSections] = useState({
    dimensions: true,
    door: false,
    surfaces: false,
    photos: false,
  });

  const activeWallColor = storeWallColor || dimensions.wallColor || '#e8e2d9';
  const activeFloorColor = storeFloorColor || dimensions.floorColor || '#c8bfb0';

  const isMetric = unit === 'metric';
  const isCustom = dimensions.shapeType === 'custom_polygon';
  const polyVerts = dimensions.polygonVertices ?? [];

  const door: DoorConfig = dimensions.door || {
    wall: 'front',
    position: 0,
    widthM: 0.9,
    heightM: 2.1,
    swing: 'inward',
    segmentIndex: 0,
  };

  const wallSpan = isCustom
    ? (() => {
        if (polyVerts.length < 2) return dimensions.widthM;
        const segIdx = door.segmentIndex ?? 0;
        const p1 = polyVerts[segIdx % polyVerts.length];
        const p2 = polyVerts[(segIdx + 1) % polyVerts.length];
        return Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      })()
    : door.wall === 'front' || door.wall === 'back'
      ? dimensions.widthM
      : dimensions.lengthM;

  const maxDoorOffset = Math.max(0, Number(((wallSpan / 2) - (door.widthM / 2) - 0.08).toFixed(2)));

  const handleDoorWallChange = (wall: 'front' | 'back' | 'left' | 'right') => {
    setDoor({ wall, position: 0 });
  };

  const handleDoorPolygonSegmentChange = (idx: number) => {
    setDoor({ segmentIndex: idx, position: 0 });
  };

  const handleDoorOffsetChange = (val: number) => {
    const clamped = Math.max(-maxDoorOffset, Math.min(maxDoorOffset, val));
    setDoor({ position: Number(clamped.toFixed(2)) });
  };

  const handleDoorSwingToggle = (swing: 'inward' | 'outward') => {
    setDoor({ swing });
  };

  const bindToggle = (key: keyof typeof openSections) => (e: React.SyntheticEvent<HTMLDetailsElement>) => {
    const isOpen = e.currentTarget.open;
    setOpenSections((prev) => (prev[key] === isOpen ? prev : { ...prev, [key]: isOpen }));
  };

  return (
    <>
      <div className="sidebar-accordion" id="dimension-panel">
        {/* ── 1. Room Dimensions (Open by default) ── */}
        <details
          className="accordion-item"
          open={openSections.dimensions}
          onToggle={bindToggle('dimensions')}
        >
          <summary className="accordion-summary">
            <span className="accordion-title">Room Dimensions</span>
            <span className="accordion-meta">
              {dimensions.widthM.toFixed(1)}×{dimensions.lengthM.toFixed(1)}m
            </span>
          </summary>

          <div className="accordion-body">
            {/* Units Row */}
            <div className="control-row-between">
              <span className="field-label">Units</span>
              <div className="segmented-control segmented-control-compact" role="group" aria-label="Measurement units">
                <button
                  type="button"
                  id="unit-metric"
                  className={`segmented-btn ${isMetric ? 'active' : ''}`}
                  aria-pressed={isMetric}
                  onClick={() => setUnit('metric')}
                >
                  Metric
                </button>
                <button
                  type="button"
                  id="unit-imperial"
                  className={`segmented-btn ${!isMetric ? 'active' : ''}`}
                  aria-pressed={!isMetric}
                  onClick={() => setUnit('imperial')}
                >
                  Imperial
                </button>
              </div>
            </div>

            {/* Shape Toggle */}
            <div className="segmented-control" role="group" aria-label="Room outline shape">
              <button
                type="button"
                className={`segmented-btn ${!isCustom ? 'active' : ''}`}
                aria-pressed={!isCustom}
                onClick={resetToRectangular}
              >
                Standard Box
              </button>
              <button
                type="button"
                className={`segmented-btn ${isCustom ? 'active' : ''}`}
                aria-pressed={isCustom}
                onClick={() => setDrawerOpen(true)}
              >
                Custom Outline
              </button>
            </div>

            {/* Inputs */}
            {isCustom ? (
              <div className="custom-outline-info">
                <div className="custom-outline-row">
                  <span className="custom-row-label">Vertices</span>
                  <span className="custom-row-value">{polyVerts.length} pts</span>
                </div>
                <div className="custom-outline-row">
                  <span className="custom-row-label">Bounds</span>
                  <span className="custom-row-value">
                    {dimensions.widthM.toFixed(1)} × {dimensions.lengthM.toFixed(1)} m
                  </span>
                </div>

                <div className="dim-rows">
                  <DimRow
                    label="Height"
                    axis="Y"
                    valueM={dimensions.heightM}
                    unit={unit}
                    onChange={(m) => setDimensions({ heightM: m })}
                    min={1.5}
                    max={10}
                  />
                </div>

                <div className="custom-outline-actions">
                  <button
                    type="button"
                    className="btn-subtle-action"
                    onClick={() => setDrawerOpen(true)}
                  >
                    Edit Outline
                  </button>
                  <button
                    type="button"
                    className="btn-subtle-action"
                    onClick={resetToRectangular}
                  >
                    Reset to Box
                  </button>
                </div>
              </div>
            ) : (
              <div className="dim-rows">
                <DimRow
                  label="Width"
                  axis="X"
                  valueM={dimensions.widthM}
                  unit={unit}
                  onChange={(m) => setDimensions({ widthM: m })}
                />
                <DimRow
                  label="Length"
                  axis="Z"
                  valueM={dimensions.lengthM}
                  unit={unit}
                  onChange={(m) => setDimensions({ lengthM: m })}
                />
                <DimRow
                  label="Height"
                  axis="Y"
                  valueM={dimensions.heightM}
                  unit={unit}
                  onChange={(m) => setDimensions({ heightM: m })}
                  min={1.5}
                  max={10}
                />
              </div>
            )}
          </div>
        </details>

        {/* ── 2. Door (Collapsed by default) ── */}
        <details
          className="accordion-item"
          open={openSections.door}
          onToggle={bindToggle('door')}
        >
          <summary className="accordion-summary">
            <span className="accordion-title">Door</span>
            <span className="accordion-meta">
              {isCustom
                ? `Wall ${(door.segmentIndex ?? 0) + 1}`
                : door.wall.charAt(0).toUpperCase() + door.wall.slice(1)}
            </span>
          </summary>

          <div className="accordion-body">
            {/* Wall Segment Selector */}
            {!isCustom ? (
              <div className="segmented-control" role="group" aria-label="Door wall">
                {(['front', 'back', 'left', 'right'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    className={`segmented-btn ${door.wall === w ? 'active' : ''}`}
                    aria-pressed={door.wall === w}
                    onClick={() => handleDoorWallChange(w)}
                  >
                    {w.charAt(0).toUpperCase() + w.slice(1)}
                  </button>
                ))}
              </div>
            ) : (
              <div className="segmented-control flex-wrap" role="group" aria-label="Door wall segment">
                {polyVerts.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`segmented-btn ${(door.segmentIndex ?? 0) === i ? 'active' : ''}`}
                    aria-pressed={(door.segmentIndex ?? 0) === i}
                    onClick={() => handleDoorPolygonSegmentChange(i)}
                  >
                    W{i + 1}
                  </button>
                ))}
              </div>
            )}

            {/* Position Offset Slider + Properly Spaced Numeric Readout */}
            <div className="door-offset-block">
              <div className="control-row-between">
                <span className="field-label">Position Offset</span>
                <div className="dim-input-wrap door-offset-input-wrap">
                  <NumericInput
                    id="door-offset-input"
                    value={door.position}
                    min={-maxDoorOffset}
                    max={maxDoorOffset}
                    decimals={2}
                    onChange={handleDoorOffsetChange}
                    className="dim-input door-offset-input"
                  />
                  <span className="dim-unit">m</span>
                </div>
              </div>

              <input
                type="range"
                aria-label="Door position offset"
                min={-maxDoorOffset}
                max={maxDoorOffset}
                step={0.05}
                value={door.position}
                onChange={(e) => handleDoorOffsetChange(parseFloat(e.target.value))}
                className="range-slider"
              />

              <div className="range-bounds">
                <span>-{maxDoorOffset.toFixed(2)} m</span>
                <span>+{maxDoorOffset.toFixed(2)} m</span>
              </div>

              <div className="door-snap-row">
                <button
                  type="button"
                  className="door-snap-btn"
                  onClick={() => handleDoorOffsetChange(-maxDoorOffset)}
                  title="Snap to left corner"
                >
                  Left
                </button>
                <button
                  type="button"
                  className="door-snap-btn"
                  onClick={() => handleDoorOffsetChange(0)}
                  title="Center along wall"
                >
                  Center
                </button>
                <button
                  type="button"
                  className="door-snap-btn"
                  onClick={() => handleDoorOffsetChange(maxDoorOffset)}
                  title="Snap to right corner"
                >
                  Right
                </button>
              </div>
            </div>

            {/* Swing Direction & Width */}
            <div className="door-footer-row">
              <div className="flex-1 flex flex-col gap-1.5">
                <span className="field-label">Swing</span>
                <div className="segmented-control" role="group" aria-label="Door swing direction">
                  <button
                    type="button"
                    className={`segmented-btn ${door.swing !== 'outward' ? 'active' : ''}`}
                    aria-pressed={door.swing !== 'outward'}
                    onClick={() => handleDoorSwingToggle('inward')}
                  >
                    Inward
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${door.swing === 'outward' ? 'active' : ''}`}
                    aria-pressed={door.swing === 'outward'}
                    onClick={() => handleDoorSwingToggle('outward')}
                  >
                    Outward
                  </button>
                </div>
              </div>

              <div className="w-[92px] flex flex-col gap-1.5">
                <span className="field-label">Width</span>
                <div className="dim-input-wrap">
                  <NumericInput
                    id="door-width-input"
                    value={door.widthM}
                    min={0.6}
                    max={1.5}
                    decimals={2}
                    onChange={(w) => setDoor({ widthM: w })}
                  />
                  <span className="dim-unit">m</span>
                </div>
              </div>
            </div>
          </div>
        </details>

        {/* ── 3. Surfaces (Collapsed by default) ── */}
        <details
          className="accordion-item"
          open={openSections.surfaces}
          onToggle={bindToggle('surfaces')}
        >
          <summary className="accordion-summary">
            <span className="accordion-title">Surfaces</span>
          </summary>

          <div className="accordion-body">
            <div className="swatch-row">
              <span className="swatch-label">Wall Paint</span>
              <div className="swatch-picker-group">
                <input
                  type="color"
                  aria-label="Wall paint color"
                  value={activeWallColor}
                  onChange={(e) => setWallColor(e.target.value)}
                  title="Pick wall paint color"
                  className="color-swatch-input"
                />
                <span className="color-hex-tag">{activeWallColor.toUpperCase()}</span>
              </div>
            </div>

            <div className="swatch-row">
              <span className="swatch-label">Flooring</span>
              <div className="swatch-picker-group">
                <input
                  type="color"
                  aria-label="Flooring color"
                  value={activeFloorColor}
                  onChange={(e) => setFloorColor(e.target.value)}
                  title="Pick flooring color"
                  className="color-swatch-input"
                />
                <span className="color-hex-tag">{activeFloorColor.toUpperCase()}</span>
              </div>
            </div>
          </div>
        </details>

        {/* ── 4. Room Photos (Collapsed by default) ── */}
        <details
          className="accordion-item"
          open={openSections.photos}
          onToggle={bindToggle('photos')}
        >
          <summary className="accordion-summary">
            <span className="accordion-title">Room Photos</span>
            <span className="accordion-meta">
              {photos.length}/{MAX_PHOTOS}
            </span>
          </summary>

          <div className="accordion-body">
            <div className="sidebar-photo-summary">
              <div className="sidebar-photo-status">
                <span>
                  {photos.length > 0
                    ? `${Object.keys(photoSlots).map((a) => a.charAt(0).toUpperCase() + a.slice(1)).join(', ')}`
                    : jobStatus?.stage === 'ready'
                      ? 'Last room built from photos'
                      : 'No room photos staged'}
                </span>
                <span className="sidebar-photo-count">
                  {photos.length}/{MAX_PHOTOS}
                </span>
              </div>

              <button
                type="button"
                id="btn-open-photo-wizard"
                className="sidebar-wizard-btn"
                onClick={() => setPhotoWizardOpen(true)}
              >
                <Camera size={13} aria-hidden="true" />
                <span>Open Photo Wizard</span>
              </button>
            </div>
          </div>
        </details>
      </div>

      {/* 2D Floorplan Drawer Modal */}
      {drawerOpen && <FloorplanDrawerModal onClose={() => setDrawerOpen(false)} />}
    </>
  );
}
