import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  useRoomStore,
  type DirectionalPhotoAngle,
} from '../../store/roomStore';
import { generateRoom, type PhotoAngle } from '../../services/api';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB

interface PhotoSlotConfig {
  angle: DirectionalPhotoAngle;
  title: string;
  required: boolean;
  hint: string;
}

const PHOTO_SLOTS: readonly PhotoSlotConfig[] = [
  {
    angle: 'back',
    title: 'Back Wall View',
    required: true,
    hint: 'Standing near the entrance looking into the room',
  },
  {
    angle: 'left',
    title: 'Left Wall View',
    required: false,
    hint: 'Looking directly toward the left wall',
  },
  {
    angle: 'right',
    title: 'Right Wall View',
    required: false,
    hint: 'Looking directly toward the right wall',
  },
  {
    angle: 'front',
    title: 'Entrance / Front Wall View',
    required: false,
    hint: 'Looking back toward the entrance and door',
  },
];

interface BufferedMetricFieldProps {
  id: string;
  label: string;
  axisTag: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChangeValue: (val: number) => void;
}

function BufferedMetricField({
  id,
  label,
  axisTag,
  value,
  min,
  max,
  disabled,
  onChangeValue,
}: BufferedMetricFieldProps) {
  const [text, setText] = useState<string>(value.toFixed(2));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setText(value.toFixed(2));
    }
  }, [value, isFocused]);

  const commit = () => {
    setIsFocused(false);
    const parsed = parseFloat(text);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      const rounded = Number(clamped.toFixed(2));
      onChangeValue(rounded);
      setText(rounded.toFixed(2));
    } else {
      setText(value.toFixed(2));
    }
  };

  return (
    <div className="pw-dim-field">
      <label htmlFor={id} className="pw-field-label">
        <span className="pw-axis-badge" aria-hidden="true">{axisTag}</span>
        <span>{label}</span>
      </label>
      <div className="dim-input-wrap">
        <input
          id={id}
          name={id}
          type="text"
          inputMode="decimal"
          enterKeyHint="next"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          value={text}
          onFocus={() => setIsFocused(true)}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            const parsed = parseFloat(raw);
            if (!Number.isNaN(parsed) && parsed >= min && parsed <= max) {
              onChangeValue(Number(parsed.toFixed(2)));
            }
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              commit();
            }
          }}
          className="dim-input"
        />
        <span className="dim-unit">m</span>
      </div>
    </div>
  );
}

interface PhotoWizardModalProps {
  onClose: () => void;
}

