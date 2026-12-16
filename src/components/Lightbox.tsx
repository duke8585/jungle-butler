import { useEffect } from "react";
import type { Photo } from "../../shared/model";
import { photoSrc } from "../lib/photos";

/** Full-screen photo preview sized to dvh (never vh) so iOS Safari toolbars do not clip it. */
export function Lightbox({ photo, alt, onClose }: { photo: Photo; alt: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={alt}>
      <button type="button" className="lightbox-scrim" aria-label="Close photo" onClick={onClose} />
      <button type="button" className="lightbox-close" aria-label="Close photo" onClick={onClose}>
        ✕
      </button>
      <img src={photoSrc(photo.id)} alt={alt} width={photo.width} height={photo.height} className="lightbox-img" />
    </div>
  );
}
