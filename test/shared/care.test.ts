import { describe, expect, it } from "vitest";
import { dueWithin, nextDue, seasonFactor } from "../../shared/care";
import { addDays, localDateOf } from "../../shared/date";
import type { CareEvent, EventId, Instant, LocalDate, PlantId, SeasonOverride, Settings, Task, TaskId } from "../../shared/model";

const date = (s: string) => s as LocalDate;
const plantId = "p1" as PlantId;
const water = "water" as TaskId;
const fertilize = "fertilize" as TaskId;

const settings: Settings = { timezone: "UTC", winterMonths: [10, 11, 12, 1, 2, 3], factors: { summer: 1, winter: 1.5 } };

const afterDays = (days: number, extra: Partial<Task> = {}): Task => ({
  id: water,
  plantId,
  kind: "water",
  trigger: { type: "after_days", days },
  startDate: null,
  activeUntil: null,
  seasonOverride: null,
  createdAt: "2026-01-01T00:00:00.000Z" as Instant,
  archivedAt: null,
  ...extra,
});
const everyDays = (days: number, startDate: string | null, extra: Partial<Task> = {}): Task =>
  afterDays(days, { trigger: { type: "every_days", days }, startDate: startDate as LocalDate | null, ...extra });
const everyNth = (n: number, extra: Partial<Task> = {}): Task =>
  afterDays(1, { id: fertilize, kind: "fertilize", trigger: { type: "every_nth", n, ofTaskId: water }, ...extra });

let seq = 0;
/** `at` is a local-date string with an optional time, e.g. "2026-06-01" or "2026-06-01T23:30". */
const event = (kind: "done" | "skip" | "snooze", taskId: TaskId, at: string, until?: string): CareEvent => {
  const common = {
    id: `e${++seq}` as EventId,
    plantId,
    by: "alex",
    at: new Date(at.includes("T") ? `${at}:00Z` : `${at}T10:00:00Z`).toISOString() as Instant,
    note: null,
  };
  return kind === "snooze" ? { ...common, kind, taskId, until: date(until!) } : { ...common, kind, taskId };
};
const done = (at: string, taskId = water) => event("done", taskId, at);
const skip = (at: string, taskId = water) => event("skip", taskId, at);
const snooze = (at: string, until: string, taskId = water) => event("snooze", taskId, at, until);

