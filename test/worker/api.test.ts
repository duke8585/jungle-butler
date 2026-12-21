import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { User } from "../../shared/user";
import { createApp } from "../../worker/app";
import { DESCRIBE_MODEL, ICON_MODEL } from "../../worker/icons";
import { authedRequest, fakeD1, fakeR2, type StoredObject, TEST_LOGINS, TEST_SECRET } from "./fakes";

let now: Date;
let sqlite: DatabaseSync;
let env: Record<string, unknown>;
let objects: Map<string, StoredObject>;
let background: Promise<unknown>[];
let app: ReturnType<typeof createApp>;

/** December: winter, so a 7-day task is due 11 days after the last care. */
const DEC_16 = "2026-12-16T09:00:00.000Z";

beforeEach(() => {
  const db = fakeD1(resolve(import.meta.dirname, "../../migrations"));
  sqlite = db.sqlite;
  sqlite.exec("UPDATE settings SET timezone = 'Europe/Berlin'");
  background = [];
  const r2 = fakeR2();
  objects = r2.objects;
  env = { DB: db.d1, PHOTOS: r2.r2, ASSETS: {} as Fetcher, SESSION_SECRET: TEST_SECRET, LOGINS: TEST_LOGINS };
  now = new Date(DEC_16);
  app = createApp(() => now);
});

// biome-ignore lint/suspicious/noExplicitAny: response bodies are asserted on, not typed
type Json = any;

