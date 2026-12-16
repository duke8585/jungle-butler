import { daysBetween } from "../../shared/date";
import type { LocalDate } from "../../shared/model";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const dayOfWeek = (d: LocalDate): number => new Date(`${d}T00:00:00Z`).getUTCDay();

export const weekday = (d: LocalDate): string => WEEKDAYS[dayOfWeek(d)]!;

/** "Monday, 22 December" */
export const longDate = (d: LocalDate): string => `${WEEKDAYS_LONG[dayOfWeek(d)]}, ${Number(d.slice(8, 10))} ${MONTHS_LONG[Number(d.slice(5, 7)) - 1]}`;

/** "Wed, 16 Dec" — compact enough for the persistent top bar on narrow phones. */
export const compactDate = (d: LocalDate): string => `${WEEKDAYS[dayOfWeek(d)]}, ${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

/** A day in a sentence, within the coming week by name: "tomorrow", "Saturday", "Jan 6". Pair it with `on`/`until` via `onDay` and `untilDay`. */
function dayWords(d: LocalDate, today: LocalDate): { text: string; named: boolean } {
  const ahead = daysBetween(today, d);
  if (ahead <= 1) return { text: ahead === 1 ? "tomorrow" : "today", named: false };
  if (ahead < 7) return { text: WEEKDAYS_LONG[dayOfWeek(d)]!, named: true };
  return { text: shortDate(d, today), named: true };
}

/** "tomorrow", "on Saturday", "on Jan 6" */
export const onDay = (d: LocalDate, today: LocalDate): string => {
  const { text, named } = dayWords(d, today);
  return named ? `on ${text}` : text;
};

/** "until tomorrow", "until Saturday", "until Jan 6" */
export const untilDay = (d: LocalDate, today: LocalDate): string => `until ${dayWords(d, today).text}`;

/** "Dec 25", with the year once it is not this year's: "Jan 3, 2027". */
export function shortDate(d: LocalDate, today: LocalDate): string {
  const text = `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
  return d.slice(0, 4) === today.slice(0, 4) ? text : `${text}, ${d.slice(0, 4)}`;
}

/** When a task is due, in the shortest words that still locate it: "2d late", "Today", "Fri", "Dec 25". */
export function dueLabel(on: LocalDate, today: LocalDate): string {
  const ahead = daysBetween(today, on);
  if (ahead < 0) return `${-ahead}d late`;
  if (ahead === 0) return "Today";
  return ahead <= 7 ? weekday(on) : shortDate(on, today);
}

/** How long before `now` an instant was: "just now", "5m ago", "3h ago", "2d ago", then a date. */
export function ago(at: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(at).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 60 * 24 * 7) return `${Math.floor(minutes / (60 * 24))}d ago`;
  return shortDate(at.slice(0, 10) as LocalDate, now.toISOString().slice(0, 10) as LocalDate);
}
