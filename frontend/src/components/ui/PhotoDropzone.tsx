import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { X } from 'lucide-react';
import { useRoomStore } from '../../store/roomStore';

const MAX_FILES = 4;
const ACCEPTED = { 'image/*': ['.jpg', '.jpeg', '.png', '.webp'] };

export function PhotoDropzone() {
  const { photos, setPhotos } = useRoomStore();
  const [error, setError] = useState<string | null>(null);

  const previews = useMemo(
    () => photos.map((file) => URL.createObjectURL(file)),
    [photos]
  );

  useEffect(() => {
    return () => {
      previews.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [previews]);

  const onDrop = useCallback(
    (accepted: File[]) => {
      setError(null);
      setPhotos([...photos, ...accepted].slice(0, MAX_FILES));
    },
    [photos, setPhotos]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: ACCEPTED,
    maxFiles: MAX_FILES - photos.length,
    maxSize: 20 * 1024 * 1024,
    disabled: photos.length >= MAX_FILES,
    onDropRejected: (r) => setError(r[0]?.errors[0]?.message ?? 'Invalid file'),
  });

  return (
    <div className="flex flex-col gap-2.5">
      {photos.length < MAX_FILES && (
        <div
          {...getRootProps()}
          id="photo-dropzone"
          className={`dropzone ${isDragActive ? 'dropzone-active' : ''}`}
        >
          <input {...getInputProps()} id="photo-input" />
          {isDragActive ? (
            <p className="text-xs text-amber-400 font-medium">Drop photos here</p>
          ) : (
            <>
              <p className="text-xs text-stone-300">
                Drop photos or <span className="text-amber-400">browse</span>
              </p>
              <p className="text-[11px] text-stone-500 mt-1">
                JPG, PNG, WebP · up to {MAX_FILES} files
              </p>
            </>
          )}
        </div>
      )}

      {error && (
        <p className="text-[11px] text-red-400">{error}</p>
      )}

      {photos.length > 0 && (
        <div className="photo-grid">
          {previews.map((url, idx) => (
            <div key={`${photos[idx].name}-${idx}`} className="photo-thumb-wrap">
              <img
                src={url}
                alt={`Room photo ${idx + 1}`}
                className="photo-thumb"
              />
              <button
                type="button"
                id={`remove-photo-${idx}`}
                className="photo-remove"
                onClick={() => setPhotos(photos.filter((_, i) => i !== idx))}
                aria-label={`Remove room photo ${idx + 1}`}
                title="Remove"
              >
                <X size={10} aria-hidden="true" />
              </button>
              <span className="photo-badge">{idx + 1}</span>
            </div>
          ))}
        </div>
      )}

      {photos.length === MAX_FILES && (
        <p className="text-[11px] text-stone-500 text-center">
          Maximum {MAX_FILES} photos uploaded.
        </p>
      )}
    </div>
  );
}