describe("after_days interval", () => {
  const cases: { name: string; days: number; events: CareEvent[]; today: string; on: string; overdue?: number; extra?: Partial<Task>; timezone?: string }[] = [
    { name: "summer: last done plus days", days: 7, events: [done("2026-06-01")], today: "2026-06-02", on: "2026-06-08" },
    { name: "winter: days times 1.5, rounded half up (7 -> 11)", days: 7, events: [done("2026-12-16")], today: "2026-12-16", on: "2026-12-27" },
    { name: "winter: 14 -> 21", days: 14, events: [done("2026-01-10")], today: "2026-01-10", on: "2026-01-31" },
    {
      name: "the latest event wins, not the last in the array",
      days: 7,
      events: [done("2026-06-05"), done("2026-06-01")],
      today: "2026-06-06",
      on: "2026-06-12",
    },
    { name: "a skip restarts the interval like a done", days: 7, events: [done("2026-06-01"), skip("2026-06-05")], today: "2026-06-06", on: "2026-06-12" },
    { name: "never done without startDate is due today", days: 7, events: [], today: "2026-06-06", on: "2026-06-06", overdue: 0 },
    {
      name: "never done with a future startDate waits until that day",
      days: 7,
      events: [],
      today: "2026-06-06",
      on: "2026-06-10",
      overdue: 0,
      extra: { startDate: date("2026-06-10") },
    },
    {
      name: "never done with a past startDate is overdue since startDate",
      days: 7,
      events: [],
      today: "2026-06-06",
      on: "2026-06-02",
      overdue: 4,
      extra: { startDate: date("2026-06-02") },
    },
    {
      name: "once done, startDate no longer overrides the interval",
      days: 7,
      events: [done("2026-06-05")],
      today: "2026-06-06",
      on: "2026-06-12",
      overdue: 0,
      extra: { startDate: date("2026-06-10") },
    },
    { name: "events of another task are ignored", days: 7, events: [done("2026-06-05", fertilize)], today: "2026-06-06", on: "2026-06-06" },
    { name: "overdue days count from the due date", days: 7, events: [done("2026-06-01")], today: "2026-06-12", on: "2026-06-08", overdue: 4 },
    { name: "due today is not overdue", days: 7, events: [done("2026-06-01")], today: "2026-06-08", on: "2026-06-08", overdue: 0 },
    { name: "not yet due reports zero overdue", days: 7, events: [done("2026-06-01")], today: "2026-06-03", on: "2026-06-08", overdue: 0 },
    { name: "season of the last care applies, winter into spring", days: 7, events: [done("2026-03-30")], today: "2026-03-31", on: "2026-04-10" },
    { name: "season of the last care applies, summer into autumn", days: 7, events: [done("2026-09-28")], today: "2026-09-29", on: "2026-10-05" },
    { name: "first summer day uses the summer factor", days: 7, events: [done("2026-04-01")], today: "2026-04-02", on: "2026-04-08" },
    { name: "first winter day uses the winter factor", days: 7, events: [done("2026-10-01")], today: "2026-10-02", on: "2026-10-12" },
    {
      name: "winter override replaces the household factor",
      days: 7,
      events: [done("2026-12-16")],
      today: "2026-12-16",
      on: "2026-12-23",
      extra: { seasonOverride: { winter: 1 } },
    },
    {
      name: "summer override applies in summer",
      days: 7,
      events: [done("2026-06-01")],
      today: "2026-06-01",
      on: "2026-06-15",
      extra: { seasonOverride: { summer: 2 } },
    },
    {
      name: "an override for the other season changes nothing",
      days: 7,
      events: [done("2026-06-01")],
      today: "2026-06-01",
      on: "2026-06-08",
      extra: { seasonOverride: { winter: 3 } },
    },
    {
      name: "the local day decides, not the UTC day (Berlin is ahead)",
      days: 7,
      events: [done("2026-06-01T23:30")],
      today: "2026-06-02",
      on: "2026-06-09",
      timezone: "Europe/Berlin",
    },
  ];
  it.each(cases)("$name", ({ days, events, today, on, overdue, extra, timezone }) => {
    const due = nextDue(afterDays(days, extra), events, { ...settings, timezone: timezone ?? "UTC" }, date(today));
    expect(due).toEqual({ state: "due", on: date(on), overdueDays: overdue ?? 0 });
  });
});

describe("every_days fixed schedule", () => {
  const cases: { name: string; days: number; start: string; events: CareEvent[]; today: string; on: string; overdue?: number; extra?: Partial<Task> }[] = [
    { name: "never done is due on startDate", days: 7, start: "2026-06-16", events: [], today: "2026-06-16", on: "2026-06-16", overdue: 0 },
    { name: "future startDate is not yet due", days: 7, start: "2026-06-20", events: [], today: "2026-06-16", on: "2026-06-20", overdue: 0 },
    { name: "past startDate without care is overdue", days: 7, start: "2026-06-10", events: [], today: "2026-06-16", on: "2026-06-10", overdue: 6 },
    { name: "done on time moves to next fixed slot", days: 7, start: "2026-06-16", events: [done("2026-06-16")], today: "2026-06-17", on: "2026-06-23" },
    {
      name: "done late still lands on the fixed rhythm (Jun 16, 23, 30...)",
      days: 7,
      start: "2026-06-16",
      events: [done("2026-06-20")],
      today: "2026-06-20",
      on: "2026-06-23",
    },
    {
      name: "skipping multiple slots jumps to the next slot after care",
      days: 7,
      start: "2026-06-16",
      events: [done("2026-06-25")],
      today: "2026-06-25",
      on: "2026-06-30",
    },
    {
      name: "done early fulfills the upcoming slot and advances by one",
      days: 7,
      start: "2026-06-16",
      events: [done("2026-06-16"), done("2026-06-22")],
      today: "2026-06-22",
      on: "2026-06-30",
    },
    {
      name: "skip advances the fixed slot like done",
      days: 7,
      start: "2026-06-16",
      events: [skip("2026-06-20")],
      today: "2026-06-20",
      on: "2026-06-23",
    },
    {
      name: "winter factor stretches each fixed slot (7 -> 11)",
      days: 7,
      start: "2026-12-16",
      events: [done("2026-12-20")],
      today: "2026-12-20",
      on: "2026-12-27",
    },
    {
      name: "winter into spring transitions cleanly per slot",
      days: 7,
      start: "2026-03-30",
      events: [done("2026-03-30"), done("2026-04-10")],
      today: "2026-04-11",
      on: "2026-04-17",
    },
    {
      name: "snooze pushes past the fixed slot",
      days: 7,
      start: "2026-06-16",
      events: [done("2026-06-16"), snooze("2026-06-23", "2026-06-26")],
      today: "2026-06-23",
      on: "2026-06-26",
    },
  ];
  it.each(cases)("$name", ({ days, start, events, today, on, overdue, extra }) => {
    expect(nextDue(everyDays(days, start, extra), events, settings, date(today))).toEqual({ state: "due", on: date(on), overdueDays: overdue ?? 0 });
  });
});

