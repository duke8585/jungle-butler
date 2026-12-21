import { type Care, kindKey, type Trigger } from "../../shared/model";

/** Task kinds are free text. These are the ones the app knows how to dress; any other kind gets the default. */
type KindInfo = {
  icon: string;
  label: string;
  /** What one completed task is called when another task counts it: "after 2 waterings". */
  noun: string;
  /** The action in a sentence about the plant: "water today", "feed in 2 waterings". */
  verb: string;
  /** The button that records the task as done. */
  done: string;
};

const KNOWN = new Map<string, KindInfo>([
  ["water", { icon: "💧", label: "Water", noun: "watering", verb: "water", done: "Watered" }],
  ["fertilize", { icon: "🌱", label: "Fertilize", noun: "fertilizing", verb: "feed", done: "Fertilized" }],
  ["mist", { icon: "💦", label: "Mist", noun: "misting", verb: "mist", done: "Misted" }],
  ["repot", { icon: "🪴", label: "Repot", noun: "repotting", verb: "repot", done: "Repotted" }],
  ["treat-pests", { icon: "🐛", label: "Treat pests", noun: "pest treatment", verb: "treat pests", done: "Treated" }],
]);

export const KIND_SUGGESTIONS = [...KNOWN.keys()];

export const kindIcon = (kind: string): string => KNOWN.get(kindKey(kind))?.icon ?? "•";

export const kindLabel = (kind: string): string => KNOWN.get(kindKey(kind))?.label ?? kind;

export const kindNoun = (kind: string): string => KNOWN.get(kindKey(kind))?.noun ?? kind;

export const kindVerb = (kind: string): string => KNOWN.get(kindKey(kind))?.verb ?? kind;

/** The label of the button that marks a task done: "Watered", "Fertilized", otherwise "Done". */
export const doneLabel = (kind: string): string => KNOWN.get(kindKey(kind))?.done ?? "Done";

export const isKnownKind = (kind: string): boolean => KNOWN.has(kindKey(kind));

/** "feed in 2 waterings", "feed with next watering": a task that waits on `remaining` more of another kind. */
export const waitingText = (kind: string, ofKind: string, remaining: number): string =>
  remaining === 1 ? `${kindVerb(kind)} with next ${kindNoun(ofKind)}` : `${kindVerb(kind)} in ${kindCount(ofKind, remaining)}`;

/** `count` of the kind's noun: "1 watering", "2 waterings". */
const kindCount = (kind: string, count: number): string => `${count} ${kindNoun(kind)}${count === 1 ? "" : "s"}`;

/** "with next watering" when one is left, otherwise "after 2 waterings". */
export const afterLabel = (ofKind: string, remaining: number): string =>
  remaining === 1 ? `with next ${kindNoun(ofKind)}` : `after ${kindCount(ofKind, remaining)}`;

const ordinal = (n: number): string => {
  const rest = n % 100;
  const suffix = rest >= 11 && rest <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] || "th";
  return `${n}${suffix}`;
};

/** How a task repeats, in words: "7 days after last done", "Every 7 days", "Every 3rd watering". `ofKind` is the kind of the task an every_nth task counts. */
export function triggerText(trigger: Trigger, ofKind: string): string {
  if (trigger.type === "after_days") return trigger.days === 1 ? "1 day after last done" : `${trigger.days} days after last done`;
  if (trigger.type === "every_days") return trigger.days === 1 ? "Every day" : `Every ${trigger.days} days`;
  const noun = kindNoun(ofKind);
  return trigger.n === 1 ? `Every ${noun}` : `Every ${ordinal(trigger.n)} ${noun}`;
}

/** Water and fertilize chips take the theme's accent and sand colours; every other kind is outlined. */
export const careTone = (kind: string): "water" | "fertilize" | "other" => {
  const key = kindKey(kind);
  return key === "water" || key === "fertilize" ? key : "other";
};

/**
 * The kinds a plant can have a care remark for: its task kinds in task order, then kinds that have a remark but no task
 * (left behind when a task kind is renamed or archived), marked `orphan`.
 */
export function careKinds(care: Care, taskKinds: readonly string[]): { kind: string; orphan: boolean }[] {
  const fromTasks = [...new Set(taskKinds.map(kindKey))];
  const orphans = Object.keys(care).filter((k) => !fromTasks.includes(k));
  return [...fromTasks.map((kind) => ({ kind, orphan: false })), ...orphans.map((kind) => ({ kind, orphan: true }))];
}