async function api(method: string, path: string, body?: unknown, as: User | null = "alex"): Promise<{ status: number; json: Json }> {
  const init: RequestInit = { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) };
  const ctx = { waitUntil: (p: Promise<unknown>) => background.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext;
  const res = await app.fetch(await authedRequest(`https://jb.example/api${path}`, { ...init, as }), env as never, ctx);
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

const create = async (path: string, body: unknown): Promise<Json> => {
  const res = await api("POST", path, body);
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return Object.values(res.json)[0];
};

const afterDays = (plantId: string, days: number, kind = "water") => create("/tasks", { plantId, kind, trigger: { type: "after_days", days } });

/** A kitchen with a monstera that has a 7-day water task and a fertilize task every 3rd watering. */
async function household() {
  const room = await create("/rooms", { name: "Living room" });
  const plant = await create("/plants", { roomId: room.id, name: "Monstera", species: "Monstera deliciosa" });
  const water = await afterDays(plant.id, 7);
  const fertilize = await create("/tasks", { plantId: plant.id, kind: "fertilize", trigger: { type: "every_nth", n: 3, ofTaskId: water.id } });
  return { room, plant, water, fertilize };
}

const home = async () => (await api("GET", "/home")).json;
const dueOf = async (plantId: string, taskId: string) => (await api("GET", `/plants/${plantId}`)).json.tasks.find((t: Json) => t.task.id === taskId).due;

describe("session", () => {
  it.each([
    ["GET", "/home"],
    ["POST", "/events"],
    ["GET", "/plants/x"],
  ])("%s %s needs a login", async (method, path) => {
    expect((await api(method, path, method === "POST" ? {} : undefined, null)).status).toBe(401);
  });
});

describe("GET /home recentNotes", () => {
  const addNote = async (plantId: string, note: string, minute: number, as: User = "alex") => {
    now = new Date(Date.parse(DEC_16) + minute * 60_000);
    const res = await api("POST", "/events", { kind: "note", plantId, note }, as);
    expect(res.status).toBe(201);
  };

  it("lists the newest three notes of the household newest first, each with its plant", async () => {
    const { plant, water } = await household();
    const basil = await create("/plants", { roomId: plant.roomId, name: "Basil" });
    await addNote(plant.id, "first", 1);
    await addNote(basil.id, "second", 2, "sam");
    await addNote(plant.id, "third", 3);
    await addNote(basil.id, "fourth", 4);
    now = new Date(Date.parse(DEC_16) + 5 * 60_000);
    await api("POST", "/events", { kind: "done", plantId: plant.id, taskId: water.id });

    const { recentNotes } = await home();
    expect(recentNotes.map((n: Json) => [n.event.note, n.event.by, n.plant.name])).toEqual([
      ["fourth", "alex", "Basil"],
      ["third", "alex", "Monstera"],
      ["second", "sam", "Basil"],
    ]);
  });

  it("is empty without notes and leaves out notes of archived plants", async () => {
    const { plant } = await household();
    expect((await home()).recentNotes).toEqual([]);
    await addNote(plant.id, "hello", 1);
    await api("PATCH", `/plants/${plant.id}`, { archived: true });
    expect((await home()).recentNotes).toEqual([]);
  });
});

describe("GET /home", () => {
  it("lists rooms by position with their plants, archived plants left out", async () => {
    const hall = await create("/rooms", { name: "Hallway", position: 20 });
    const kitchen = await create("/rooms", { name: "Kitchen", position: 10 });
    await create("/rooms", { name: "Office", position: 30 });
    const basil = await create("/plants", { roomId: kitchen.id, name: "Basil" });
    const fern = await create("/plants", { roomId: hall.id, name: "Fern" });
    await api("PATCH", `/plants/${fern.id}`, { archived: true });
    await afterDays(basil.id, 3);

    const { today, rooms } = await home();
    expect(today).toBe("2026-12-16");
    expect(rooms.map((r: Json) => [r.room.name, r.plants.map((p: Json) => p.plant.name)])).toEqual([
      ["Kitchen", ["Basil"]],
      ["Hallway", []],
      ["Office", []],
    ]);
  });

  it("reports a never-done task as due today", async () => {
    const { water, fertilize } = await household();
    const [{ plants }] = (await home()).rooms;
    expect(plants[0].tasks).toEqual([
      {
        task: expect.objectContaining({ id: water.id, kind: "water", trigger: { type: "after_days", days: 7 }, startDate: "2026-12-16" }),
        due: { state: "due", on: "2026-12-16", overdueDays: 0 },
      },
      { task: expect.objectContaining({ id: fertilize.id, startDate: "2026-12-16" }), due: { state: "after", remaining: 3, ofTaskId: water.id } },
    ]);
  });

  it("uses the household timezone for today", async () => {
    now = new Date("2026-06-01T23:30:00.000Z");
    expect((await home()).today).toBe("2026-06-02");
  });

  it("leaves out archived tasks", async () => {
    const { plant, water } = await household();
    await api("PATCH", `/tasks/${water.id}`, { archived: true });
    const tasks = (await api("GET", `/plants/${plant.id}`)).json.tasks;
    expect(tasks.map((t: Json) => t.task.kind)).toEqual(["fertilize"]);
  });
});

describe("events", () => {
  it("a done event is recorded as the session user and moves the due date by the winter interval", async () => {
    const { plant, water, fertilize } = await household();
    const posted = await api("POST", "/events", { plantId: plant.id, taskId: water.id, kind: "done" }, "sam");
    expect(posted.status).toBe(201);
    expect(posted.json.event).toMatchObject({ kind: "done", by: "sam", at: DEC_16, taskId: water.id });

    const detail = (await api("GET", `/plants/${plant.id}`)).json;
    expect(detail.timeline.map((e: Json) => [e.kind, e.by])).toEqual([["done", "sam"]]);
    expect(detail.tasks[0].due).toEqual({ state: "due", on: "2026-12-27", overdueDays: 0 });
    expect(detail.tasks[1]).toEqual({ task: expect.objectContaining({ id: fertilize.id }), due: { state: "after", remaining: 2, ofTaskId: water.id } });
  });

  it("refuses a body that names the user", async () => {
    const { plant, water } = await household();
    const res = await api("POST", "/events", { plantId: plant.id, taskId: water.id, kind: "done", by: "sam" });
    expect(res.status).toBe(400);
  });

  it("a skip restarts the interval but does not count as a watering", async () => {
    const { plant, water } = await household();
    await api("POST", "/events", { plantId: plant.id, taskId: water.id, kind: "skip", note: "still wet" });
    expect(await dueOf(plant.id, water.id)).toMatchObject({ on: "2026-12-27" });
    expect((await api("GET", `/plants/${plant.id}`)).json.tasks[1].due).toMatchObject({ remaining: 3 });
  });

  it("a snooze pushes the due date, and must be in the future", async () => {
    const { plant, water } = await household();
    expect((await api("POST", "/events", { plantId: plant.id, taskId: water.id, kind: "snooze", snoozeUntil: "2026-12-16" })).status).toBe(400);
    expect((await api("POST", "/events", { plantId: plant.id, taskId: water.id, kind: "snooze", snoozeUntil: "2026-12-19" })).status).toBe(201);
    expect(await dueOf(plant.id, water.id)).toEqual({ state: "due", on: "2026-12-19", overdueDays: 0 });
  });

  it("a note belongs to the plant alone", async () => {
    const { plant } = await household();
    const res = await api("POST", "/events", { plantId: plant.id, kind: "note", note: "new leaf unfurling" });
    expect(res.json.event).toMatchObject({ kind: "note", taskId: null, note: "new leaf unfurling" });
  });

  it.each([
    ["a done without a task", (p: Json) => ({ plantId: p.plant.id, kind: "done" })],
    ["a snooze without a date", (p: Json) => ({ plantId: p.plant.id, taskId: p.water.id, kind: "snooze" })],
    ["a done carrying a snooze date", (p: Json) => ({ plantId: p.plant.id, taskId: p.water.id, kind: "done", snoozeUntil: "2026-12-30" })],
    ["a note without text", (p: Json) => ({ plantId: p.plant.id, kind: "note" })],
    ["an unknown kind", (p: Json) => ({ plantId: p.plant.id, taskId: p.water.id, kind: "water" })],
    ["an unknown plant", (p: Json) => ({ plantId: "nope", taskId: p.water.id, kind: "done" })],
  ])("rejects %s", async (_name, build) => {
    const h = await household();
    expect((await api("POST", "/events", build(h))).status).toBe(400);
  });

  it("rejects a task that belongs to another plant, or is archived", async () => {
    const { room, plant, water } = await household();
    const other = await create("/plants", { roomId: room.id, name: "Pothos" });
    expect((await api("POST", "/events", { plantId: other.id, taskId: water.id, kind: "done" })).status).toBe(400);
    await api("PATCH", `/tasks/${water.id}`, { archived: true });
    expect((await api("POST", "/events", { plantId: plant.id, taskId: water.id, kind: "done" })).status).toBe(409);
  });

  it("DELETE removes the event and the due date goes back", async () => {
    const { plant, water } = await household();
    const { json } = await api("POST", "/events", { plantId: plant.id, taskId: water.id, kind: "done" });
    expect((await api("DELETE", `/events/${json.event.id}`)).status).toBe(204);
    expect(await dueOf(plant.id, water.id)).toEqual({ state: "due", on: "2026-12-16", overdueDays: 0 });
    expect((await api("DELETE", `/events/${json.event.id}`)).status).toBe(404);
  });
});

describe("GET /plants/:id", () => {
  it("returns the timeline newest first, capped at 100", async () => {
    const { plant } = await household();
    for (let i = 0; i < 105; i++) {
      now = new Date(Date.parse(DEC_16) + i * 60_000);
      await api("POST", "/events", { plantId: plant.id, kind: "note", note: `n${i}` });
    }
    const { timeline } = (await api("GET", `/plants/${plant.id}`)).json;
    expect(timeline).toHaveLength(100);
    expect([timeline[0].note, timeline[99].note]).toEqual(["n104", "n5"]);
  });

  it("is 404 for an unknown plant", async () => {
    expect((await api("GET", "/plants/nope")).status).toBe(404);
  });
});

describe("every_nth fertilizing", () => {
  it("is due once the third watering is done, and counting restarts after fertilizing", async () => {
    const { plant, water, fertilize } = await household();
    for (const day of [1, 2, 3]) {
      now = new Date(Date.parse(DEC_16) + day * 86_400_000);
      await api("POST", "/events", { plantId: plant.id, taskId: water.id, kind: "done" });
    }
    expect(await dueOf(plant.id, fertilize.id)).toEqual({ state: "due", on: "2026-12-19", overdueDays: 0 });

    await api("POST", "/events", { plantId: plant.id, taskId: fertilize.id, kind: "done" });
    now = new Date(Date.parse(DEC_16) + 5 * 86_400_000);
    await api("POST", "/events", { plantId: plant.id, taskId: water.id, kind: "done" });
    expect(await dueOf(plant.id, fertilize.id)).toEqual({ state: "after", remaining: 2, ofTaskId: water.id });
  });
});

describe("rooms, plants and tasks", () => {
  it("room names are unique", async () => {
    await create("/rooms", { name: "Kitchen" });
    expect((await api("POST", "/rooms", { name: "Kitchen" })).status).toBe(409);
  });

  it("a new room goes last, a PATCH renames and reorders", async () => {
    const a = await create("/rooms", { name: "A" });
    const b = await create("/rooms", { name: "B" });
    expect(b.position).toBeGreaterThan(a.position);
    const patched = await api("PATCH", `/rooms/${b.id}`, { name: "B2", position: 0 });
    expect(patched.json.room).toMatchObject({ name: "B2", position: 0 });
    expect((await home()).rooms.map((r: Json) => r.room.name)).toEqual(["B2", "A"]);
  });

  it("moves a plant to another room and archives and restores it", async () => {
    const { plant } = await household();
    const bath = await create("/rooms", { name: "Bathroom" });
    expect((await api("PATCH", `/plants/${plant.id}`, { roomId: bath.id, notes: "  likes light " })).json.plant).toMatchObject({
      roomId: bath.id,
      notes: "likes light",
    });
    expect((await api("PATCH", `/plants/${plant.id}`, { archivedAt: "2020-01-01T00:00:00.000Z" })).status).toBe(400);
    expect((await api("PATCH", `/plants/${plant.id}`, { archived: true })).json.plant.archivedAt).toBe(DEC_16);
    expect((await home()).rooms.flatMap((r: Json) => r.plants)).toEqual([]);
    expect((await api("GET", "/archived")).json.plants).toEqual([{ plant: expect.objectContaining({ id: plant.id, name: "Monstera" }), roomName: "Bathroom" }]);
    expect((await api("PATCH", `/plants/${plant.id}`, { archived: false })).json.plant.archivedAt).toBeNull();
    expect((await api("GET", "/archived")).json.plants).toEqual([]);
    expect((await home()).rooms.flatMap((r: Json) => r.plants)).toHaveLength(1);
  });

  it("a blank species clears it", async () => {
    const { plant } = await household();
    expect((await api("PATCH", `/plants/${plant.id}`, { species: " " })).json.plant.species).toBeNull();
  });

  it("changes a task's trigger, startDate and its season override", async () => {
    const { plant, water } = await household();
    await api("POST", "/events", { plantId: plant.id, taskId: water.id, kind: "done" });
    const res = await api("PATCH", `/tasks/${water.id}`, { trigger: { type: "after_days", days: 10 }, seasonOverride: { winter: 1 } });
    expect(res.json.task).toMatchObject({ trigger: { type: "after_days", days: 10 }, seasonOverride: { winter: 1 } });
    expect(await dueOf(plant.id, water.id)).toMatchObject({ on: "2026-12-26" });

    // Fixed schedule every_days keeps the rhythm from startDate even when done late.
    const mist = await create("/tasks", {
      plantId: plant.id,
      kind: "mist",
      trigger: { type: "every_days", days: 7 },
      startDate: "2026-12-16",
      seasonOverride: { winter: 1 },
    });
    expect(mist).toMatchObject({ kind: "mist", trigger: { type: "every_days", days: 7 }, startDate: "2026-12-16" });
    now = new Date("2026-12-20T09:00:00.000Z");
    await api("POST", "/events", { plantId: plant.id, taskId: mist.id, kind: "done" });
    expect(await dueOf(plant.id, mist.id)).toEqual({ state: "due", on: "2026-12-23", overdueDays: 0 });
  });

  it("supports a future startDate on a new task and clearing it via PATCH", async () => {
    const { plant } = await household();
    const mist = await create("/tasks", { plantId: plant.id, kind: "mist", trigger: { type: "after_days", days: 5 }, startDate: "2026-12-22" });
    expect(mist.startDate).toBe("2026-12-22");
    expect(await dueOf(plant.id, mist.id)).toEqual({ state: "due", on: "2026-12-22", overdueDays: 0 });
    const cleared = await api("PATCH", `/tasks/${mist.id}`, { startDate: null });
    expect(cleared.json.task.startDate).toBeNull();
    expect(await dueOf(plant.id, mist.id)).toEqual({ state: "due", on: "2026-12-16", overdueDays: 0 });
  });

  it.each([
    ["POST", "/rooms", { name: " " }],
    ["POST", "/plants", { roomId: "nope", name: "X" }],
    ["POST", "/tasks", { plantId: "nope", kind: "water", trigger: { type: "every_days", days: 7 } }],
  ])("%s %s rejects bad input", async (method, path, body) => {
    expect((await api(method, path, body)).status).toBe(400);
  });

  it("rejects an unusable trigger", async () => {
    const { room, plant, water } = await household();
    const other = await create("/plants", { roomId: room.id, name: "Pothos" });
    const bad = [
      { type: "every_days", days: 0 },
      { type: "every_days", days: 1.5 },
      { type: "every_nth", n: 2 },
      { type: "every_nth", n: 2, ofTaskId: "nope" },
    ];
    for (const trigger of bad) expect((await api("POST", "/tasks", { plantId: plant.id, kind: "x", trigger })).status).toBe(400);
    expect((await api("POST", "/tasks", { plantId: other.id, kind: "x", trigger: { type: "every_nth", n: 2, ofTaskId: water.id } })).status).toBe(400);
    expect((await api("PATCH", `/tasks/${water.id}`, { trigger: { type: "every_nth", n: 2, ofTaskId: water.id } })).status).toBe(400);
  });

  it("PATCH needs something to change and a known id", async () => {
    const { room } = await household();
    expect((await api("PATCH", `/rooms/${room.id}`, {})).status).toBe(400);
    expect((await api("PATCH", "/rooms/nope", { name: "X" })).status).toBe(404);
    expect((await api("PATCH", "/plants/nope", { name: "X" })).status).toBe(404);
    expect((await api("PATCH", "/tasks/nope", { kind: "X" })).status).toBe(404);
  });
});

describe("GET /plants/:id/icon", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  it("needs a login", async () => {
    expect((await api("GET", "/plants/x/icon", undefined, null)).status).toBe(401);
  });

  it("is 404 while the plant has no icon, and for an unknown plant", async () => {
    const { plant } = await household();
    expect((await api("GET", `/plants/${plant.id}/icon`)).status).toBe(404);
    expect((await api("GET", "/plants/nope/icon")).status).toBe(404);
  });

  it("serves the stored image with a long-lived cache header", async () => {
    const { plant } = await household();
    objects.set("icons/p/v1.jpg", { bytes: JPEG, contentType: "image/jpeg" });
    sqlite.prepare("UPDATE plants SET icon_key = ? WHERE id = ?").run("icons/p/v1.jpg", plant.id);
    const res = await app.fetch(await authedRequest(`https://jb.example/api/plants/${plant.id}/icon?v=icons/p/v1.jpg`), env as never);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
    expect((await api("GET", `/plants/${plant.id}`)).json.plant.iconKey).toBe("icons/p/v1.jpg");
  });
});

