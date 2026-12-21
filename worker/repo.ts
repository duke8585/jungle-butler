/**
 * D1 access. Queries return parsed models (shared/model.ts), so a row that breaks the schema fails
 * here rather than somewhere downstream. Authorization and cross-row rules live in the routes.
 */
import { z } from "zod";
import type { EventCreate } from "../shared/api";
import { isTimezone } from "../shared/date";
import {
  type Care,
  type CareEvent,
  CareSchema,
  type EventId,
  EventIdSchema,
  type Instant,
  InstantSchema,
  LocalDateSchema,
  type Photo,
  type PhotoId,
  PhotoIdSchema,
  type Plant,
  type PlantId,
  PlantIdSchema,
  type PlantTag,
  PlantTagsSchema,
  type Room,
  type RoomId,
  RoomIdSchema,
  type SeasonOverride,
  SeasonOverrideSchema,
  type Settings,
  type Task,
  type TaskId,
  TaskIdSchema,
  type Trigger,
  TriggerSchema,
  WinterMonthsSchema,
} from "../shared/model";
import { type User, UserSchema } from "../shared/user";

type Param = string | number | null;

const RoomRow = z
  .object({ id: RoomIdSchema, name: z.string(), position: z.number().int(), created_at: InstantSchema })
  .transform((r): Room => ({ id: r.id, name: r.name, position: r.position, createdAt: r.created_at }));

const PlantRow = z
  .object({
    id: PlantIdSchema,
    room_id: RoomIdSchema,
    name: z.string(),
    species: z.string().nullable(),
    notes: z.string().nullable(),
    tags: z.string().transform((s) => PlantTagsSchema.parse(JSON.parse(s))),
    care: z.string().transform((s) => CareSchema.parse(JSON.parse(s))),
    appearance: z.string().nullable(),
    icon_key: z.string().nullable(),
    created_at: InstantSchema,
    archived_at: InstantSchema.nullable(),
  })
  .transform(
    (r): Plant => ({
      id: r.id,
      roomId: r.room_id,
      name: r.name,
      species: r.species,
      notes: r.notes,
      tags: r.tags,
      care: r.care,
      appearance: r.appearance,
      iconKey: r.icon_key,
      createdAt: r.created_at,
      archivedAt: r.archived_at,
    }),
  );

const TaskRow = z
  .object({
    id: TaskIdSchema,
    plant_id: PlantIdSchema,
    kind: z.string(),
    trigger: z.enum(["every_days", "every_nth"]),
    fixed: z.number().int().min(0).max(1),
    every_days: z.number().int().nullable(),
    every_nth: z.number().int().nullable(),
    of_task_id: TaskIdSchema.nullable(),
    start_date: LocalDateSchema.nullable(),
    active_until: LocalDateSchema.nullable(),
    season_factor_override: z
      .string()
      .nullable()
      .transform((s) => (s === null ? null : SeasonOverrideSchema.parse(JSON.parse(s)))),
    created_at: InstantSchema,
    archived_at: InstantSchema.nullable(),
  })
  .transform(
    (r): Task => ({
      id: r.id,
      plantId: r.plant_id,
      kind: r.kind,
      trigger: TriggerSchema.parse(
        r.trigger === "every_days"
          ? { type: r.fixed === 1 ? "every_days" : "after_days", days: r.every_days }
          : { type: "every_nth", n: r.every_nth, ofTaskId: r.of_task_id },
      ),
      startDate: r.start_date,
      activeUntil: r.active_until,
      seasonOverride: r.season_factor_override,
      createdAt: r.created_at,
      archivedAt: r.archived_at,
    }),
  );

const eventBase = { id: EventIdSchema, plant_id: PlantIdSchema, note: z.string().nullable(), by_user: UserSchema, at: InstantSchema };
const EventRow = z
  .discriminatedUnion("kind", [
    z.object({ ...eventBase, kind: z.enum(["done", "skip"]), task_id: TaskIdSchema, snooze_until: z.null() }),
    z.object({ ...eventBase, kind: z.literal("snooze"), task_id: TaskIdSchema, snooze_until: LocalDateSchema }),
    z.object({ ...eventBase, kind: z.literal("note"), task_id: TaskIdSchema.nullable(), snooze_until: z.null() }),
  ])
  .transform((r): CareEvent => {
    const base = { id: r.id, plantId: r.plant_id, note: r.note, by: r.by_user, at: r.at };
    if (r.kind === "snooze") return { ...base, kind: r.kind, taskId: r.task_id, until: r.snooze_until };
    if (r.kind === "note") return { ...base, kind: r.kind, taskId: r.task_id };
    return { ...base, kind: r.kind, taskId: r.task_id };
  });

