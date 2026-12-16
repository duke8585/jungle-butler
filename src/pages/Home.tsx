import { useState } from "react";
import type { HomeResponse } from "../../shared/api";
import type { LocalDate } from "../../shared/model";
import { Header } from "../components/Header";
import { TaskSheet, type TaskTarget } from "../components/TaskSheet";
import { logEvent, useInFlight } from "../lib/actions";
import { type AgendaRow, buildAgenda, type GroupId } from "../lib/agenda";
import { dueLabel } from "../lib/format";
import { afterLabel, kindIcon, kindLabel } from "../lib/kinds";
import { useResource } from "../lib/resource";
import { Link, plantHref } from "../lib/router";

/** Only what is due now gets a quick tick; a task a week out is not "done" yet. */
const TICKABLE: ReadonlySet<GroupId> = new Set(["overdue", "today"]);

function Row({ row, today, tickable, onMore }: { row: AgendaRow; today: LocalDate; tickable: boolean; onMore: () => void }) {
  const { plant, room, task } = row;
  const late = row.state === "due" && row.overdueDays > 0;
  const when = row.state === "after" ? afterLabel(row.ofKind, row.remaining) : row.on <= today && !late ? "" : dueLabel(row.on, today);
  return (
    <li className={`task-row ${late ? "late" : ""}`}>
      <span className="kind-icon" aria-hidden="true">
        {kindIcon(task.kind)}
      </span>
      <div className="task-main">
        <Link href={plantHref(plant.id)} className="plant-link">
          {plant.name}
        </Link>
        <span className="muted small">
          {kindLabel(task.kind)} · {room.name}
        </span>
      </div>
      {when && <span className="due">{when}</span>}
      {tickable && (
        <button
          type="button"
          className="tick"
          aria-label={`Mark ${kindLabel(task.kind)} for ${plant.name} done`}
          onClick={() => void logEvent({ kind: "done", plantId: plant.id, taskId: task.id }, `${plant.name}: ${task.kind} done`)}
        >
          ✓
        </button>
      )}
      <button type="button" className="more" aria-label={`More for ${kindLabel(task.kind)} of ${plant.name}: skip, snooze, note`} onClick={onMore}>
        ⋯
      </button>
    </li>
  );
}

function Agenda({ home }: { home: HomeResponse }) {
  const inFlight = useInFlight();
  const [target, setTarget] = useState<TaskTarget | null>(null);
  const groups = buildAgenda(home)
    .map((g) => ({ ...g, rows: g.rows.filter((r) => !inFlight.has(r.task.id)) }))
    .filter((g) => g.rows.length > 0);

  return (
    <>
      {groups.length === 0 && (
        <p className="empty">
          Nothing needs care right now. Plants and their tasks are in <Link href="/settings">Settings</Link>.
        </p>
      )}
      {groups.map((g) => (
        <section key={g.id} className="group">
          <h2 className={g.id === "overdue" ? "late" : undefined}>{g.title}</h2>
          <ul className="rows">
            {g.rows.map((row) => (
              <Row
                key={row.task.id}
                row={row}
                today={home.today}
                tickable={TICKABLE.has(g.id)}
                onMore={() => setTarget({ plantId: row.plant.id, taskId: row.task.id, plantName: row.plant.name, kind: row.task.kind })}
              />
            ))}
          </ul>
        </section>
      ))}
      {target && <TaskSheet target={target} today={home.today} onClose={() => setTarget(null)} />}
    </>
  );
}

export function Home() {
  const { data, error } = useResource<HomeResponse>("/home");
  return (
    <>
      <Header
        title="jungle-butler"
        action={
          <Link href="/settings" className="header-btn" aria-label="Settings: rooms, plants, log out">
            ⚙
          </Link>
        }
      />
      <main className="page">
        {error && <p className="err">{error}</p>}
        {!data && !error && <p className="muted">Loading</p>}
        {data && <Agenda home={data} />}
      </main>
    </>
  );
}