export function PhotoWizardModal({ onClose }: PhotoWizardModalProps) {
  const {
    dimensions,
    photoSlots,
    setPhotoSlot,
    jobStatus,
    setJobStatus,
    setActiveJobOptions,
    activeJobOptions,
  } = useRoomStore();

  const headingId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const step1HeadingRef = useRef<HTMLHeadingElement | null>(null);
  const step2HeadingRef = useRef<HTMLHeadingElement | null>(null);
  const fileInputRefs = useRef<Partial<Record<DirectionalPhotoAngle, HTMLInputElement | null>>>({});

  // Wizard step & form state
  const [step, setStep] = useState<1 | 2>(1);
  const [estimateDimensions, setEstimateDimensions] = useState<boolean>(
    activeJobOptions.estimateDimensions,
  );
  const [detectDoor, setDetectDoor] = useState<boolean>(activeJobOptions.detectDoor);
  const [widthM, setWidthM] = useState<number>(dimensions.widthM);
  const [lengthM, setLengthM] = useState<number>(dimensions.lengthM);
  const [heightM, setHeightM] = useState<number>(dimensions.heightM);

  // Drag-over & validation state
  const [dragOverAngle, setDragOverAngle] = useState<DirectionalPhotoAngle | null>(null);
  const [slotError, setSlotError] = useState<string | null>(null);

  // Submission & SSE tracking for this wizard session
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sessionJobId, setSessionJobId] = useState<string | null>(null);

  const isSessionStreaming = Boolean(
    sessionJobId &&
      jobStatus &&
      jobStatus.jobId === sessionJobId &&
      !['idle', 'ready', 'error'].includes(jobStatus.stage),
  );
  const isBusy = isSubmitting || isSessionStreaming;

  const sessionError =
    submitError ||
    (sessionJobId && jobStatus && jobStatus.jobId === sessionJobId && jobStatus.stage === 'error'
      ? jobStatus.error || jobStatus.message || 'Room analysis failed.'
      : null);

  // Manage object URLs cleanly so every replaced/removed/unmounted preview is revoked
  const previewUrls = useMemo(() => {
    const map: Partial<Record<DirectionalPhotoAngle, string>> = {};
    for (const slot of PHOTO_SLOTS) {
      const file = photoSlots[slot.angle];
      if (file) {
        map[slot.angle] = URL.createObjectURL(file);
      }
    }
    return map;
  }, [photoSlots]);

  useEffect(() => {
    return () => {
      Object.values(previewUrls).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, [previewUrls]);

  // Open native top-layer modal via showModal() + Safari closedby light-dismiss fallback
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open) {
      dialog.showModal();
    }

    const handleClose = () => {
      // Guard against stale async 'close' events if the dialog is currently open
      if (dialog.open) return;
      onCloseRef.current();
    };
    dialog.addEventListener('close', handleClose);

    // Fallback light-dismiss for browsers without HTMLDialogElement.prototype.closedBy
    let cleanupBackdropFallback: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (ev: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          ev.clientX < rect.left ||
          ev.clientX > rect.right ||
          ev.clientY < rect.top ||
          ev.clientY > rect.bottom
        );
      };
      let pressedOutside = false;
      const onPointerDown = (ev: PointerEvent) => {
        pressedOutside = isOutside(ev);
      };
      const onPointerUp = (ev: PointerEvent) => {
        if (pressedOutside && isOutside(ev) && !dialog.dataset.busy) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupBackdropFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupBackdropFallback?.();
    };
  }, []);

  // Keep dataset.busy synchronized for fallback handler
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isBusy) {
      dialog.dataset.busy = 'true';
    } else {
      delete dialog.dataset.busy;
    }
  }, [isBusy]);

  // Automatically close modal and focus 3D viewport when this session's manifest completes
  useEffect(() => {
    if (
      sessionJobId &&
      jobStatus &&
      jobStatus.jobId === sessionJobId &&
      jobStatus.stage === 'ready'
    ) {
      const dialog = dialogRef.current;
      if (dialog && dialog.open) {
        dialog.close('ready');
      } else {
        onClose();
      }
      requestAnimationFrame(() => {
        document.getElementById('viewport')?.focus();
      });
    }
  }, [sessionJobId, jobStatus, onClose]);

  const requestDismiss = useCallback(() => {
    if (isBusy) return;
    const dialog = dialogRef.current;
    if (dialog && dialog.open) {
      dialog.close('cancel');
    } else {
      onClose();
    }
  }, [isBusy, onClose]);

  const handleGoToStep = (nextStep: 1 | 2) => {
    if (isBusy) return;
    setStep(nextStep);
    setSlotError(null);
    requestAnimationFrame(() => {
      if (nextStep === 2) {
        step2HeadingRef.current?.focus();
      } else {
        step1HeadingRef.current?.focus();
      }
    });
  };

  const assignFileToSlot = (angle: DirectionalPhotoAngle, file: File | null) => {
    setSlotError(null);
    setSubmitError(null);
    if (!file) {
      setPhotoSlot(angle, null);
      return;
    }
    const mime = (file.type || '').toLowerCase();
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const extValid = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
    if (!ALLOWED_MIME_TYPES.has(mime) && !(mime === '' && extValid)) {
      setSlotError('Unsupported file format. Please upload JPEG, PNG, or WebP images.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setSlotError(`"${file.name}" exceeds the 20 MB file limit.`);
      return;
    }
    setPhotoSlot(angle, file);
  };

  const stagedCount = PHOTO_SLOTS.reduce(
    (acc, slot) => acc + (photoSlots[slot.angle] ? 1 : 0),
    0,
  );
  const hasRequiredBackPhoto = Boolean(photoSlots.back);

  const handleBuildRoom = async () => {
    if (isBusy) return;
    setSlotError(null);
    setSubmitError(null);

    if (!photoSlots.back) {
      setSlotError('Add a Back Wall View photo to build your 3D room.');
      return;
    }

    const orderedFiles: File[] = [];
    const orderedAngles: PhotoAngle[] = [];
    for (const slot of PHOTO_SLOTS) {
      const f = photoSlots[slot.angle];
      if (f) {
        orderedFiles.push(f);
        orderedAngles.push(slot.angle);
      }
    }

    const safeW = Math.max(1, Math.min(30, Number.isFinite(widthM) ? widthM : dimensions.widthM));
    const safeL = Math.max(1, Math.min(30, Number.isFinite(lengthM) ? lengthM : dimensions.lengthM));
    const safeH = Math.max(1.5, Math.min(10, Number.isFinite(heightM) ? heightM : dimensions.heightM));

    setIsSubmitting(true);
    setSessionJobId(null);
    setActiveJobOptions({ detectDoor, estimateDimensions });

    try {
      const res = await generateRoom({
        dimensions: { widthM: safeW, lengthM: safeL, heightM: safeH },
        images: orderedFiles,
        photoAngles: orderedAngles,
        estimateDimensions,
        detectDoor,
      });
      setSessionJobId(res.jobId);
      setJobStatus({
        jobId: res.jobId,
        stage: 'queued',
        progress: 5,
        message: 'Queued for multi-view room analysis…',
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to submit room photos.';
      setSubmitError(message);
      setJobStatus({
        jobId: '',
        stage: 'error',
        progress: 0,
        message: 'Submission failed',
        error: message,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const progressValue =
    isSubmitting
      ? 4
      : sessionJobId && jobStatus && jobStatus.jobId === sessionJobId
        ? jobStatus.progress
        : 0;

  const progressMessage =
    isSubmitting
      ? 'Uploading room photos…'
      : sessionJobId && jobStatus && jobStatus.jobId === sessionJobId
        ? jobStatus.message || 'Analyzing room layout…'
        : 'Preparing room analysis…';

  const dialogClosedByAttr = {
    closedby: isBusy ? 'none' : 'any',
  } as Record<string, string>;

  const modalContent = (
    <dialog
      ref={dialogRef}
      id="photo-wizard-dialog"
      className="pw-dialog"
      aria-labelledby={headingId}
      onCancel={(e) => {
        if (isBusy) {
          e.preventDefault();
        }
      }}
      {...dialogClosedByAttr}
    >
      {/* Header */}
      <div className="pw-header">
        <div className="pw-header-left">
          <h1 id={headingId} className="pw-title">
            Generate from Photos
          </h1>
          <nav aria-label="Wizard steps" className="pw-step-nav">
            <ol className="pw-steps">
              <li>
                <button
                  type="button"
                  className={`pw-step-pill ${step === 1 ? 'active' : 'done'}`}
                  aria-current={step === 1 ? 'step' : undefined}
                  disabled={isBusy}
                  onClick={() => handleGoToStep(1)}
                >
                  <span className="pw-step-num">1</span>
                  <span>Room Setup</span>
                </button>
              </li>
              <li className="pw-step-sep" aria-hidden="true">/</li>
              <li>
                <button
                  type="button"
                  className={`pw-step-pill ${step === 2 ? 'active' : ''}`}
                  aria-current={step === 2 ? 'step' : undefined}
                  disabled={isBusy}
                  onClick={() => handleGoToStep(2)}
                >
                  <span className="pw-step-num">2</span>
                  <span>Room Photos ({stagedCount}/4)</span>
                </button>
              </li>
            </ol>
          </nav>
        </div>

        <button
          type="button"
          className="fp-close-button"
          onClick={requestDismiss}
          disabled={isBusy}
          aria-label="Close Generate from Photos wizard"
          title={isBusy ? 'Wait for room build to finish' : 'Close (Esc)'}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {/* Body */}
      <div className="pw-body">
        {step === 1 ? (
          <form
            id="pw-step1-form"
            className="pw-step-content"
            onSubmit={(e) => {
              e.preventDefault();
              handleGoToStep(2);
            }}
          >
            <div className="pw-section-intro">
              <h2 ref={step1HeadingRef} tabIndex={-1} className="pw-section-heading">
                Room Dimensions &amp; Door
              </h2>
              <p className="pw-section-sub">
                Provide exact room measurements or let the pipeline calibrate proportions from furniture scale anchors.
              </p>
            </div>

            {/* Dimension Mode Segmented Toggle */}
            <div className="pw-field-group">
              <span className="pw-group-label" id="pw-dim-mode-label">
                Dimension Source
              </span>
              <div
                className="segmented-control pw-mode-control"
                role="group"
                aria-labelledby="pw-dim-mode-label"
              >
                <button
                  type="button"
                  id="pw-mode-manual"
                  className={`segmented-btn ${!estimateDimensions ? 'active' : ''}`}
                  aria-pressed={!estimateDimensions}
                  disabled={isBusy}
                  onClick={() => setEstimateDimensions(false)}
                >
                  My Dimensions
                </button>
                <button
                  type="button"
                  id="pw-mode-estimate"
                  className={`segmented-btn ${estimateDimensions ? 'active' : ''}`}
                  aria-pressed={estimateDimensions}
                  disabled={isBusy}
                  onClick={() => setEstimateDimensions(true)}
                >
                  Estimate from Photos
                </button>
              </div>
            </div>

            {!estimateDimensions ? (
              <div className="pw-dim-grid">
                <BufferedMetricField
                  id="pw-width"
                  label="Width"
                  axisTag="X"
                  value={widthM}
                  min={1}
                  max={30}
                  disabled={isBusy}
                  onChangeValue={setWidthM}
                />
                <BufferedMetricField
                  id="pw-length"
                  label="Length"
                  axisTag="Z"
                  value={lengthM}
                  min={1}
                  max={30}
                  disabled={isBusy}
                  onChangeValue={setLengthM}
                />
                <BufferedMetricField
                  id="pw-height"
                  label="Height"
                  axisTag="Y"
                  value={heightM}
                  min={1.5}
                  max={10}
                  disabled={isBusy}
                  onChangeValue={setHeightM}
                />
              </div>
            ) : (
              <div className="pw-info-note">
                Room width, length, and ceiling height will be estimated from visible anchors such as beds, doorways, and desks.
              </div>
            )}

            {/* Door Detection Checkbox */}
            <div className="pw-checkbox-row">
              <input
                type="checkbox"
                id="pw-detect-door"
                name="detect_door"
                className="pw-checkbox"
                checked={detectDoor}
                disabled={isBusy}
                onChange={(e) => setDetectDoor(e.target.checked)}
              />
              <label htmlFor="pw-detect-door" className="pw-checkbox-label">
                <span className="pw-checkbox-title">Detect door from photos</span>
                <span className="pw-checkbox-sub">
                  Uncheck to preserve your current door wall, offset, and swing settings.
                </span>
              </label>
            </div>
          </form>
        ) : (
          <form
            id="pw-step2-form"
            className="pw-step-content"
            onSubmit={(e) => {
              e.preventDefault();
              void handleBuildRoom();
            }}
          >
            <div className="pw-section-intro">
              <h2 ref={step2HeadingRef} tabIndex={-1} className="pw-section-heading">
                Directional Room Photos
              </h2>
            </div>

            <div className="pw-slot-grid">
              {PHOTO_SLOTS.map((slot) => {
                const file = photoSlots[slot.angle];
                const preview = previewUrls[slot.angle];
                const isDragOver = dragOverAngle === slot.angle;
                const inputId = `pw-file-${slot.angle}`;

                return (
                  <div
                    key={slot.angle}
                    data-angle={slot.angle}
                    className={`pw-slot-card ${file ? 'filled' : ''} ${isDragOver ? 'drag-over' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!isBusy) setDragOverAngle(slot.angle);
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                      setDragOverAngle((prev) => (prev === slot.angle ? null : prev));
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverAngle(null);
                      if (isBusy) return;
                      const dropped = e.dataTransfer.files?.[0] ?? null;
                      if (dropped) assignFileToSlot(slot.angle, dropped);
                    }}
                  >
                    <input
                      ref={(el) => {
                        fileInputRefs.current[slot.angle] = el;
                      }}
                      id={inputId}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="visually-hidden"
                      disabled={isBusy}
                      onChange={(e) => {
                        const selected = e.target.files?.[0] ?? null;
                        if (selected) assignFileToSlot(slot.angle, selected);
                        e.target.value = '';
                      }}
                    />

                    <div className="pw-slot-header">
                      <span className="pw-slot-title">{slot.title}</span>
                      <span className={`pw-slot-badge ${slot.required ? 'required' : ''}`}>
                        {slot.required ? 'Required' : 'Optional'}
                      </span>
                    </div>

                    {file && preview ? (
                      <div className="pw-slot-preview">
                        <img
                          src={preview}
                          alt={`${slot.title} preview`}
                          className="pw-slot-img"
                        />
                        <div className="pw-slot-preview-bar">
                          <span className="pw-slot-filename" title={file.name}>
                            {file.name}
                          </span>
                          <button
                            type="button"
                            className="pw-slot-clear"
                            disabled={isBusy}
                            onClick={() => assignFileToSlot(slot.angle, null)}
                            aria-label={`Remove ${slot.title} photo`}
                            title="Remove photo"
                          >
                            <X size={12} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="pw-slot-drop-trigger"
                        disabled={isBusy}
                        onClick={() => fileInputRefs.current[slot.angle]?.click()}
                      >
                        <ImagePlus size={16} className="pw-slot-icon" aria-hidden="true" />
                        <span className="pw-slot-action">Drop photo or browse</span>
                        <span className="pw-slot-hint">{slot.hint}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <p className="pw-direction-note">
              Matching each photo to its wall direction produces accurate furniture and door placement.
            </p>

            {/* Inline Slot Validation Error */}
            {slotError && (
              <div className="pw-error-banner" role="alert">
                <AlertCircle size={14} className="pw-error-icon" aria-hidden="true" />
                <span>{slotError}</span>
              </div>
            )}

            {/* Live SSE Progress Panel */}
            {isBusy && (
              <div className="pw-progress-panel" aria-live="polite">
                <div className="pw-progress-head">
                  <span className="pw-progress-stage">
                    <Loader2 size={13} className="animate-spin text-amber-400" aria-hidden="true" />
                    <span>{progressMessage}</span>
                  </span>
                  <span className="pw-progress-pct">{progressValue}%</span>
                </div>
                <progress
                  className="pw-progress-bar"
                  value={progressValue}
                  max={100}
                  aria-label="Room generation progress"
                />
              </div>
            )}

            {/* Honest Backend / Vision Error Banner with Retry */}
            {!isBusy && sessionError && (
              <div className="pw-error-banner" role="alert">
                <AlertCircle size={14} className="pw-error-icon" aria-hidden="true" />
                <div className="pw-error-body">
                  <span className="pw-error-title">Room generation failed</span>
                  <span className="pw-error-detail">{sessionError}</span>
                </div>
                <button
                  type="button"
                  id="pw-retry-btn"
                  className="pw-retry-btn"
                  onClick={() => void handleBuildRoom()}
                >
                  <RefreshCw size={12} aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            )}
          </form>
        )}
      </div>

      {/* Footer */}
      <div className="pw-footer">
        {step === 1 ? (
          <>
            <button
              type="button"
              className="pw-btn-secondary"
              onClick={requestDismiss}
              disabled={isBusy}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="pw-step1-form"
              id="pw-next-btn"
              className="pw-btn-primary"
              disabled={isBusy}
            >
              <span>Continue to Photos</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              id="pw-back-btn"
              className="pw-btn-secondary"
              disabled={isBusy}
              onClick={() => handleGoToStep(1)}
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>Back</span>
            </button>
            <div className="pw-footer-right">
              <span className="pw-footer-meta">
                {estimateDimensions
                  ? 'Auto dimensions'
                  : `${widthM.toFixed(1)} × ${lengthM.toFixed(1)} × ${heightM.toFixed(1)} m`}
                {' · '}
                {detectDoor ? 'Detect door' : 'Keep door'}
              </span>
              <button
                type="submit"
                form="pw-step2-form"
                id="pw-build-btn"
                className="pw-btn-primary"
                disabled={!hasRequiredBackPhoto || isBusy}
              >
                {isBusy && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
                <span>{isBusy ? 'Building Room…' : 'Build 3D Room'}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );

  return createPortal(modalContent, document.body);
}
