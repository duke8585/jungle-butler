import { useState } from "react";
import type { HomeResponse } from "../../shared/api";
import { kindKey, type LocalDate } from "../../shared/model";
import { PlantAvatar } from "../components/PlantAvatar";
import { TaskSheet, type TaskTarget } from "../components/TaskSheet";
import { logEvent, useInFlight } from "../lib/actions";
import { ago, dueLabel, longDate } from "../lib/format";
import { buildJournal, type ComingRow, type DueCard, dueText, greeting, lede } from "../lib/journal";
import { doneLabel, isKnownKind, kindIcon } from "../lib/kinds";
import { photoSrc } from "../lib/photos";
import { useResource } from "../lib/resource";
import { Link, plantHref } from "../lib/router";

function Card({ card, onLater }: { card: DueCard; onLater: () => void }) {
  const { plant, room, task } = card;
  const { text, late } = dueText(card);
  const done = doneLabel(task.kind);
  const how = plant.care[kindKey(task.kind)];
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
      {how && (
        <p className="care-how">
          <span>{how}</span>
        </p>
      )}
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
        {home.recentNotes.map(({ event, plant, photos }) => (
          <li key={event.id}>
            <Link href={plantHref(plant.id)} className="note-card">
              <span className="note-meta">{[plant.name, roomName(plant.roomId)].filter(Boolean).join(" · ")}</span>
              {event.note && <span className="note-quote">“{event.note}”</span>}
              {photos && photos.length > 0 && (
                <span className="timeline-photos">
                  {photos.map((p) => (
                    <img key={p.id} src={photoSrc(p.id)} alt={event.note ?? plant.name} loading="lazy" className="photo-thumb sm" />
                  ))}
                </span>
              )}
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
      <p className="home-date">{longDate(home.today)}</p>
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

export function Home() {
  const { data, error } = useResource<HomeResponse>("/home");
  return (
    <main className="page home">
      {error && <p className="err">{error}</p>}
      {!data && !error && <p className="muted">Loading</p>}
      {data && <Journal home={data} />}
    </main>
  );
}
