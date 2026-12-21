/**
 * The MCP tools. One McpServer per request (stateless), bound to the user the OAuth grant names.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  EventCreateSchema,
  PlantCreateSchema,
  PlantPatchSchema,
  RoomCreateSchema,
  RoomPatchSchema,
  SettingsPatchSchema,
  TaskCreateSchema,
  TaskPatchSchema,
} from "../shared/api";
import {
  CARE_TAGS,
  EventIdSchema,
  LocalDateSchema,
  MonthSchema,
  PhotoIdSchema,
  PLACE_TAGS,
  PlantIdSchema,
  PlantTagSchema,
  RoomIdSchema,
  SeasonFactorSchema,
  SeasonOverrideSchema,
  TaskIdSchema,
  TriggerSchema,
} from "../shared/model";
import type { User } from "../shared/user";
import type { IconEnv } from "./icons";
import * as service from "./service";

export type McpContext = {
  user: User;
  members: readonly User[];
  env: IconEnv;
  waitUntil: (p: Promise<unknown>) => void;
  origin: string;
  now?: () => Date;
};

type ContentItem = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
type ToolResult = {
  content: ContentItem[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

const ok = (data: Record<string, unknown>): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data });
const fail = (message: string): ToolResult => ({ isError: true, content: [{ type: "text", text: message }] });

const READ = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

const plantUrl = (origin: string, id: string): string => `${origin}/plants/${encodeURIComponent(id)}`;
const addPhotoUrl = (origin: string, id: string): string => `${plantUrl(origin, id)}?photo=1`;

/** Drop undefined keys so strict Zod schemas only see what the caller actually sent. */
const defined = <T extends Record<string, unknown>>(obj: T): Record<string, unknown> =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function runTool(fn: () => Promise<ToolResult> | ToolResult): Promise<ToolResult> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof service.ServiceError) return fail(`${err.code}: ${err.message}`);
    if (err instanceof z.ZodError) return fail(`invalid_input: ${z.prettifyError(err)}`);
    throw err;
  }
}

