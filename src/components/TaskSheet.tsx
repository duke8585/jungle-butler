import { useState } from "react";
import { addDays } from "../../shared/date";
import type { LocalDate, PlantId, TaskId } from "../../shared/model";
import { logEvent } from "../lib/actions";
import type { PreparedPhoto } from "../lib/image";
import { kindIcon } from "../lib/kinds";
import { savePhotoNote } from "../lib/photos";
import { Link } from "../lib/router";
import { PhotoPicker } from "./PhotoPicker";
import { Sheet } from "./Sheet";

export type TaskTarget = { plantId: PlantId; taskId: TaskId; plantName: string; kind: string };

const SNOOZES = [1, 2, 7];

/** What can happen to one task besides "done": skip it, push it back, or leave a note/photo about it. */
export function TaskSheet({ target, today, onClose, editHref }: { target: TaskTarget; today: LocalDate; onClose: () => void; editHref?: string }) {
  const { plantId, taskId, plantName, kind } = target;
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const label = `${plantName}: ${kind}`;
  const act = (input: Parameters<typeof logEvent>[0], text: string) => {
    onClose();
    void logEvent(input, text);
  };
  const clearPhotos = () => {
    for (const p of photos) URL.revokeObjectURL(p.previewUrl);
    setPhotos([]);
  };

  return (
    <Sheet title={`${kindIcon(kind)} ${plantName}`} onClose={onClose}>
      {writing ? (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!note.trim() && photos.length === 0) return;
            if (photos.length > 0) {
              setBusy(true);
              const ok = await savePhotoNote(
                { plantId, taskId, note, photos },
                `${label}: ${photos.length === 1 ? "photo added" : `${photos.length} photos added`}`,
              );
              setBusy(false);
              if (ok) {
                clearPhotos();
                onClose();
              }
            } else {
              act({ kind: "note", plantId, taskId, note }, `${label}: note added`);
            }
          }}
        >
          <label>
            Note about this {kind} task
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="Sprayed both sides of the leaves" />
          </label>
          <PhotoPicker photos={photos} onChange={setPhotos} disabled={busy} />
          <div className="row-actions">
            <button type="submit" className="primary" disabled={busy || (!note.trim() && photos.length === 0)}>
              {busy ? "Saving…" : photos.length > 0 && !note.trim() ? "Save photo" : "Save note"}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={busy}
              onClick={() => {
                clearPhotos();
                setWriting(false);
              }}
            >
              Back
            </button>
          </div>
        </form>
      ) : (
        <div className="menu">
          <button type="button" onClick={() => act({ kind: "skip", plantId, taskId }, `${label} skipped`)}>
            Skip this time
            <small>Not needed now. The schedule restarts from today.</small>
          </button>
          {SNOOZES.map((days) => (
            <button
              type="button"
              key={days}
              onClick={() =>
                act({ kind: "snooze", plantId, taskId, snoozeUntil: addDays(today, days) }, `${label} snoozed ${days === 1 ? "1 day" : `${days} days`}`)
              }
            >
              Snooze {days} {days === 1 ? "day" : "days"}
            </button>
          ))}
          <button type="button" onClick={() => setWriting(true)}>
            Add note / photo
          </button>
          {editHref && (
            <Link href={editHref} onClick={onClose}>
              Edit task
            </Link>
          )}
        </div>
      )}
    </Sheet>
  );
}
