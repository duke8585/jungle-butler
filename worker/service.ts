/**
 * Shared household operations called by both the HTTP API (worker/app.ts) and the MCP server
 * (worker/mcp.ts). Keeps validation, timezone clock, cross-row checks and icon side effects in one place.
 */
import type { ArchivedResponse, EventCreate, HomeResponse, PlantResponse, SettingsPatch } from "../shared/api";
import { type DueTask, dueWithin, nextDue } from "../shared/care";
import { localDateOf } from "../shared/date";
import type {
  Care,
  CareEvent,
  EventId,
  Instant,
  LocalDate,
  Photo,
  PhotoId,
  Plant,
  PlantId,
  PlantTag,
  Room,
  RoomId,
  SeasonOverride,
  Settings,
  Task,
  TaskId,
  Trigger,
} from "../shared/model";
import type { User } from "../shared/user";
import { generateIcon, generateIconLater, type IconEnv } from "./icons";
import * as repo from "./repo";

export const HISTORY_LIMIT = 100;
const JOURNAL_NOTES = 3;

export class ServiceError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 503,
    readonly code: string,
    message: string = code,
  ) {
    super(message);
  }
}

const found = <T>(value: T | null, what: string): T => {
  if (value === null) throw new ServiceError(404, `${what}_not_found`);
  return value;
};

const stamp = (now: () => Date): Instant => now().toISOString() as Instant;
const archivedAt = (now: () => Date, archived: boolean | undefined): Instant | null | undefined =>
  archived === undefined ? undefined : archived ? stamp(now) : null;

/** The settings and today's date in the household's timezone, computed once per request at the edge. */
export async function clock(db: D1Database, now: () => Date): Promise<{ settings: Settings; today: LocalDate }> {
  const settings = await repo.getSettings(db);
  return { settings, today: localDateOf(now(), settings.timezone) };
}

export const getSettings = (db: D1Database): Promise<Settings> => repo.getSettings(db);
export const updateSettings = (db: D1Database, patch: SettingsPatch): Promise<Settings> => repo.updateSettings(db, patch);

/** A task of another plant (or itself) cannot be the thing an every_nth task counts. */
async function checkTrigger(db: D1Database, plantId: PlantId, selfId: string | null, trigger: Trigger | undefined): Promise<void> {
  if (trigger?.type !== "every_nth") return;
  const parent = await repo.getTask(db, trigger.ofTaskId);
  if (!parent || parent.plantId !== plantId || parent.id === selfId) {
    throw new ServiceError(400, "bad_of_task", "ofTaskId must be another task of the same plant");
  }
}

function rethrowConflict(err: unknown): never {
  if (err instanceof Error && /UNIQUE constraint/.test(err.message)) {
    throw new ServiceError(409, "conflict", "That name is already taken");
  }
  throw err;
}

export async function getHome(db: D1Database, now: () => Date): Promise<HomeResponse> {
  const [{ settings, today }, rooms, plants, tasks, events, notes] = await Promise.all([
    clock(db, now),
    repo.listRooms(db),
    repo.listPlants(db),
    repo.listActiveTasks(db),
    repo.listCareEvents(db),
    repo.recentNotes(db, JOURNAL_NOTES),
  ]);
  const notePhotos = (
    await repo.listPhotosForEvents(
      db,
      notes.map((n) => n.id),
    )
  ).map(repo.publicPhoto);
  return {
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
      if (!plant) return [];
      const photos = notePhotos.filter((p) => p.eventId === event.id);
      return [{ event, plant, ...(photos.length > 0 ? { photos } : {}) }];
    }),
  };
}

export async function getArchivedPlants(db: D1Database): Promise<ArchivedResponse> {
  const [rooms, plants] = await Promise.all([repo.listRooms(db), repo.listArchivedPlants(db)]);
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  return { plants: plants.map((plant) => ({ plant, roomName: roomName.get(plant.roomId) ?? null })) };
}