describe("seasonFactor", () => {
  it.each([
    ["2026-09-30", null, 1],
    ["2026-10-01", null, 1.5],
    ["2027-03-31", null, 1.5],
    ["2027-04-01", null, 1],
    ["2026-12-16", { winter: 1.2 }, 1.2],
    ["2026-12-16", { summer: 3 }, 1.5],
  ] as [string, SeasonOverride | null, number][])("%s with override %j is %s", (d, seasonOverride, factor) => {
    expect(seasonFactor(afterDays(7, { seasonOverride }), settings, date(d))).toBe(factor);
  });
});

describe("every_nth", () => {
  const today = date("2026-06-30");
  const fert = everyNth(3);
  const cases: { name: string; events: CareEvent[]; expected: ReturnType<typeof nextDue> }[] = [
    { name: "nothing yet: needs all n", events: [], expected: { state: "after", remaining: 3, ofTaskId: water } },
    { name: "two waterings: one more needed", events: [done("2026-06-01"), done("2026-06-08")], expected: { state: "after", remaining: 1, ofTaskId: water } },
    {
      name: "skips of the parent do not count",
      events: [done("2026-06-01"), skip("2026-06-08"), skip("2026-06-15"), done("2026-06-22")],
      expected: { state: "after", remaining: 1, ofTaskId: water },
    },
    {
      name: "the third done makes it due on the day it happened",
      events: [done("2026-06-01"), skip("2026-06-08"), done("2026-06-15"), done("2026-06-22")],
      expected: { state: "due", on: date("2026-06-22"), overdueDays: 8 },
    },
    {
      name: "more than n waterings stay due since the nth",
      events: [done("2026-06-01"), done("2026-06-08"), done("2026-06-15"), done("2026-06-22")],
      expected: { state: "due", on: date("2026-06-15"), overdueDays: 15 },
    },
    {
      name: "own done restarts the count",
      events: [done("2026-06-01"), done("2026-06-08"), done("2026-06-15"), done("2026-06-16", fertilize), done("2026-06-22")],
      expected: { state: "after", remaining: 2, ofTaskId: water },
    },
    {
      name: "own skip restarts the count too",
      events: [done("2026-06-01"), done("2026-06-08"), done("2026-06-15"), skip("2026-06-16", fertilize), done("2026-06-22")],
      expected: { state: "after", remaining: 2, ofTaskId: water },
    },
    {
      name: "snooze lifts the due date",
      events: [done("2026-06-01"), done("2026-06-08"), done("2026-06-15"), snooze("2026-06-16", "2026-07-03", fertilize)],
      expected: { state: "due", on: date("2026-07-03"), overdueDays: 0 },
    },
    {
      name: "events of an unrelated task are not waterings",
      events: [done("2026-06-01", fertilize), done("2026-06-02", "other" as TaskId)],
      expected: { state: "after", remaining: 3, ofTaskId: water },
    },
  ];
  it.each(cases)("$name", ({ events, expected }) => {
    expect(nextDue(fert, events, settings, today)).toEqual(expected);
  });

  it("ignores parent completions before startDate", () => {
    const started = everyNth(2, { startDate: date("2026-06-10") });
    expect(nextDue(started, [done("2026-06-01"), done("2026-06-08"), done("2026-06-10")], settings, today)).toEqual({
      state: "after",
      remaining: 1,
      ofTaskId: water,
    });
  });
});