describe("plant icons", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const JPEG_2 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);
  const b64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
  const said = (content: string) => ({ choices: [{ message: { content } }] });
  type ModelCall = (input: unknown) => Promise<unknown>;
  let describeRun: Mock<ModelCall>;
  let run: Mock<(model: string, input: unknown) => Promise<unknown>>;
  let draw: Mock<ModelCall>;

  beforeEach(() => {
    describeRun = vi.fn<ModelCall>(async () => said("Large split leaves on thick stems."));
    draw = vi.fn<ModelCall>(async () => ({ image: b64(JPEG) }));
    run = vi.fn((model: string, input: unknown) => (model === DESCRIBE_MODEL ? describeRun(input) : draw(input)));
    env.AI = { run };
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  const iconKeyOf = async (plantId: string) => (await api("GET", `/plants/${plantId}`)).json.plant.iconKey as string | null;
  const plantOf = async (plantId: string) => (await api("GET", `/plants/${plantId}`)).json.plant;
  const drain = () => Promise.all(background.splice(0));
  const promptsDrawn = () =>
    Promise.all(
      draw.mock.calls.map(async ([input]) => {
        const { body, contentType } = (input as { multipart: { body: ReadableStream; contentType: string } }).multipart;
        return (await new Response(body, { headers: { "content-type": contentType } }).formData()).get("prompt");
      }),
    );

  it("describes a new plant once, stores the description and draws from species and description", async () => {
    const room = await create("/rooms", { name: "Hall" });
    const monstera = await create("/plants", { roomId: room.id, name: "Big one (Fensterblatt)", species: "Monstera deliciosa", notes: "In a red pot." });
    const basil = await create("/plants", { roomId: room.id, name: "Basil" });
    await drain();

    expect(run).toHaveBeenCalledWith(DESCRIBE_MODEL, expect.objectContaining({ messages: expect.any(Array) }));
    expect(JSON.stringify(describeRun.mock.calls[0])).toContain("Notes: In a red pot.");
    expect(run).toHaveBeenCalledWith(ICON_MODEL, expect.objectContaining({ multipart: expect.any(Object) }));
    const prompts = await promptsDrawn();
    expect(prompts).toContainEqual(
      "Cute flat vector sticker illustration of one Big one (Monstera deliciosa) houseplant. Large split leaves on thick stems. Clean thick outlines, the plant's true colours, centered, plain warm cream background, no text, no shadow",
    );
    expect(prompts).toContainEqual(expect.stringContaining("of one Basil houseplant."));
    for (const plant of [monstera, basil]) {
      const stored = await plantOf(plant.id);
      expect(stored.appearance).toBe("Large split leaves on thick stems.");
      expect(stored.iconKey).toMatch(new RegExp(`^icons/${plant.id}/[0-9a-f]{8}\\.jpg$`));
      expect(objects.get(stored.iconKey)?.bytes).toEqual(JPEG);
      expect(objects.get(stored.iconKey)?.contentType).toBe("image/jpeg");
    }
  });

  it("draws from the species alone when the description fails, and leaves the appearance empty", async () => {
    describeRun.mockRejectedValueOnce(new Error("boom"));
    const room = await create("/rooms", { name: "Hall" });
    const plant = await create("/plants", { roomId: room.id, name: "Ivy", species: "Hedera helix" });
    await drain();
    expect(await promptsDrawn()).toEqual([expect.stringContaining("of one Ivy (Hedera helix) houseplant. Clean thick outlines")]);
    expect((await plantOf(plant.id)).appearance).toBeNull();
    expect(await iconKeyOf(plant.id)).not.toBeNull();
  });

  it("New icon keeps an edited appearance, and an emptied one is described again", async () => {
    const { plant } = await household();
    await drain();
    await api("PATCH", `/plants/${plant.id}`, { appearance: "Tiny cactus in a blue cup" });
    describeRun.mockClear();
    await api("POST", `/plants/${plant.id}/icon`);
    expect(describeRun).not.toHaveBeenCalled();
    expect((await promptsDrawn()).at(-1)).toContain("houseplant. Tiny cactus in a blue cup. Clean");

    await api("PATCH", `/plants/${plant.id}`, { appearance: "" });
    describeRun.mockResolvedValueOnce(said("Round grey pads."));
    await api("POST", `/plants/${plant.id}/icon`);
    expect(describeRun).toHaveBeenCalledTimes(1);
    expect((await plantOf(plant.id)).appearance).toBe("Round grey pads.");
  });

  it("creates the plant even when the model throws or returns no image", async () => {
    const room = await create("/rooms", { name: "Hall" });
    draw.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({});
    const a = await create("/plants", { roomId: room.id, name: "A" });
    const b = await create("/plants", { roomId: room.id, name: "B" });
    await drain();
    expect(await iconKeyOf(a.id)).toBeNull();
    expect(await iconKeyOf(b.id)).toBeNull();
    expect(objects.size).toBe(0);
  });

  it("creates the plant without an AI binding", async () => {
    env.AI = undefined;
    const room = await create("/rooms", { name: "Hall" });
    const plant = await create("/plants", { roomId: room.id, name: "A" });
    await drain();
    expect(await iconKeyOf(plant.id)).toBeNull();
  });

  it("does not redraw when the name or species changes", async () => {
    const { plant } = await household();
    await drain();
    const before = await iconKeyOf(plant.id);
    await api("PATCH", `/plants/${plant.id}`, { name: "Renamed", species: "Other" });
    await drain();
    expect(await iconKeyOf(plant.id)).toBe(before);
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it("POST /plants/:id/icon replaces the icon and deletes the old object", async () => {
    const { plant } = await household();
    await drain();
    const first = (await iconKeyOf(plant.id)) as string;
    draw.mockResolvedValueOnce({ image: b64(JPEG_2) });

    const res = await api("POST", `/plants/${plant.id}/icon`);
    expect(res.status).toBe(200);
    const second = res.json.plant.iconKey as string;
    expect(second).not.toBe(first);
    expect(objects.has(first)).toBe(false);
    expect(objects.get(second)?.bytes).toEqual(JPEG_2);
    expect([...objects.keys()]).toEqual([second]);
  });

  it("POST /plants/:id/icon keeps the old icon and says 503 when the model fails", async () => {
    const { plant } = await household();
    await drain();
    const first = (await iconKeyOf(plant.id)) as string;
    draw.mockResolvedValueOnce({});
    const res = await api("POST", `/plants/${plant.id}/icon`);
    expect(res.status).toBe(503);
    expect(res.json.error).toBe("icon_unavailable");
    expect(await iconKeyOf(plant.id)).toBe(first);
    expect(objects.has(first)).toBe(true);
  });

  it("POST /plants/:id/icon is 404 for an unknown plant and needs a login", async () => {
    expect((await api("POST", "/plants/nope/icon")).status).toBe(404);
    expect((await api("POST", "/plants/nope/icon", undefined, null)).status).toBe(401);
  });

  it("POST /icons/backfill draws for active plants without an icon or appearance and counts the rest", async () => {
    const room = await create("/rooms", { name: "Hall" });
    const have = await create("/plants", { roomId: room.id, name: "Has" });
    await drain();
    run.mockClear();
    const a = await create("/plants", { roomId: room.id, name: "Ada" });
    const b = await create("/plants", { roomId: room.id, name: "Bob" });
    const gone = await create("/plants", { roomId: room.id, name: "Gone" });
    await api("PATCH", `/plants/${gone.id}`, { archived: true });
    await drain();
    sqlite.exec("UPDATE plants SET icon_key = NULL WHERE name IN ('Ada', 'Bob', 'Gone')");
    objects.clear();
    draw.mockClear();
    draw.mockResolvedValueOnce({ image: b64(JPEG) }).mockResolvedValueOnce({});

    const res = await api("POST", "/icons/backfill");
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ generated: 1, unavailable: 1, skipped: 1 });
    expect(draw).toHaveBeenCalledTimes(2);
    expect(await iconKeyOf(have.id)).not.toBeNull();
    expect(await iconKeyOf(a.id)).not.toBeNull();
    expect(await iconKeyOf(b.id)).toBeNull();
    expect(await iconKeyOf(gone.id)).toBeNull();
  });

  it("POST /icons/backfill needs a login", async () => {
    expect((await api("POST", "/icons/backfill", undefined, null)).status).toBe(401);
  });
});

