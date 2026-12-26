import { useEffect, useRef, useState } from "react";
import type { PlantResponse, TaskView } from "../../shared/api";
import type { CareEvent, LocalDate, Photo, Plant as PlantModel } from "../../shared/model";
import { Header } from "../components/Header";
import { Lightbox } from "../components/Lightbox";
import { PhotoPicker } from "../components/PhotoPicker";
import { PlantAvatar } from "../components/PlantAvatar";
import { TaskSheet, type TaskTarget } from "../components/TaskSheet";
import { logEvent } from "../lib/actions";
import { api, errorText } from "../lib/api";
import { type ArmedButtonProps, useArmed } from "../lib/armed";
import { ago, dueLabel, shortDate } from "../lib/format";
import { useHome } from "../lib/home";
import type { PreparedPhoto } from "../lib/image";
import { afterLabel, careKinds, careTone, kindIcon, kindLabel, triggerText } from "../lib/kinds";
import { photoSrc, savePhotoNote } from "../lib/photos";
import { refreshAll, useResource } from "../lib/resource";
import { Link, plantHref } from "../lib/router";
import { TAG_LABEL } from "../lib/tags";
import { showToast } from "../lib/toast";

const kindOf = (tasks: TaskView[], id: string | null): string | null => tasks.find((t) => t.task.id === id)?.task.kind ?? null;

function stateText(view: TaskView, tasks: TaskView[], today: LocalDate): string {
  const { task, due } = view;
  const rule = triggerText(task.trigger, task.trigger.type === "every_nth" ? (kindOf(tasks, task.trigger.ofTaskId) ?? "task") : "");
  if (due.state === "inactive") return `${rule} · ended ${task.activeUntil ?? ""}`;
  if (due.state === "after") return `${rule} · ${afterLabel(kindOf(tasks, due.ofTaskId) ?? "task", due.remaining)}`;
  return `${rule} · ${due.overdueDays > 0 ? dueLabel(due.on, today) : due.on === today ? "due today" : `due ${dueLabel(due.on, today)}`}`;
}

function TaskRow({
  view,
  tasks,
  today,
  plant,
  armed,
  busy,
  armProps,
  onMore,
  onRemoveTap,
}: {
  view: TaskView;
  tasks: TaskView[];
  today: LocalDate;
  plant: PlantModel;
  armed: boolean;
  busy: boolean;
  armProps: ArmedButtonProps;
  onMore: () => void;
  onRemoveTap: () => void;
}) {
  const { task, due } = view;
  return (
    <li className={`task-row ${due.state === "due" && due.overdueDays > 0 ? "late" : ""}`}>
      <span className="kind-icon" aria-hidden="true">
        {kindIcon(task.kind)}
      </span>
      <div className="task-main">
        <strong>{kindLabel(task.kind)}</strong>
        <span className="task-state">{stateText(view, tasks, today)}</span>
      </div>
      <button
        type="button"
        className="tick"
        aria-label={`Mark ${kindLabel(task.kind)} done`}
        onClick={() => void logEvent({ kind: "done", plantId: plant.id, taskId: task.id }, `${plant.name}: ${task.kind} done`)}
      >
        ✓
      </button>
      <button type="button" className="more" aria-label={`More for ${kindLabel(task.kind)}: skip, snooze, note, edit`} onClick={onMore}>
        ⋯
      </button>
      <button
        type="button"
        className={armed ? "remove-x armed" : "remove-x"}
        disabled={busy}
        aria-label={armed ? `Tap again to remove ${kindLabel(task.kind)} task` : `Remove ${kindLabel(task.kind)} task`}
        onClick={onRemoveTap}
        {...armProps}
      >
        {armed ? "Remove?" : "✕"}
      </button>
    </li>
  );
}

function eventTitle(e: CareEvent, tasks: TaskView[], today: LocalDate, hasPhotos: boolean): string {
  const kind = kindOf(tasks, e.taskId);
  const what = kind ? `${kindIcon(kind)} ${kindLabel(kind)}` : e.kind === "note" ? "" : "a removed task";
  switch (e.kind) {
    case "done":
      return `${what} done`;
    case "skip":
      return `${what} skipped`;
    case "snooze":
      return `${what} snoozed until ${shortDate(e.until, today)}`;
    case "note":
      if (hasPhotos && !e.note) return what ? `📷 Photo on ${what}` : "📷 Photo";
      return what ? `📝 Note on ${what}` : "📝 Note";
  }
}

