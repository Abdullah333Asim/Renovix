import { useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { useRoomStore } from '../../store/roomStore';
import { Logo } from './Logo';

interface ToolbarProps {
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
}

export function Toolbar({ canvasRef }: ToolbarProps) {
  const {
    manifest,
    jobStatus,
    cameraMode,
    setCameraMode,
    setPhotoWizardOpen,
    clearScene,
    reset,
  } = useRoomStore();
  const [exporting, setExporting] = useState(false);

  const isRunning = jobStatus !== null && !['idle', 'ready', 'error'].includes(jobStatus.stage);

  const handleScreenshot = () => {
    if (!canvasRef?.current) return;
    const link = document.createElement('a');
    link.download = `renovix-render-${Date.now()}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleExportGLTF = async () => {
    const scene = (window as unknown as { __renovix_three_scene?: THREE.Scene }).__renovix_three_scene;
    if (!scene) {
      alert('3D scene is not ready for export yet.');
      return;
    }
    // Export only the room shell and furniture groups (excluding ContactShadows RenderTarget & helper grids)
    const exportTargets: THREE.Object3D[] = [];
    const roomShell = scene.getObjectByName('room-shell');
    if (roomShell) exportTargets.push(roomShell);
    scene.children.forEach((child) => {
      if (child.name.startsWith('furniture-')) {
        exportTargets.push(child);
      }
    });

    setExporting(true);
    try {
      const exporter = new GLTFExporter();
      const gltf = await exporter.parseAsync(
        exportTargets.length > 0 ? exportTargets : scene,
        { binary: false },
      );
      const output = JSON.stringify(gltf, null, 2);
      const blob = new Blob([output], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `renovix-room-${manifest?.jobId || Date.now()}.gltf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('[GLTFExporter] Failed:', error);
      alert('Failed to export 3D scene.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <header className="top-command-bar" id="top-command-bar">
      {/* Left: Brand */}
      <div className="brand-group">
        <Logo size={26} />
      </div>

      {/* Center: Camera Mode Segmented Switch */}
      <div className="viewport-mode-pill" role="group" aria-label="Viewport camera modes">
        <button
          type="button"
          aria-pressed={cameraMode === '3d'}
          className={`mode-btn ${cameraMode === '3d' ? 'active' : ''}`}
          onClick={() => setCameraMode('3d')}
          title="3D Orbit Perspective Camera"
        >
          3D Orbit
        </button>
        <button
          type="button"
          aria-pressed={cameraMode === 'top_down'}
          className={`mode-btn ${cameraMode === 'top_down' ? 'active' : ''}`}
          onClick={() => setCameraMode('top_down')}
          title="2D Top-Down Floorplan Camera"
        >
          2D Top-Down
        </button>
        <button
          type="button"
          aria-pressed={cameraMode === 'walkthrough'}
          className={`mode-btn ${cameraMode === 'walkthrough' ? 'active' : ''}`}
          onClick={() => setCameraMode('walkthrough')}
          title="First-Person Walkthrough Camera"
        >
          Walkthrough
        </button>
      </div>

      {/* Right: Studio Actions */}
      <div className="actions-group" role="toolbar" aria-label="Workspace actions">
        {jobStatus && jobStatus.stage !== 'idle' && (
          <div className={`status-pill status-${jobStatus.stage}`}>
            {isRunning && <Loader2 size={11} className="animate-spin text-amber-400" aria-hidden="true" />}
            <span>
              {isRunning ? `${jobStatus.progress}%` : jobStatus.stage === 'ready' ? 'Ready' : 'Error'}
            </span>
          </div>
        )}

        <button
          type="button"
          className="cmd-btn"
          onClick={clearScene}
          disabled={!manifest || manifest.furniture.length === 0}
          title="Remove all furniture from the room"
        >
          Clear
        </button>

        <button
          type="button"
          className="cmd-btn"
          onClick={handleExportGLTF}
          disabled={exporting}
          title="Export room and furniture as GLTF"
        >
          {exporting && <Loader2 size={12} className="animate-spin" aria-hidden="true" />}
          <span>Export</span>
        </button>

        <button
          type="button"
          className="cmd-btn"
          onClick={handleScreenshot}
          title="Save viewport image snapshot"
        >
          Snapshot
        </button>

        <button
          type="button"
          className="cmd-btn-icon"
          onClick={reset}
          aria-label="Reset project"
          title="Reset project and settings"
        >
          <RotateCcw size={13} aria-hidden="true" />
        </button>

        <span className="cmd-divider" role="separator" aria-orientation="vertical" />

        <button
          type="button"
          id="btn-generate"
          className="cmd-btn-primary"
          disabled={isRunning}
          onClick={() => setPhotoWizardOpen(true)}
          title={
            isRunning
              ? 'Building room layout…'
              : 'Open Generate from Photos wizard'
          }
        >
          {isRunning && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
          <span>{isRunning ? 'Building…' : 'Generate from Photos'}</span>
        </button>
      </div>
    </header>
  );
}