describe("timeline photos", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 5, 6]);

  async function upload(path: string, fields: { file?: Blob; width?: number; height?: number; note?: string; taskId?: string }, as: User | null = "sam") {
    const form = new FormData();
    if (fields.file) form.append("file", fields.file, "pic.jpg");
    if (fields.width !== undefined) form.append("width", String(fields.width));
    if (fields.height !== undefined) form.append("height", String(fields.height));
    if (fields.note !== undefined) form.append("note", fields.note);
    if (fields.taskId !== undefined) form.append("taskId", fields.taskId);
    const ctx = { waitUntil: (p: Promise<unknown>) => background.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext;
    const res = await app.fetch(await authedRequest(`https://jb.example/api${path}`, { method: "POST", body: form, as }), env as never, ctx);
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  }

  it("uploads a photo note (with or without text), attaches extra photos, serves them privately and cleans R2 on event delete", async () => {
    const { plant } = await household();
    const res = await upload(`/plants/${plant.id}/photos`, { file: new Blob([JPEG], { type: "image/jpeg" }), width: 1200, height: 900, note: "Fresh leaf" });
    expect(res.status).toBe(201);
    expect(res.json.event).toMatchObject({ kind: "note", by: "sam", note: "Fresh leaf" });
    expect(res.json.photo).toMatchObject({ eventId: res.json.event.id, width: 1200, height: 900, bytes: JPEG.byteLength });

    const second = await upload(`/events/${res.json.event.id}/photos`, { file: new Blob([PNG], { type: "image/png" }), width: 400, height: 300 });
    expect(second.status).toBe(201);

    // Served privately with immutable cache & nosniff
    const unauth = await app.fetch(await authedRequest(`https://jb.example/api/photos/${res.json.photo.id}`, { as: null }), env as never);
    expect(unauth.status).toBe(401);
    const imgRes = await app.fetch(await authedRequest(`https://jb.example/api/photos/${res.json.photo.id}`), env as never);
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get("content-type")).toBe("image/jpeg");
    expect(imgRes.headers.get("cache-control")).toContain("immutable");
    expect(imgRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await imgRes.arrayBuffer())).toEqual(JPEG);

    // Appears in plant detail and home recentNotes
    const detail = (await api("GET", `/plants/${plant.id}`)).json;
    expect(detail.photos.map((p: Json) => p.id)).toEqual([res.json.photo.id, second.json.photo.id]);
    const h = await home();
    expect(h.recentNotes[0].photos.map((p: Json) => p.id)).toEqual([res.json.photo.id, second.json.photo.id]);

    // Deleting one photo removes its R2 object
    expect((await api("DELETE", `/photos/${second.json.photo.id}`)).status).toBe(204);
    expect(objects.size).toBe(1);

    // Deleting the event cascades the remaining photo row and deletes its R2 object
    expect((await api("DELETE", `/events/${res.json.event.id}`)).status).toBe(204);
    expect(objects.size).toBe(0);
    expect((await api("GET", `/photos/${res.json.photo.id}`)).status).toBe(404);
  });

  it("allows photo-only notes with no text and rejects spoofed non-image uploads", async () => {
    const { plant } = await household();
    const photoOnly = await upload(`/plants/${plant.id}/photos`, { file: new Blob([JPEG], { type: "image/jpeg" }), width: 800, height: 600 });
    expect(photoOnly.status).toBe(201);
    expect(photoOnly.json.event.note).toBeNull();

    const htmlSpoof = await upload(`/plants/${plant.id}/photos`, {
      file: new Blob([new TextEncoder().encode("<script>alert(1)</script>")], { type: "image/jpeg" }),
      width: 800,
      height: 600,
    });
    expect(htmlSpoof.status).toBe(400);
    expect(htmlSpoof.json.error).toBe("unsupported_media_type");

    const badDim = await upload(`/plants/${plant.id}/photos`, { file: new Blob([JPEG], { type: "image/jpeg" }), width: 0, height: 600 });
    expect(badDim.status).toBe(400);
  });
});

