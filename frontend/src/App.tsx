import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { SceneCanvas } from './components/canvas/SceneCanvas';
import { DimensionPanel } from './components/ui/DimensionPanel';
import { StatusBar } from './components/ui/StatusBar';
import { Toolbar } from './components/ui/Toolbar';
import { FurnitureInspector } from './components/ui/FurnitureInspector';
import { FurnitureCatalogSidebar } from './components/ui/FurnitureCatalogSidebar';
import { PhotoWizardModal } from './components/ui/PhotoWizardModal';
import { Logo } from './components/ui/Logo';
import { useRoomStore } from './store/roomStore';
import { useSSE } from './hooks/useSSE';
import { resolveItemPlacementMeta } from './catalog/furnitureCatalog';

const DESKTOP_MIN_WIDTH = 1024;

function checkIsDesktopViewport(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.innerWidth < DESKTOP_MIN_WIDTH) return false;

  // Block touch-only mobile/tablet screens lacking a fine pointer
  const isTouchOnlyNarrow =
    window.matchMedia('(pointer: coarse)').matches &&
    window.matchMedia('(hover: none)').matches &&
    !window.matchMedia('(any-pointer: fine)').matches;

  return !isTouchOnlyNarrow;
}

function useIsDesktopViewport(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(checkIsDesktopViewport);

  useEffect(() => {
    const update = () => setIsDesktop(checkIsDesktopViewport());

    const widthMq = window.matchMedia(`(min-width: ${DESKTOP_MIN_WIDTH}px)`);
    const pointerMq = window.matchMedia('(pointer: coarse)');

    window.addEventListener('resize', update);
    widthMq.addEventListener('change', update);
    pointerMq.addEventListener('change', update);

    return () => {
      window.removeEventListener('resize', update);
      widthMq.removeEventListener('change', update);
      pointerMq.removeEventListener('change', update);
    };
  }, []);

  return isDesktop;
}

function DesktopRequiredNotice() {
  return (
    <main className="desktop-gate" id="desktop-only-gate">
      <div className="desktop-gate-inner">
        <Logo size={38} />
        <h1 className="desktop-gate-heading">Desktop Required</h1>
        <p className="desktop-gate-copy">
          Renovix requires a desktop or laptop browser with a pointer device.
        </p>
      </div>
    </main>
  );
}

