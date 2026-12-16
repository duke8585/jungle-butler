import { type FormEvent, useState } from "react";
import { type PlantResponse, TaskCreateSchema, TaskPatchSchema } from "../../shared/api";
import type { Task, TaskId } from "../../shared/model";
import { Confirm } from "../components/Confirm";
import { Header } from "../components/Header";
import { api, errorText } from "../lib/api";
import { KIND_SUGGESTIONS, kindLabel } from "../lib/kinds";
import { refreshAll, useResource } from "../lib/resource";
import { navigate, plantHref } from "../lib/router";
import { parseForm } from "../lib/validate";

type Mode = "every_days" | "every_nth";

function Form({ data, task }: { data: PlantResponse; task?: Task }) {
  const others = data.tasks.map((v) => v.task).filter((t) => t.id !== task?.id);
  const t = task?.trigger;
  const [kind, setKind] = useState(task?.kind ?? (data.tasks.length === 0 ? "water" : ""));
  const [mode, setMode] = useState<Mode>(t?.type ?? "every_days");
  const [days, setDays] = useState(t?.type === "every_days" ? String(t.days) : "7");
  const [n, setN] = useState(t?.type === "every_nth" ? String(t.n) : "3");
  const [ofTaskId, setOfTaskId] = useState<string>(t?.type === "every_nth" ? t.ofTaskId : (others[0]?.id ?? ""));
  const [activeUntil, setActiveUntil] = useState(task?.activeUntil ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const plantId = data.plant.id;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const trigger = mode === "every_days" ? { type: mode, days: Number(days) } : { type: mode, n: Number(n), ofTaskId };
    const fields = { kind, trigger, activeUntil: activeUntil || null };
    const parsed = task ? parseForm(TaskPatchSchema, fields) : parseForm(TaskCreateSchema, { plantId, ...fields });
    if (!parsed.ok) return setError(parsed.error);
    setBusy(true);
    try {
      await (task ? api(`/tasks/${encodeURIComponent(task.id)}`, { method: "PATCH", json: parsed.data }) : api("/tasks", { json: parsed.data }));
      await refreshAll();
      navigate(plantHref(plantId), { replace: true });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!task) return;
    try {
      await api(`/tasks/${encodeURIComponent(task.id)}`, { method: "PATCH", json: { archived: true } });
      await refreshAll();
      navigate(plantHref(plantId), { replace: true });
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <form className="stack" onSubmit={save}>
      <label>
        What needs doing
        <input
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          list="kind-suggestions"
          maxLength={100}
          autoComplete="off"
          placeholder="water, fertilize, mist"
        />
        <datalist id="kind-suggestions">
          {KIND_SUGGESTIONS.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
      </label>

      <fieldset className="choices">
        <legend>Repeats</legend>
        <label className="choice">
          <input type="radio" name="mode" checked={mode === "every_days"} onChange={() => setMode("every_days")} />
          Every N days
        </label>
        <label className="choice">
          <input type="radio" name="mode" checked={mode === "every_nth"} disabled={others.length === 0} onChange={() => setMode("every_nth")} />
          Every Nth time another task is done
        </label>
        {others.length === 0 && <small className="muted">Add a second task to tie this one to it, for example fertilizing with every 3rd watering.</small>}
      </fieldset>

      {mode === "every_days" ? (
        <label>
          Days between
          <input type="number" inputMode="numeric" min={1} value={days} onChange={(e) => setDays(e.target.value)} />
        </label>
      ) : (
        <div className="inline-fields">
          <label>
            Every Nth
            <input type="number" inputMode="numeric" min={1} value={n} onChange={(e) => setN(e.target.value)} />
          </label>
          <label>
            time this is done
            <select value={ofTaskId} onChange={(e) => setOfTaskId(e.target.value)}>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {kindLabel(o.kind)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {mode === "every_days" && <small className="muted">Winter stretches this by the household's season factor.</small>}

      <label>
        Stop after (optional)
        <input type="date" value={activeUntil} onChange={(e) => setActiveUntil(e.target.value)} />
      </label>

      {error && <p className="err">{error}</p>}
      <div className="row-actions">
        <button type="submit" className="primary" disabled={busy}>
          {task ? "Save task" : "Add task"}
        </button>
        {task && <Confirm label="Remove task" prompt="Remove this task? Its history stays on the timeline." confirmLabel="Remove" onConfirm={remove} />}
      </div>
    </form>
  );
}

export function TaskFormPage({ plantId, taskId }: { plantId: string; taskId?: string }) {
  const { data, error } = useResource<PlantResponse>(`/plants/${encodeURIComponent(plantId)}`);
  const task = data?.tasks.find((v) => v.task.id === (taskId as TaskId | undefined))?.task;
  return (
    <>
      <Header title={taskId ? "Edit task" : "Add task"} back={plantHref(plantId)} backLabel="Cancel" />
      <main className="page">
        {data && <p className="muted">{data.plant.name}</p>}
        {error && <p className="err">{error}</p>}
        {!data && !error && <p className="muted">Loading</p>}
        {data && taskId && !task && <p className="err">That task no longer exists.</p>}
        {data && (!taskId || task) && <Form key={task?.id ?? "new"} data={data} task={task} />}
      </main>
    </>
  );
}
