import { type FormEvent, useEffect, useRef, useState } from "react";
import { type PlantResponse, TaskCreateSchema, TaskPatchSchema } from "../../shared/api";
import type { Task, TaskId, Trigger } from "../../shared/model";
import { Confirm } from "../components/Confirm";
import { Header } from "../components/Header";
import { api, errorText } from "../lib/api";
import { isKnownKind, KIND_SUGGESTIONS, kindIcon, kindLabel } from "../lib/kinds";
import { refreshAll, useResource } from "../lib/resource";
import { navigate, plantHref } from "../lib/router";
import { parseForm } from "../lib/validate";

type Mode = Trigger["type"];

const startHint = (mode: Mode): string => {
  if (mode === "every_days") return "Day one of the fixed schedule.";
  if (mode === "every_nth") return "Counts completions from this day onwards.";
  return "First due date until this task is done once.";
};

function Form({ data, task }: { data: PlantResponse; task?: Task }) {
  const others = data.tasks.map((v) => v.task).filter((t) => t.id !== task?.id);
  const t = task?.trigger;
  const initialKind = task?.kind ?? (data.tasks.length === 0 ? "water" : "");
  const [kind, setKind] = useState(initialKind);
  const [customKind, setCustomKind] = useState(() => initialKind !== "" && !isKnownKind(initialKind));
  const customInput = useRef<HTMLInputElement>(null);
  const focusCustom = useRef(false);
  useEffect(() => {
    if (customKind && focusCustom.current) {
      focusCustom.current = false;
      customInput.current?.focus();
    }
  }, [customKind]);
  const [mode, setMode] = useState<Mode>(t?.type ?? "after_days");
  const [days, setDays] = useState(t && t.type !== "every_nth" ? String(t.days) : "7");
  const [n, setN] = useState(t?.type === "every_nth" ? String(t.n) : "3");
  const [ofTaskId, setOfTaskId] = useState<string>(t?.type === "every_nth" ? t.ofTaskId : (others[0]?.id ?? ""));
  const [startDate, setStartDate] = useState(task ? (task.startDate ?? "") : data.today);
  const [activeUntil, setActiveUntil] = useState(task?.activeUntil ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const plantId = data.plant.id;
  const normalizedKind = kind.trim().toLowerCase();

  const pickKnown = (k: string) => {
    setKind(k);
    setCustomKind(false);
  };

  const pickCustom = () => {
    if (!customKind && isKnownKind(kind)) setKind("");
    focusCustom.current = true;
    setCustomKind(true);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const trigger = mode === "every_nth" ? { type: mode, n: Number(n), ofTaskId } : { type: mode, days: Number(days) };
    const fields = { kind, trigger, startDate: startDate || null, activeUntil: activeUntil || null };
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
      <fieldset className="choices">
        <legend>What needs doing</legend>
        <div className="kind-chips">
          {KIND_SUGGESTIONS.map((k) => {
            const active = !customKind && normalizedKind === k;
            return (
              <button key={k} type="button" className={`chip${active ? " active" : ""}`} aria-pressed={active} onClick={() => pickKnown(k)}>
                <span aria-hidden="true">{kindIcon(k)}</span> {kindLabel(k)}
              </button>
            );
          })}
          <button type="button" className={`chip${customKind ? " active" : ""}`} aria-pressed={customKind} onClick={pickCustom}>
            Other
          </button>
        </div>
        {customKind && (
          <label className="custom-kind">
            Custom task
            <input
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              maxLength={100}
              autoComplete="off"
              placeholder="e.g. rotate, prune, flush"
              ref={customInput}
            />
          </label>
        )}
      </fieldset>

      <fieldset className="choices">
        <legend>Repeats</legend>
        <label className="choice">
          <input type="radio" name="mode" checked={mode === "after_days"} onChange={() => setMode("after_days")} />
          <span>
            Days after last done
            <small className="choice-hint">Restarts the clock whenever done or skipped.</small>
          </span>
        </label>
        <label className="choice">
          <input type="radio" name="mode" checked={mode === "every_days"} onChange={() => setMode("every_days")} />
          <span>
            Every N days (fixed schedule)
            <small className="choice-hint">Follows a fixed rhythm from the start date.</small>
          </span>
        </label>
        <label className="choice">
          <input type="radio" name="mode" checked={mode === "every_nth"} disabled={others.length === 0} onChange={() => setMode("every_nth")} />
          <span>Every Nth time another task is done</span>
        </label>
        {others.length === 0 && <small className="muted">Add a second task to tie this one to it, for example fertilizing with every 3rd watering.</small>}
      </fieldset>

      {mode === "every_nth" ? (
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
      ) : (
        <label>
          {mode === "after_days" ? "Days after last done" : "Every N days"}
          <input type="number" inputMode="numeric" min={1} value={days} onChange={(e) => setDays(e.target.value)} />
        </label>
      )}
      {mode !== "every_nth" && <small className="muted">Winter stretches this by the household's season factor.</small>}

      <label>
        Start date
        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        <small className="muted">{startHint(mode)}</small>
      </label>

      <label>
        Stop after (optional)
        <input type="date" value={activeUntil} onChange={(e) => setActiveUntil(e.target.value)} />
      </label>

      {error && <p className="err">{error}</p>}
      <div className="row-actions">
        <button type="submit" className="primary" disabled={busy}>
          {task ? "Save task" : "Add task"}
        </button>
        {task && <Confirm label="Remove task" prompt="Remove this task? Its history stays on the timeline." confirmLabel="Remove?" onConfirm={remove} />}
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
