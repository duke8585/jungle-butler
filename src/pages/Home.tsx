import { useState } from "react";
import type { HomeResponse, MeResponse } from "../../shared/api";
import type { LocalDate } from "../../shared/model";
import { PlantAvatar } from "../components/PlantAvatar";
import { TaskSheet, type TaskTarget } from "../components/TaskSheet";
import { logEvent, useInFlight } from "../lib/actions";
import { ago, dueLabel, longDate } from "../lib/format";
import { buildJournal, type ComingRow, type DueCard, dueText, greeting, lede } from "../lib/journal";
import { doneLabel, isKnownKind, kindIcon } from "../lib/kinds";
import { useResource } from "../lib/resource";
import { Link, plantHref } from "../lib/router";

function Card({ card, onLater }: { card: DueCard; onLater: () => void }) {
  const { plant, room, task } = card;
  const { text, late } = dueText(card);
  const done = doneLabel(task.kind);
  return (
    <li className="care-card">
      <Link href={plantHref(plant.id)} className="care-head" aria-label={`${plant.name}: open the plant`}>
        <PlantAvatar plant={plant} kind={task.kind} size="lg" />
        <span className="care-text">
          <span className="plant-name">{plant.name}</span>
          <span className="care-say">
            {room.name} · <span className={late ? "late" : undefined}>{text}</span>
          </span>
        </span>
      </Link>
      <div className="care-btns">
        <button
          type="button"
          className="primary"
          aria-label={`${done}: ${plant.name}`}
          onClick={() => void logEvent({ kind: "done", plantId: plant.id, taskId: task.id }, `${plant.name}: ${task.kind} done`)}
        >
          {isKnownKind(task.kind) && `${kindIcon(task.kind)} `}
          {done}
        </button>
        <button type="button" aria-label={`Later: skip, snooze or note for ${plant.name}`} onClick={onLater}>
          Later…
        </button>
      </div>
    </li>
  );
}

function ComingUp({ rows, today }: { rows: ComingRow[]; today: LocalDate }) {
  return (
    <>
      <h2 className="journal-h">Coming up</h2>
      <ul className="coming">
        {rows.map((row) => (
          <li key={row.task.id}>
            <Link href={plantHref(row.plant.id)} className="coming-row">
              <PlantAvatar plant={row.plant} kind={row.task.kind} size="sm" />
              <span className="coming-text">
                <span className="coming-name">{row.plant.name}</span>
                <small>
                  {row.room.name} · {row.parts.join(", ")}
                </small>
              </span>
              {row.on && <span className="coming-date">{dueLabel(row.on, today)}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function Notes({ home }: { home: HomeResponse }) {
  const now = new Date();
  const roomName = (id: string) => home.rooms.find((r) => r.room.id === id)?.room.name;
  return (
    <>
      <h2 className="journal-h">From the journal</h2>
      <ul className="notes">
        {home.recentNotes.map(({ event, plant }) => (
          <li key={event.id}>
            <Link href={plantHref(plant.id)} className="note-card">
              <span className="note-meta">{[plant.name, roomName(plant.roomId)].filter(Boolean).join(" · ")}</span>
              <span className="note-quote">“{event.note}”</span>
              <span className="note-meta">
                {event.by} · {ago(event.at, now)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function Journal({ home }: { home: HomeResponse }) {
  const inFlight = useInFlight();
  const [target, setTarget] = useState<TaskTarget | null>(null);
  const journal = buildJournal(home);
  const due = journal.due.filter((c) => !inFlight.has(c.task.id));
  const shown = { ...journal, due };
  const hasPlants = home.rooms.some((r) => r.plants.length > 0);

  return (
    <>
      <h1 className="greeting">{greeting(new Date().getHours())}</h1>
      <p className="lede">
        {hasPlants ? (
          lede(shown, home.today)
        ) : (
          <>
            No plants yet. Add the first one in <Link href="/settings">Settings</Link>.
          </>
        )}
      </p>
      {due.length > 0 && (
        <ul className="care-cards">
          {due.map((card) => (
            <Card
              key={card.task.id}
              card={card}
              onLater={() => setTarget({ plantId: card.plant.id, taskId: card.task.id, plantName: card.plant.name, kind: card.task.kind })}
            />
          ))}
        </ul>
      )}
      {journal.coming.length > 0 && <ComingUp rows={journal.coming} today={home.today} />}
      {home.recentNotes.length > 0 && <Notes home={home} />}
      {target && <TaskSheet target={target} today={home.today} onClose={() => setTarget(null)} />}
    </>
  );
}

const SSO_NAME: Record<NonNullable<MeResponse["provider"]>, string> = {
  google: "Google",
  github: "GitHub",
  dev: "Dev",
};

export function Home() {
  const { data, error } = useResource<HomeResponse>("/home");
  const me = useResource<MeResponse>("/me").data;
  const whoText = me ? (me.provider ? `${me.user} · ${SSO_NAME[me.provider]}` : me.user) : null;
  return (
    <main className="page home">
      <div className="top-line">
        <span>{data ? longDate(data.today) : ""}</span>
        <div className="top-actions">
          {whoText && (
            <Link href="/settings" className="who-pill" aria-label={`Logged in as ${whoText}. Open settings`}>
              {whoText}
            </Link>
          )}
          <Link href="/settings" className="header-btn" aria-label="Settings: rooms, plants, log out">
            ⚙
          </Link>
        </div>
      </div>
      {error && <p className="err">{error}</p>}
      {!data && !error && <p className="muted">Loading</p>}
      {data && <Journal home={data} />}
    </main>
  );
}