export type StoredPhoto = Photo & { r2Key: string };

const PhotoRow = z
  .object({
    id: PhotoIdSchema,
    event_id: EventIdSchema,
    r2_key: z.string().min(1),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    bytes: z.number().int().positive(),
    created_at: InstantSchema,
  })
  .transform(
    (r): StoredPhoto => ({
      id: r.id,
      eventId: r.event_id,
      r2Key: r.r2_key,
      width: r.width,
      height: r.height,
      bytes: r.bytes,
      createdAt: r.created_at,
    }),
  );

export const publicPhoto = ({ r2Key: _r2Key, ...photo }: StoredPhoto): Photo => photo;

const SettingsRow = z
  .object({ timezone: z.string().refine(isTimezone), winter_months: z.string(), factor_summer: z.number().positive(), factor_winter: z.number().positive() })
  .transform(
    (r): Settings => ({
      timezone: r.timezone,
      winterMonths: WinterMonthsSchema.parse(JSON.parse(r.winter_months)),
      factors: { summer: r.factor_summer, winter: r.factor_winter },
    }),
  );

async function rows<T>(db: D1Database, schema: z.ZodType<T, unknown>, sql: string, ...params: Param[]): Promise<T[]> {
  const { results } = await db
    .prepare(sql)
    .bind(...params)
    .all();
  return z.array(schema).parse(results);
}

async function row<T>(db: D1Database, schema: z.ZodType<T, unknown>, sql: string, ...params: Param[]): Promise<T | null> {
  return (await rows(db, schema, sql, ...params))[0] ?? null;
}

async function run(db: D1Database, sql: string, ...params: Param[]): Promise<boolean> {
  const res = await db
    .prepare(sql)
    .bind(...params)
    .run();
  return res.meta.changes > 0;
}

/** UPDATE with only the given columns; `undefined` means "leave as is". Column names come from code, never from a client. */
async function update(db: D1Database, table: "rooms" | "plants" | "tasks", id: string, columns: Record<string, Param | undefined>): Promise<boolean> {
  const set = Object.entries(columns).filter((e): e is [string, Param] => e[1] !== undefined);
  const sql = `UPDATE ${table} SET ${set.map(([c], i) => `${c} = ?${i + 1}`).join(", ")} WHERE id = ?${set.length + 1}`;
  return run(db, sql, ...set.map(([, v]) => v), id);
}

export async function getSettings(db: D1Database): Promise<Settings> {
  const settings = await row(db, SettingsRow, "SELECT timezone, winter_months, factor_summer, factor_winter FROM settings WHERE id = 1");
  if (!settings) throw new Error("settings row missing: run the migrations");
  return settings;
}

/** Only the season columns: the timezone is set at deploy time. */
export async function updateSettings(
  db: D1Database,
  patch: { winterMonths?: readonly number[]; factors?: { summer?: number; winter?: number } },
): Promise<Settings> {
  await run(
    db,
    "UPDATE settings SET winter_months = COALESCE(?1, winter_months), factor_summer = COALESCE(?2, factor_summer), factor_winter = COALESCE(?3, factor_winter) WHERE id = 1",
    patch.winterMonths === undefined ? null : JSON.stringify(patch.winterMonths),
    patch.factors?.summer ?? null,
    patch.factors?.winter ?? null,
  );
  return getSettings(db);
}

const ROOM = "id, name, position, created_at";
const PLANT = "id, room_id, name, species, notes, tags, care, appearance, icon_key, created_at, archived_at";
const TASK = "id, plant_id, kind, trigger, fixed, every_days, every_nth, of_task_id, start_date, active_until, season_factor_override, created_at, archived_at";
const EVENT = "id, plant_id, task_id, kind, snooze_until, note, by_user, at";
const PHOTO = "id, event_id, r2_key, width, height, bytes, created_at";

export const listRooms = (db: D1Database) => rows(db, RoomRow, `SELECT ${ROOM} FROM rooms ORDER BY position, name`);
export const getRoom = (db: D1Database, id: RoomId) => row(db, RoomRow, `SELECT ${ROOM} FROM rooms WHERE id = ?1`, id);

export const listPlants = (db: D1Database) =>
  rows(db, PlantRow, `SELECT ${PLANT} FROM plants WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE, created_at`);
export const listArchivedPlants = (db: D1Database) =>
  rows(db, PlantRow, `SELECT ${PLANT} FROM plants WHERE archived_at IS NOT NULL ORDER BY archived_at DESC, name COLLATE NOCASE`);
export const getPlant = (db: D1Database, id: PlantId) => row(db, PlantRow, `SELECT ${PLANT} FROM plants WHERE id = ?1`, id);

