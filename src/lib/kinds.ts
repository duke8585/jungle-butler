/** Task kinds are free text. These are the ones the app knows how to dress; any other kind gets the default. */
type KindInfo = { icon: string; label: string /** What one completed task is called when another task counts it: "after 2 waterings". */; noun: string };

const KNOWN = new Map<string, KindInfo>([
  ["water", { icon: "💧", label: "Water", noun: "watering" }],
  ["fertilize", { icon: "🌱", label: "Fertilize", noun: "fertilizing" }],
  ["repot", { icon: "🪴", label: "Repot", noun: "repotting" }],
  ["treat-pests", { icon: "🐛", label: "Treat pests", noun: "pest treatment" }],
]);

export const KIND_SUGGESTIONS = [...KNOWN.keys()];

const normalize = (kind: string): string => kind.trim().toLowerCase();

export const kindIcon = (kind: string): string => KNOWN.get(normalize(kind))?.icon ?? "•";

export const kindLabel = (kind: string): string => KNOWN.get(normalize(kind))?.label ?? kind;

/** `count` of the kind's noun: "1 watering", "2 waterings". */
export const kindCount = (kind: string, count: number): string => {
  const noun = KNOWN.get(normalize(kind))?.noun ?? kind;
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
};

/** "with next watering" when one is left, otherwise "after 2 waterings". */
export const afterLabel = (ofKind: string, remaining: number): string =>
  remaining === 1 ? `with next ${KNOWN.get(normalize(ofKind))?.noun ?? ofKind}` : `after ${kindCount(ofKind, remaining)}`;
