import { useRef, useState } from "react";
import { type PreparedPhoto, preparePhoto } from "../lib/image";
import { showToast } from "../lib/toast";

const MAX_PHOTOS = 4;

/**
 * Mobile-friendly photo picker: standard `<input type="file" accept="image/*">` without `capture`,
 * so iOS Safari/PWA offers Photo Library, Take Photo, and Choose File in one native sheet.
 */
export function PhotoPicker({ photos, onChange, disabled }: { photos: PreparedPhoto[]; onChange: (next: PreparedPhoto[]) => void; disabled?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);

  const pick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const slots = MAX_PHOTOS - photos.length;
    if (slots <= 0) {
      showToast(`Up to ${MAX_PHOTOS} photos per note.`, { tone: "error" });
      return;
    }
    setPreparing(true);
    try {
      const next: PreparedPhoto[] = [];
      for (const file of [...files].slice(0, slots)) {
        next.push(await preparePhoto(file));
      }
      onChange([...photos, ...next]);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Could not process that image.", { tone: "error" });
    } finally {
      setPreparing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = (id: string) => {
    const target = photos.find((p) => p.id === id);
    if (target) URL.revokeObjectURL(target.previewUrl);
    onChange(photos.filter((p) => p.id !== id));
  };

  return (
    <div className="photo-picker">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        aria-label="Choose or take photo"
        onChange={(e) => void pick(e.target.files)}
      />
      {photos.length > 0 && (
        <ul className="photo-drafts">
          {photos.map((p) => (
            <li key={p.id} className="photo-draft">
              <img src={p.previewUrl} alt="Selected preview" />
              <button type="button" className="photo-draft-remove" aria-label="Remove selected photo" onClick={() => remove(p.id)}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {photos.length < MAX_PHOTOS && (
        <button type="button" className="photo-add-btn" disabled={disabled || preparing} onClick={() => inputRef.current?.click()}>
          {preparing ? "Preparing photo…" : photos.length === 0 ? "📷 Add photo" : "📷 Add another photo"}
        </button>
      )}
    </div>
  );
}
