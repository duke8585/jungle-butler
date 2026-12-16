import { type Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import {
  EventCreateSchema,
  type HomeResponse,
  PlantCreateSchema,
  PlantPatchSchema,
  type PlantResponse,
  RoomCreateSchema,
  RoomPatchSchema,
  TaskCreateSchema,
  TaskPatchSchema,
} from "../shared/api";
import { nextDue } from "../shared/care";
import { localDateOf } from "../shared/date";
import {
  EventIdSchema,
  type Instant,
  type LocalDate,
  type PlantId,
  PlantIdSchema,
  RoomIdSchema,
  type Settings,
  TaskIdSchema,
  type Trigger,
} from "../shared/model";
import type { User } from "../shared/user";
import { type AuthEnv, authRoutes, PUBLIC_PATHS, renewSession, sessionUser, unauthenticated } from "./auth";
import { backfillIcons, generateIcon, generateIconLater } from "./icons";
import * as repo from "./repo";

/** AI is optional: without the binding (local dev, forks) plants simply keep their fallback avatar. */
export type Bindings = { ASSETS: Fetcher; DB: D1Database; PHOTOS: R2Bucket; AI?: Ai } & AuthEnv;
export type Env = { Bindings: Bindings; Variables: { user: User } };

class ApiError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 503,
    readonly code: string,
    message: string = code,
  ) {
    super(message);
  }
}

async function body<S extends z.ZodType>(c: Context<Env>, schema: S): Promise<z.infer<S>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) throw new ApiError(400, "invalid_body", z.prettifyError(parsed.error));
  return parsed.data;
}

const found = <T>(value: T | null, what: string): T => {
  if (value === null) throw new ApiError(404, `${what}_not_found`);
  return value;
};

const HISTORY_LIMIT = 100;
const JOURNAL_NOTES = 3;

/** A task of another plant (or itself) cannot be the thing an every_nth task counts. */
async function checkTrigger(db: D1Database, plantId: PlantId, selfId: string | null, trigger: Trigger | undefined): Promise<void> {
  if (trigger?.type !== "every_nth") return;
  const parent = await repo.getTask(db, trigger.ofTaskId);
  if (!parent || parent.plantId !== plantId || parent.id === selfId) throw new ApiError(400, "bad_of_task", "ofTaskId must be another task of the same plant");
}

