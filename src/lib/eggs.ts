'use client';

import {datumFromParams, useMowerParams} from '@/hooks/useMowerParams';
import {isNightTime} from './schedule';
import {sunTimes} from './sun';
import {useEffect, useState} from 'react';

// a link can set it, to show them to someone: #eggnow=2026-10-31T21:30 (#eggnow= clears it), for this visit only
if (typeof window !== 'undefined') {
  const now = new URLSearchParams(window.location.hash.slice(1)).get('eggnow');
  try {
    if (now !== null) sessionStorage.setItem('eggNow', now);
  } catch {}
}

// the hidden extras that come with a date or the time of day. "eggNow" in sessionStorage (an ISO time like
// 2026-10-31T21:30) stands in for the clock, so they can be seen out of season
export function eggNow(): Date {
  try {
    const v = sessionStorage.getItem('eggNow');
    const d = v ? new Date(v) : null;
    if (d && !Number.isNaN(d.getTime())) return d;
  } catch {}
  return new Date();
}

export const isHalloween = (d: Date) => d.getMonth() === 9 && d.getDate() === 31;

const clock = (d: Date) => d.toTimeString().slice(0, 5);

// halloween on the viewer's calendar, and whether it's dark at the mower (sunset to sunrise there, 6 pm to 6 am
// without its position). asked again every minute, the night comes in while the page is open
export function useHalloween(): {day: boolean; night: boolean} {
  const datum = datumFromParams(useMowerParams());
  const lat = datum?.lat;
  const lon = datum?.lon;
  const [now, setNow] = useState<{day: boolean; night: boolean}>({day: false, night: false});
  useEffect(() => {
    const check = () => {
      const d = eggNow();
      const day = isHalloween(d);
      const sun = lat !== undefined && lon !== undefined ? sunTimes(lat, lon) : null;
      const night = day && isNightTime(clock(d), sun);
      setNow((was) => (was.day === day && was.night === night ? was : {day, night}));
    };
    check();
    const t = setInterval(check, 60000);
    return () => clearInterval(t);
  }, [lat, lon]);
  return now;
}

export const stillPreferred = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// for an svg with moving icons: they stand still for who asked their device for less motion (css doesn't reach these animations)
export const calm = (svg: SVGSVGElement | null) => {
  if (svg && stillPreferred()) svg.pauseAnimations();
};
