import { describe, expect, it } from "vitest";
import type { HomeResponse, TaskView } from "../../shared/api";
import type { Due } from "../../shared/care";
import type { Instant, LocalDate, Plant, PlantId, Room, RoomId, Task, TaskId } from "../../shared/model";
import { avatarHue } from "../../src/lib/avatar";
import { compactDate, longDate, onDay, untilDay } from "../../src/lib/format";
import { buildJournal, dueText, greeting, lede } from "../../src/lib/journal";
import { doneLabel } from "../../src/lib/kinds";

const today = "2026-12-16" as LocalDate; // a Wednesday
const at = "2026-01-01T00:00:00.000Z" as Instant;

const room: Room = { id: "r" as RoomId, name: "Kitchen", position: 1, createdAt: at };
const plant = (name: string): Plant => ({
  id: name as PlantId,
  roomId: room.id,
  name,
  species: null,
  appearance: null,
  notes: null,
  tags: [],
  care: {},
  iconKey: null,
  createdAt: at,
  archivedAt: null,
});
const task = (id: string, plantId: string, kind = "water", trigger: Task["trigger"] = { type: "after_days", days: 7 }): Task => ({
  id: id as TaskId,
  plantId: plantId as PlantId,
  kind,
  trigger,
  startDate: null,
  activeUntil: null,
  seasonOverride: null,
  createdAt: at,
  archivedAt: null,
});
const due = (on: string, overdueDays = 0): Due => ({ state: "due", on: on as LocalDate, overdueDays });
const view = (t: Task, d: Due): TaskView => ({ task: t, due: d });

const home = (plants: Record<string, TaskView[]>): HomeResponse => ({
  today,
  recentNotes: [],
  rooms: [{ room, plants: Object.entries(plants).map(([name, tasks]) => ({ plant: plant(name), tasks })) }],
});

const journalOf = (plants: Record<string, TaskView[]>) => buildJournal(home(plants));
const ledeOf = (plants: Record<string, TaskView[]>) => lede(journalOf(plants), today);

describe("greeting", () => {
  it.each([
    [5, "Good morning."],
    [11, "Good morning."],
    [12, "Good afternoon."],
    [17, "Good afternoon."],
    [18, "Good evening."],
    [2, "Good evening."],
  ])("%ih -> %s", (hour, text) => expect(greeting(hour)).toBe(text));
});

describe("lede", () => {
  it("names the one thirsty plant", () => {
    expect(ledeOf({ Basil: [view(task("b", "Basil"), due("2026-12-15", 1))], Fern: [view(task("f", "Fern"), due("2026-12-19"))] })).toBe(
      "Basil is thirsty. The rest are fine until Saturday.",
    );
  });

  it("counts several thirsty plants and names a date past the week", () => {
    expect(
      ledeOf({
        Basil: [view(task("b", "Basil"), due("2026-12-16"))],
        Fern: [view(task("f", "Fern"), due("2026-12-10", 6))],
        Zz: [view(task("z", "Zz"), due("2027-01-06"))],
      }),
    ).toBe("Two plants are thirsty. The rest are fine until Jan 6, 2027.");
  });

  it("uses the task kind's words for kinds other than water", () => {
    const fert = task("m-f", "Monstera", "fertilize");
    const repot = task("m-r", "Monstera", "repot");
    expect(ledeOf({ Monstera: [view(fert, due("2026-12-16")), view(repot, due("2026-12-16"))] })).toBe("Monstera needs fertilizing. Monstera needs repotting.");
    expect(ledeOf({ A: [view(task("a", "A", "mist"), due("2026-12-16"))], B: [view(task("b", "B", "mist"), due("2026-12-16"))] })).toBe(
      "Two plants need misting.",
    );
    expect(ledeOf({ A: [view(task("a", "A", "rotate"), due("2026-12-16"))], B: [view(task("b", "B", "rotate"), due("2026-12-16"))] })).toBe(
      "Two plants need rotate.",
    );
  });

  it("says water first and counts a plant once per kind", () => {
    expect(
      ledeOf({
        Monstera: [view(task("m-f", "Monstera", "fertilize"), due("2026-12-16")), view(task("m-w", "Monstera"), due("2026-12-16"))],
      }),
    ).toBe("Monstera is thirsty. Monstera needs fertilizing.");
  });

  it("points to the next plant when nothing is due", () => {
    expect(ledeOf({ Basil: [view(task("b", "Basil"), due("2026-12-20"))], Fern: [view(task("f", "Fern"), due("2026-12-17"))] })).toBe(
      "Nothing needs care today. Next up: Fern tomorrow.",
    );
    expect(ledeOf({ Basil: [view(task("b", "Basil"), due("2026-12-20"))] })).toBe("Nothing needs care today. Next up: Basil on Sunday.");
  });

  it("says only that nothing needs care when nothing is scheduled", () => {
    expect(ledeOf({ Basil: [] })).toBe("Nothing needs care today.");
  });
});