export const getTask = (db: D1Database, id: TaskId) => row(db, TaskRow, `SELECT ${TASK} FROM tasks WHERE id = ?1`, id);

/** Tasks that still count: neither archived itself nor on an archived plant. */
export const listActiveTasks = (db: D1Database, plantId?: PlantId) =>
  rows(
    db,
    TaskRow,
    `SELECT ${TASK.replace(/(\w+)/g, "t.$1")} FROM tasks t JOIN plants p ON p.id = t.plant_id
     WHERE t.archived_at IS NULL AND p.archived_at IS NULL AND (?1 IS NULL OR t.plant_id = ?1) ORDER BY t.created_at, t.rowid`,
    plantId ?? null,
  );

/** Everything that moves a due date: done, skip and snooze. Notes never do. */
export const listCareEvents = (db: D1Database, plantId?: PlantId) =>
  rows(db, EventRow, `SELECT ${EVENT} FROM events WHERE kind != 'note' AND (?1 IS NULL OR plant_id = ?1)`, plantId ?? null);

export const timeline = (db: D1Database, plantId: PlantId, limit: number) =>
  rows(db, EventRow, `SELECT ${EVENT} FROM events WHERE plant_id = ?1 ORDER BY at DESC, rowid DESC LIMIT ?2`, plantId, limit);

/** The newest notes about plants that are still active. */
export const recentNotes = (db: D1Database, limit: number) =>
  rows(
    db,
    EventRow,
    `SELECT ${EVENT.replace(/(\w+)/g, "e.$1")} FROM events e JOIN plants p ON p.id = e.plant_id
     WHERE e.kind = 'note' AND p.archived_at IS NULL ORDER BY e.at DESC, e.rowid DESC LIMIT ?1`,
    limit,
  );

export const getEvent = (db: D1Database, id: EventId) => row(db, EventRow, `SELECT ${EVENT} FROM events WHERE id = ?1`, id);

export async function createRoom(db: D1Database, now: Instant, input: { name: string; position?: number }): Promise<Room> {
  const id = crypto.randomUUID();
  await run(
    db,
    `INSERT INTO rooms (id, name, position, created_at) VALUES (?1, ?2, COALESCE(?3, (SELECT COALESCE(MAX(position), 0) + 1 FROM rooms)), ?4)`,
    id,
    input.name,
    input.position ?? null,
    now,
  );
  return (await getRoom(db, id as RoomId))!;
}

export async function updateRoom(db: D1Database, id: RoomId, patch: { name?: string; position?: number }): Promise<Room | null> {
  await update(db, "rooms", id, patch);
  return getRoom(db, id);
}

export async function createPlant(
  db: D1Database,
  now: Instant,
  input: { roomId: RoomId; name: string; species?: string | null; notes?: string | null; tags?: readonly PlantTag[]; care?: Care; appearance?: string | null },
): Promise<Plant> {
  const id = crypto.randomUUID();
  await run(
    db,
    "INSERT INTO plants (id, room_id, name, species, notes, tags, care, appearance, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
    id,
    input.roomId,
    input.name,
    input.species ?? null,
    input.notes ?? null,
    JSON.stringify(input.tags ?? []),
    JSON.stringify(input.care ?? {}),
    input.appearance ?? null,
    now,
  );
  return (await getPlant(db, id as PlantId))!;
}

export async function updatePlant(
  db: D1Database,
  id: PlantId,
  patch: {
    roomId?: RoomId;
    name?: string;
    species?: string | null;
    notes?: string | null;
    tags?: readonly PlantTag[];
    care?: Care;
    appearance?: string | null;
    archivedAt?: Instant | null;
  },
): Promise<Plant | null> {
  await update(db, "plants", id, {
    room_id: patch.roomId,
    name: patch.name,
    species: patch.species,
    notes: patch.notes,
    tags: patch.tags === undefined ? undefined : JSON.stringify(patch.tags),
    care: patch.care === undefined ? undefined : JSON.stringify(patch.care),
    appearance: patch.appearance,
    archived_at: patch.archivedAt,
  });
  return getPlant(db, id);
}

export const setPlantIcon = (db: D1Database, id: PlantId, iconKey: string) => update(db, "plants", id, { icon_key: iconKey });
export const setPlantAppearance = (db: D1Database, id: PlantId, appearance: string) => update(db, "plants", id, { appearance });

const triggerColumns = (t: Trigger) =>
  t.type === "every_nth"
    ? { trigger: "every_nth", fixed: 0, every_days: null, every_nth: t.n, of_task_id: t.ofTaskId }
    : { trigger: "every_days", fixed: t.type === "every_days" ? 1 : 0, every_days: t.days, every_nth: null, of_task_id: null };

