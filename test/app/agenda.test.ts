import { describe, expect, it } from "vitest";
import type { HomeResponse, TaskView } from "../../shared/api";
import type { Due } from "../../shared/care";
import type { Instant, LocalDate, Plant, PlantId, Room, RoomId, Task, TaskId } from "../../shared/model";
import { buildAgenda } from "../../src/lib/agenda";

const today = "2026-12-16" as LocalDate;
const at = "2026-01-01T00:00:00.000Z" as Instant;

const room = (id: string, position: number): Room => ({ id: id as RoomId, name: id, position, createdAt: at });
const plant = (id: string, roomId: string): Plant => ({
  id: id as PlantId,
  roomId: roomId as RoomId,
  name: id,
  species: null,
  appearance: null,
  notes: null,
  tags: [],
  care: {},
  iconKey: null,
  createdAt: at,
  archivedAt: null,
});
const task = (id: string, plantId: string, kind = "water"): Task => ({
  id: id as TaskId,
  plantId: plantId as PlantId,
  kind,
  trigger: { type: "after_days", days: 7 },
  startDate: null,
  activeUntil: null,
  seasonOverride: null,
  createdAt: at,
  archivedAt: null,
});
const due = (on: string, overdueDays = 0): Due => ({ state: "due", on: on as LocalDate, overdueDays });

type Spec = [plant: string, room: string, tasks: TaskView[]];
const home = (rooms: Room[], specs: Spec[]): HomeResponse => ({
  today,
  recentNotes: [],
  rooms: rooms.map((r) => ({
    room: r,
    plants: specs.filter(([, roomId]) => roomId === r.id).map(([p, roomId, tasks]) => ({ plant: plant(p, roomId), tasks })),
  })),
});

const ids = (h: HomeResponse) => buildAgenda(h).map((g) => [g.id, g.rows.map((r) => r.task.id)]);

describe("buildAgenda", () => {
  const rooms = [room("kitchen", 1), room("bath", 2)];

  it("buckets by due date and hides empty groups", () => {
    const h = home(rooms, [
      ["fern", "bath", [{ task: task("fern-w", "fern"), due: due("2026-12-14", 2) }]],
      ["basil", "kitchen", [{ task: task("basil-w", "basil"), due: due("2026-12-16") }]],
      ["lily", "kitchen", [{ task: task("lily-w", "lily"), due: due("2026-12-23") }]],
      ["snake", "bath", [{ task: task("snake-w", "snake"), due: due("2026-12-24") }]],
    ]);
    expect(ids(h)).toEqual([
      ["overdue", ["fern-w"]],
      ["today", ["basil-w"]],
      ["week", ["lily-w"]],
      ["later", ["snake-w"]],
    ]);
  });

  it("orders by date, then room position, then plant name", () => {
    const h = home(rooms, [
      ["zed", "kitchen", [{ task: task("zed-w", "zed"), due: due("2026-12-16") }]],
      ["ann", "kitchen", [{ task: task("ann-w", "ann"), due: due("2026-12-16") }]],
      ["bea", "bath", [{ task: task("bea-w", "bea"), due: due("2026-12-16") }]],
      ["cy", "bath", [{ task: task("cy-w", "cy"), due: due("2026-12-17") }]],
    ]);
    expect(buildAgenda(h)[0]?.rows.map((r) => r.task.id)).toEqual(["ann-w", "zed-w", "bea-w"]);
  });

  it("puts every_nth tasks that wait on another task last under Later, with the counted kind", () => {
    const fert = { ...task("m-f", "m", "fertilize"), trigger: { type: "every_nth" as const, n: 3, ofTaskId: "m-w" as TaskId } };
    const h = home(rooms, [
      [
        "m",
        "kitchen",
        [
          { task: fert, due: { state: "after", remaining: 2, ofTaskId: "m-w" as TaskId } },
          { task: task("m-w", "m"), due: due("2026-12-27") },
        ],
      ],
    ]);
    const later = buildAgenda(h)[0]!;
    expect(later.id).toBe("later");
    expect(later.rows.map((r) => r.task.id)).toEqual(["m-w", "m-f"]);
    expect(later.rows[1]).toMatchObject({ state: "after", remaining: 2, ofKind: "water" });
  });

  it("skips inactive tasks", () => {
    const h = home(rooms, [["x", "kitchen", [{ task: task("x-w", "x"), due: { state: "inactive" } }]]]);
    expect(buildAgenda(h)).toEqual([]);
  });
});
