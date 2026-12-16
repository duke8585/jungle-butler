/**
 * When is a task due? Pure: `today` and every timestamp come in as arguments, so the Worker (API, MCP,
 * digest) and the tests all get the same answer.
 */
import { addDays, daysBetween, localDateOf, monthOf } from "./date";
import type { CareEvent, LocalDate, Season, Settings, Task, TaskId } from "./model";

export type Due =
  /** `on` may be in the future; `overdueDays` is 0 until it has passed. */
  | { state: "due"; on: LocalDate; overdueDays: number }
  /** An `every_nth` task still waiting for `remaining` more `done` events of `ofTaskId`. */
  | { state: "after"; remaining: number; ofTaskId: TaskId }
  | { state: "inactive" };

export type DueTask = { task: Task; due: Extract<Due, { state: "due" }> };

export const seasonOf = (settings: Settings, date: LocalDate): Season => (settings.winterMonths.includes(monthOf(date)) ? "winter" : "summer");

export function seasonFactor(task: Task, settings: Settings, date: LocalDate): number {
  const season = seasonOf(settings, date);
  return task.seasonOverride?.[season] ?? settings.factors[season];
}

const latestFirst = (a: CareEvent, b: CareEvent): number => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);

export function nextDue(task: Task, events: readonly CareEvent[], settings: Settings, today: LocalDate): Due {
  if (task.activeUntil !== null && task.activeUntil < today) return { state: "inactive" };

  const own = events.filter((e) => e.taskId === task.id);
  const anchor = own.filter((e) => e.kind === "done" || e.kind === "skip").sort(latestFirst)[0];
  const snoozedUntil = own
    .filter((e) => e.kind === "snooze" && (!anchor || e.at > anchor.at))
    .map((e) => (e.kind === "snooze" ? e.until : today))
    .reduce<LocalDate | null>((max, d) => (max === null || d > max ? d : max), null);

  let base: LocalDate;
  if (task.trigger.type === "every_days") {
    if (anchor) {
      // The season at the last care, so the due date does not shift when the season changes later.
      const last = localDateOf(anchor.at, settings.timezone);
      base = addDays(last, Math.round(task.trigger.days * seasonFactor(task, settings, last)));
    } else {
      base = today;
    }
  } else {
    const { n, ofTaskId } = task.trigger;
    const waterings = events.filter((e) => e.taskId === ofTaskId && e.kind === "done" && (!anchor || e.at > anchor.at)).sort((a, b) => -latestFirst(a, b));
    const nth = waterings[n - 1];
    if (!nth) return { state: "after", remaining: n - waterings.length, ofTaskId };
    base = localDateOf(nth.at, settings.timezone);
  }

  const on = snoozedUntil !== null && snoozedUntil > base ? snoozedUntil : base;
  return { state: "due", on, overdueDays: Math.max(0, daysBetween(on, today)) };
}

/** Tasks due on or before `today + days`, overdue ones included, earliest first. */
export function dueWithin(tasks: readonly Task[], events: readonly CareEvent[], settings: Settings, today: LocalDate, days: number): DueTask[] {
  const horizon = addDays(today, days);
  const out: DueTask[] = [];
  for (const task of tasks) {
    const due = nextDue(task, events, settings, today);
    if (due.state === "due" && due.on <= horizon) out.push({ task, due });
  }
  return out.sort((a, b) => (a.due.on < b.due.on ? -1 : a.due.on > b.due.on ? 1 : 0));
}