describe("household seasons", () => {
  it("reads the seasons and changes them for every due date", async () => {
    expect((await api("GET", "/settings")).json).toEqual({
      settings: { timezone: "Europe/Berlin", winterMonths: [1, 2, 3, 10, 11, 12], factors: { summer: 1, winter: 1.5 } },
    });
    const { plant, water } = await household();
    await api("POST", "/events", { kind: "done", plantId: plant.id, taskId: water.id });
    // December is winter: 7 days x 1.5 rounds to 11.
    expect(await dueOf(plant.id, water.id)).toMatchObject({ on: "2026-12-27" });

    const winter2x = await api("PATCH", "/settings", { factors: { winter: 2 } });
    expect(winter2x.json.settings.factors).toEqual({ summer: 1, winter: 2 });
    expect(await dueOf(plant.id, water.id)).toMatchObject({ on: "2026-12-30" });

    // Winter from November to February, given in any order: stored sorted and deduplicated.
    const novFeb = await api("PATCH", "/settings", { winterMonths: [12, 11, 2, 1, 1] });
    expect(novFeb.json.settings.winterMonths).toEqual([1, 2, 11, 12]);
    expect(await dueOf(plant.id, water.id)).toMatchObject({ on: "2026-12-30" });

    // Without December in winter the summer factor applies.
    await api("PATCH", "/settings", { winterMonths: [1, 2] });
    expect(await dueOf(plant.id, water.id)).toMatchObject({ on: "2026-12-23" });
  });

  it.each([
    [{}, "nothing to change"],
    [{ factors: { winter: 0 } }, "a winter pause"],
    [{ winterMonths: [13] }, "a month that does not exist"],
    [{ timezone: "UTC" }, "the timezone, which is set at deploy time"],
  ] as [object, string][])("rejects %j: %s", async (body) => {
    expect((await api("PATCH", "/settings", body)).status).toBe(400);
  });
});

