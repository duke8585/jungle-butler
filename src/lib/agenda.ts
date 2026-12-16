/** The home screen's data shape: every active task, bucketed by when it needs care. Pure, so it is tested without a browser. */
import type { HomeResponse } from "../../shared/api";
import { addDays } from "../../shared/date";
import type { LocalDate, Plant, Room, Task, TaskId } from "../../shared/model";

export const GROUPS = [
  { id: "overdue", title: "Overdue" },
  { id: "today", title: "Today" },
  { id: "week", title: "This week" },
  { id: "later", title: "Later" },
] as const;
export type GroupId = (typeof GROUPS)[number]["id"];

export type AgendaRow = { plant: Plant; room: Room; task: Task } & (
  | { state: "due"; on: LocalDate; overdueDays: number }
  /** `ofKind` is the kind of the task being counted, so the label can say "waterings". */
  | { state: "after"; remaining: number; ofKind: string; ofTaskId: TaskId }
);

export type AgendaGroup = { id: GroupId; title: string; rows: AgendaRow[] };

export function groupOf(row: AgendaRow, today: LocalDate): GroupId {
  if (row.state === "after") return "later";
  if (row.overdueDays > 0) return "overdue";
  if (row.on <= today) return "today";
  return row.on <= addDays(today, 7) ? "week" : "later";
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Earliest first, then the room's position, then plant name. Tasks waiting on another task have no date and trail the group. */
function compare(a: AgendaRow, b: AgendaRow): number {
  const dated = (r: AgendaRow) => (r.state === "due" ? r.on : "9999-12-31");
  return (
    byText(dated(a), dated(b)) ||
    a.room.position - b.room.position ||
    byText(a.plant.name.toLowerCase(), b.plant.name.toLowerCase()) ||
    byText(a.task.kind, b.task.kind)
  );
}

export function buildAgenda(home: HomeResponse): AgendaGroup[] {
  const rows: AgendaRow[] = [];
  for (const { room, plants } of home.rooms) {
    for (const { plant, tasks } of plants) {
      for (const { task, due } of tasks) {
        if (due.state === "inactive") continue;
        if (due.state === "due") rows.push({ plant, room, task, state: "due", on: due.on, overdueDays: due.overdueDays });
        else
          rows.push({
            plant,
            room,
            task,
            state: "after",
            remaining: due.remaining,
            ofKind: tasks.find((t) => t.task.id === due.ofTaskId)?.task.kind ?? "task",
            ofTaskId: due.ofTaskId,
          });
      }
    }
  }
  rows.sort(compare);
  return GROUPS.map(({ id, title }) => ({ id, title, rows: rows.filter((r) => groupOf(r, home.today) === id) })).filter((g) => g.rows.length > 0);
}