function NoteForm({ plant, onDone, autoFocus = true }: { plant: PlantModel; onDone: () => void; autoFocus?: boolean }) {
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const noteInput = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) noteInput.current?.focus();
  }, [autoFocus]);

  const cleanup = () => {
    for (const p of photos) URL.revokeObjectURL(p.previewUrl);
  };

  const cancel = () => {
    cleanup();
    onDone();
  };

  return (
    <form
      className="stack card"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!note.trim() && photos.length === 0) return;
        setBusy(true);
        const ok =
          photos.length > 0
            ? await savePhotoNote(
                { plantId: plant.id, note, photos },
                `${plant.name}: ${photos.length === 1 ? "photo added" : `${photos.length} photos added`}`,
              )
            : await logEvent({ kind: "note", plantId: plant.id, note }, `${plant.name}: note added`);
        setBusy(false);
        if (ok) {
          cleanup();
          onDone();
        }
      }}
    >
      <label>
        Note about {plant.name}
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder={photos.length > 0 ? "Optional caption" : "New leaf unfurling"}
          ref={noteInput}
        />
      </label>
      <PhotoPicker photos={photos} onChange={setPhotos} disabled={busy} />
      <div className="row-actions">
        <button type="submit" className="primary" disabled={busy || (!note.trim() && photos.length === 0)}>
          {busy ? "Saving…" : photos.length > 0 && !note.trim() ? "Save photo" : "Save note"}
        </button>
        <button type="button" className="ghost" disabled={busy} onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** One chip per kind with a remark; tapping a chip shows that remark. */
function CareChips({ plant, taskKinds }: { plant: PlantModel; taskKinds: string[] }) {
  const entries = careKinds(plant.care, taskKinds).filter(({ kind }) => plant.care[kind]);
  const [open, setOpen] = useState<string | null>(null);
  const shown = entries.find((e) => e.kind === open) ?? entries[0];
  if (!shown) return null;
  return (
    <section className="care-remarks" aria-label="How to care">
      <div className="care-chips">
        {entries.map(({ kind, orphan }) => (
          <button
            key={kind}
            type="button"
            className={`care-chip ${careTone(kind)}${orphan ? " orphan" : ""}`}
            aria-pressed={kind === shown.kind}
            onClick={() => setOpen(kind)}
          >
            {kindIcon(kind)} {kindLabel(kind)}
          </button>
        ))}
      </div>
      <p className="care-panel">
        {plant.care[shown.kind]}
        {shown.orphan && <span className="muted small"> (no task uses this kind)</span>}
      </p>
    </section>
  );
}

