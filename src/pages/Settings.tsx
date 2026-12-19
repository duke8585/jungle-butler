import { type FormEvent, useState } from "react";
import { type ArchivedResponse, type HomeResponse, type MeResponse, RoomCreateSchema, RoomPatchSchema, type SettingsResponse } from "../../shared/api";
import type { Room, Settings } from "../../shared/model";
import { Header } from "../components/Header";
import { PlantAvatar } from "../components/PlantAvatar";
import { api, errorText } from "../lib/api";
import { refreshAll, useResource } from "../lib/resource";
import { moveRoom } from "../lib/rooms";
import { Link, plantHref } from "../lib/router";
import { asRange, describeWinter, formatFactor, MONTH_NAMES, monthRange } from "../lib/seasons";
import { THEMES, useTheme } from "../lib/theme";
import { showToast } from "../lib/toast";
import { parseForm } from "../lib/validate";

const SSO_LABEL: Record<NonNullable<MeResponse["provider"]>, string> = {
  google: "Google",
  github: "GitHub",
  dev: "Dev login",
};

async function guarded(work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    await refreshAll();
    return true;
  } catch (e) {
    showToast(errorText(e), { tone: "error" });
    return false;
  }
}

function RoomRow({ room, index, count, rooms }: { room: Room; index: number; count: number; rooms: Room[] }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(room.name);
  const [error, setError] = useState<string | null>(null);

  const move = (direction: "up" | "down") =>
    guarded(() =>
      Promise.all(
        moveRoom(rooms, room.id, direction).map((u) => api(`/rooms/${encodeURIComponent(u.id)}`, { method: "PATCH", json: { position: u.position } })),
      ),
    );

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseForm(RoomPatchSchema, { name });
    if (!parsed.ok) return setError(parsed.error);
    try {
      await api(`/rooms/${encodeURIComponent(room.id)}`, { method: "PATCH", json: parsed.data });
      await refreshAll();
      setEditing(false);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  };

  if (editing)
    return (
      <li>
        <form className="room-row" onSubmit={rename}>
          <div className="grow">
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label={`New name for ${room.name}`} maxLength={100} ref={(el) => el?.focus()} />
            {error && <div className="err small">{error}</div>}
          </div>
          <button type="submit" className="primary">
            Save
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setEditing(false);
              setName(room.name);
              setError(null);
            }}
          >
            Cancel
          </button>
        </form>
      </li>
    );
  return (
    <li className="room-row">
      <span className="grow">{room.name}</span>
      <button type="button" className="icon ghost" disabled={index === 0} onClick={() => move("up")} aria-label={`Move ${room.name} up`}>
        ↑
      </button>
      <button type="button" className="icon ghost" disabled={index === count - 1} onClick={() => move("down")} aria-label={`Move ${room.name} down`}>
        ↓
      </button>
      <button type="button" className="ghost" onClick={() => setEditing(true)} aria-label={`Rename ${room.name}`}>
        Rename
      </button>
    </li>
  );
}

function AddRoom() {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseForm(RoomCreateSchema, { name });
    if (!parsed.ok) return setError(parsed.error);
    try {
      await api("/rooms", { json: parsed.data });
      await refreshAll();
      setName("");
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <form className="stack" onSubmit={add}>
      <div className="inline-fields">
        <label>
          New room
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Balcony" autoComplete="off" />
        </label>
        <button type="submit" className="primary">
          Add room
        </button>
      </div>
      {error && <p className="err">{error}</p>}
    </form>
  );
}

const WINTER_FACTORS = [1, 1.25, 1.5, 2, 2.5];
const EXAMPLE_DAYS = 10;
const MONTH_OPTIONS = MONTH_NAMES.map((name, i) => (
  <option key={name} value={i + 1}>
    {name}
  </option>
));