const overrideColumn = (o: SeasonOverride | null | undefined) => (o === undefined ? undefined : o === null ? null : JSON.stringify(o));

export async function createTask(
  db: D1Database,
  now: Instant,
  input: { plantId: PlantId; kind: string; trigger: Trigger; startDate?: string | null; activeUntil?: string | null; seasonOverride?: SeasonOverride | null },
): Promise<Task> {
  const id = crypto.randomUUID();
  const t = triggerColumns(input.trigger);
  await run(
    db,
    `INSERT INTO tasks (id, plant_id, kind, trigger, fixed, every_days, every_nth, of_task_id, start_date, active_until, season_factor_override, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
    id,
    input.plantId,
    input.kind,
    t.trigger,
    t.fixed,
    t.every_days,
    t.every_nth,
    t.of_task_id,
    input.startDate ?? null,
    input.activeUntil ?? null,
    overrideColumn(input.seasonOverride) ?? null,
    now,
  );
  return (await getTask(db, id as TaskId))!;
}

export async function updateTask(
  db: D1Database,
  id: TaskId,
  patch: {
    kind?: string;
    trigger?: Trigger;
    startDate?: string | null;
    activeUntil?: string | null;
    seasonOverride?: SeasonOverride | null;
    archivedAt?: Instant | null;
  },
): Promise<Task | null> {
  await update(db, "tasks", id, {
    kind: patch.kind,
    ...(patch.trigger && triggerColumns(patch.trigger)),
    start_date: patch.startDate,
    active_until: patch.activeUntil,
    season_factor_override: overrideColumn(patch.seasonOverride),
    archived_at: patch.archivedAt,
  });
  return getTask(db, id);
}

/** `by` is the session user, never taken from the request. */
export async function insertEvent(db: D1Database, now: Instant, by: User, input: EventCreate): Promise<CareEvent> {
  const id = crypto.randomUUID();
  await run(
    db,
    "INSERT INTO events (id, plant_id, task_id, kind, snooze_until, note, by_user, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
    id,
    input.plantId,
    input.taskId ?? null,
    input.kind,
    input.kind === "snooze" ? input.snoozeUntil : null,
    input.note ?? null,
    by,
    now,
  );
  return (await getEvent(db, id as EventId))!;
}

export const deleteEvent = (db: D1Database, id: EventId) => run(db, "DELETE FROM events WHERE id = ?1", id);

export async function insertPhotoNoteEvent(
  db: D1Database,
  now: Instant,
  by: User,
  input: { plantId: PlantId; taskId?: TaskId | null; note?: string | null },
): Promise<CareEvent> {
  const id = crypto.randomUUID();
  await run(
    db,
    "INSERT INTO events (id, plant_id, task_id, kind, snooze_until, note, by_user, at) VALUES (?1, ?2, ?3, 'note', NULL, ?4, ?5, ?6)",
    id,
    input.plantId,
    input.taskId ?? null,
    input.note ?? null,
    by,
    now,
  );
  return (await getEvent(db, id as EventId))!;
}

export const getPhoto = (db: D1Database, id: PhotoId) => row(db, PhotoRow, `SELECT ${PHOTO} FROM photos WHERE id = ?1`, id);

export const listPhotosByEvent = (db: D1Database, eventId: EventId) =>
  rows(db, PhotoRow, `SELECT ${PHOTO} FROM photos WHERE event_id = ?1 ORDER BY created_at, rowid`, eventId);

export async function listPhotosForEvents(db: D1Database, eventIds: readonly EventId[]): Promise<StoredPhoto[]> {
  if (eventIds.length === 0) return [];
  const placeholders = eventIds.map((_, i) => `?${i + 1}`).join(", ");
  return rows(db, PhotoRow, `SELECT ${PHOTO} FROM photos WHERE event_id IN (${placeholders}) ORDER BY created_at, rowid`, ...eventIds);
}

export async function insertPhoto(
  db: D1Database,
  now: Instant,
  input: { id: PhotoId; eventId: EventId; r2Key: string; width: number; height: number; bytes: number },
): Promise<StoredPhoto> {
  await run(
    db,
    "INSERT INTO photos (id, event_id, r2_key, width, height, bytes, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    input.id,
    input.eventId,
    input.r2Key,
    input.width,
    input.height,
    input.bytes,
    now,
  );
  return (await getPhoto(db, input.id))!;
}

export const deletePhoto = (db: D1Database, id: PhotoId) => run(db, "DELETE FROM photos WHERE id = ?1", id);
