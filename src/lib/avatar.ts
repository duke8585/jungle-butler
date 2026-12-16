const HUES = [95, 110, 140, 165, 200, 55, 25, 340];

/** A stable hue per plant, so its fallback tile keeps its colour from one visit to the next. */
export function avatarHue(plantId: string): number {
  let hash = 0;
  for (const ch of plantId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[hash % HUES.length]!;
}
