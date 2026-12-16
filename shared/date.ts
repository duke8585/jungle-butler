import type { Instant, LocalDate } from "./model";

const DAY_MS = 86_400_000;

const utcMs = (d: LocalDate): number => Date.parse(`${d}T00:00:00Z`);

export const addDays = (d: LocalDate, days: number): LocalDate => new Date(utcMs(d) + days * DAY_MS).toISOString().slice(0, 10) as LocalDate;

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export const daysBetween = (from: LocalDate, to: LocalDate): number => Math.round((utcMs(to) - utcMs(from)) / DAY_MS);

export const monthOf = (d: LocalDate): number => Number(d.slice(5, 7));

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar day an instant falls on in `timezone`. */
export function localDateOf(at: Instant | Date, timezone: string): LocalDate {
  let fmt = formatters.get(timezone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
    formatters.set(timezone, fmt);
  }
  const parts = Object.fromEntries(fmt.formatToParts(typeof at === "string" ? new Date(at) : at).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}` as LocalDate;
}

export const isTimezone = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
