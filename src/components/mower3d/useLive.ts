import {useMowerMap} from '@/hooks/useMowerMap';
import {datumFromParams, useMowerParams} from '@/hooks/useMowerParams';
import {liveGlide, useMowerPosition} from '@/hooks/useMowerPosition';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {usePoll} from '@/hooks/usePoll';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useWeather} from '@/hooks/useWeather';
import type {Fact} from '@/lib/factRows';
import {loadLights, type Lights} from '@/lib/light';
import {RPC} from '@/lib/openmower';
import {createEaser} from '@/lib/poseEaser';
import {SET_OFF_AT} from '@/lib/reasonTexts';
import {settingsStore} from '@/lib/settings';
import type {GpsQuality} from '@/lib/status';
import {sunPosition} from '@/lib/sun';
import type {Glow} from '@/lib/mower3d/glow';
import {lightNow} from '@/lib/mower3d/leds';
import {ASK_MS, askLive, lastLive} from '@/lib/mower3d/liveChannel';
import type {Live} from '@/lib/mower3d/motion';
import type {Mower3d} from '@/lib/mower3d/mower';
import {picked3d} from '@/lib/mower3d/parts';
import {DAYLIGHT, surroundings, weatherLook, withRain} from '@/lib/mower3d/surroundings';
import {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {useMown} from './useMown';

// what the dashboard knows already and hands on to the small model and the 3D view
export interface Known {
  // fresh, else what's shown is old
  live: boolean;
  // %
  battery: number;
  gps: GpsQuality;
  // m/s, never below 0
  speed: number;
  // on the station's contacts, and full there
  charger: boolean;
  // on its way in or out
  docking: boolean;
  full: boolean;
  // an emergency stop to reset, and why one is on (lib/roslog)
  stopped: boolean;
  reasons: string[] | null;
  // all of the status card's, also those switched off
  facts: Fact[];
  temps: Fact[];
}

const MINUTE = 60000;

// goes up every minute while the page is seen
function useMinute(): number {
  const now = () => Math.floor(Date.now() / MINUTE);
  const [minute, setMinute] = useState(now);
  usePoll(async () => setMinute(now()), MINUTE / 4);
  return minute;
}

// the lights' effects, again every minute: another device can change them, and the quiet time begins and ends
function useLights(minute: number): Lights | null {
  const offered = !!useRpcMethods()?.has(RPC.lightGet);
  const [lights, setLights] = useState<Lights | null>(null);
  useEffect(() => {
    if (!offered) return;
    let gone = false;
    loadLights().then(
      (l) => !gone && setLights(l),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [offered, minute]);
  return offered ? lights : null;
}

// what the 3D view draws, asked for with every picture: the pose glides along the ones that come
export function useLive(mower: Mower3d, {live, battery, speed, charger, full, reasons}: Known, rpm: number | undefined, glow: Glow | null, tints: Live['tints'], track: boolean): (now: number) => Live {
  const state = useMowerStateValue((l) => l.state);
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const sent = useMowerPosition();
  const pose = sent ?? state?.pose ?? null;
  const station = useMowerMap()?.docking_stations[0];
  const mown = useMown(mower, pose);
  const params = useMowerParams();
  const datum = useMemo(() => datumFromParams(params), [params]);
  const minute = useMinute();
  const lights = useLights(minute);

  const channel = !!useRpcMethods()?.has(RPC.liveSubscribe);
  usePoll(async () => {
    if (channel) await askLive();
  }, ASK_MS);

  const picked = picked3d(settings);
  const forecast = useWeather(datum, picked.weather);
  const raining = picked.weather && !!state?.rain_detected;
  const around = useMemo(() => {
    const sun = picked.sun && datum ? sunPosition(datum.lat, datum.lon, new Date(minute * MINUTE)) : null;
    if (!sun && !forecast && !raining) return {light: null, weather: null};
    const told = weatherLook(forecast?.code ?? 0);
    const weather = raining ? withRain(told) : told;
    return {light: surroundings(sun ?? DAYLIGHT, weather, forecast?.wind, forecast?.windFrom), weather};
  }, [picked.sun, datum, minute, forecast, raining]);

  const emergency = !!state?.emergency;
  const dock = useMemo(() => (station ? {...station.position, heading: station.heading} : null), [station]);
  const now: Omit<Live, 'tilt' | 'wheels'> = {
    data: live && !!state,
    pose,
    speed,
    dock,
    docked: charger,
    rpm: rpm ?? 0,
    lifted: emergency && !!reasons?.some((r) => SET_OFF_AT[r] === 'lift'),
    glow,
    led: lights && state ? lightNow(lights, state, charger ? (full ? 'full' : 'charging') : null) : null,
    charge: battery / 100,
    tints,
    track,
    logo: picked.logo,
    mown,
    ...around,
  };

  // robot_state's pose comes once a second, without the glide of position/json
  const [slow] = useState(createEaser);
  const latest = useRef({now, glide: liveGlide(pose) ?? slow});
  useEffect(() => {
    if (!sent) slow.push(pose);
    latest.current = {now, glide: liveGlide(pose) ?? slow};
  });
  return useCallback((at: number) => {
    const {now, glide} = latest.current;
    const {tilt = null, wheels = null} = lastLive(at) ?? {};
    return {...now, tilt, wheels, pose: now.pose && (glide.at(at) ?? now.pose)};
  }, []);
}