export type DueItem = { room: Room; plant: Plant; task: Task; due: DueTask["due"] };

export async function getDue(db: D1Database, now: () => Date, days: number): Promise<{ today: LocalDate; windowDays: number; items: DueItem[] }> {
  const [{ settings, today }, rooms, plants, tasks, events] = await Promise.all([
    clock(db, now),
    repo.listRooms(db),
    repo.listPlants(db),
    repo.listActiveTasks(db),
    repo.listCareEvents(db),
  ]);
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const plantById = new Map(plants.map((p) => [p.id, p]));
  const items: DueItem[] = [];
  for (const { task, due } of dueWithin(tasks, events, settings, today, days)) {
    const plant = plantById.get(task.plantId);
    const room = plant ? roomById.get(plant.roomId) : undefined;
    if (plant && room) items.push({ room, plant, task, due });
  }
  return { today, windowDays: days, items };
}

export async function getPlantDetail(db: D1Database, id: PlantId, now: () => Date, limit: number = HISTORY_LIMIT): Promise<PlantResponse> {
  const [{ settings, today }, plant, tasks, events, history] = await Promise.all([
    clock(db, now),
    repo.getPlant(db, id),
    repo.listActiveTasks(db, id),
    repo.listCareEvents(db, id),
    repo.timeline(db, id, limit),
  ]);
  const photos = (
    await repo.listPhotosForEvents(
      db,
      history.map((e) => e.id),
    )
  ).map(repo.publicPhoto);
  return {
    today,
    plant: found(plant, "plant"),
    tasks: tasks.map((task) => ({ task, due: nextDue(task, events, settings, today) })),
    timeline: history,
    photos,
  };
}

export async function getPlantIconObject(env: IconEnv, id: PlantId): Promise<{ plant: Plant; object: R2ObjectBody }> {
  const plant = found(await repo.getPlant(env.DB, id), "plant");
  const object = plant.iconKey ? await env.PHOTOS.get(plant.iconKey) : null;
  if (!object) throw new ServiceError(404, "icon_not_found", "This plant does not have an icon yet.");
  return { plant, object };
}

export async function redrawPlantIcon(env: IconEnv, id: PlantId): Promise<Plant> {
  const result = await generateIcon(env, id, "replace");
  if (result.status === "skipped") throw new ServiceError(404, "plant_not_found");
  if (result.status === "unavailable") {
    throw new ServiceError(503, "icon_unavailable", `Could not draw an icon right now (${result.reason}). Try again later.`);
  }
  return found(await repo.getPlant(env.DB, id), "plant");
}

export async function createEvent(db: D1Database, now: () => Date, user: User, input: EventCreate): Promise<CareEvent> {
  const { today } = await clock(db, now);
  if (!(await repo.getPlant(db, input.plantId))) throw new ServiceError(400, "unknown_plant");
  if (input.taskId) {
    const task = await repo.getTask(db, input.taskId);
    if (!task || task.plantId !== input.plantId) throw new ServiceError(400, "unknown_task", "taskId is not a task of that plant");
    if (task.archivedAt) throw new ServiceError(409, "task_archived");
  }
  if (input.kind === "snooze" && input.snoozeUntil <= today) {
    throw new ServiceError(400, "snooze_in_past", "snoozeUntil must be after today");
  }
  return repo.insertEvent(db, stamp(now), user, input);
}

export async function removeEvent(env: Pick<IconEnv, "DB" | "PHOTOS">, id: EventId): Promise<void> {
  const photos = await repo.listPhotosByEvent(env.DB, id);
  if (!(await repo.deleteEvent(env.DB, id))) throw new ServiceError(404, "event_not_found");
  await Promise.all(photos.map((p) => env.PHOTOS.delete(p.r2Key)));
}

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTO_DIM = 10_000;

type ImageKind = { mimeType: "image/jpeg" | "image/webp" | "image/png"; ext: "jpg" | "webp" | "png" };

