import type { z } from "zod";

const FIELDS: Record<string, string> = {
  name: "Name",
  roomId: "Room",
  kind: "Kind",
  species: "Species",
  notes: "Notes",
  note: "Note",
  startDate: "Start date",
  activeUntil: "Stop after",
  "trigger.days": "Days",
  "trigger.n": "Count",
  "trigger.ofTaskId": "Counted task",
};

/** Validate form input with the same schema the Worker uses, so a mistake shows before the round trip. */
export function parseForm<S extends z.ZodType>(schema: S, input: unknown): { ok: true; data: z.output<S> } | { ok: false; error: string } {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const lines = parsed.error.issues.map((i) => {
    const path = i.path.join(".");
    return path ? `${FIELDS[path] ?? path}: ${i.message}` : i.message;
  });
  return { ok: false, error: lines.join("\n") };
}
