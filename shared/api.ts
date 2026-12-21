/** Request bodies and response shapes of the HTTP API. Shared so the app builds exactly what the Worker accepts and reads what it sends. */
import { z } from "zod";
import type { Due } from "./care";
import {
  type CareEvent,
  CareSchema,
  type LocalDate,
  LocalDateSchema,
  type Photo,
  type Plant,
  PlantIdSchema,
  PlantTagsSchema,
  type Room,
  RoomIdSchema,
  SeasonFactorSchema,
  SeasonOverrideSchema,
  type Settings,
  type Task,
  TaskIdSchema,
  TriggerSchema,
  WinterMonthsSchema,
} from "./model";

export type TaskView = { task: Task; due: Due };
export type HomeResponse = {
  today: LocalDate;
  rooms: { room: Room; plants: { plant: Plant; tasks: TaskView[] }[] }[];
  /** The newest notes of the household, newest first, each with the plant it is about and any attached photos. */
  recentNotes: { event: CareEvent; plant: Plant; photos?: Photo[] }[];
};
export type PlantResponse = { today: LocalDate; plant: Plant; tasks: TaskView[]; timeline: CareEvent[]; photos: Photo[] };
export type ArchivedResponse = { plants: { plant: Plant; roomName: string | null }[] };
export type SettingsResponse = { settings: Settings };
export type MeResponse = {
  user: string;
  provider: "google" | "github" | "dev" | null;
  linkedProviders: ("google" | "github")[];
  /** The deployment's source repository (REPO_URL), or null when not configured. */
  repoUrl: string | null;
};

const name = z.string().trim().min(1).max(100);
/** Blank means no value: the form can send an emptied field as it is. */
const optionalText = z
  .string()
  .trim()
  .max(2000)
  .transform((s) => s || null)
  .nullable();

const nonEmpty = <T extends z.ZodObject>(schema: T) => schema.refine((o) => Object.values(o).some((v) => v !== undefined), "Nothing to change");

export const RoomCreateSchema = z.strictObject({ name, position: z.number().int().optional() });
export const RoomPatchSchema = nonEmpty(RoomCreateSchema.partial());

export const PlantCreateSchema = z.strictObject({
  roomId: RoomIdSchema,
  name,
  species: optionalText.optional(),
  notes: optionalText.optional(),
  tags: PlantTagsSchema.optional(),
  care: CareSchema.optional(),
  appearance: optionalText.optional(),
});
export const PlantPatchSchema = nonEmpty(PlantCreateSchema.partial().extend({ archived: z.boolean().optional() }));

/** The household's seasons. Timezone stays a deploy-time setting (see docs/DEPLOY.md). */
export const SettingsPatchSchema = nonEmpty(
  z.strictObject({
    winterMonths: WinterMonthsSchema.optional(),
    factors: z.strictObject({ summer: SeasonFactorSchema.optional(), winter: SeasonFactorSchema.optional() }).optional(),
  }),
);
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

export const TaskCreateSchema = z.strictObject({
  plantId: PlantIdSchema,
  kind: name,
  trigger: TriggerSchema,
  startDate: LocalDateSchema.nullable().optional(),
  activeUntil: LocalDateSchema.nullable().optional(),
  seasonOverride: SeasonOverrideSchema.nullable().optional(),
});
export const TaskPatchSchema = nonEmpty(TaskCreateSchema.omit({ plantId: true }).partial().extend({ archived: z.boolean().optional() }));

const note = optionalText.optional();
export const EventCreateSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(["done", "skip"]), plantId: PlantIdSchema, taskId: TaskIdSchema, note }),
  z.strictObject({ kind: z.literal("snooze"), plantId: PlantIdSchema, taskId: TaskIdSchema, snoozeUntil: LocalDateSchema, note }),
  z.strictObject({ kind: z.literal("note"), plantId: PlantIdSchema, taskId: TaskIdSchema.optional(), note: z.string().trim().min(1).max(2000) }),
]);
export type EventCreate = z.infer<typeof EventCreateSchema>;
