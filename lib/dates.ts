export const DEFAULT_TZ = 'Asia/Kolkata';
/** Calendar date (YYYY-MM-DD) of an instant in a timezone. */
export function dateInTz(instant: Date | string | number, tz = DEFAULT_TZ): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
}
const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export function addDays(d: string, n: number): string { return new Date(toUtc(d) + n * 864e5).toISOString().slice(0, 10); }
export function diffDays(a: string, b: string): number { return Math.round((toUtc(a) - toUtc(b)) / 864e5); }
export function fmt(d: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...opts }).format(new Date(toUtc(d)));
}

export const weekday = (d: string) => new Date(toUtc(d)).getUTCDay(); // 0 = Sunday
/** "Study day" of an instant: calendar day in tz, with the day rolling over at `rolloverHour` (e.g. 4 = 4 AM). */
export const studyDate = (instant: Date | string | number, tz = DEFAULT_TZ, rolloverHour = 0) =>
  dateInTz(new Date(instant).getTime() - rolloverHour * 36e5, tz);
/** A real instant that falls on calendar day `d` in tz (used to back-date completions). */
export function noonIn(d: string, tz = DEFAULT_TZ): string {
  let t = toUtc(d) + 12 * 36e5;
  for (let i = 0; i < 3 && dateInTz(t, tz) !== d; i++) t += (dateInTz(t, tz) > d ? -1 : 1) * 864e5 / 2;
  return new Date(t).toISOString();
}
