import { describe, expect, it } from "vitest";
import type { Room, RoomId } from "../../shared/model";
import { ago, dueLabel } from "../../src/lib/format";
import { scaledSize } from "../../src/lib/image";
import { afterLabel, careKinds, kindIcon, triggerText } from "../../src/lib/kinds";
import { moveRoom } from "../../src/lib/rooms";

const d = (s: string) => s as never;
const today = d("2026-12-16");

describe("dueLabel", () => {
  it.each([
    ["2026-12-14", "2d late"],
    ["2026-12-15", "1d late"],
    ["2026-12-16", "Today"],
    ["2026-12-18", "Fri"],
    ["2026-12-23", "Wed"],
    ["2026-12-25", "Dec 25"],
    ["2027-01-03", "Jan 3, 2027"],
  ])("%s -> %s", (on, label) => expect(dueLabel(d(on), today)).toBe(label));
});

describe("kinds", () => {
  it("dresses known kinds and gives unknown ones the default", () => {
    expect(kindIcon("water")).toBe("💧");
    expect(kindIcon("mist")).toBe("💦");
    expect(kindIcon("Treat-Pests")).toBe("🐛");
    expect(kindIcon("rotate")).toBe("•");
    expect(kindIcon("constructor")).toBe("•");
  });

  it("names the counted kind in after-labels", () => {
    expect(afterLabel("water", 2)).toBe("after 2 waterings");
    expect(afterLabel("water", 1)).toBe("with next watering");
    expect(afterLabel("mist", 3)).toBe("after 3 mistings");
    expect(afterLabel("rotate", 3)).toBe("after 3 rotates");
    expect(afterLabel("repot", 1)).toBe("with next repotting");
  });
});

describe("triggerText", () => {
  it("says how a task repeats", () => {
    expect(triggerText({ type: "after_days", days: 7 }, "")).toBe("7 days after last done");
    expect(triggerText({ type: "after_days", days: 1 }, "")).toBe("1 day after last done");
    expect(triggerText({ type: "every_days", days: 7 }, "")).toBe("Every 7 days");
    expect(triggerText({ type: "every_days", days: 1 }, "")).toBe("Every day");
    expect(triggerText({ type: "every_nth", n: 3, ofTaskId: "w" as never }, "water")).toBe("Every 3rd watering");
    expect(triggerText({ type: "every_nth", n: 12, ofTaskId: "w" as never }, "water")).toBe("Every 12th watering");
    expect(triggerText({ type: "every_nth", n: 1, ofTaskId: "w" as never }, "water")).toBe("Every watering");
  });
});

describe("ago", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  it.each([
    ["2026-12-16T11:59:40Z", "just now"],
    ["2026-12-16T11:55:00Z", "5m ago"],
    ["2026-12-16T09:00:00Z", "3h ago"],
    ["2026-12-14T12:00:00Z", "2d ago"],
    ["2026-11-02T12:00:00Z", "Nov 2"],
  ])("%s -> %s", (at, label) => expect(ago(at, now)).toBe(label));
});

describe("moveRoom", () => {
  const room = (id: string, position: number): Room => ({ id: id as RoomId, name: id, position, createdAt: "2026-01-01T00:00:00.000Z" as never });
  const rooms = [room("a", 1), room("b", 2), room("c", 3)];

  it("swaps with the neighbour", () => {
    expect(moveRoom(rooms, "c" as RoomId, "up")).toEqual([
      { id: "c", position: 2 },
      { id: "b", position: 3 },
    ]);
  });
  it("does nothing at the ends", () => {
    expect(moveRoom(rooms, "a" as RoomId, "up")).toEqual([]);
    expect(moveRoom(rooms, "c" as RoomId, "down")).toEqual([]);
  });
  it("renumbers rooms that share a position so the move takes effect", () => {
    expect(moveRoom([room("a", 1), room("b", 1)], "b" as RoomId, "up")).toEqual([{ id: "a", position: 2 }]);
  });
});

describe("scaledSize", () => {
  it("shrinks landscape and portrait images to at most 1600px on the long side without upscaling", () => {
    expect(scaledSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(scaledSize(3000, 4000)).toEqual({ width: 1200, height: 1600 });
    expect(scaledSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe("careKinds", () => {
  it("lists task kinds once each in task order, then remarks no task uses", () => {
    expect(careKinds({ mist: "weekly", water: "gauge to opt" }, ["Water", "fertilize", "water"])).toEqual([
      { kind: "water", orphan: false },
      { kind: "fertilize", orphan: false },
      { kind: "mist", orphan: true },
    ]);
  });
});