describe("buildJournal", () => {
  it("makes cards of overdue and today tasks and a coming-up row of the rest", () => {
    const j = journalOf({
      Basil: [view(task("b", "Basil"), due("2026-12-15", 1))],
      Fern: [view(task("f", "Fern"), due("2026-12-16"))],
      Lily: [view(task("l", "Lily"), due("2026-12-19"))],
    });
    expect(j.due.map((c) => c.task.id)).toEqual(["b", "f"]);
    expect(j.coming.map((c) => [c.plant.name, c.on, c.parts])).toEqual([["Lily", "2026-12-19", ["water"]]]);
  });

  it("folds an every_nth task into its plant's line", () => {
    const water = task("m-w", "Monstera");
    const feed = task("m-f", "Monstera", "fertilize", { type: "every_nth", n: 3, ofTaskId: water.id });
    const j = journalOf({
      Monstera: [view(feed, { state: "after", remaining: 2, ofTaskId: water.id }), view(water, due("2026-12-19"))],
    });
    expect(j.coming).toHaveLength(1);
    expect(j.coming[0]).toMatchObject({ on: "2026-12-19", parts: ["water", "feed in 2 waterings"] });
  });

  it("says 'with next watering' when one watering is left", () => {
    const water = task("m-w", "Monstera");
    const feed = task("m-f", "Monstera", "fertilize", { type: "every_nth", n: 3, ofTaskId: water.id });
    const j = journalOf({ Monstera: [view(feed, { state: "after", remaining: 1, ofTaskId: water.id }), view(water, due("2026-12-19"))] });
    expect(j.coming[0]?.parts).toEqual(["water", "feed with next watering"]);
  });

  it("gives an every_nth task its own undated row when its watering is a card today", () => {
    const water = task("m-w", "Monstera");
    const feed = task("m-f", "Monstera", "fertilize", { type: "every_nth", n: 3, ofTaskId: water.id });
    const j = journalOf({ Monstera: [view(feed, { state: "after", remaining: 1, ofTaskId: water.id }), view(water, due("2026-12-16"))] });
    expect(j.due.map((c) => c.task.id)).toEqual(["m-w"]);
    expect(j.coming).toMatchObject([{ on: null, parts: ["feed with next watering"] }]);
  });
});

describe("dueText", () => {
  const card = (kind: string, overdueDays: number) => {
    const [c] = journalOf({ P: [view(task("t", "P", kind), due(overdueDays ? "2026-12-10" : "2026-12-16", overdueDays))] }).due;
    return dueText(c!);
  };

  it.each([
    ["water", 0, "water today", false],
    ["water", 1, "thirsty since yesterday", true],
    ["water", 3, "thirsty for 3 days", true],
    ["fertilize", 0, "feed today", false],
    ["fertilize", 2, "feed, 2 days late", true],
    ["mist", 1, "mist, a day late", true],
  ])("%s, %i days late -> %s", (kind, days, text, late) => expect(card(kind, days)).toEqual({ text, late }));
});

describe("done button label", () => {
  it.each([
    ["water", "Watered"],
    ["Fertilize", "Fertilized"],
    ["mist", "Misted"],
    ["repot", "Repotted"],
    ["rotate", "Done"],
  ])("%s -> %s", (kind, label) => expect(doneLabel(kind)).toBe(label));
});

describe("date words", () => {
  it("writes the date line", () => {
    expect(longDate("2026-12-22" as LocalDate)).toBe("Tuesday, 22 December");
    expect(compactDate("2026-12-22" as LocalDate)).toBe("Tue, 22 Dec");
  });

  it.each([
    ["2026-12-17", "tomorrow", "until tomorrow"],
    ["2026-12-19", "on Saturday", "until Saturday"],
    ["2026-12-22", "on Tuesday", "until Tuesday"],
    ["2026-12-23", "on Dec 23", "until Dec 23"],
    ["2027-01-06", "on Jan 6, 2027", "until Jan 6, 2027"],
  ])("%s", (d, on, until) => {
    expect(onDay(d as LocalDate, today)).toBe(on);
    expect(untilDay(d as LocalDate, today)).toBe(until);
  });
});

describe("avatarHue", () => {
  it("is stable per plant and varies between plants", () => {
    expect(avatarHue("plant-basil")).toBe(avatarHue("plant-basil"));
    const hues = new Set(["plant-basil", "plant-fern", "plant-snake", "plant-lily", "plant-monstera", "plant-zz"].map(avatarHue));
    expect(hues.size).toBeGreaterThan(2);
  });
});
