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

export type Room = { id: RoomId; name: string; position: number; createdAt: Instant };

export type Plant = {
  id: PlantId;
  roomId: RoomId;
  name: string;
  species: string | null;
  notes: string | null;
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
  winterMonths: readonly number[];
  factors: Record<Season, number>;
};
