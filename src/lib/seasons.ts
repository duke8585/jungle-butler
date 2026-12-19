/** Winter as the Settings page edits it: one run of months from `start` to `end`, wrapping past December. */
export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Months `start` to `end` inclusive, 1-12, wrapping past December: (11, 2) is Nov, Dec, Jan, Feb. */
export function monthRange(start: number, end: number): number[] {
  const out = [start];
  for (let m = start; m !== end; ) {
    m = (m % 12) + 1;
    out.push(m);
  }
  return out.sort((a, b) => a - b);
}

/** The single run the months form, or null when they form none, more than one, or the whole year (MCP can store any set). */
export function asRange(months: readonly number[]): { start: number; end: number } | null {
  const set = new Set(months);
  if (set.size === 0 || set.size === 12) return null;
  const starts = [...set].filter((m) => !set.has(m === 1 ? 12 : m - 1));
  const [start] = starts;
  if (start === undefined || starts.length !== 1) return null;
  let end = start;
  while (set.has((end % 12) + 1)) end = (end % 12) + 1;
  return { start, end };
}

/** "November - February", or the month list when it is not one run. */
const monthName = (m: number): string => MONTH_NAMES[m - 1] ?? String(m);

export function describeWinter(months: readonly number[]): string {
  if (months.length === 0) return "no winter";
  const range = asRange(months);
  if (!range) return months.map((m) => monthName(m).slice(0, 3)).join(", ");
  return range.start === range.end ? monthName(range.start) : `${monthName(range.start)} - ${monthName(range.end)}`;
}

export const formatFactor = (f: number): string => `${Number(f.toFixed(2))}×`;
