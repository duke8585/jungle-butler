/** The home screen as words and cards: who needs care now, what is coming up, and the sentence that sums it up. Pure, so it is tested without a browser. */
import type { HomeResponse } from "../../shared/api";
import type { LocalDate, Plant, Room, Task } from "../../shared/model";
import { type AgendaRow, buildAgenda } from "./agenda";
import { onDay, untilDay } from "./format";
import { kindNoun, kindVerb, waitingText } from "./kinds";

export type DueCard = Extract<AgendaRow, { state: "due" }>;

/** One line of "Coming up": the plant's next dated task, with the every_nth tasks that wait on it folded in. `on` is null when nothing dated leads the line. */
export type ComingRow = { plant: Plant; room: Room; task: Task; on: LocalDate | null; parts: string[] };

export type Journal = { due: DueCard[]; coming: ComingRow[] };

export function buildJournal(home: HomeResponse): Journal {
  const rows = buildAgenda(home).flatMap((g) => g.rows);
  const due = rows.filter((r): r is DueCard => r.state === "due" && r.on <= home.today);
  const later = rows.filter((r) => !due.includes(r as DueCard));
  const coming: ComingRow[] = later.flatMap((r) =>
    r.state === "due" ? [{ plant: r.plant, room: r.room, task: r.task, on: r.on, parts: [kindVerb(r.task.kind)] }] : [],
  );
  for (const r of later) {
    if (r.state !== "after") continue;
    const text = waitingText(r.task.kind, r.ofKind, r.remaining);
    const lead = coming.find((c) => c.task.id === r.ofTaskId);
    if (lead) lead.parts.push(text);
    else coming.push({ plant: r.plant, room: r.room, task: r.task, on: null, parts: [text] });
  }
  return { due, coming };
}

export function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning.";
  if (hour >= 12 && hour < 18) return "Good afternoon.";
  return "Good evening.";
}

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const count = (n: number): string => NUMBERS[n] ?? String(n);

/** Water is the one kind with its own word; every other kind says what the plant needs. */
function dueSentence(kind: string, plants: Plant[]): string {
  const [first] = plants;
  const water = kind === "water";
  if (plants.length === 1 && first) return water ? `${first.name} is thirsty.` : `${first.name} needs ${kindNoun(kind)}.`;
  return water ? `${count(plants.length)} plants are thirsty.` : `${count(plants.length)} plants need ${kindNoun(kind)}.`;
}

/** The one sentence under the greeting: what needs care now, and when the rest will. */
export function lede({ due, coming }: Journal, today: LocalDate): string {
  const next = coming.find((c) => c.on !== null);
  if (due.length === 0) {
    const first = "Nothing needs care today.";
    return next?.on ? `${first} Next up: ${next.plant.name} ${onDay(next.on, today)}.` : first;
  }
  const byKind = new Map<string, Map<string, Plant>>();
  for (const { task, plant } of due) {
    const kind = task.kind.trim().toLowerCase();
    byKind.set(kind, (byKind.get(kind) ?? new Map()).set(plant.id, plant));
  }
  const kinds = [...byKind.keys()].sort((a, b) => Number(b === "water") - Number(a === "water"));
  const sentences = kinds.map((k) => dueSentence(k, [...byKind.get(k)!.values()]));
  if (next?.on) sentences.push(`The rest are fine ${untilDay(next.on, today)}.`);
  return sentences.join(" ");
}

/** The line under a card's plant name: how late it is, or that it is due today. `late` colours it. */
export function dueText({ task, overdueDays }: DueCard): { text: string; late: boolean } {
  if (overdueDays === 0) return { text: `${kindVerb(task.kind)} today`, late: false };
  const span = overdueDays === 1 ? "since yesterday" : `for ${overdueDays} days`;
  if (task.kind.trim().toLowerCase() === "water") return { text: `thirsty ${span}`, late: true };
  return { text: `${kindVerb(task.kind)}, ${overdueDays === 1 ? "a day" : `${overdueDays} days`} late`, late: true };
}
