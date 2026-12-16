import { useState } from "react";
import type { PlantResponse, TaskView } from "../../shared/api";
import type { CareEvent, LocalDate, Plant as PlantModel } from "../../shared/model";
import { Header } from "../components/Header";
import { PlantAvatar } from "../components/PlantAvatar";
import { TaskSheet, type TaskTarget } from "../components/TaskSheet";
import { logEvent } from "../lib/actions";
import { api, errorText } from "../lib/api";
import { useArmed } from "../lib/armed";
import { ago, dueLabel, shortDate } from "../lib/format";
import { useHome } from "../lib/home";
import { afterLabel, kindIcon, kindLabel, triggerText } from "../lib/kinds";
import { refreshAll, useResource } from "../lib/resource";
import { Link, plantHref } from "../lib/router";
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
  onMore,
  onRemoveTap,
}: {
  view: TaskView;
  tasks: TaskView[];
  today: LocalDate;
  plant: PlantModel;
  armed: boolean;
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
        aria-label={armed ? `Tap again to remove ${kindLabel(task.kind)} task` : `Remove ${kindLabel(task.kind)} task`}
        onClick={onRemoveTap}
      >
        {armed ? "Remove?" : "✕"}
      </button>
    </li>
  );
}

function eventTitle(e: CareEvent, tasks: TaskView[], today: LocalDate): string {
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
      return what ? `📝 Note on ${what}` : "📝 Note";
  }
}

function NoteForm({ plant, onDone }: { plant: PlantModel; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="stack card"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        if (await logEvent({ kind: "note", plantId: plant.id, note }, `${plant.name}: note added`)) onDone();
        setBusy(false);
      }}
    >
      <label>
        Note about {plant.name}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="New leaf unfurling" ref={(el) => el?.focus()} />
      </label>
      <div className="row-actions">
        <button type="submit" className="primary" disabled={busy || !note.trim()}>
          Save note
        </button>
        <button type="button" className="ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Body({ data }: { data: PlantResponse }) {
  const { plant, tasks, timeline, today } = data;
  const home = useHome();
  const room = home?.rooms.find((r) => r.room.id === plant.roomId)?.room.name;
  const [target, setTarget] = useState<TaskTarget | null>(null);
  const [noting, setNoting] = useState(false);
  const { armed, tap } = useArmed<string>();
  const now = new Date();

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
    try {
      await api(`/events/${encodeURIComponent(id)}`, { method: "DELETE" });
      await refreshAll();
    } catch (e) {
      showToast(errorText(e), { tone: "error" });
    }
  };
  const removeTask = async (id: string) => {
    try {
      await api(`/tasks/${encodeURIComponent(id)}`, { method: "PATCH", json: { archived: true } });
      await refreshAll();
    } catch (e) {
      showToast(errorText(e), { tone: "error" });
    }
  };

  return (
    <>
      <div className="card plant-hero">
        <PlantAvatar plant={plant} kind={tasks[0]?.task.kind ?? null} size="xl" />
        <div className="hero-text">
          <div className="muted">{[room, plant.species].filter(Boolean).join(" · ")}</div>
          {plant.notes && <p className="timeline-note">{plant.notes}</p>}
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
      </div>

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
            + Add note
          </button>
        )}
      </div>
      {noting && <NoteForm plant={plant} onDone={() => setNoting(false)} />}
      {timeline.length === 0 ? (
        <p className="muted">Nothing logged yet.</p>
      ) : (
        <ul className="rows">
          {timeline.map((e) => {
            const key = `event:${e.id}`;
            const isArmed = armed === key;
            return (
              <li key={e.id} className="timeline-item">
                <div className="timeline-main">
                  <strong>{eventTitle(e, tasks, today)}</strong>
                  {e.note && <span className="timeline-note">{e.note}</span>}
                  <span className="muted small">
                    {e.by} · {ago(e.at, now)}
                  </span>
                </div>
                <button
                  type="button"
                  className={isArmed ? "remove-x armed" : "remove-x"}
                  aria-label={isArmed ? "Tap again to permanently delete this entry" : "Delete this timeline entry"}
                  onClick={() => tap(key) && void removeEvent(e.id)}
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
    </>
  );
}

export function PlantPage({ id }: { id: string }) {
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
        {data && <Body data={data} />}
      </main>
    </>
  );
}
