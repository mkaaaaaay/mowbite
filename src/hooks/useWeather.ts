'use client';

import {isSnow, weatherKind} from '@/lib/weatherCodes';
import {useEffect, useState} from 'react';

// Open-Meteo (free, no key, CC BY 4.0). Only asked when switched on in the settings, with the
// position rounded to about a kilometer.
export interface Weather {
  // when it was asked, all times in unix seconds
  at: number;
  temp: number;
  code: number;
  day: boolean;
  max: number;
  min: number;
  // km/h, and where it comes from (degrees from north going east)
  wind: number;
  windFrom?: number;
  gusts: number;
  // never both: sleet and rain with some snow in it count as rain
  raining: boolean;
  snowing: boolean;
  // while it's dry the first wet hour of the 7 days (soon: within half an hour), while it's wet when that ends
  next?: {at: number; snow: boolean; soon: boolean};
  until?: number;
  // 7 days from midnight at the garden
  hours: WeatherHour[];
  days: WeatherDay[];
}
export interface WeatherHour {
  at: number;
  temp: number;
  code: number;
  day: boolean;
  percent: number;
  // rain and snow as water (mm), snow alone (cm)
  mm: number;
  snow: number;
}
export interface WeatherDay {
  at: number;
  code: number;
  max: number;
  min: number;
  percent: number;
  mm: number;
  snow: number;
  gusts: number;
  sunrise: number;
  sunset: number;
}

const EVERY_MS = 20 * 60 * 1000;
const RETRY_MS = 60 * 1000;
// an answer is kept this long without asking again: a little less than a round, else the next round finds it fresh
const FRESH_MS = EVERY_MS - 60 * 1000;
let cache: {key: string; at: number; data: Weather} | null = null;
// the request that's on its way: the watchers of a page ask at the same moments and share it
let pending: {key: string; p: Promise<Weather>} | null = null;

// the weather at a place now and the next hours, asked with the position rounded to about a kilometer. no hook, the home
// assistant card asks it the same way
export async function loadWeather(lat: number, lon: number): Promise<Weather> {
  lat = Math.round(lat * 100) / 100;
  lon = Math.round(lon * 100) / 100;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,weather_code,is_day,precipitation,snowfall,wind_speed_10m,wind_direction_10m,wind_gusts_10m' +
    '&hourly=temperature_2m,weather_code,is_day,precipitation,precipitation_probability,snowfall' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,snowfall_sum,wind_gusts_10m_max,sunrise,sunset' +
    '&forecast_days=7&timezone=auto&timeformat=unixtime';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`weather ${res.status}`);
  return readWeather(await res.json(), Date.now() / 1000);
}

// what the service answers, as columns of values
type Column = (number | null)[] | undefined;
interface Answer {
  current: Record<string, number | null | undefined>;
  hourly: {time: number[]} & Record<string, Column>;
  daily: {time: number[]} & Record<string, Column>;
}

const isWet = (h: WeatherHour) => h.mm >= 0.2 || h.percent >= 60;

export function readWeather(d: Answer, now: number): Weather {
  const c = d.current;
  const hours = d.hourly.time.map((at, i): WeatherHour => {
    const value = (name: string) => d.hourly[name]?.[i] ?? 0;
    return {
      at,
      temp: value('temperature_2m'),
      code: value('weather_code'),
      day: !!value('is_day'),
      percent: value('precipitation_probability'),
      mm: value('precipitation'),
      snow: value('snowfall'),
    };
  });
  const days = d.daily.time.map((at, i): WeatherDay => {
    const value = (name: string) => d.daily[name]?.[i] ?? 0;
    return {
      at,
      code: value('weather_code'),
      max: value('temperature_2m_max'),
      min: value('temperature_2m_min'),
      percent: value('precipitation_probability_max'),
      mm: value('precipitation_sum'),
      snow: value('snowfall_sum'),
      gusts: value('wind_gusts_10m_max'),
      sunrise: value('sunrise'),
      sunset: value('sunset'),
    };
  });
  const code = c.weather_code ?? 0;
  // the service counts snow as precipitation too
  const rainCode = ['drizzle', 'rain', 'thunder'].includes(weatherKind(code));
  const snowing = isSnow(code) || (!rainCode && (c.snowfall ?? 0) > 0);
  const raining = !snowing && (rainCode || (c.precipitation ?? 0) > 0);
  const wet = raining || snowing;
  // the first hour that's different, from the one going on
  const turn = hours.find((h) => h.at + 3600 > now && isWet(h) !== wet);
  const at = turn && Math.max(turn.at, now);
  return {
    at: now,
    temp: c.temperature_2m ?? 0,
    code,
    day: !!c.is_day,
    max: days[0].max,
    min: days[0].min,
    wind: c.wind_speed_10m ?? 0,
    windFrom: c.wind_direction_10m ?? undefined,
    gusts: c.wind_gusts_10m ?? 0,
    raining,
    snowing,
    next: turn && at && !wet ? {at, snow: isSnow(turn.code), soon: at - now < 1800} : undefined,
    // wet now although its hour is forecast dry: until the next full hour
    until: turn && wet ? (turn.at > now ? turn.at : turn.at + 3600) : undefined,
    hours,
    days,
  };
}

// asks for the weather now and every EVERY_MS, again a minute after a failure, coming back to the page or online: set
// gets it, null while there's none. returns what ends it
export function watchWeather(lat: number, lon: number, set: (w: Weather | null) => void): () => void {
  const key = `${lat},${lon}`;
  let alive = true;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    clearTimeout(retry);
    if (cache?.key === key && Date.now() - cache.at < FRESH_MS) return set(cache.data);
    if (pending?.key !== key) {
      const p = loadWeather(lat, lon).finally(() => {
        if (pending?.p === p) pending = null;
      });
      pending = {key, p};
    }
    pending.p.then(
      (w) => {
        cache = {key, at: Date.now(), data: w};
        if (alive) set(w);
      },
      // no internet or the service is down: the weather isn't shown until it answers again
      () => {
        if (!alive) return;
        set(null);
        retry = setTimeout(run, RETRY_MS);
      },
    );
  };
  const back = () => document.visibilityState === 'visible' && run();
  run();
  const timer = setInterval(run, EVERY_MS);
  window.addEventListener('online', run);
  document.addEventListener('visibilitychange', back);
  return () => {
    alive = false;
    clearInterval(timer);
    clearTimeout(retry);
    window.removeEventListener('online', run);
    document.removeEventListener('visibilitychange', back);
  };
}

export function useWeather(pos: {lat: number; lon: number} | undefined, enabled: boolean): Weather | null {
  const lat = pos ? Math.round(pos.lat * 100) / 100 : undefined;
  const lon = pos ? Math.round(pos.lon * 100) / 100 : undefined;
  const key = `${lat},${lon}`;
  const [data, setData] = useState<Weather | null>(cache?.key === key ? cache.data : null);

  useEffect(() => {
    if (!enabled || lat === undefined || lon === undefined) return;
    return watchWeather(lat, lon, setData);
  }, [enabled, lat, lon]);

  return enabled ? data : null;
}