function Body({ data, openPhoto }: { data: PlantResponse; openPhoto: boolean }) {
  const { plant, tasks, timeline, photos, today } = data;
  const home = useHome();
  const room = home?.rooms.find((r) => r.room.id === plant.roomId)?.room.name;
  const [target, setTarget] = useState<TaskTarget | null>(null);
  const [noting, setNoting] = useState(openPhoto);
  const [lightbox, setLightbox] = useState<Photo | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const { armed, tap, armedProps } = useArmed<string>();
  const now = new Date();

  useEffect(() => {
    if (openPhoto) setNoting(true);
  }, [openPhoto]);

  const restore = async () => {
    try {
      await api(`/plants/${encodeURIComponent(plant.id)}`, { method: "PATCH", json: { archived: false } });
      await refreshAll();
    } catch (e) {
      showToast(errorText(e), { tone: "error" });
    }
  };
  const [drawing, setDrawing] = useState(false);
  const newIcon = async () => {
    setDrawing(true);
    try {
      await api(`/plants/${encodeURIComponent(plant.id)}/icon`, { method: "POST" });
      await refreshAll();
    } catch (e) {
      showToast(errorText(e), { tone: "error" });
    } finally {
      setDrawing(false);
    }
  };
  const removeEvent = async (id: string) => {
    const key = `event:${id}`;
    setRemoving(key);
    try {
      await api(`/events/${encodeURIComponent(id)}`, { method: "DELETE" });
      await refreshAll();
    } catch (e) {
      showToast(errorText(e), { tone: "error" });
    } finally {
      setRemoving((cur) => (cur === key ? null : cur));
    }
  };
  const removeTask = async (id: string) => {
    const key = `task:${id}`;
    setRemoving(key);
    try {
      await api(`/tasks/${encodeURIComponent(id)}`, { method: "PATCH", json: { archived: true } });
      await refreshAll();
    } catch (e) {
      showToast(errorText(e), { tone: "error" });
    } finally {
      setRemoving((cur) => (cur === key ? null : cur));
    }
  };

  return (
    <>
      <div className="card plant-hero">
        <PlantAvatar plant={plant} kind={tasks[0]?.task.kind ?? null} size="xl" />
        <div className="hero-text">
          <div className="muted">{[room, plant.species].filter(Boolean).join(" · ")}</div>
          {plant.tags.length > 0 && (
            <ul className="tag-list" aria-label="Tags">
              {plant.tags.map((t) => (
                <li key={t}>{TAG_LABEL[t]}</li>
              ))}
            </ul>
          )}
          <button type="button" className="ghost icon-btn" disabled={drawing} aria-label={`New icon: draw another picture of ${plant.name}`} onClick={newIcon}>
            {drawing ? "Drawing…" : "New icon"}
          </button>
          {plant.archivedAt && (
            <div className="row-actions">
              <span className="muted">This plant is archived and hidden from the agenda.</span>
              <button type="button" onClick={restore}>
                Restore plant
              </button>
            </div>
          )}
        </div>
        {plant.notes && <p className="timeline-note hero-notes">{plant.notes}</p>}
      </div>

      <CareChips plant={plant} taskKinds={tasks.map((t) => t.task.kind)} />

      <div className="section-head">
        <h2>Tasks</h2>
        <Link href={`${plantHref(plant.id)}/tasks/new`} className="btn ghost">
          + Add task
        </Link>
      </div>
      {tasks.length === 0 ? (
        <p className="muted">No care tasks yet. Add one to get reminders.</p>
      ) : (
        <ul className="rows">
          {tasks.map((view) => {
            const key = `task:${view.task.id}`;
            return (
              <TaskRow
                key={view.task.id}
                view={view}
                tasks={tasks}
                today={today}
                plant={plant}
                armed={armed === key}
                busy={removing === key}
                armProps={armedProps(key)}
                onMore={() => setTarget({ plantId: plant.id, taskId: view.task.id, plantName: plant.name, kind: view.task.kind })}
                onRemoveTap={() => tap(key) && void removeTask(view.task.id)}
              />
            );
          })}
        </ul>
      )}

      <div className="section-head">
        <h2>Timeline</h2>
        {!noting && (
          <button type="button" className="ghost" onClick={() => setNoting(true)}>
            + Note / photo
          </button>
        )}
      </div>
      {noting && <NoteForm plant={plant} onDone={() => setNoting(false)} autoFocus={!openPhoto} />}
      {timeline.length === 0 ? (
        <p className="muted">Nothing logged yet.</p>
      ) : (
        <ul className="rows">
          {timeline.map((e) => {
            const key = `event:${e.id}`;
            const isArmed = armed === key;
            const entryPhotos = photos.filter((p) => p.eventId === e.id);
            return (
              <li key={e.id} className="timeline-item">
                <div className="timeline-main">
                  <strong>{eventTitle(e, tasks, today, entryPhotos.length > 0)}</strong>
                  {e.note && <span className="timeline-note">{e.note}</span>}
                  {entryPhotos.length > 0 && (
                    <div className="timeline-photos">
                      {entryPhotos.map((p) => (
                        <button key={p.id} type="button" className="photo-thumb-btn" aria-label={`Open photo of ${plant.name}`} onClick={() => setLightbox(p)}>
                          <img src={photoSrc(p.id)} alt={e.note ?? plant.name} loading="lazy" className="photo-thumb" />
                        </button>
                      ))}
                    </div>
                  )}
                  <span className="muted small">
                    {e.by} · {ago(e.at, now)}
                  </span>
                </div>
                <button
                  type="button"
                  className={isArmed ? "remove-x armed" : "remove-x"}
                  disabled={removing === key}
                  aria-label={isArmed ? "Tap again to permanently delete this entry" : "Delete this timeline entry"}
                  onClick={() => tap(key) && void removeEvent(e.id)}
                  {...armedProps(key)}
                >
                  {isArmed ? "Delete?" : "✕"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {target && (
        <TaskSheet
          target={target}
          today={today}
          onClose={() => setTarget(null)}
          editHref={`${plantHref(plant.id)}/tasks/${encodeURIComponent(target.taskId)}`}
        />
      )}
      {lightbox && <Lightbox photo={lightbox} alt={`Photo of ${plant.name}`} onClose={() => setLightbox(null)} />}
    </>
  );
}

export function PlantPage({ id, openPhoto = false }: { id: string; openPhoto?: boolean }) {
  const { data, error } = useResource<PlantResponse>(`/plants/${encodeURIComponent(id)}`);
  return (
    <>
      <Header
        title={data?.plant.name ?? "Plant"}
        back="/"
        backLabel="Back to the agenda"
        action={
          data && (
            <Link href={`${plantHref(id)}/edit`} className="btn ghost">
              Edit plant
            </Link>
          )
        }
      />
      <main className="page">
        {error && <p className="err">{error}</p>}
        {!data && !error && <p className="muted">Loading</p>}
        {data && <Body data={data} openPhoto={openPhoto} />}
      </main>
    </>
  );
}