function StudioWorkspace() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const jobStatus = useRoomStore((s) => s.jobStatus);
  const selectedId = useRoomStore((s) => s.selectedId);
  const manifest = useRoomStore((s) => s.manifest);
  const photoWizardOpen = useRoomStore((s) => s.photoWizardOpen);
  const setPhotoWizardOpen = useRoomStore((s) => s.setPhotoWizardOpen);
  const studioNotice = useRoomStore((s) => s.studioNotice);
  const dismissNotice = useRoomStore((s) => s.dismissNotice);
  const handleClosePhotoWizard = useCallback(() => {
    setPhotoWizardOpen(false);
  }, [setPhotoWizardOpen]);

  // Auto-dismiss informational notices after 5s; keep warnings/errors persistent until dismissed
  useEffect(() => {
    if (!studioNotice || studioNotice.tone !== 'info') return;
    const timer = window.setTimeout(() => {
      dismissNotice();
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [studioNotice, dismissNotice]);

  const [leftDockOpen, setLeftDockOpen] = useState(true);
  const [rightDockOpen, setRightDockOpen] = useState(true);

  // Activate SSE stream when a job is queued
  useSSE(jobStatus?.jobId ?? null);

  const selectedItem = useMemo(() => {
    if (!selectedId || !manifest) return null;
    return manifest.furniture.find((f) => f.id === selectedId) ?? null;
  }, [selectedId, manifest]);

  // Automatically reveal the right dock whenever an object is selected
  useEffect(() => {
    if (selectedItem) {
      setRightDockOpen(true);
    }
  }, [selectedItem?.id]);

  const selectedPlacementType = selectedItem
    ? resolveItemPlacementMeta(selectedItem).placementType
    : null;

  return (
    <div className="app-root">
      <Toolbar canvasRef={canvasRef} />

      <main className="app-main">
        {/* Left Control Dock */}
        <div className="dock-shell">
          <aside
            className={`left-dock ${leftDockOpen ? '' : 'collapsed'}`}
            id="left-studio-dock"
            aria-label="Room Controls"
            aria-hidden={!leftDockOpen}
          >
            <DimensionPanel />
            <StatusBar />
          </aside>

          <button
            type="button"
            className="dock-toggle-btn left"
            onClick={() => setLeftDockOpen((prev) => !prev)}
            aria-label={leftDockOpen ? 'Collapse room controls' : 'Expand room controls'}
            aria-expanded={leftDockOpen}
            title={leftDockOpen ? 'Collapse panel' : 'Expand panel'}
          >
            {leftDockOpen ? <ChevronLeft size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          </button>
        </div>

        {/* 3D Viewport Canvas */}
        <section
          className="viewport-wrap"
          id="viewport"
          tabIndex={-1}
          aria-label="3D Room Viewport"
        >
          <div className="canvas-container">
            <SceneCanvas canvasRef={canvasRef} />
          </div>

          {studioNotice && !photoWizardOpen && (
            <div
              className="studio-notice-region"
              role="region"
              aria-label="Notifications"
            >
              <div
                id="studio-notice"
                className={`studio-notice studio-notice-${studioNotice.tone}`}
                role={studioNotice.tone === 'error' ? 'alert' : 'status'}
              >
                {studioNotice.tone === 'error' && (
                  <AlertCircle size={13} className="studio-notice-icon" aria-hidden="true" />
                )}
                <span className="studio-notice-text">{studioNotice.message}</span>
                <button
                  type="button"
                  className="studio-notice-close"
                  onClick={dismissNotice}
                  aria-label="Dismiss notification"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <div className="viewport-hints" aria-hidden="true">
            {selectedItem ? (
              selectedPlacementType === 'wall' ? (
                <>
                  <span>Drag: Slide Along Walls &amp; Height</span>
                  <span>·</span>
                  <span>Shift: Free</span>
                  <span>·</span>
                  <span>Del: Remove</span>
                  <span>·</span>
                  <span>Ctrl+Z: Undo</span>
                </>
              ) : selectedPlacementType === 'surface' ? (
                <>
                  <span>Drag: Move or Stack on Surfaces</span>
                  <span>·</span>
                  <span>R / Q / E: Rotate</span>
                  <span>·</span>
                  <span>Del: Remove</span>
                  <span>·</span>
                  <span>Ctrl+Z: Undo</span>
                </>
              ) : (
                <>
                  <span>Drag: Move</span>
                  <span>·</span>
                  <span>Shift: Free</span>
                  <span>·</span>
                  <span>R / Q / E: Rotate</span>
                  <span>·</span>
                  <span>Del: Remove</span>
                  <span>·</span>
                  <span>Ctrl+Z: Undo</span>
                </>
              )
            ) : (
              <>
                <span>Orbit: Drag</span>
                <span>·</span>
                <span>Zoom: Scroll</span>
                <span>·</span>
                <span>Pan: Shift + Drag</span>
              </>
            )}
          </div>
        </section>

        {/* Unified Right Dock: Catalog or Object Inspector (zero overlap) */}
        <div className="dock-shell">
          <button
            type="button"
            className="dock-toggle-btn right"
            onClick={() => setRightDockOpen((prev) => !prev)}
            aria-label={
              rightDockOpen
                ? selectedItem
                  ? 'Collapse object inspector'
                  : 'Collapse furniture catalog'
                : selectedItem
                  ? 'Expand object inspector'
                  : 'Expand furniture catalog'
            }
            aria-expanded={rightDockOpen}
            title={rightDockOpen ? 'Collapse panel' : 'Expand panel'}
          >
            {rightDockOpen ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronLeft size={14} aria-hidden="true" />}
          </button>

          <aside
            className={`right-dock ${rightDockOpen ? '' : 'collapsed'}`}
            id="right-studio-dock"
            aria-label={selectedItem ? 'Object Inspector' : 'Furniture Catalog'}
            aria-hidden={!rightDockOpen}
          >
            {selectedItem ? <FurnitureInspector /> : <FurnitureCatalogSidebar />}
          </aside>
        </div>
      </main>

      {photoWizardOpen && (
        <PhotoWizardModal onClose={handleClosePhotoWizard} />
      )}
    </div>
  );
}

function App() {
  const isDesktop = useIsDesktopViewport();

  if (!isDesktop) {
    return <DesktopRequiredNotice />;
  }

  return <StudioWorkspace />;
}

export default App;
