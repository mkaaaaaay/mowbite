import type {Weather, WeatherDay, WeatherHour} from '@/hooks/useWeather';
import {clock, tomorrow, weekday} from './dates';
import {dec, fmt, tr} from './i18n';
import {isSnow} from './weatherCodes';

// The weather in words: the line at the top of the pages and the forecast behind it (WeatherSheet), both from the same
// next and until (hooks/useWeather)

// rain or snow now or in the next 6 hours, null without
export function wetText({at, raining, snowing, next}: Weather): string | null {
  if (snowing) return tr('Snowing');
  if (raining) return tr('Raining');
  if (!next || next.at > at + 6 * 3600) return null;
  if (next.soon) return next.snow ? tr('Snow soon') : tr('Rain soon');
  const time = clock(next.at);
  return next.snow ? tr('Snow from around {time}', {time}) : tr('Rain from around {time}', {time});
}

// how long it stays as it is. without a time ahead it's what wetText says
export function outlook(w: Weather): string {
  const at = w.raining || w.snowing ? w.until : w.next?.at;
  if (at === undefined || at <= w.at) return wetText(w) ?? tr('Dry for the next 7 days');
  const time = clock(at);
  const i = w.days.filter((d) => d.at <= at).length - 1;
  const when = i > 0 ? tr('{day} around {time}', {day: i === 1 ? tomorrow() : dayName(w.days, i, true), time}) : tr('around {time}', {time});
  return w.snowing ? tr('Snow until {when}', {when}) : w.raining ? tr('Rain until {when}', {when}) : tr('Dry until {when}', {when});
}

// a whole number, never "-0"
export const whole = (v: number) => fmt(Math.round(v) || 0);

// the hour going on, with the weather as it is now, and the 23 after it
export function nextHours(w: Weather): WeatherHour[] {
  const [first, ...rest] = w.hours.filter((h) => h.at + 3600 > w.at).slice(0, 24);
  return first ? [{...first, temp: w.temp, code: w.code, day: w.day}, ...rest] : [];
}

// the hours of the i-th day, from midnight at the garden
export function dayHours({days, hours}: Weather, i: number): WeatherHour[] {
  const end = days[i + 1]?.at ?? Infinity;
  return hours.filter((h) => h.at >= days[i].at && h.at < end);
}

// a day of the forecast, today or its weekday: by its noon, a device in another time zone still has the garden's day then
export const dayName = (days: WeatherDay[], i: number, long = false) => (i === 0 ? tr('Today') : weekday(days[i].at + 43200, long));

// an hour above its column, "14", in a time zone off by half an hour "14:30". a new day in the row by its name
export function hourName(days: WeatherDay[], hours: WeatherHour[], i: number) {
  const day = i > 0 ? days.findIndex((d) => d.at === hours[i].at) : -1;
  return day > 0 ? {text: dayName(days, day), day: true} : {text: clock(hours[i].at).replace(':00', ''), day: false};
}

// how likely rain or snow is and how much comes down, '' where it's next to nothing
export const chance = ({percent}: {percent: number}) => (percent >= 20 ? `${percent}\u2009%` : '');
export function amount({code, mm, snow}: {code: number; mm: number; snow: number}): string {
  const [value, unit] = isSnow(code) ? [snow, 'cm'] : [mm, 'mm'];
  return value >= 0.1 ? `${dec(Math.round(value * 10) / 10)}\u2009${unit}` : '';
}
