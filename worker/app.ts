import { type Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import {
  EventCreateSchema,
  type MeResponse,
  PlantCreateSchema,
  PlantPatchSchema,
  RoomCreateSchema,
  RoomPatchSchema,
  SettingsPatchSchema,
  type SettingsResponse,
  TaskCreateSchema,
  TaskPatchSchema,
} from "../shared/api";
import { EventIdSchema, PhotoIdSchema, PlantIdSchema, RoomIdSchema, TaskIdSchema } from "../shared/model";
import type { User } from "../shared/user";
import { type AuthEnv, authRoutes, linkedProviders, PUBLIC_PATHS, renewSession, sessionInfo, sessionUser, unauthenticated } from "./auth";
import { backfillIcons } from "./icons";
import * as repo from "./repo";
import * as service from "./service";
import type { AuthProvider } from "./session";

/** AI is optional: without the binding (local dev, forks) plants simply keep their fallback avatar. */
export type Bindings = {
  ASSETS: Fetcher;
  DB: D1Database;
  PHOTOS: R2Bucket;
  AI?: Ai;
  /** Optional link to the source repository, shown as a GitHub icon in the top bar (wrangler.jsonc vars). */
  REPO_URL?: string;
} & AuthEnv;
export type Env = { Bindings: Bindings; Variables: { user: User; provider: AuthProvider | null } };

async function body<S extends z.ZodType>(c: Context<Env>, schema: S): Promise<z.infer<S>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) throw new service.ServiceError(400, "invalid_body", z.prettifyError(parsed.error));
  return parsed.data;
}

async function readPhotoForm(c: Context<Env>): Promise<{ upload: service.PhotoUpload; form: FormData }> {
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new service.ServiceError(400, "invalid_body", "Expected multipart form data.");
  const file = form.get("file");
  if (!(file instanceof Blob)) throw new service.ServiceError(400, "missing_file", "Missing image file.");
  return {
    upload: { bytes: new Uint8Array(await file.arrayBuffer()), width: Number(form.get("width")), height: Number(form.get("height")) },
    form,
  };
}

/** `now` is injectable so tests control today and the event timestamps. */
export function createApp(now: () => Date = () => new Date()) {
  const app = new Hono<Env>().basePath("/api");

  /** The acting user comes from the session cookie, never from the client. */
  app.use("*", async (c, next) => {
    const info = await sessionInfo(c.req.raw, c.env);
    if (!info) return c.json({ error: "auth_required" }, 401, { "cache-control": "no-store" });
    c.set("user", info.user);
    c.set("provider", info.provider);
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof service.ServiceError) return c.json({ error: err.code, message: err.message }, err.status as ContentfulStatusCode);
    console.error(err);
    return c.json({ error: "internal", message: err.message }, 500);
  });

  app.get("/me", (c) => {
    const user = c.get("user");
    return c.json({
      user,
      provider: c.get("provider"),
      linkedProviders: linkedProviders(c.env, user),
      repoUrl: c.env.REPO_URL || null,
    } satisfies MeResponse);
  });
  app.get("/home", async (c) => c.json(await service.getHome(c.env.DB, now)));
  app.get("/settings", async (c) => c.json({ settings: await service.getSettings(c.env.DB) } satisfies SettingsResponse));
  app.patch("/settings", async (c) =>
    c.json({ settings: await service.updateSettings(c.env.DB, await body(c, SettingsPatchSchema)) } satisfies SettingsResponse),
  );
  app.get("/archived", async (c) => c.json(await service.getArchivedPlants(c.env.DB)));
  app.get("/plants/:id", async (c) => c.json(await service.getPlantDetail(c.env.DB, PlantIdSchema.parse(c.req.param("id")), now)));

  app.get("/plants/:id/icon", async (c) => {
    const { object } = await service.getPlantIconObject(c.env, PlantIdSchema.parse(c.req.param("id")));
    // The URL carries the key as ?v=, so a new icon is a new URL and the old one may be cached for good.
    return new Response(object.body, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable" } });
  });

  app.post("/plants/:id/icon", async (c) => c.json({ plant: await service.redrawPlantIcon(c.env, PlantIdSchema.parse(c.req.param("id"))) }));
  app.post("/icons/backfill", async (c) => c.json(await backfillIcons(c.env, await repo.listPlants(c.env.DB))));

  app.post("/events", async (c) => c.json({ event: await service.createEvent(c.env.DB, now, c.get("user"), await body(c, EventCreateSchema)) }, 201));

  app.delete("/events/:id", async (c) => {
    await service.removeEvent(c.env, EventIdSchema.parse(c.req.param("id")));
    return c.body(null, 204);
  });

  app.post("/plants/:id/photos", async (c) => {
    const plantId = PlantIdSchema.parse(c.req.param("id"));
    const { upload, form } = await readPhotoForm(c);
    const rawNote = form.get("note");
    const rawTaskId = form.get("taskId");
    const note = typeof rawNote === "string" ? rawNote : null;
    const taskId = typeof rawTaskId === "string" && rawTaskId.trim() ? TaskIdSchema.parse(rawTaskId.trim()) : null;
    return c.json(await service.createPhotoNote(c.env, now, c.get("user"), { plantId, taskId, note, upload }), 201);
  });

  app.post("/events/:id/photos", async (c) => {
    const { upload } = await readPhotoForm(c);
    return c.json({ photo: await service.addEventPhoto(c.env, now, EventIdSchema.parse(c.req.param("id")), upload) }, 201);
  });

  app.get("/photos/:id", async (c) => {
    const { object, mimeType } = await service.getPhotoObject(c.env, PhotoIdSchema.parse(c.req.param("id")));
    return new Response(object.body, {
      headers: {
        "content-type": mimeType,
        "cache-control": "private, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  });

  app.delete("/photos/:id", async (c) => {
    await service.removePhoto(c.env, PhotoIdSchema.parse(c.req.param("id")));
    return c.body(null, 204);
  });

  app.post("/rooms", async (c) => c.json({ room: await service.createRoom(c.env.DB, now, await body(c, RoomCreateSchema)) }, 201));
  app.patch("/rooms/:id", async (c) =>
    c.json({ room: await service.patchRoom(c.env.DB, RoomIdSchema.parse(c.req.param("id")), await body(c, RoomPatchSchema)) }),
  );

  app.post("/plants", async (c) =>
    c.json({ plant: await service.createPlant(c.env, (p) => c.executionCtx.waitUntil(p), now, await body(c, PlantCreateSchema)) }, 201),
  );
  app.patch("/plants/:id", async (c) =>
    c.json({ plant: await service.patchPlant(c.env.DB, now, PlantIdSchema.parse(c.req.param("id")), await body(c, PlantPatchSchema)) }),
  );

  app.post("/tasks", async (c) => c.json({ task: await service.createTask(c.env.DB, now, await body(c, TaskCreateSchema)) }, 201));
  app.patch("/tasks/:id", async (c) =>
    c.json({ task: await service.patchTask(c.env.DB, now, TaskIdSchema.parse(c.req.param("id")), await body(c, TaskPatchSchema)) }),
  );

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