export function createJungleServer({ user, members, env, waitUntil, origin, now = () => new Date() }: McpContext): McpServer {
  const server = new McpServer(
    { name: "jungle-butler", version: "1.0.0" },
    {
      instructions: [
        `jungle-butler is a household plant care reminder. You act as ${user}; every logged event is attributed to ${user}.`,
        "Call list_plants to see existing rooms and plants, or list_due to check what needs care now or soon.",
        "When adding plants (e.g. during a room walk), create the plant with upsert_plant (which starts generating its sticker icon and returns its app url and addPhotoUrl), then add care tasks with upsert_task. Share the addPhotoUrl so the user can snap or pick a photo in one tap.",
        "Task triggers: after_days (N days after last done/skip, best for watering), every_days (fixed schedule every N days from startDate), every_nth (every Nth completion of another task on the same plant, e.g. fertilize with every 3rd watering).",
        "Seasons: get_settings / update_settings read and change which months are winter and the household summer/winter factors that stretch after_days and every_days intervals; every_nth follows its parent task, so fertilizing as every_nth of watering stretches with it. upsert_task seasonOverride replaces the household factor for one task.",
        `Plant tags (upsert_plant tags) are informational and do not change due dates: at most one care type (${CARE_TAGS.join(", ")}) plus placement (${PLACE_TAGS.join(", ")}).`,
      ].join(" "),
    },
  );

  server.registerTool(
    "whoami",
    {
      description: "The household member you act as, and every member of the household.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    () => ok({ user, members }),
  );

  server.registerTool(
    "list_plants",
    {
      description:
        "List all rooms (including empty rooms), their active plants, care tasks with computed next due dates, and recent household notes. Set includeArchived=true to also include archived plants.",
      inputSchema: z.object({
        includeArchived: z.boolean().optional().describe("When true, also returns archivedPlants so they can be inspected or restored."),
      }),
      annotations: READ,
    },
    ({ includeArchived }) =>
      runTool(async () => {
        const [home, archived] = await Promise.all([service.getHome(env.DB, now), includeArchived ? service.getArchivedPlants(env.DB) : null]);
        return ok({
          today: home.today,
          rooms: home.rooms.map(({ room, plants }) => ({
            room,
            plants: plants.map(({ plant, tasks }) => ({ plant, url: plantUrl(origin, plant.id), tasks })),
          })),
          recentNotes: home.recentNotes,
          ...(archived ? { archivedPlants: archived.plants.map(({ plant, roomName }) => ({ plant, roomName, url: plantUrl(origin, plant.id) })) } : {}),
        });
      }),
  );

  server.registerTool(
    "list_due",
    {
      description:
        "List care tasks due within the given number of days (default 0: overdue and due today), earliest/most overdue first. Uses the same due logic as the app and reminders.",
      inputSchema: z.object({
        days: z.number().int().min(0).max(365).optional().describe("Days ahead to include. 0 = overdue and today (default), 7 = this week."),
      }),
      annotations: READ,
    },
    ({ days }) =>
      runTool(async () => {
        const result = await service.getDue(env.DB, now, days ?? 0);
        return ok({
          today: result.today,
          windowDays: result.windowDays,
          items: result.items.map(({ room, plant, task, due }) => ({
            roomId: room.id,
            roomName: room.name,
            plantId: plant.id,
            plantName: plant.name,
            plantUrl: plantUrl(origin, plant.id),
            task,
            due,
          })),
        });
      }),
  );

  server.registerTool(
    "plant_timeline",
    {
      description: "Show one plant's details, its active care tasks with next due dates, and its event timeline newest first.",
      inputSchema: z.object({
        plantId: z.string().min(1).describe("The plant id."),
        limit: z.number().int().min(1).max(200).optional().describe("Max timeline entries to return (default 100)."),
      }),
      annotations: READ,
    },
    ({ plantId, limit }) =>
      runTool(async () => {
        const detail = await service.getPlantDetail(env.DB, PlantIdSchema.parse(plantId), now, limit ?? service.HISTORY_LIMIT);
        return ok({ ...detail, url: plantUrl(origin, detail.plant.id) });
      }),
  );

  server.registerTool(
    "log_event",
    {
      description:
        "Record a care event (done, skip, snooze, or note) attributed to the logged-in user. Done/skip/snooze require taskId; snooze requires snoozeUntil (YYYY-MM-DD strictly after today); note requires note text.",
      inputSchema: z.object({
        plantId: z.string().min(1).describe("The plant id."),
        kind: z.enum(["done", "skip", "snooze", "note"]).describe("Event kind."),
        taskId: z.string().min(1).optional().describe("Required for done, skip, and snooze; optional for note."),
        snoozeUntil: LocalDateSchema.optional().describe("YYYY-MM-DD strictly after today. Required for snooze."),
        note: z.string().optional().describe("Required for note; optional comment for done, skip, or snooze."),
      }),
      annotations: WRITE,
    },
    (args) =>
      runTool(async () => {
        const input = EventCreateSchema.parse(defined(args));
        const event = await service.createEvent(env.DB, now, user, input);
        return ok({ event });
      }),
  );

  server.registerTool(
    "delete_event",
    {
      description: "Delete a timeline event by id (to fix a mistake). Due dates recalculate without it.",
      inputSchema: z.object({
        eventId: z.string().min(1).describe("The event id to delete."),
      }),
      annotations: DESTRUCTIVE,
    },
    ({ eventId }) =>
      runTool(async () => {
        await service.removeEvent(env, EventIdSchema.parse(eventId));
        return ok({ deleted: true, eventId });
      }),
  );

  server.registerTool(
    "upsert_room",
    {
      description: "Create a new room (omit id) or rename/reorder an existing room (provide id). Room names are unique.",
      inputSchema: z.object({
        id: z.string().min(1).optional().describe("Existing room id to update. Omit to create a new room."),
        name: z.string().optional().describe("Room name (required when creating)."),
        position: z.number().int().optional().describe("Display order position."),
      }),
      annotations: WRITE,
    },
    ({ id, ...rest }) =>
      runTool(async () => {
        const payload = defined(rest);
        const room = id
          ? await service.patchRoom(env.DB, RoomIdSchema.parse(id), RoomPatchSchema.parse(payload))
          : await service.createRoom(env.DB, now, RoomCreateSchema.parse(payload));
        return ok({ room });
      }),
  );

  server.registerTool(
    "upsert_plant",
    {
      description:
        "Create a plant (omit id) or edit/archive/restore an existing plant (provide id). Creating a plant starts generating its sticker icon in the background and returns its app url.",
      inputSchema: z.object({
        id: z.string().min(1).optional().describe("Existing plant id to update. Omit to create a new plant."),
        roomId: z.string().min(1).optional().describe("Room id (required when creating)."),
        name: z.string().optional().describe("Plant name (required when creating)."),
        species: z.string().nullable().optional().describe("Species name, e.g. 'Monstera deliciosa'. Pass null or blank to clear."),
        notes: z.string().nullable().optional().describe("General notes about the plant. Pass null or blank to clear."),
        tags: z
          .array(PlantTagSchema)
          .optional()
          .describe(
            `The plant's full tag list, replacing the current one; [] clears it. At most one care type (${CARE_TAGS.join(", ")}) plus placement tags (${PLACE_TAGS.join(", ")}). Informational only.`,
          ),
        care: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'How this plant wants each task kind done, keyed by the task kind as its tasks spell it, e.g. {"water": "gauge to opt, refill after min shows 2-3 days", "fertilize": "~2 ml/L Nov-Feb"}. Replaces the whole map; a blank remark drops that kind, {} clears all. Shown on that kind\'s cards in the app. Keep schedules in tasks (e.g. every_nth) and general notes in notes.',
          ),
        appearance: z
          .string()
          .nullable()
          .optional()
          .describe(
            "What the plant looks like, in plain visual words (leaf shape and colours, growth habit, pot or glass), max ~45 words. The icon is drawn from it. Null or blank clears it, and the next icon describes the plant again from name, species and notes.",
          ),
        archived: z.boolean().optional().describe("Only when updating: true archives the plant, false restores it."),
      }),
      annotations: WRITE,
    },
    ({ id, ...rest }) =>
      runTool(async () => {
        const payload = defined(rest);
        const plant = id
          ? await service.patchPlant(env.DB, now, PlantIdSchema.parse(id), PlantPatchSchema.parse(payload))
          : await service.createPlant(env, waitUntil, now, PlantCreateSchema.parse(payload));
        return ok({ plant, url: plantUrl(origin, plant.id), addPhotoUrl: addPhotoUrl(origin, plant.id) });
      }),
  );

  server.registerTool(
    "upsert_task",
    {
      description:
        "Create a care task on a plant (omit id) or edit/archive/restore an existing task (provide id). Common kinds: water, fertilize, mist, repot, treat-pests (or any custom text). Triggers: after_days (days after last done/skip), every_days (fixed schedule from startDate), every_nth (every Nth completion of another task on the same plant). startDate defaults to today when creating.",
      inputSchema: z.object({
        id: z.string().min(1).optional().describe("Existing task id to update. Omit to create a new task."),
        plantId: z.string().min(1).optional().describe("Plant id (required when creating)."),
        kind: z.string().optional().describe("Task kind: water, fertilize, mist, repot, treat-pests, or custom (required when creating)."),
        trigger: TriggerSchema.optional().describe("When the task repeats (required when creating)."),
        startDate: LocalDateSchema.nullable().optional().describe("YYYY-MM-DD start date (defaults to today when creating)."),
        activeUntil: LocalDateSchema.nullable().optional().describe("YYYY-MM-DD optional end date for temporary care series."),
        seasonOverride: SeasonOverrideSchema.nullable().optional().describe("Optional per-task summer/winter season multiplier override."),
        archived: z.boolean().optional().describe("Only when updating: true removes the task from active care, false restores it."),
      }),
      annotations: WRITE,
    },
    ({ id, ...rest }) =>
      runTool(async () => {
        const payload = defined(rest);
        const task = id
          ? await service.patchTask(env.DB, now, TaskIdSchema.parse(id), TaskPatchSchema.parse(payload))
          : await service.createTask(env.DB, now, TaskCreateSchema.parse(payload));
        return ok({ task });
      }),
  );

  server.registerTool(
    "get_settings",
    {
      description:
        "The household's seasons: timezone, winterMonths (1-12, every other month is summer) and factors {summer, winter} that multiply after_days and every_days intervals.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    () => runTool(async () => ok({ settings: await service.getSettings(env.DB) })),
  );

  server.registerTool(
    "update_settings",
    {
      description:
        "Change the household's seasons for everyone. winterMonths replaces the whole list (e.g. [11, 12, 1, 2] for November to February). factors multiply day-based intervals: 1.5 in winter turns water every 10 days into every 15 days. Pass only what changes.",
      inputSchema: z.object({
        winterMonths: z.array(MonthSchema).max(12).optional().describe("Months 1-12 that count as winter. [] means no winter."),
        factors: z
          .object({
            summer: SeasonFactorSchema.optional().describe("Summer multiplier, usually 1."),
            winter: SeasonFactorSchema.optional().describe("Winter multiplier, e.g. 1.5. Above 0; there is no winter pause."),
          })
          .optional(),
      }),
      annotations: WRITE,
    },
    (args) => runTool(async () => ok({ settings: await service.updateSettings(env.DB, SettingsPatchSchema.parse(defined(args))) })),
  );

  server.registerTool(
    "get_photo",
    {
      description: "Fetch one timeline photo by id as MCP image content. Use plant_timeline first to get photo ids.",
      inputSchema: z.object({
        photoId: z.string().min(1).describe("The photo id from plant_timeline."),
      }),
      annotations: READ,
    },
    ({ photoId }) =>
      runTool(async () => {
        const { photo, object, mimeType } = await service.getPhotoObject(env, PhotoIdSchema.parse(photoId));
        const bytes = new Uint8Array(await object.arrayBuffer());
        return {
          content: [
            { type: "image", data: bytesToBase64(bytes), mimeType },
            { type: "text", text: JSON.stringify({ photo }) },
          ],
        };
      }),
  );

  server.registerTool(
    "get_plant_icon",
    {
      description: "Fetch a plant's generated sticker icon as an image.",
      inputSchema: z.object({
        plantId: z.string().min(1).describe("The plant id."),
      }),
      annotations: READ,
    },
    ({ plantId }) =>
      runTool(async () => {
        const { plant, object } = await service.getPlantIconObject(env, PlantIdSchema.parse(plantId));
        const bytes = new Uint8Array(await object.arrayBuffer());
        return {
          content: [
            { type: "image", data: bytesToBase64(bytes), mimeType: "image/jpeg" },
            { type: "text", text: JSON.stringify({ plantId: plant.id, name: plant.name, iconKey: plant.iconKey }) },
          ],
        };
      }),
  );

  server.registerTool(
    "redraw_plant_icon",
    {
      description:
        "Draw a fresh sticker icon for a plant via Workers AI from its species and appearance, replacing the previous icon. To fix a wrong-looking icon, first correct the appearance with upsert_plant, then redraw.",
      inputSchema: z.object({
        plantId: z.string().min(1).describe("The plant id."),
      }),
      annotations: WRITE,
    },
    ({ plantId }) =>
      runTool(async () => {
        const plant = await service.redrawPlantIcon(env, PlantIdSchema.parse(plantId));
        return ok({ plant, url: plantUrl(origin, plant.id), addPhotoUrl: addPhotoUrl(origin, plant.id) });
      }),
  );

  return server;
}