function detectImage(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mimeType: "image/jpeg", ext: "jpg" };
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
    return { mimeType: "image/webp", ext: "webp" };
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  )
    return { mimeType: "image/png", ext: "png" };
  return null;
}

export type PhotoUpload = { bytes: Uint8Array; width: number; height: number };

function validatePhotoUpload({ bytes, width, height }: PhotoUpload): ImageKind {
  if (bytes.byteLength === 0) throw new ServiceError(400, "empty_photo", "Photo file is empty.");
  if (bytes.byteLength > MAX_PHOTO_BYTES) throw new ServiceError(400, "photo_too_large", "Photo must be at most 5 MB.");
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > MAX_PHOTO_DIM || height > MAX_PHOTO_DIM) {
    throw new ServiceError(400, "bad_dimensions", "Invalid photo dimensions.");
  }
  const kind = detectImage(bytes);
  if (!kind) throw new ServiceError(400, "unsupported_media_type", "Only JPEG, WebP, or PNG images are supported.");
  return kind;
}

export async function addEventPhoto(env: Pick<IconEnv, "DB" | "PHOTOS">, now: () => Date, eventId: EventId, upload: PhotoUpload): Promise<Photo> {
  const kind = validatePhotoUpload(upload);
  const event = found(await repo.getEvent(env.DB, eventId), "event");
  const photoId = crypto.randomUUID() as PhotoId;
  const r2Key = `photos/${event.plantId}/${event.id}/${photoId}.${kind.ext}`;
  await env.PHOTOS.put(r2Key, upload.bytes, { httpMetadata: { contentType: kind.mimeType } });
  try {
    const stored = await repo.insertPhoto(env.DB, stamp(now), {
      id: photoId,
      eventId: event.id,
      r2Key,
      width: upload.width,
      height: upload.height,
      bytes: upload.bytes.byteLength,
    });
    return repo.publicPhoto(stored);
  } catch (err) {
    await env.PHOTOS.delete(r2Key);
    throw err;
  }
}

export async function createPhotoNote(
  env: Pick<IconEnv, "DB" | "PHOTOS">,
  now: () => Date,
  user: User,
  input: { plantId: PlantId; taskId?: TaskId | null; note?: string | null; upload: PhotoUpload },
): Promise<{ event: CareEvent; photo: Photo }> {
  const kind = validatePhotoUpload(input.upload);
  if (!(await repo.getPlant(env.DB, input.plantId))) throw new ServiceError(400, "unknown_plant");
  if (input.taskId) {
    const task = await repo.getTask(env.DB, input.taskId);
    if (!task || task.plantId !== input.plantId) throw new ServiceError(400, "unknown_task", "taskId is not a task of that plant");
    if (task.archivedAt) throw new ServiceError(409, "task_archived");
  }
  const trimmedNote = input.note?.trim() || null;
  if (trimmedNote && trimmedNote.length > 2000) throw new ServiceError(400, "invalid_body", "Note must be at most 2000 characters.");
  const ts = stamp(now);
  const event = await repo.insertPhotoNoteEvent(env.DB, ts, user, { plantId: input.plantId, taskId: input.taskId ?? null, note: trimmedNote });
  const photoId = crypto.randomUUID() as PhotoId;
  const r2Key = `photos/${event.plantId}/${event.id}/${photoId}.${kind.ext}`;
  try {
    await env.PHOTOS.put(r2Key, input.upload.bytes, { httpMetadata: { contentType: kind.mimeType } });
    const stored = await repo.insertPhoto(env.DB, ts, {
      id: photoId,
      eventId: event.id,
      r2Key,
      width: input.upload.width,
      height: input.upload.height,
      bytes: input.upload.bytes.byteLength,
    });
    return { event, photo: repo.publicPhoto(stored) };
  } catch (err) {
    await repo.deleteEvent(env.DB, event.id);
    await env.PHOTOS.delete(r2Key);
    throw err;
  }
}

