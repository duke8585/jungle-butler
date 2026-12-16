import { type FormEvent, useState } from "react";
import { PlantCreateSchema, PlantPatchSchema, type PlantResponse } from "../../shared/api";
import type { Plant } from "../../shared/model";
import { Confirm } from "../components/Confirm";
import { Header } from "../components/Header";
import { api, errorText } from "../lib/api";
import { useHome } from "../lib/home";
import { refreshAll, useResource } from "../lib/resource";
import { navigate, plantHref } from "../lib/router";
import { parseForm } from "../lib/validate";

function Form({ plant, defaultRoomId }: { plant?: Plant; defaultRoomId: string | null }) {
  const home = useHome();
  const rooms = home?.rooms.map((r) => r.room) ?? [];
  const [name, setName] = useState(plant?.name ?? "");
  const [roomId, setRoomId] = useState<string>(plant?.roomId ?? defaultRoomId ?? "");
  const [species, setSpecies] = useState(plant?.species ?? "");
  const [notes, setNotes] = useState(plant?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const room = roomId || rooms[0]?.id || "";

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const input = { roomId: room, name, species, notes };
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
      <label>
        Notes (optional)
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} placeholder="Bright light, no direct sun" />
      </label>
      {error && <p className="err">{error}</p>}
      <div className="row-actions">
        <button type="submit" className="primary" disabled={busy || rooms.length === 0}>
          {plant ? "Save plant" : "Add plant"}
        </button>
        {plant && (
          <Confirm label="Archive plant" prompt="Archive this plant? It leaves the agenda; its history is kept." confirmLabel="Archive" onConfirm={archive} />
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
        {data && <Form key={data.plant.id} plant={data.plant} defaultRoomId={null} />}
      </main>
    </>
  );
}