/** `now` is injectable so tests control today and the event timestamps. */
export function createApp(now: () => Date = () => new Date()) {
  const app = new Hono<Env>().basePath("/api");

  /** The acting user comes from the session cookie, never from the client. */
  app.use("*", async (c, next) => {
    const user = await sessionUser(c.req.raw, c.env);
    if (!user) return c.json({ error: "auth_required" }, 401, { "cache-control": "no-store" });
    c.set("user", user);
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: err.code, message: err.message }, err.status as ContentfulStatusCode);
    if (/UNIQUE constraint/.test(err.message)) return c.json({ error: "conflict", message: "That name is already taken" }, 409);
    console.error(err);
    return c.json({ error: "internal", message: err.message }, 500);
  });

  app.get("/me", (c) => c.json({ user: c.get("user") }));

  const stamp = (): Instant => now().toISOString() as Instant;
  const archivedAt = (archived: boolean | undefined): Instant | null | undefined => (archived === undefined ? undefined : archived ? stamp() : null);

  /** The settings and today's date in the household's timezone, computed once per request at the edge. */
  const clock = async (db: D1Database): Promise<{ settings: Settings; today: LocalDate }> => {
    const settings = await repo.getSettings(db);
    return { settings, today: localDateOf(now(), settings.timezone) };
  };

  app.get("/home", async (c) => {
    const db = c.env.DB;
    const [{ settings, today }, rooms, plants, tasks, events, notes] = await Promise.all([
      clock(db),
      repo.listRooms(db),
      repo.listPlants(db),
      repo.listActiveTasks(db),
      repo.listCareEvents(db),
      repo.recentNotes(db, JOURNAL_NOTES),
    ]);
    return c.json({
      today,
      rooms: rooms.map((room) => ({
        room,
        plants: plants
          .filter((p) => p.roomId === room.id)
          .map((plant) => ({
            plant,
            tasks: tasks.filter((t) => t.plantId === plant.id).map((task) => ({ task, due: nextDue(task, events, settings, today) })),
          })),
      })),
      recentNotes: notes.flatMap((event) => {
        const plant = plants.find((p) => p.id === event.plantId);
        return plant ? [{ event, plant }] : [];
      }),
    } satisfies HomeResponse);
  });

  app.get("/plants/:id", async (c) => {
    const db = c.env.DB;
    const id = PlantIdSchema.parse(c.req.param("id"));
    const [{ settings, today }, plant, tasks, events, history] = await Promise.all([
      clock(db),
      repo.getPlant(db, id),
      repo.listActiveTasks(db, id),
      repo.listCareEvents(db, id),
      repo.timeline(db, id, HISTORY_LIMIT),
    ]);
    return c.json({
      today,
      plant: found(plant, "plant"),
      tasks: tasks.map((task) => ({ task, due: nextDue(task, events, settings, today) })),
      timeline: history,
    } satisfies PlantResponse);
  });

  app.get("/plants/:id/icon", async (c) => {
    const plant = found(await repo.getPlant(c.env.DB, PlantIdSchema.parse(c.req.param("id"))), "plant");
    const object = plant.iconKey ? await c.env.PHOTOS.get(plant.iconKey) : null;
    if (!object) throw new ApiError(404, "icon_not_found");
    // The URL carries the key as ?v=, so a new icon is a new URL and the old one may be cached for good.
    return new Response(object.body, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable" } });
  });

  app.post("/plants/:id/icon", async (c) => {
    const id = PlantIdSchema.parse(c.req.param("id"));
    const result = await generateIcon(c.env, id, "replace");
    if (result.status === "skipped") throw new ApiError(404, "plant_not_found");
    if (result.status === "unavailable") throw new ApiError(503, "icon_unavailable", `Could not draw an icon right now (${result.reason}). Try again later.`);
    return c.json({ plant: found(await repo.getPlant(c.env.DB, id), "plant") });
  });

  app.post("/icons/backfill", async (c) => c.json(await backfillIcons(c.env, await repo.listPlants(c.env.DB))));

  app.post("/events", async (c) => {
    const db = c.env.DB;
    const input = await body(c, EventCreateSchema);
    const { today } = await clock(db);
    if (!(await repo.getPlant(db, input.plantId))) throw new ApiError(400, "unknown_plant");
    if (input.taskId) {
      const task = await repo.getTask(db, input.taskId);
      if (!task || task.plantId !== input.plantId) throw new ApiError(400, "unknown_task", "taskId is not a task of that plant");
      if (task.archivedAt) throw new ApiError(409, "task_archived");
    }
    if (input.kind === "snooze" && input.snoozeUntil <= today) throw new ApiError(400, "snooze_in_past", "snoozeUntil must be after today");
    return c.json({ event: await repo.insertEvent(db, stamp(), c.get("user"), input) }, 201);
  });

  app.delete("/events/:id", async (c) => {
    if (!(await repo.deleteEvent(c.env.DB, EventIdSchema.parse(c.req.param("id"))))) throw new ApiError(404, "event_not_found");
    return c.body(null, 204);
  });

  app.post("/rooms", async (c) => {
    const input = await body(c, RoomCreateSchema);
    return c.json({ room: await repo.createRoom(c.env.DB, stamp(), input) }, 201);
  });

  app.patch("/rooms/:id", async (c) => {
    const patch = await body(c, RoomPatchSchema);
    return c.json({ room: found(await repo.updateRoom(c.env.DB, RoomIdSchema.parse(c.req.param("id")), patch), "room") });
  });

  app.post("/plants", async (c) => {
    const db = c.env.DB;
    const input = await body(c, PlantCreateSchema);
    if (!(await repo.getRoom(db, input.roomId))) throw new ApiError(400, "unknown_room");
    const plant = await repo.createPlant(db, stamp(), input);
    generateIconLater((p) => c.executionCtx.waitUntil(p), c.env, plant.id);
    return c.json({ plant }, 201);
  });

  app.patch("/plants/:id", async (c) => {
    const db = c.env.DB;
    const { archived, ...patch } = await body(c, PlantPatchSchema);
    if (patch.roomId && !(await repo.getRoom(db, patch.roomId))) throw new ApiError(400, "unknown_room");
    const id = PlantIdSchema.parse(c.req.param("id"));
    return c.json({ plant: found(await repo.updatePlant(db, id, { ...patch, archivedAt: archivedAt(archived) }), "plant") });
  });

  app.post("/tasks", async (c) => {
    const db = c.env.DB;
    const input = await body(c, TaskCreateSchema);
    if (!(await repo.getPlant(db, input.plantId))) throw new ApiError(400, "unknown_plant");
    await checkTrigger(db, input.plantId, null, input.trigger);
    return c.json({ task: await repo.createTask(db, stamp(), input) }, 201);
  });

  app.patch("/tasks/:id", async (c) => {
    const db = c.env.DB;
    const id = TaskIdSchema.parse(c.req.param("id"));
    const { archived, ...patch } = await body(c, TaskPatchSchema);
    const current = found(await repo.getTask(db, id), "task");
    await checkTrigger(db, current.plantId, id, patch.trigger);
    return c.json({ task: found(await repo.updateTask(db, id, { ...patch, archivedAt: archivedAt(archived) }), "task") });
  });

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  return app;
}

const app = createApp();

/**
 * Everything that is not OAuth or MCP (see index.ts). Login covers the static assets too
 * (assets.run_worker_first: true). /api goes to Hono and everything else to the assets binding,
 * which still applies the SPA fallback (deep links get index.html).
 */
export const appHandler = {
  async fetch(req, env, ctx) {
    const handled = await authRoutes(req, env);
    if (handled) return handled;
    const { pathname } = new URL(req.url);
    if (pathname === "/api" || pathname.startsWith("/api/")) return renewSession(req, env, await app.fetch(req, env, ctx));
    if (PUBLIC_PATHS.has(pathname)) return env.ASSETS.fetch(req);
    if (await sessionUser(req, env)) return renewSession(req, env, await env.ASSETS.fetch(req));
    return unauthenticated(req);
  },
} satisfies ExportedHandler<Bindings>;
