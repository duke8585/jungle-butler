import { type FormEvent, useState } from "react";
import { PlantCreateSchema, PlantPatchSchema, type PlantResponse } from "../../shared/api";
import { CARE_TAGS, type Care, PLACE_TAGS, type Plant, type PlantTag } from "../../shared/model";
import { Confirm } from "../components/Confirm";
import { Header } from "../components/Header";
import { api, errorText } from "../lib/api";
import { useHome } from "../lib/home";
import { careKinds, kindIcon, kindLabel } from "../lib/kinds";
import { refreshAll, useResource } from "../lib/resource";
import { navigate, plantHref } from "../lib/router";
import { TAG_LABEL } from "../lib/tags";
import { parseForm } from "../lib/validate";

function Form({ plant, taskKinds = [], defaultRoomId }: { plant?: Plant; taskKinds?: string[]; defaultRoomId: string | null }) {
  const home = useHome();
  const rooms = home?.rooms.map((r) => r.room) ?? [];
  const [name, setName] = useState(plant?.name ?? "");
  const [roomId, setRoomId] = useState<string>(plant?.roomId ?? defaultRoomId ?? "");
  const [species, setSpecies] = useState(plant?.species ?? "");
  const [notes, setNotes] = useState(plant?.notes ?? "");
  const [tags, setTags] = useState<PlantTag[]>(plant?.tags ?? []);
  const [care, setCare] = useState<Care>(plant?.care ?? {});
  const [appearance, setAppearance] = useState(plant?.appearance ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const room = roomId || rooms[0]?.id || "";

  const save = async (e: FormEvent) => {
    e.preventDefault();
    // A new plant has no field: its first icon writes the appearance.
    const input = plant ? { roomId: room, name, species, notes, tags, care, appearance } : { roomId: room, name, species, notes, tags };
    const parsed = parseForm(plant ? PlantPatchSchema : PlantCreateSchema, input);
    if (!parsed.ok) return setError(parsed.error);
    setBusy(true);
    try {
      const res = plant
        ? await api<{ plant: Plant }>(`/plants/${encodeURIComponent(plant.id)}`, { method: "PATCH", json: parsed.data })
        : await api<{ plant: Plant }>("/plants", { json: parsed.data });
      await refreshAll();
      // A new plant has no tasks yet, so go straight to the form that gives it one.
      navigate(plant ? plantHref(res.plant.id) : `${plantHref(res.plant.id)}/tasks/new`, { replace: true });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const archive = async () => {
    if (!plant) return;
    try {
      await api(`/plants/${encodeURIComponent(plant.id)}`, { method: "PATCH", json: { archived: true } });
      await refreshAll();
      navigate("/", { replace: true });
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <form className="stack" onSubmit={save}>
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="off" />
      </label>
      <label>
        Room
        <select value={room} onChange={(e) => setRoomId(e.target.value)}>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Species (optional)
        <input value={species} onChange={(e) => setSpecies(e.target.value)} maxLength={2000} autoComplete="off" />
      </label>
      <fieldset className="choices">
        <legend>Care type</legend>
        <div className="kind-chips">
          {CARE_TAGS.map((t) => {
            const active = tags.includes(t);
            const others = tags.filter((x) => !(CARE_TAGS as readonly string[]).includes(x));
            return (
              <button
                key={t}
                type="button"
                className={`chip${active ? " active" : ""}`}
                aria-pressed={active}
                onClick={() => setTags(active ? others : [t, ...others])}
              >
                {TAG_LABEL[t]}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="choices">
        <legend>Placement</legend>
        <div className="kind-chips">
          {PLACE_TAGS.map((t) => {
            const active = tags.includes(t);
            return (
              <button
                key={t}
                type="button"
                className={`chip${active ? " active" : ""}`}
                aria-pressed={active}
                onClick={() => setTags(active ? tags.filter((x) => x !== t) : [...tags, t])}
              >
                {TAG_LABEL[t]}
              </button>
            );
          })}
        </div>
        <small className="muted">Labels only: they do not change when care is due.</small>
      </fieldset>
      <label>
        Notes (optional)
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} placeholder="Bright light, no direct sun" />
      </label>
      {plant && taskKinds.length + Object.keys(plant.care).length > 0 && (
        <fieldset className="choices care-fields">
          <legend>How to care, per task</legend>
          {careKinds(plant.care, taskKinds).map(({ kind, orphan }) => (
            <label key={kind}>
              <span>
                {kindIcon(kind)} {kindLabel(kind)}
                {orphan && <span className="muted"> · no task uses this kind</span>}
              </span>
              <textarea
                value={care[kind] ?? ""}
                onChange={(e) => setCare({ ...care, [kind]: e.target.value })}
                rows={3}
                maxLength={1000}
                placeholder={kind === "water" ? "Gauge to opt, refill after min shows 2-3 days" : undefined}
              />
            </label>
          ))}
          <small className="muted">Shown on this task's card on the agenda. Leave a field empty to drop it.</small>
        </fieldset>
      )}
      {plant && (
        <label>
          Looks like (for the icon)
          <textarea
            value={appearance}
            onChange={(e) => setAppearance(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="Large split leaves with white marbling, in a red pot"
          />
          <small className="muted">
            The icon is drawn from this. Saving does not redraw: tap New icon on the plant page. Leave it empty to have it described again from name, species
            and notes.
          </small>
        </label>
      )}
      {error && <p className="err">{error}</p>}
      <div className="row-actions">
        <button type="submit" className="primary" disabled={busy || rooms.length === 0}>
          {plant ? "Save plant" : "Add plant"}
        </button>
        {plant && (
          <Confirm label="Archive plant" prompt="Archive this plant? It leaves the agenda; its history is kept." confirmLabel="Archive?" onConfirm={archive} />
        )}
      </div>
    </form>
  );
}

export function PlantNewPage({ roomId }: { roomId: string | null }) {
  return (
    <>
      <Header title="Add plant" back="/settings" backLabel="Cancel" />
      <main className="page">
        <Form defaultRoomId={roomId} />
      </main>
    </>
  );
}

export function PlantEditPage({ id }: { id: string }) {
  const { data, error } = useResource<PlantResponse>(`/plants/${encodeURIComponent(id)}`);
  return (
    <>
      <Header title="Edit plant" back={plantHref(id)} backLabel="Cancel" />
      <main className="page">
        {error && <p className="err">{error}</p>}
        {!data && !error && <p className="muted">Loading</p>}
        {data && <Form key={data.plant.id} plant={data.plant} taskKinds={data.tasks.map((t) => t.task.kind)} defaultRoomId={null} />}
      </main>
    </>
  );
}
