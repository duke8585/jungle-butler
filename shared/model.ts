/**
 * The household's data as the app and the Worker see it. D1 rows are parsed into these once, at the
 * boundary (worker/repo.ts); everything else trusts the types.
 */
import { z } from "zod";
import type { UserSchema } from "./user";

export const RoomIdSchema = z.string().min(1).brand<"RoomId">();
export const PlantIdSchema = z.string().min(1).brand<"PlantId">();
export const TaskIdSchema = z.string().min(1).brand<"TaskId">();
export const EventIdSchema = z.string().min(1).brand<"EventId">();
export const PhotoIdSchema = z.string().min(1).brand<"PhotoId">();
export type RoomId = z.infer<typeof RoomIdSchema>;
export type PlantId = z.infer<typeof PlantIdSchema>;
export type TaskId = z.infer<typeof TaskIdSchema>;
export type EventId = z.infer<typeof EventIdSchema>;
export type PhotoId = z.infer<typeof PhotoIdSchema>;

/** A UTC instant, always `toISOString()` shaped so that string order is time order. */
export const InstantSchema = z.iso
  .datetime()
  .transform((s) => new Date(s).toISOString())
  .brand<"Instant">();
export type Instant = z.infer<typeof InstantSchema>;

/** A calendar day in the household's timezone, `YYYY-MM-DD`. String order is date order. */
export const LocalDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), "Not a calendar date")
  .brand<"LocalDate">();
export type LocalDate = z.infer<typeof LocalDateSchema>;

export const SEASONS = ["summer", "winter"] as const;
export type Season = (typeof SEASONS)[number];

export const TriggerSchema = z.discriminatedUnion("type", [
  /** X days after the last done or skip event; due on `startDate` (or today) until first care. */
  z.object({ type: z.literal("after_days"), days: z.number().int().positive() }),
  /** Fixed calendar rhythm every N days from `startDate`, regardless of late care. */
  z.object({ type: z.literal("every_days"), days: z.number().int().positive() }),
  /** Due after every Nth `done` of another task on the same plant. */
  z.object({ type: z.literal("every_nth"), n: z.number().int().positive(), ofTaskId: TaskIdSchema }),
]);
export type Trigger = z.infer<typeof TriggerSchema>;

export const SeasonOverrideSchema = z.strictObject({ summer: z.number().positive().optional(), winter: z.number().positive().optional() });
export type SeasonOverride = z.infer<typeof SeasonOverrideSchema>;

/** Plant tags are a fixed set, informational only: they do not change due dates. */
export const CARE_TAGS = ["tropical", "succulent", "water-grown"] as const;
export const PLACE_TAGS = ["near-radiator"] as const;
export const PLANT_TAGS = [...CARE_TAGS, ...PLACE_TAGS] as const;
export type PlantTag = (typeof PLANT_TAGS)[number];
export const PlantTagSchema = z.enum(PLANT_TAGS);
const isCareTag = (t: PlantTag): boolean => (CARE_TAGS as readonly string[]).includes(t);

/** A plant has at most one care type and any placement tags. Stored deduplicated, in `PLANT_TAGS` order. */
export const PlantTagsSchema = z
  .array(PlantTagSchema)
  .refine((tags) => tags.filter(isCareTag).length <= 1, `Pick at most one care type (${CARE_TAGS.join(", ")})`)
  .transform((tags) => PLANT_TAGS.filter((t) => tags.includes(t)));

/** Task kinds are free text; two spellings that differ only in case or surrounding space are the same kind. */
export const kindKey = (kind: string): string => kind.trim().toLowerCase();

/**
 * How this plant wants each kind of task done, keyed by task kind ("water": "gauge to opt, refill after min shows 2-3 days").
 * Keys go through `kindKey`; blank remarks are dropped, so `{}` clears them all.
 */
export const CareSchema = z
  .record(z.string().trim().min(1).max(100), z.string().trim().max(1000))
  .transform((care) => Object.fromEntries(Object.entries(care).flatMap(([k, v]) => (v ? [[kindKey(k), v]] : []))));
export type Care = z.infer<typeof CareSchema>;

export type Room = { id: RoomId; name: string; position: number; createdAt: Instant };

export type Plant = {
  id: PlantId;
  roomId: RoomId;
  name: string;
  species: string | null;
  notes: string | null;
  tags: PlantTag[];
  care: Care;
  /** What the plant looks like, in plain visual words, for its icon. Null until the first icon describes it. */
  appearance: string | null;
  /** R2 key of the generated icon, null until one exists. It changes with every new icon, so it doubles as the cache key. */
  iconKey: string | null;
  createdAt: Instant;
  archivedAt: Instant | null;
};

export type Task = {
  id: TaskId;
  plantId: PlantId;
  kind: string;
  trigger: Trigger;
  startDate: LocalDate | null;
  activeUntil: LocalDate | null;
  seasonOverride: SeasonOverride | null;
  createdAt: Instant;
  archivedAt: Instant | null;
};

export const EVENT_KINDS = ["done", "skip", "snooze", "note"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** A note may belong to the plant alone; every other kind names its task. */
export type CareEvent = {
  id: EventId;
  plantId: PlantId;
  by: z.infer<typeof UserSchema>;
  at: Instant;
  note: string | null;
} & ({ kind: "done" | "skip"; taskId: TaskId } | { kind: "snooze"; taskId: TaskId; until: LocalDate } | { kind: "note"; taskId: TaskId | null });

export type Photo = {
  id: PhotoId;
  eventId: EventId;
  width: number;
  height: number;
  bytes: number;
  createdAt: Instant;
};

export type Settings = {
  timezone: string;
  /** Calendar months (1-12) that count as winter, sorted. Every other month is summer. */
  winterMonths: readonly number[];
  factors: Record<Season, number>;
};

export const MonthSchema = z.number().int().min(1).max(12);
/** Deduplicated and sorted, so the stored value has one spelling. */
export const WinterMonthsSchema = z
  .array(MonthSchema)
  .max(12)
  .transform((months) => [...new Set(months)].sort((a, b) => a - b));
/** How much a season stretches day-based intervals. Above 0, so winter never pauses care. */
export const SeasonFactorSchema = z.number().positive().max(10);
