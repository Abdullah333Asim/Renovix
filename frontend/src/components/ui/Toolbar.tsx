import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  Box,
  Camera,
  ChevronDown,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Save,
} from 'lucide-react';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { useRoomStore } from '../../store/roomStore';
import { importCustomModelFile } from '../../utils/customModelLoader';
import {
  downloadProjectJson,
  hydrateProjectFile,
  parseProjectJson,
  serializeProject,
} from '../../utils/projectSerializer';
import { ConfirmDialog } from './ConfirmDialog';
import { Logo } from './Logo';

interface ToolbarProps {
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
}

export function Toolbar({ canvasRef }: ToolbarProps) {
  const {
    dimensions,
    wallColor,
    floorColor,
    manifest,
    jobStatus,
    cameraMode,
    setCameraMode,
    setPhotoWizardOpen,
    clearScene,
    loadProjectFile,
    addCustomModelItem,
    showNotice,
  } = useRoomStore();

  const [menuOpen, setMenuOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const menuListRef = useRef<HTMLDivElement | null>(null);
  const projectInputRef = useRef<HTMLInputElement | null>(null);
  const glbInputRef = useRef<HTMLInputElement | null>(null);
  const keyboardOpenRef = useRef(false);

  const furnitureCount = manifest?.furniture.length ?? 0;
  const isRunning =
    jobStatus !== null && !['idle', 'ready', 'error'].includes(jobStatus.stage);

  const closeFileMenu = () => {
    const el = popoverRef.current;
    if (el && el.matches(':popover-open')) {
      el.hidePopover();
    }
  };

  // Sync popover toggle state, anchor fallback positioning, and focusgroup fallback roles
  useEffect(() => {
    const popover = popoverRef.current;
    const menuList = menuListRef.current;
    if (!popover || !menuList) return;

    const nativeFocusGroup = 'focusGroup' in HTMLElement.prototype;
    if (!nativeFocusGroup) {
      menuList.setAttribute('role', 'menu');
      menuList.querySelectorAll('button').forEach((btn) => {
        btn.setAttribute('role', 'menuitem');
      });
    }

    const onToggle = (ev: Event) => {
      const toggleEv = ev as ToggleEvent;
      const opening = toggleEv.newState === 'open';
      setMenuOpen(opening);

      if (opening) {
        // Fallback viewport positioning for browsers without CSS position-area
        if (!CSS.supports('position-area', 'block-end') && triggerRef.current) {
          const t = triggerRef.current.getBoundingClientRect();
          const m = popover.getBoundingClientRect();
          const below = t.bottom + m.height + 6 <= window.innerHeight;
          popover.style.top = `${below ? t.bottom + 4 : Math.max(8, t.top - m.height - 4)}px`;
          popover.style.left = `${Math.max(8, Math.min(t.left, window.innerWidth - m.width - 8))}px`;
        }

        if (keyboardOpenRef.current) {
          keyboardOpenRef.current = false;
          const firstItem = menuList.querySelector<HTMLButtonElement>('button:not(:disabled)');
          firstItem?.focus({ preventScroll: true });
        }
      }
    };

    popover.addEventListener('toggle', onToggle);
    return () => {
      popover.removeEventListener('toggle', onToggle);
    };
  }, []);

  const handleTriggerKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      keyboardOpenRef.current = true;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const popover = popoverRef.current;
        if (popover && !popover.matches(':popover-open')) {
          popover.showPopover();
        } else {
          const first = menuListRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
          first?.focus({ preventScroll: true });
        }
      }
    }
  };

  const handleMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      closeFileMenu();
      return;
    }
    if ('focusGroup' in HTMLElement.prototype) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;

    const menuList = menuListRef.current;
    if (!menuList) return;
    const items = Array.from(menuList.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    if (items.length === 0) return;

    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    const nextIdx =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : idx < 0
            ? 0
            : (idx + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;

    e.preventDefault();
    items[nextIdx].focus({ preventScroll: true });
  };

  // ── File Menu Actions ─────────────────────────────────────────────────────

  const handleSaveProject = () => {
    closeFileMenu();
    try {
      const { project, omittedOversizedModels } = serializeProject(
        dimensions,
        wallColor,
        floorColor,
        manifest?.furniture ?? [],
      );
      const fileName = downloadProjectJson(project);
      if (omittedOversizedModels.length > 0) {
        showNotice(
          'warning',
          `Saved ${fileName}. External models over 5 MB (${omittedOversizedModels.join(', ')}) were omitted and must be re-imported when reopening.`,
        );
      } else {
        showNotice('info', `Saved project to ${fileName}.`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save project file.';
      showNotice('error', msg);
    }
  };

  const handleOpenProjectChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyAction('Opening project…');
    try {
      const text = await file.text();
      const parsed = parseProjectJson(text);
      const hydrated = await hydrateProjectFile(parsed);
      loadProjectFile(hydrated);

      if (hydrated.missingExternalModels.length > 0) {
        showNotice(
          'warning',
          `Opened "${file.name}". Re-import oversized external models: ${hydrated.missingExternalModels.join(', ')}.`,
        );
      } else {
        showNotice(
          'info',
          `Opened "${file.name}" (${hydrated.furniture.length} ${hydrated.furniture.length === 1 ? 'item' : 'items'}).`,
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not open project file.';
      showNotice('error', msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportGlbChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyAction('Importing model…');
    try {
      const imported = await importCustomModelFile(file);
      addCustomModelItem(imported);
      const [w, h, d] = imported.dimensions;
      const scaleNote = imported.wasRescaled ? ' (normalized scale)' : '';
      showNotice(
        'info',
        `Imported "${imported.fileName}" at ${w.toFixed(2)} × ${h.toFixed(2)} × ${d.toFixed(2)} m${scaleNote}.`,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to import 3D model.';
      showNotice('error', msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportGLB = async () => {
    closeFileMenu();
    const scene = (window as unknown as { __renovix_three_scene?: THREE.Scene })
      .__renovix_three_scene;
    if (!scene) {
      showNotice('error', '3D scene is not ready for export.');
      return;
    }

    const exportTargets: THREE.Object3D[] = [];
    const roomShell = scene.getObjectByName('room-shell');
    if (roomShell) exportTargets.push(roomShell);
    scene.children.forEach((child) => {
      if (child.name.startsWith('furniture-')) {
        exportTargets.push(child);
      }
    });

    setBusyAction('Exporting GLB…');
    try {
      const exporter = new GLTFExporter();
      const glbResult = await exporter.parseAsync(
        exportTargets.length > 0 ? exportTargets : scene,
        { binary: true },
      );
      if (!(glbResult instanceof ArrayBuffer)) {
        throw new Error('Unexpected export output format.');
      }
      const blob = new Blob([glbResult], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const fileName = `renovix-room-${Date.now()}.glb`;
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
      showNotice('info', `Exported 3D room to ${fileName}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to export 3D room.';
      showNotice('error', msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleScreenshot = () => {
    closeFileMenu();
    if (!canvasRef?.current) {
      showNotice('error', 'Viewport canvas is not available.');
      return;
    }
    const fileName = `renovix-snapshot-${Date.now()}.png`;
    const link = document.createElement('a');
    link.download = fileName;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
    showNotice('info', `Saved snapshot to ${fileName}.`);
  };

  const focusgroupAttr = { focusgroup: 'menu nomemory' } as Record<string, string>;

  return (
    <header className="top-command-bar" id="top-command-bar">
      {/* Hidden native file pickers for Open Project (.json) and Import 3D Model (.glb/.gltf) */}
      <input
        ref={projectInputRef}
        id="file-input-project"
        type="file"
        accept=".json,application/json"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void handleOpenProjectChange(e)}
      />
      <input
        ref={glbInputRef}
        id="file-input-glb"
        type="file"
        accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void handleImportGlbChange(e)}
      />

      {/* Left: Compact Brand + Desktop File Menu */}
      <div className="brand-group">
        <Logo size={24} compact />

        <span className="cmd-divider" role="separator" aria-orientation="vertical" />

        <div className="file-menu-wrap">
          <button
            ref={triggerRef}
            id="btn-file-menu"
            type="button"
            className="file-menu-trigger"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            popoverTarget="file-menu-popover"
            onKeyDown={handleTriggerKeyDown}
          >
            <span>File</span>
            <ChevronDown size={13} className="file-menu-chevron" aria-hidden="true" />
          </button>

          <div
            ref={popoverRef}
            id="file-menu-popover"
            popover="auto"
            className="file-menu-popover"
          >
            <div
              ref={menuListRef}
              className="file-menu-list"
              aria-labelledby="btn-file-menu"
              onKeyDown={handleMenuKeyDown}
              {...focusgroupAttr}
            >
              <button
                type="button"
                id="file-open-project"
                className="file-menu-item"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  closeFileMenu();
                  projectInputRef.current?.click();
                }}
              >
                <FolderOpen size={13} className="file-menu-icon" aria-hidden="true" />
                <span>Open Project (.json)</span>
              </button>

              <button
                type="button"
                id="file-save-project"
                className="file-menu-item"
                disabled={Boolean(busyAction)}
                onClick={handleSaveProject}
              >
                <Save size={13} className="file-menu-icon" aria-hidden="true" />
                <span>Save Project (.json)</span>
              </button>

              <hr className="file-menu-sep" aria-hidden="true" />

              <button
                type="button"
                id="file-import-glb"
                className="file-menu-item"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  closeFileMenu();
                  glbInputRef.current?.click();
                }}
              >
                <Box size={13} className="file-menu-icon" aria-hidden="true" />
                <span>Import 3D Model (.glb)</span>
              </button>

              <button
                type="button"
                id="file-export-glb"
                className="file-menu-item"
                disabled={Boolean(busyAction)}
                onClick={() => void handleExportGLB()}
              >
                <Download size={13} className="file-menu-icon" aria-hidden="true" />
                <span>Export Room (.glb)</span>
              </button>

              <button
                type="button"
                id="file-save-snapshot"
                className="file-menu-item"
                disabled={Boolean(busyAction)}
                onClick={handleScreenshot}
              >
                <ImageIcon size={13} className="file-menu-icon" aria-hidden="true" />
                <span>Save Snapshot (.png)</span>
              </button>
            </div>
          </div>
        </div>

        {busyAction && (
          <span className="toolbar-busy-label" role="status">
            <Loader2 size={12} className="animate-spin" aria-hidden="true" />
            <span>{busyAction}</span>
          </span>
        )}
      </div>

      {/* Center: Camera Mode Segmented Switch */}
      <div className="viewport-mode-pill" role="group" aria-label="Viewport camera modes">
        <button
          type="button"
          aria-pressed={cameraMode === '3d'}
          className={`mode-btn ${cameraMode === '3d' ? 'active' : ''}`}
          onClick={() => setCameraMode('3d')}
          title="3D Orbit Camera"
        >
          3D Orbit
        </button>
        <button
          type="button"
          aria-pressed={cameraMode === 'top_down'}
          className={`mode-btn ${cameraMode === 'top_down' ? 'active' : ''}`}
          onClick={() => setCameraMode('top_down')}
          title="2D Top-Down Camera"
        >
          2D Top-Down
        </button>
        <button
          type="button"
          aria-pressed={cameraMode === 'walkthrough'}
          className={`mode-btn ${cameraMode === 'walkthrough' ? 'active' : ''}`}
          onClick={() => setCameraMode('walkthrough')}
          title="Walkthrough Camera"
        >
          Walkthrough
        </button>
      </div>

      {/* Right: Minimal Clear + Primary Photo Import CTA */}
      <div className="actions-group" role="toolbar" aria-label="Room actions">
        <button
          type="button"
          id="btn-clear-room"
          className="cmd-btn"
          disabled={furnitureCount === 0}
          onClick={() => setClearConfirmOpen(true)}
          title={
            furnitureCount === 0
              ? 'Room is already empty'
              : `Remove all ${furnitureCount} placed items`
          }
        >
          Clear
        </button>

        <button
          type="button"
          id="btn-generate"
          className="cmd-btn-primary"
          disabled={isRunning}
          onClick={() => setPhotoWizardOpen(true)}
          title={isRunning ? 'Building room…' : 'Build room from photos'}
        >
          {isRunning ? (
            <Loader2 size={13} className="animate-spin" aria-hidden="true" />
          ) : (
            <Camera size={13} aria-hidden="true" />
          )}
          <span>{isRunning ? 'Building…' : 'From Photos'}</span>
        </button>
      </div>

      {clearConfirmOpen && (
        <ConfirmDialog
          id="clear-room-dialog"
          title="Clear Room"
          description={`Remove all ${furnitureCount} placed ${furnitureCount === 1 ? 'item' : 'items'} from the current room? You can restore them with Ctrl+Z.`}
          confirmLabel="Clear Room"
          cancelLabel="Cancel"
          destructive
          onConfirm={() => {
            clearScene();
            setClearConfirmOpen(false);
          }}
          onCancel={() => setClearConfirmOpen(false)}
        />
      )}
    </header>
  );
}
