import {locale, monthStyle} from './i18n';
import {upperFirst} from './text';

// a day as YYYY-MM-DD in local time; the scheduler compares it with its own date in the browser's time zone
export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// a time in a file name: YYYY-MM-DD-HHMM in local time
export const fileStamp = (d: Date) => `${localDay(d)}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

// today/yesterday in the app's language, like the weekday names. the formatters once per language, making them costs
// far more than formatting (the map's track picker labels every day while the mower drives)
const dayFormats = new Map<
  string,
  {
    rel: Intl.RelativeTimeFormat;
    date: Intl.DateTimeFormat;
    year: Intl.DateTimeFormat;
    numeric: Intl.DateTimeFormat;
    short: Intl.DateTimeFormat;
    month: Intl.DateTimeFormat;
    weekday: Intl.DateTimeFormat;
    weekdayLong: Intl.DateTimeFormat;
  }
>();
function dayFormat() {
  let f = dayFormats.get(locale());
  if (!f) {
    f = {
      rel: new Intl.RelativeTimeFormat(locale(), {numeric: 'auto'}),
      date: new Intl.DateTimeFormat(locale(), {weekday: 'short', day: 'numeric', month: monthStyle()}),
      year: new Intl.DateTimeFormat(locale(), {weekday: 'short', day: 'numeric', month: monthStyle(), year: 'numeric'}),
      numeric: new Intl.DateTimeFormat(locale(), {day: '2-digit', month: '2-digit', year: 'numeric'}),
      short: new Intl.DateTimeFormat(locale(), {day: '2-digit', month: '2-digit'}),
      month: new Intl.DateTimeFormat(locale(), {month: 'long'}),
      weekday: new Intl.DateTimeFormat(locale(), {weekday: 'short'}),
      weekdayLong: new Intl.DateTimeFormat(locale(), {weekday: 'long'}),
    };
    dayFormats.set(locale(), f);
  }
  return f;
}

// a month (YYYY-MM) by its name, "Dezember"
export const monthName = (month: string) => dayFormat().month.format(new Date(+month.slice(0, 4), +month.slice(5, 7) - 1, 1));

// weekday and date, "Mi., 11.11." or "Wed 11 Nov"
export const dayDate = (d: Date) => dayFormat().date.format(d);

// for a day that can lie further back: with its year when that's not this one, "Di., 11.11.2025" or "Tue, 11 Nov 2025"
export const dayDateYear = (d: Date) => (d.getFullYear() === new Date().getFullYear() ? dayFormat().date : dayFormat().year).format(d);

// the weekday of a moment (unix s), "So" or "Sonntag"
export const weekday = (t: number, long = false) => dayFormat()[long ? 'weekdayLong' : 'weekday'].format(new Date(t * 1000));

// "morgen" or "tomorrow"
export const tomorrow = () => dayFormat().rel.format(1, 'day');

// a day (unix s) in numbers with its year, "09.11.2026" or "09/11/2026"
export const numericDay = (t: number) => dayFormat().numeric.format(new Date(t * 1000));

// the same without the year, "09.11." or "09/11"
export const shortDay = (t: number) => dayFormat().short.format(new Date(t * 1000));

// a moment as a day in numbers and the time, "09.11.2026, 02:31"
// a day YYYY-MM-DD as the app writes days, as it came when it isn't one
export function dayText(date: string): string {
  const t = new Date(`${date}T00:00`).getTime();
  return Number.isNaN(t) ? date : numericDay(t / 1000);
}
export const numericDayClock = (t: number) => `${numericDay(t)}, ${clock(t)}`;

export function dayLabel(d: Date) {
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const f = dayFormat();
  if (dayKey(d) === dayKey(today)) return upperFirst(f.rel.format(0, 'day'));
  if (dayKey(d) === dayKey(yesterday)) return upperFirst(f.rel.format(-1, 'day'));
  return f.date.format(d);
}

// like fmt: one formatter per language, with or without seconds
const clockFormats = new Map<string, Intl.DateTimeFormat>();
export const clock = (t: number, seconds = false) => {
  const key = `${locale()} ${seconds}`;
  let f = clockFormats.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale(), {hour: '2-digit', minute: '2-digit', ...(seconds ? {second: '2-digit'} : {})});
    clockFormats.set(key, f);
  }
  return f.format(new Date(t * 1000));
};

// a moment as today, yesterday or its day, "Heute, 02:14"
export const nearClock = (t: number) => `${dayLabel(new Date(t * 1000))}, ${clock(t)}`;

// a moment with its day, "Di., 10.11., 07:15" (with the year when it's not this one)
export const dayClock = (t: number) => `${dayDateYear(new Date(t * 1000))}, ${clock(t)}`;

// the time alone today, else with its day
export const todayClock = (t: number) => (localDay(new Date(t * 1000)) === localDay() ? clock(t) : dayClock(t));

export function duration(seconds: number) {
  const m = Math.round(seconds / 60);
  if (m < 1) return '<1 min';
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

// "20260926" (event history file name) -> Date
export const parseDay = (d: string) => new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));

// [from, to) in pieces of at most a day (unix s): the mower's logs answer a day at a time
export function dayPieces(from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  for (let a = Math.floor(from); a < to; a += 86400) out.push([a, Math.ceil(Math.min(to, a + 86400))]);
  return out;
}
