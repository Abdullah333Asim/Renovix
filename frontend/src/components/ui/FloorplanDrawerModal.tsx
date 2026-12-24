import { useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Undo2, Trash2, Check } from 'lucide-react';
import { useRoomStore } from '../../store/roomStore';
import { polygonArea } from '../../utils/geometry';

// ─── Constants ───────────────────────────────────────────────────────────────
const PX_PER_M = 80;
const GRID_M = 0.25;
const CLOSE_THRESHOLD_M = 0.45;

// ─── Math helpers ────────────────────────────────────────────────────────────

function snapToGrid(val: number, grid: number): number {
  return Math.round(val / grid) * grid;
}

function dist2(a: [number, number], b: [number, number]): number {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2);
}

function angleTo(from: [number, number], to: [number, number]): number {
  return Math.atan2(to[1] - from[1], to[0] - from[0]);
}

function snapAngle(from: [number, number], rawTo: [number, number]): [number, number] {
  const angle = angleTo(from, rawTo);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  const d = dist2(from, rawTo);
  return [from[0] + Math.cos(snapped) * d, from[1] + Math.sin(snapped) * d];
}

interface FloorplanDrawerModalProps {
  onClose: () => void;
}

export function FloorplanDrawerModal({ onClose }: FloorplanDrawerModalProps) {
  const { dimensions, setCustomPolygon, setDoor } = useRoomStore();

  // Drawing state (metres, pre-normalisation)
  const [vertices, setVertices] = useState<[number, number][]>([]);
  const [isClosed, setIsClosed] = useState(false);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const [isHoveringCanvas, setIsHoveringCanvas] = useState(false);
  const [shiftHeld, setShiftHeld] = useState(false);
  const [wallHeight, setWallHeight] = useState(dimensions.heightM || 2.7);

  // Door configuration state
  const [doorSegment, setDoorSegment] = useState<number>(dimensions.door?.segmentIndex ?? 0);
  const [doorPosition, setDoorPosition] = useState<number>(dimensions.door?.position ?? 0);
  const [doorSwing, setDoorSwing] = useState<'inward' | 'outward'>(dimensions.door?.swing ?? 'inward');
  const doorWidth = dimensions.door?.widthM ?? 0.9;

  // Pan state
  const [pan, setPan] = useState<[number, number]>([380, 290]);
  const panRef = useRef<[number, number]>(pan);
  const draggingPan = useRef(false);
  const lastMouse = useRef<[number, number]>([0, 0]);
  const isHoveringRef = useRef(false);

  // RAF references for 60fps decoupled mouse movement
  const cursorRaf = useRef<number | null>(null);
  const panRaf = useRef<number | null>(null);
  const pendingCursor = useRef<[number, number] | null>(null);
  const pendingPan = useRef<[number, number] | null>(null);

  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  useEffect(() => {
    return () => {
      if (cursorRaf.current) cancelAnimationFrame(cursorRaf.current);
      if (panRaf.current) cancelAnimationFrame(panRaf.current);
    };
  }, []);

  // Load existing polygon vertices if available on mount
  useEffect(() => {
    if (
      dimensions.shapeType === 'custom_polygon' &&
      dimensions.polygonVertices &&
      dimensions.polygonVertices.length >= 3
    ) {
      const minX = Math.min(...dimensions.polygonVertices.map((v) => v[0]));
      const minZ = Math.min(...dimensions.polygonVertices.map((v) => v[1]));
      const shifted = dimensions.polygonVertices.map(
        ([x, z]) => [x - minX + 1, z - minZ + 1] as [number, number]
      );
      setVertices(shifted);
      setIsClosed(true);
      if (dimensions.door?.segmentIndex !== undefined) {
        setDoorSegment(dimensions.door.segmentIndex);
      }
      if (dimensions.door?.position !== undefined) {
        setDoorPosition(dimensions.door.position);
      }
      if (dimensions.door?.swing) {
        setDoorSwing(dimensions.door.swing);
      }
    }
  }, []);

  const undoPoint = useCallback(() => {
    setIsClosed((closed) => {
      if (closed) return false;
      setVertices((prev) => prev.slice(0, -1));
      return false;
    });
  }, []);

  // Keyboard listeners
  useEffect(() => {
    const dn = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(true);
      if (e.key === 'Escape') onClose();
      if ((e.key === 'z' || e.key === 'Z') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        undoPoint();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(false);
    };
    window.addEventListener('keydown', dn);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', dn);
      window.removeEventListener('keyup', up);
    };
  }, [onClose, undoPoint]);

  // Convert SVG pixel coords -> metre coords
  const pxToM = useCallback((px: number, py: number): [number, number] => {
    const [panX, panY] = panRef.current;
    return [(px - panX) / PX_PER_M, (py - panY) / PX_PER_M];
  }, []);

  // Convert metre coords -> SVG pixel coords
  const mToPx = (mx: number, my: number): [number, number] => {
    return [mx * PX_PER_M + pan[0], my * PX_PER_M + pan[1]];
  };

  const getSVGCoords = (e: React.MouseEvent<SVGElement>): [number, number] => {
    const rect = svgRef.current!.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  const getSnappedCursor = (rawM: [number, number]): [number, number] => {
    let [mx, my] = rawM;
    mx = snapToGrid(mx, GRID_M);
    my = snapToGrid(my, GRID_M);
    if (shiftHeld && vertices.length > 0 && !isClosed) {
      return snapAngle(vertices[vertices.length - 1], [mx, my]);
    }
    return [mx, my];
  };

  const handleMouseEnter = (e: React.MouseEvent<SVGSVGElement>) => {
    isHoveringRef.current = true;
    setIsHoveringCanvas(true);
    if (!isClosed && !draggingPan.current) {
      const [px, py] = getSVGCoords(e);
      setCursor(getSnappedCursor(pxToM(px, py)));
    }
  };

  const handleMouseLeave = () => {
    isHoveringRef.current = false;
    draggingPan.current = false;
    pendingCursor.current = null;
    if (cursorRaf.current) {
      cancelAnimationFrame(cursorRaf.current);
      cursorRaf.current = null;
    }
    setIsHoveringCanvas(false);
    setCursor(null);
  };

  // 60FPS RAF-throttled mouse movement
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (draggingPan.current) {
      const dx = e.clientX - lastMouse.current[0];
      const dy = e.clientY - lastMouse.current[1];
      lastMouse.current = [e.clientX, e.clientY];
      pendingPan.current = [panRef.current[0] + dx, panRef.current[1] + dy];
      panRef.current = pendingPan.current;

      if (!panRaf.current) {
        panRaf.current = requestAnimationFrame(() => {
          if (pendingPan.current) {
            setPan(pendingPan.current);
          }
          panRaf.current = null;
        });
      }
      return;
    }

    if (!isHoveringRef.current) {
      isHoveringRef.current = true;
      setIsHoveringCanvas(true);
    }

    if (!isClosed) {
      const [px, py] = getSVGCoords(e);
      const rawM = pxToM(px, py);
      pendingCursor.current = getSnappedCursor(rawM);

      if (!cursorRaf.current) {
        cursorRaf.current = requestAnimationFrame(() => {
          if (isHoveringRef.current && pendingCursor.current) {
            setCursor(pendingCursor.current);
          }
          cursorRaf.current = null;
        });
      }
    }
  };

  // Pan controls
  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button === 1 || e.button === 2 || e.altKey) {
      draggingPan.current = true;
      lastMouse.current = [e.clientX, e.clientY];
      e.preventDefault();
    }
  };

  const handleMouseUp = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button === 1 || e.button === 2 || e.altKey) {
      draggingPan.current = false;
    }
  };

  // Click to place vertex
  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (isClosed || e.altKey || e.button !== 0) return;
    const [px, py] = getSVGCoords(e);
    const pt = getSnappedCursor(pxToM(px, py));
    setCursor(pt);

    if (vertices.length >= 3 && dist2(pt, vertices[0]) < CLOSE_THRESHOLD_M) {
      setIsClosed(true);
      return;
    }
    setVertices((prev) => [...prev, pt]);
  };

  // Clear canvas
  const clearCanvas = () => {
    setVertices([]);
    setIsClosed(false);
  };

  // Wall segment click to place Door
  const handleSegmentClick = (e: React.MouseEvent<SVGLineElement>, segIdx: number) => {
    e.stopPropagation();
    setDoorSegment(segIdx);
    const [px, py] = getSVGCoords(e);
    const clickM = pxToM(px, py);
    const p1 = vertices[segIdx];
    const p2 = vertices[(segIdx + 1) % vertices.length];
    const dx = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    const segLen = Math.hypot(dx, dy);

    if (segLen > 0.2) {
      const t = ((clickM[0] - p1[0]) * dx + (clickM[1] - p1[1]) * dy) / (segLen * segLen);
      const clampedT = Math.max(0.15, Math.min(0.85, t));
      const offset = (clampedT - 0.5) * segLen;
      setDoorPosition(Number(offset.toFixed(2)));
    }
  };

  // Apply / Generate Room
  const handleGenerateRoom = () => {
    if (vertices.length < 3) return;

    const pts = vertices;
    const cx = pts.reduce((sum, v) => sum + v[0], 0) / pts.length;
    const cz = pts.reduce((sum, v) => sum + v[1], 0) / pts.length;
    const normalised: [number, number][] = pts.map(([x, z]) => [
      Number((x - cx).toFixed(3)),
      Number((z - cz).toFixed(3)),
    ]);

    setCustomPolygon(normalised);
    useRoomStore.getState().setDimensions({
      heightM: Math.max(1.5, Math.min(10, wallHeight)),
    });

    setDoor({
      wall: 'front',
      segmentIndex: doorSegment % vertices.length,
      position: doorPosition,
      swing: doorSwing,
      widthM: doorWidth,
      heightM: Math.min(2.1, wallHeight * 0.9),
    });

    onClose();
  };

  const area = isClosed && vertices.length >= 3 ? polygonArea(vertices) : 0;
  const pxVerts = vertices.map(([mx, my]) => mToPx(mx, my));
  const cursorPx = cursor ? mToPx(cursor[0], cursor[1]) : null;
  const showReticle = !isClosed && isHoveringCanvas && cursorPx !== null;

  const polyPoints = pxVerts.map(([x, y]) => `${x},${y}`).join(' ');
  const previewLine =
    vertices.length > 0 && showReticle && cursorPx
      ? `M${pxVerts[pxVerts.length - 1][0]},${pxVerts[pxVerts.length - 1][1]} L${cursorPx[0]},${cursorPx[1]}`
      : '';

  const closingHint =
    isClosed && vertices.length > 0
      ? `M${pxVerts[pxVerts.length - 1][0]},${pxVerts[pxVerts.length - 1][1]} L${pxVerts[0][0]},${pxVerts[0][1]}`
      : '';

  const gridPx = GRID_M * PX_PER_M;
  const majorGridPx = 1.0 * PX_PER_M;

  const activeSegLen =
    isClosed && vertices.length >= 3
      ? (() => {
          const p1 = vertices[doorSegment % vertices.length];
          const p2 = vertices[(doorSegment + 1) % vertices.length];
          return Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        })()
      : 3;
  const maxSegOffset = Math.max(0, Number(((activeSegLen / 2) - (doorWidth / 2) - 0.08).toFixed(2)));

  // Render Architectural CAD Door Symbol along the selected segment
  const renderCADDoorSymbol = () => {
    if (!isClosed || vertices.length < 3) return null;
    const n = vertices.length;
    const sIdx = doorSegment % n;
    const p1 = vertices[sIdx];
    const p2 = vertices[(sIdx + 1) % n];
    const dx = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    const segLen = Math.hypot(dx, dy);
    if (segLen < 0.2) return null;

    const ux = dx / segLen;
    const uy = dy / segLen;
    const nx = -uy;
    const ny = ux;

    const clampedOffset = Math.max(-maxSegOffset, Math.min(maxSegOffset, doorPosition));
    const midM: [number, number] = [
      (p1[0] + p2[0]) / 2 + ux * clampedOffset,
      (p1[1] + p2[1]) / 2 + uy * clampedOffset,
    ];

    const safeW = Math.min(doorWidth, segLen * 0.85);
    const hxM = midM[0] - ux * (safeW / 2);
    const hyM = midM[1] - uy * (safeW / 2);
    const sxM = midM[0] + ux * (safeW / 2);
    const syM = midM[1] + uy * (safeW / 2);

    const swingSign = doorSwing === 'outward' ? -1 : 1;
    const tipM: [number, number] = [hxM + nx * safeW * swingSign, hyM + ny * safeW * swingSign];

    const hxPx = mToPx(hxM, hyM);
    const sxPx = mToPx(sxM, syM);
    const tipPx = mToPx(tipM[0], tipM[1]);
    const radiusPx = safeW * PX_PER_M;
    const sweep = doorSwing === 'outward' ? 0 : 1;

    return (
      <g className="cad-door-group" pointerEvents="none">
        <line
          x1={hxPx[0]}
          y1={hxPx[1]}
          x2={sxPx[0]}
          y2={sxPx[1]}
          stroke="#e5a13d"
          strokeWidth="4"
          strokeLinecap="round"
        />

        <line
          x1={hxPx[0]}
          y1={hxPx[1]}
          x2={tipPx[0]}
          y2={tipPx[1]}
          stroke="#e5a13d"
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        <path
          d={`M ${sxPx[0]} ${sxPx[1]} A ${radiusPx} ${radiusPx} 0 0 ${sweep} ${tipPx[0]} ${tipPx[1]}`}
          fill="rgba(229, 161, 61, 0.08)"
          stroke="#e5a13d"
          strokeWidth="1.2"
          strokeDasharray="3 3"
        />

        <circle cx={hxPx[0]} cy={hxPx[1]} r={3.5} fill="#e5a13d" />

        <g transform={`translate(${mToPx(midM[0], midM[1])[0]}, ${mToPx(midM[0], midM[1])[1] - 12})`}>
          <rect
            x="-18"
            y="-7"
            width="36"
            height="14"
            rx="2"
            fill="rgba(20, 18, 16, 0.92)"
            stroke="#e5a13d"
            strokeWidth="0.8"
          />
          <text
            x="0"
            y="3.5"
            textAnchor="middle"
            fontSize="8"
            fontWeight="600"
            fill="#e5a13d"
            fontFamily="JetBrains Mono, monospace"
          >
            DOOR
          </text>
        </g>
      </g>
    );
  };

  const modalContent = (
    <div
      className="fp-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fp-modal-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fp-modal-container">
        {/* Header */}
        <div className="fp-modal-header-bar">
          <h2 id="fp-modal-heading" className="fp-modal-heading">
            2D Floorplan Editor
          </h2>

          <div className="flex items-center gap-3">
            <div className="fp-height-input-container">
              <span className="fp-height-title">Wall Height</span>
              <div className="fp-height-field-wrap">
                <input
                  type="number"
                  aria-label="Wall height in meters"
                  min={1.5}
                  max={10}
                  step={0.1}
                  value={wallHeight}
                  onChange={(e) => setWallHeight(parseFloat(e.target.value) || 2.7)}
                  className="fp-height-field"
                />
                <span className="fp-height-unit-tag">m</span>
              </div>
            </div>
            <button
              type="button"
              className="fp-close-button"
              onClick={onClose}
              aria-label="Close floorplan editor"
              title="Close (Esc)"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Action Bar */}
        <div className="fp-top-toolbar">
          <button
            type="button"
            className="fp-action-btn"
            onClick={undoPoint}
            title="Undo last point (Ctrl+Z)"
            disabled={vertices.length === 0}
          >
            <Undo2 size={13} aria-hidden="true" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            className="fp-action-btn"
            onClick={clearCanvas}
            title="Clear all points"
            disabled={vertices.length === 0}
          >
            <Trash2 size={13} aria-hidden="true" />
            <span>Clear</span>
          </button>

          {isClosed && vertices.length >= 3 && (
            <div className="flex items-center gap-3 px-3 py-1 bg-[#191715] rounded border border-[#2c2824] ml-2">
              <span className="text-[11px] uppercase tracking-wider text-amber-400 font-medium">
                Door · Wall {doorSegment + 1}
              </span>

              <div className="flex items-center gap-2">
                <span className="text-[10.5px] text-stone-400">Offset</span>
                <input
                  type="range"
                  aria-label="Door offset along wall"
                  min={-maxSegOffset}
                  max={maxSegOffset}
                  step={0.05}
                  value={doorPosition}
                  onChange={(e) => setDoorPosition(parseFloat(e.target.value))}
                  className="w-24 accent-amber-500 h-1 cursor-pointer"
                />
                <span className="text-[10.5px] font-mono text-stone-300 w-12 text-right">
                  {doorPosition > 0 ? `+${doorPosition.toFixed(2)}m` : `${doorPosition.toFixed(2)}m`}
                </span>
              </div>

              <div className="flex items-center bg-[#24211e] rounded p-0.5 text-[10.5px]">
                <button
                  type="button"
                  className={`px-2 py-0.5 rounded transition ${doorSwing === 'inward' ? 'bg-amber-500 text-stone-950 font-semibold' : 'text-stone-400'}`}
                  onClick={() => setDoorSwing('inward')}
                >
                  Inward
                </button>
                <button
                  type="button"
                  className={`px-2 py-0.5 rounded transition ${doorSwing === 'outward' ? 'bg-amber-500 text-stone-950 font-semibold' : 'text-stone-400'}`}
                  onClick={() => setDoorSwing('outward')}
                >
                  Outward
                </button>
              </div>
            </div>
          )}

          <div className="flex-1" />

          <button
            type="button"
            className={`fp-generate-btn ${isClosed || vertices.length >= 3 ? 'active' : ''}`}
            onClick={handleGenerateRoom}
            disabled={vertices.length < 3}
          >
            <Check size={14} aria-hidden="true" />
            <span>Apply Layout</span>
          </button>
        </div>

        {/* CAD Drawing Canvas */}
        <div className="fp-canvas-viewport">
          <svg
            ref={svgRef}
            className="fp-blueprint-svg"
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            onMouseMove={handleMouseMove}
            onMouseDown={handleMouseDown}
            onMouseUp={handleMouseUp}
            onClick={handleCanvasClick}
            onContextMenu={(e) => e.preventDefault()}
            style={{ cursor: isClosed ? 'default' : 'crosshair' }}
          >
            <defs>
              <pattern
                id="cad-minor-grid"
                width={gridPx}
                height={gridPx}
                patternUnits="userSpaceOnUse"
                patternTransform={`translate(${pan[0] % gridPx},${pan[1] % gridPx})`}
              >
                <path
                  d={`M ${gridPx} 0 L 0 0 0 ${gridPx}`}
                  fill="none"
                  stroke="rgba(255, 250, 244, 0.04)"
                  strokeWidth="0.5"
                />
              </pattern>

              <pattern
                id="cad-major-grid"
                width={majorGridPx}
                height={majorGridPx}
                patternUnits="userSpaceOnUse"
                patternTransform={`translate(${pan[0] % majorGridPx},${pan[1] % majorGridPx})`}
              >
                <path
                  d={`M ${majorGridPx} 0 L 0 0 0 ${majorGridPx}`}
                  fill="none"
                  stroke="rgba(255, 250, 244, 0.1)"
                  strokeWidth="0.8"
                />
              </pattern>
            </defs>

            <rect width="100%" height="100%" fill="url(#cad-minor-grid)" />
            <rect width="100%" height="100%" fill="url(#cad-major-grid)" />

            {isClosed && pxVerts.length >= 3 && (
              <polygon
                points={polyPoints}
                fill="rgba(255, 250, 244, 0.05)"
                stroke="#e7e5e4"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            )}

            {isClosed &&
              pxVerts.map((v, i) => {
                const next = pxVerts[(i + 1) % pxVerts.length];
                const isSelectedDoorWall = doorSegment % pxVerts.length === i;
                return (
                  <g key={`wall-click-${i}`}>
                    <line
                      x1={v[0]}
                      y1={v[1]}
                      x2={next[0]}
                      y2={next[1]}
                      stroke={isSelectedDoorWall ? 'rgba(229, 161, 61, 0.35)' : 'transparent'}
                      strokeWidth="16"
                      strokeLinecap="round"
                      cursor="pointer"
                      onClick={(e) => handleSegmentClick(e, i)}
                    />
                    <line
                      x1={v[0]}
                      y1={v[1]}
                      x2={next[0]}
                      y2={next[1]}
                      stroke={isSelectedDoorWall ? '#e5a13d' : '#e7e5e4'}
                      strokeWidth={isSelectedDoorWall ? '3' : '2'}
                      strokeLinecap="round"
                      cursor="pointer"
                      onClick={(e) => handleSegmentClick(e, i)}
                    />
                  </g>
                );
              })}

            {!isClosed && pxVerts.length > 1 && (
              <polyline
                points={polyPoints}
                fill="none"
                stroke="#e7e5e4"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {closingHint && !isClosed && (
              <path d={closingHint} fill="none" stroke="#e7e5e4" strokeWidth="2" />
            )}

            {previewLine && (
              <path
                d={previewLine}
                fill="none"
                stroke="#a8a29e"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
            )}

            {renderCADDoorSymbol()}

            {pxVerts.map((v, i) => {
              const next = pxVerts[i + 1] ?? (isClosed ? pxVerts[0] : null);
              if (!next) return null;
              const mx = (v[0] + next[0]) / 2;
              const my = (v[1] + next[1]) / 2;
              const vm = vertices[i];
              const nextM = vertices[i + 1] ?? (isClosed ? vertices[0] : null);
              if (!nextM) return null;
              const lenM = dist2(vm, nextM);

              return (
                <g key={`dim-${i}`} className="pointer-events-none select-none">
                  <rect
                    x={mx - 22}
                    y={my - 9}
                    width={44}
                    height={18}
                    rx={3}
                    fill="rgba(20, 18, 16, 0.9)"
                    stroke="rgba(255, 250, 244, 0.14)"
                    strokeWidth="0.8"
                  />
                  <text
                    x={mx}
                    y={my + 3.5}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="500"
                    fill="#e7e5e4"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {lenM.toFixed(2)}m
                  </text>
                </g>
              );
            })}

            {pxVerts.map(([vx, vy], i) => (
              <g key={`vert-${i}`}>
                <circle
                  cx={vx}
                  cy={vy}
                  r={i === 0 ? 5.5 : 4}
                  fill={i === 0 ? '#ffffff' : '#a8a29e'}
                  stroke="#141210"
                  strokeWidth="1.5"
                />
                {i === 0 && !isClosed && (
                  <circle
                    cx={vx}
                    cy={vy}
                    r={CLOSE_THRESHOLD_M * PX_PER_M}
                    fill="rgba(255, 250, 244, 0.04)"
                    stroke="rgba(255, 250, 244, 0.2)"
                    strokeDasharray="3 3"
                  />
                )}
              </g>
            ))}

            {/* Cursor snap reticle — rendered ONLY while actively hovering inside the drawing canvas */}
            {showReticle && cursorPx && (
              <circle
                cx={cursorPx[0]}
                cy={cursorPx[1]}
                r={3.5}
                fill="none"
                stroke="#e7e5e4"
                strokeWidth="1.5"
                pointerEvents="none"
              />
            )}
          </svg>

          <div className="fp-hud-hint">
            {isClosed ? (
              <span>Click any wall segment to place door · Drag offset slider to position</span>
            ) : (
              <>
                <span>Click to add corner</span>
                <span>·</span>
                <span>Shift to snap angle</span>
                <span>·</span>
                <span>Alt/Middle-drag to pan</span>
              </>
            )}
          </div>
        </div>

        {/* Status Bar */}
        <div className="fp-bottom-status-bar">
          <div className="flex items-center gap-4">
            <div className="fp-status-metric">
              <span className="fp-metric-lbl">Vertices</span>
              <span className="fp-metric-val">{vertices.length}</span>
            </div>
            {isClosed && (
              <div className="fp-status-metric">
                <span className="fp-metric-lbl">Floor Area</span>
                <span className="fp-metric-val">{area.toFixed(2)} m²</span>
              </div>
            )}
          </div>

          <div className="fp-status-message">
            {isClosed ? (
              <span className="text-stone-300 font-medium">
                Outline closed · Door on Wall {doorSegment + 1} ({doorSwing} swing)
              </span>
            ) : vertices.length === 0 ? (
              <span className="text-stone-500">Click inside the grid to start drawing room outline</span>
            ) : (
              <span className="text-stone-400">
                Click to place point {vertices.length + 1} · Click first point to close
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