describe("snooze", () => {
  const today = date("2026-06-10");
  it.each([
    { name: "pushes a due task later", events: [done("2026-06-01"), snooze("2026-06-08", "2026-06-12")], on: "2026-06-12", overdue: 0 },
    { name: "earlier than the interval changes nothing", events: [done("2026-06-01"), snooze("2026-06-02", "2026-06-05")], on: "2026-06-08", overdue: 2 },
    {
      name: "the latest snooze date wins, even when logged first",
      events: [done("2026-06-01"), snooze("2026-06-08", "2026-06-20"), snooze("2026-06-09", "2026-06-15")],
      on: "2026-06-20",
      overdue: 0,
    },
    { name: "a done after the snooze ends it", events: [snooze("2026-06-01", "2026-06-30"), done("2026-06-05")], on: "2026-06-12", overdue: 0 },
    { name: "works on a never-done task", events: [snooze("2026-06-01", "2026-06-15")], on: "2026-06-15", overdue: 0 },
  ])("$name", ({ events, on, overdue }) => {
    expect(nextDue(afterDays(7), events, settings, today)).toEqual({ state: "due", on: date(on), overdueDays: overdue });
  });
});

describe("active_until", () => {
  it.each([
    ["ended yesterday", "2026-06-09", "inactive"],
    ["ends today", "2026-06-10", "due"],
    ["ends later", "2026-06-30", "due"],
    ["no end", null, "due"],
  ] as [string, string | null, string][])("%s", (_name, activeUntil, state) => {
    const task = afterDays(7, { activeUntil: activeUntil as LocalDate | null });
    expect(nextDue(task, [], settings, date("2026-06-10")).state).toBe(state);
  });

  it("applies to every_nth tasks too", () => {
    const task = everyNth(1, { activeUntil: date("2026-06-01") });
    expect(nextDue(task, [done("2026-06-02")], settings, date("2026-06-10"))).toEqual({ state: "inactive" });
  });
});

describe("dueWithin", () => {
  const today = date("2026-06-10");
  const a = afterDays(7, { id: "a" as TaskId });
  const b = afterDays(7, { id: "b" as TaskId });
  const c = afterDays(7, { id: "c" as TaskId, activeUntil: date("2026-06-01") });
  const d = afterDays(7, { id: "d" as TaskId });
  const events = [
    done("2026-06-01", "a" as TaskId), // due 06-08, overdue
    done("2026-06-07", "b" as TaskId), // due 06-14
    done("2026-06-09", "d" as TaskId), // due 06-16
  ];

  it("lists overdue and in-window tasks earliest first, and leaves out later, inactive and waiting ones", () => {
    const waiting = everyNth(2, { id: "w" as TaskId });
    const out = dueWithin([d, b, c, a, waiting], events, settings, today, 5);
    expect(out.map((x) => [x.task.id, x.due.on, x.due.overdueDays])).toEqual([
      ["a", "2026-06-08", 2],
      ["b", "2026-06-14", 0],
    ]);
  });

  it("includes the window's last day and nothing past it", () => {
    expect(dueWithin([a, b, d], events, settings, today, 6).map((x) => x.task.id)).toEqual(["a", "b", "d"]);
    expect(dueWithin([a, b, d], events, settings, today, 0).map((x) => x.task.id)).toEqual(["a"]);
  });
});

describe("dates", () => {
  it("adds days across month and year ends", () => {
    expect(addDays(date("2026-12-30"), 3)).toBe("2027-01-02");
    expect(addDays(date("2028-02-28"), 1)).toBe("2028-02-29");
  });
  it("converts an instant to the household day", () => {
    expect(localDateOf("2026-06-01T23:30:00.000Z" as Instant, "Europe/Berlin")).toBe("2026-06-02");
    expect(localDateOf("2026-06-01T23:30:00.000Z" as Instant, "America/Los_Angeles")).toBe("2026-06-01");
  });
});