describe("plant care remarks", () => {
  it("start empty, key by task kind in any case, drop blank remarks and replace as a whole", async () => {
    const { room, plant } = await household();
    expect(plant.care).toEqual({});
    const cared = await create("/plants", { roomId: room.id, name: "Aglaonema", care: { " Water ": "refill after min shows 2-3 days", mist: "  " } });
    expect(cared.care).toEqual({ water: "refill after min shows 2-3 days" });

    const patched = await api("PATCH", `/plants/${cared.id}`, { care: { fertilize: "~2 ml/L" } });
    expect(patched.json.plant.care).toEqual({ fertilize: "~2 ml/L" });
    expect((await api("GET", `/plants/${cared.id}`)).json.plant.care).toEqual({ fertilize: "~2 ml/L" });
    expect((await api("PATCH", `/plants/${cared.id}`, { care: {} })).json.plant.care).toEqual({});
  });

  it("rejects a remark that is not text", async () => {
    const { plant } = await household();
    expect((await api("PATCH", `/plants/${plant.id}`, { care: { water: 3 } })).status).toBe(400);
  });
});

describe("plant tags", () => {
  it("start empty and are stored once each, in a fixed order", async () => {
    const { room, plant } = await household();
    expect(plant.tags).toEqual([]);
    const tagged = await create("/plants", { roomId: room.id, name: "Calathea", tags: ["near-radiator", "tropical", "near-radiator"] });
    expect(tagged.tags).toEqual(["tropical", "near-radiator"]);

    const patched = await api("PATCH", `/plants/${tagged.id}`, { tags: ["succulent"] });
    expect(patched.json.plant.tags).toEqual(["succulent"]);
    expect((await api("GET", `/plants/${tagged.id}`)).json.plant.tags).toEqual(["succulent"]);
    expect((await api("PATCH", `/plants/${tagged.id}`, { tags: [] })).json.plant.tags).toEqual([]);
  });

  it.each([
    [["tropical", "succulent"], "two care types"],
    [["fern"], "a tag outside the fixed set"],
  ])("rejects %j: %s", async (tags) => {
    const { plant } = await household();
    expect((await api("PATCH", `/plants/${plant.id}`, { tags })).status).toBe(400);
  });
});
