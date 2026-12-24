import { Loader2 } from 'lucide-react';
import { useRoomStore } from '../../store/roomStore';
import type { JobStage } from '../../types/room';

const STAGE_LABELS: Record<JobStage, string> = {
  idle:          'Idle',
  queued:        'Queued',
  segmenting:    'Measuring geometry…',
  inpainting:    'Sampling surfaces…',
  generating_3d: 'Building 3D geometry…',
  optimizing:    'Placing layout…',
  ready:         'Ready',
  error:         'Error',
};

const STAGE_ORDER: JobStage[] = [
  'queued',
  'segmenting',
  'inpainting',
  'generating_3d',
  'optimizing',
  'ready',
];

export function StatusBar() {
  const jobStatus = useRoomStore((s) => s.jobStatus);
  const detections = useRoomStore((s) => s.detections);

  if (!jobStatus || jobStatus.stage === 'idle') return null;

  const isLoading = !['ready', 'error', 'idle'].includes(jobStatus.stage);
  const isError = jobStatus.stage === 'error';
  const currentIdx = STAGE_ORDER.indexOf(jobStatus.stage);

  return (
    <div className="status-bar" id="status-bar">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span
          className={`flex items-center gap-1.5 text-xs font-medium ${
            isError
              ? 'text-red-400'
              : jobStatus.stage === 'ready'
                ? 'text-emerald-400'
                : 'text-stone-200'
          }`}
        >
          {isLoading && <Loader2 size={12} className="animate-spin text-amber-400" aria-hidden="true" />}
          <span>{STAGE_LABELS[jobStatus.stage]}</span>
        </span>
        <span className="text-[11px] font-mono text-stone-500">
          {jobStatus.progress}%
        </span>
      </div>

      <div className="progress-track">
        <div
          className="progress-fill"
          style={{
            width: `${jobStatus.progress}%`,
            background: isError ? '#ef4444' : 'var(--accent)',
          }}
        />
      </div>

      {!isError && (
        <div className="stage-crumbs" aria-hidden="true">
          {STAGE_ORDER.map((stage, i) => {
            const done = i < currentIdx;
            const active = i === currentIdx;
            return (
              <div key={stage} className="crumb-item">
                <div
                  className="crumb-dot"
                  style={{
                    background: done || active ? 'var(--accent)' : 'var(--bg-hover)',
                    opacity: active ? 1 : done ? 0.7 : 0.4,
                  }}
                />
                {i < STAGE_ORDER.length - 1 && (
                  <div
                    className="crumb-line"
                    style={{ background: done ? 'var(--accent)' : 'var(--border)' }}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {isError && jobStatus.error && (
        <p className="text-[11px] text-red-400 mt-1.5">{jobStatus.error}</p>
      )}
      {jobStatus.message && !isError && (
        <p className="text-[11px] text-stone-500 mt-1.5">{jobStatus.message}</p>
      )}

      {detections && detections.length > 0 && (
        <div className="mt-3 pt-2.5 border-t border-[#2c2824]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] uppercase tracking-wider text-stone-400 font-medium">
              Detected ({detections.length})
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-[88px] overflow-y-auto">
            {detections.map((item) => (
              <div
                key={item.itemId}
                className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#24211e] border border-[#2c2824] text-[11px] text-stone-300"
              >
                <img
                  src={item.previewUrl}
                  alt={item.label}
                  className="w-3.5 h-3.5 object-contain rounded-sm bg-black/40"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
                <span className="capitalize font-medium">{item.label}</span>
                <span className="text-[10px] font-mono text-stone-500">
                  {Math.round(item.confidence * 100)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