function Seasons({ settings }: { settings: Settings }) {
  const stored = asRange(settings.winterMonths);
  const [start, setStart] = useState(stored?.start ?? 11);
  const [end, setEnd] = useState(stored?.end ?? 2);
  const [winter, setWinter] = useState(settings.factors.winter);
  const [busy, setBusy] = useState(false);
  const months = monthRange(start, end);
  const changed = months.join() !== settings.winterMonths.join() || winter !== settings.factors.winter;
  const factors = WINTER_FACTORS.includes(settings.factors.winter) ? WINTER_FACTORS : [...WINTER_FACTORS, settings.factors.winter].sort((a, b) => a - b);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await guarded(() => api("/settings", { method: "PATCH", json: { winterMonths: months, factors: { winter } } }))) showToast("Seasons saved");
    setBusy(false);
  };

  return (
    <form className="card stack" onSubmit={save}>
      {!stored && (
        <p className="muted small">
          Winter is currently {describeWinter(settings.winterMonths)}, set through MCP. Saving here replaces it with one run of months.
        </p>
      )}
      <div className="inline-fields season-months">
        <label>
          Winter starts in
          <select value={start} onChange={(e) => setStart(Number(e.target.value))}>
            {MONTH_OPTIONS}
          </select>
        </label>
        <label>
          and ends after
          <select value={end} onChange={(e) => setEnd(Number(e.target.value))}>
            {MONTH_OPTIONS}
          </select>
        </label>
      </div>
      <fieldset className="choices">
        <legend>In winter, stretch intervals by</legend>
        <div className="kind-chips">
          {factors.map((f) => (
            <button key={f} type="button" className={`chip${winter === f ? " active" : ""}`} aria-pressed={winter === f} onClick={() => setWinter(f)}>
              {formatFactor(f)}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="muted small">
        For the whole household. Winter is {describeWinter(months)}: water every {EXAMPLE_DAYS} days becomes every{" "}
        {Math.max(1, Math.round(EXAMPLE_DAYS * winter))} days. Fertilizing set to every Nth watering stretches with it.
      </p>
      <div className="row-actions">
        <button type="submit" className="primary" disabled={busy || !changed}>
          Save seasons
        </button>
      </div>
    </form>
  );
}

function Content({ home }: { home: HomeResponse }) {
  const me = useResource<MeResponse>("/me").data;
  const archived = useResource<ArchivedResponse>("/archived").data?.plants ?? [];
  const settings = useResource<SettingsResponse>("/settings").data?.settings;
  const [showArchived, setShowArchived] = useState(false);
  const [theme, setTheme] = useTheme();
  const rooms = home.rooms.map((r) => r.room);

  const restore = async (id: string, name: string) => {
    if (await guarded(() => api(`/plants/${encodeURIComponent(id)}`, { method: "PATCH", json: { archived: false } }))) {
      showToast(`Restored ${name}`);
    }
  };

  return (
    <>
      <div className="section-head">
        <h2>Rooms</h2>
      </div>
      <ul className="rows">
        {rooms.map((room, i) => (
          <RoomRow key={room.id} room={room} index={i} count={rooms.length} rooms={rooms} />
        ))}
      </ul>
      <AddRoom />

      <div className="section-head">
        <h2>Plants</h2>
        <Link href="/plants/new" className="btn primary">
          + Add plant
        </Link>
      </div>
      {home.rooms.every((r) => r.plants.length === 0) && <p className="muted">No plants yet.</p>}
      {home.rooms
        .filter((r) => r.plants.length > 0)
        .map(({ room, plants }) => (
          <div key={room.id} className="plant-group">
            <div className="plant-list-room">{room.name}</div>
            <ul className="rows">
              {plants.map(({ plant, tasks }) => (
                <li key={plant.id}>
                  <Link href={plantHref(plant.id)} className="plain-link">
                    <PlantAvatar plant={plant} kind={tasks[0]?.task.kind ?? null} size="sm" />
                    <span className="grow">{plant.name}</span>
                    {tasks.length === 0 && <span className="muted small">no tasks</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}

      <div className="archived-toggle">
        <button type="button" className="ghost" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? `Hide archived (${archived.length})` : `Show archived (${archived.length})`}
        </button>
      </div>
      {showArchived &&
        (archived.length === 0 ? (
          <p className="muted small">No archived plants.</p>
        ) : (
          <ul className="rows">
            {archived.map(({ plant, roomName }) => (
              <li key={plant.id} className="archived-row">
                <Link href={plantHref(plant.id)} className="plain-link">
                  <PlantAvatar plant={plant} kind={null} size="sm" />
                  <span className="archived-meta">
                    <span>{plant.name}</span>
                    {roomName && <span className="muted small">{roomName}</span>}
                  </span>
                </Link>
                <button type="button" className="ghost" onClick={() => void restore(plant.id, plant.name)}>
                  Restore
                </button>
              </li>
            ))}
          </ul>
        ))}

      <div className="section-head">
        <h2>Seasons</h2>
      </div>
      {settings ? <Seasons key={JSON.stringify(settings)} settings={settings} /> : <p className="muted">Loading</p>}

      <div className="section-head">
        <h2>Color scheme</h2>
      </div>
      <div className="theme-grid">
        {THEMES.map((t) => {
          const active = theme === t.id;
          return (
            <button key={t.id} type="button" className={`theme-swatch${active ? " active" : ""}`} aria-pressed={active} onClick={() => setTheme(t.id)}>
              <span className="swatch-dots" data-swatch={t.id} aria-hidden="true">
                <span className="swatch-dot surface" />
                <span className="swatch-dot accent" />
              </span>
              <span className="theme-name">{t.name}</span>
              <span className="theme-hint">{t.hint}</span>
            </button>
          );
        })}
      </div>

      <div className="section-head">
        <h2>Account</h2>
      </div>
      <div className="card stack">
        <div>
          <div>
            Logged in as <strong>{me?.user ?? "…"}</strong>
            {me?.provider && (
              <>
                {" "}
                via <strong>{SSO_LABEL[me.provider]}</strong>
              </>
            )}
          </div>
          {me && me.linkedProviders.length > 0 && <div className="muted small">Linked SSO: {me.linkedProviders.map((p) => SSO_LABEL[p]).join(", ")}</div>}
        </div>
        <form method="post" action="/logout">
          <button type="submit">Log out</button>
        </form>
      </div>
    </>
  );
}

export function SettingsPage() {
  const { data, error } = useResource<HomeResponse>("/home");
  return (
    <>
      <Header title="Settings" back="/" backLabel="Back to the agenda" />
      <main className="page">
        {error && <p className="err">{error}</p>}
        {!data && !error && <p className="muted">Loading</p>}
        {data && <Content home={data} />}
      </main>
    </>
  );
}