export async function getPhotoObject(env: Pick<IconEnv, "DB" | "PHOTOS">, id: PhotoId): Promise<{ photo: Photo; object: R2ObjectBody; mimeType: string }> {
  const stored = found(await repo.getPhoto(env.DB, id), "photo");
  const object = await env.PHOTOS.get(stored.r2Key);
  if (!object) throw new ServiceError(404, "photo_not_found");
  const mimeType =
    object.httpMetadata?.contentType ?? (stored.r2Key.endsWith(".webp") ? "image/webp" : stored.r2Key.endsWith(".png") ? "image/png" : "image/jpeg");
  return { photo: repo.publicPhoto(stored), object, mimeType };
}

export async function removePhoto(env: Pick<IconEnv, "DB" | "PHOTOS">, id: PhotoId): Promise<void> {
  const stored = found(await repo.getPhoto(env.DB, id), "photo");
  await repo.deletePhoto(env.DB, id);
  await env.PHOTOS.delete(stored.r2Key);
}

export async function createRoom(db: D1Database, now: () => Date, input: { name: string; position?: number }): Promise<Room> {
  try {
    return await repo.createRoom(db, stamp(now), input);
  } catch (err) {
    rethrowConflict(err);
  }
}

export async function patchRoom(db: D1Database, id: RoomId, patch: { name?: string; position?: number }): Promise<Room> {
  try {
    return found(await repo.updateRoom(db, id, patch), "room");
  } catch (err) {
    rethrowConflict(err);
  }
}

export async function createPlant(
  env: IconEnv,
  waitUntil: (p: Promise<unknown>) => void,
  now: () => Date,
  input: { roomId: RoomId; name: string; species?: string | null; notes?: string | null; tags?: PlantTag[]; care?: Care; appearance?: string | null },
): Promise<Plant> {
  if (!(await repo.getRoom(env.DB, input.roomId))) throw new ServiceError(400, "unknown_room");
  const plant = await repo.createPlant(env.DB, stamp(now), input);
  generateIconLater(waitUntil, env, plant.id);
  return plant;
}

export async function patchPlant(
  db: D1Database,
  now: () => Date,
  id: PlantId,
  input: {
    roomId?: RoomId;
    name?: string;
    species?: string | null;
    notes?: string | null;
    tags?: PlantTag[];
    care?: Care;
    appearance?: string | null;
    archived?: boolean;
  },
): Promise<Plant> {
  const { archived, ...patch } = input;
  if (patch.roomId && !(await repo.getRoom(db, patch.roomId))) throw new ServiceError(400, "unknown_room");
  return found(await repo.updatePlant(db, id, { ...patch, archivedAt: archivedAt(now, archived) }), "plant");
}

export async function createTask(
  db: D1Database,
  now: () => Date,
  input: {
    plantId: PlantId;
    kind: string;
    trigger: Trigger;
    startDate?: LocalDate | null;
    activeUntil?: LocalDate | null;
    seasonOverride?: SeasonOverride | null;
  },
): Promise<Task> {
  if (!(await repo.getPlant(db, input.plantId))) throw new ServiceError(400, "unknown_plant");
  await checkTrigger(db, input.plantId, null, input.trigger);
  const { today } = await clock(db, now);
  return repo.createTask(db, stamp(now), { ...input, startDate: input.startDate === undefined ? today : input.startDate });
}

export async function patchTask(
  db: D1Database,
  now: () => Date,
  id: TaskId,
  input: {
    kind?: string;
    trigger?: Trigger;
    startDate?: LocalDate | null;
    activeUntil?: LocalDate | null;
    seasonOverride?: SeasonOverride | null;
    archived?: boolean;
  },
): Promise<Task> {
  const { archived, ...patch } = input;
  const current = found(await repo.getTask(db, id), "task");
  await checkTrigger(db, current.plantId, id, patch.trigger);
  return found(await repo.updateTask(db, id, { ...patch, archivedAt: archivedAt(now, archived) }), "task");
}
