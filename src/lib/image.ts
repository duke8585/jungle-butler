/**
 * Client-side photo resizing before upload: shrinks phone photos (including iOS HEIC) to at most
 * 1600 px on the long side as JPEG so uploads stay a few hundred KB and the Worker needs no image library.
 */

export const MAX_LONG_SIDE = 1600;
const JPEG_QUALITY = 0.84;

export type PreparedPhoto = {
  id: string;
  blob: Blob;
  width: number;
  height: number;
  previewUrl: string;
};

export function scaledSize(width: number, height: number, maxLongSide: number = MAX_LONG_SIDE): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= maxLongSide) return { width, height };
  const scale = maxLongSide / long;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function decodeImage(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Fall back to <img> element decoding below.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read this image."));
      el.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const decoded = await decodeImage(file);
  try {
    const { width, height } = scaledSize(decoded.width, decoded.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available.");
    ctx.drawImage(decoded.source, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not compress image."))), "image/jpeg", JPEG_QUALITY);
    });
    return {
      id: crypto.randomUUID(),
      blob,
      width,
      height,
      previewUrl: URL.createObjectURL(blob),
    };
  } finally {
    decoded.close();
  }
}
