import type { CareEvent, Photo, PlantId, TaskId } from "../../shared/model";
import { ApiError, api, errorText } from "./api";
import type { PreparedPhoto } from "./image";
import { refreshAll } from "./resource";
import { showToast } from "./toast";

export const photoSrc = (id: string): string => `/api/photos/${encodeURIComponent(id)}`;

async function uploadForm<T>(path: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }
  if (res.status === 401) {
    location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    throw new ApiError(401, "Please log in again");
  }
  const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
  if (!res.ok) throw new ApiError(res.status, data?.message ?? data?.error ?? `HTTP ${res.status}`);
  return data as T;
}

function appendPhoto(form: FormData, photo: PreparedPhoto): void {
  form.append("file", photo.blob, "photo.jpg");
  form.append("width", String(photo.width));
  form.append("height", String(photo.height));
}

/** Saves a note with one or more photos (the first photo creates the note event atomically; extra photos attach to it). */
export async function savePhotoNote(
  input: { plantId: PlantId; taskId?: TaskId; note: string; photos: readonly PreparedPhoto[] },
  toastText: string,
): Promise<boolean> {
  const [first, ...rest] = input.photos;
  if (!first) return false;
  try {
    const firstForm = new FormData();
    appendPhoto(firstForm, first);
    if (input.note.trim()) firstForm.append("note", input.note.trim());
    if (input.taskId) firstForm.append("taskId", input.taskId);
    const { event } = await uploadForm<{ event: CareEvent; photo: Photo }>(`/plants/${encodeURIComponent(input.plantId)}/photos`, firstForm);

    for (const extra of rest) {
      const form = new FormData();
      appendPhoto(form, extra);
      await uploadForm<{ photo: Photo }>(`/events/${encodeURIComponent(event.id)}/photos`, form);
    }

    await refreshAll();
    showToast(toastText, {
      undo: async () => {
        try {
          await api(`/events/${encodeURIComponent(event.id)}`, { method: "DELETE" });
          await refreshAll();
        } catch (e) {
          showToast(errorText(e), { tone: "error" });
        }
      },
    });
    return true;
  } catch (e) {
    showToast(errorText(e), { tone: "error" });
    return false;
  }
}
