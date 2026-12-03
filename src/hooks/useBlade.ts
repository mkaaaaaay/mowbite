'use client';

import {BLADE_OFF, BLADE_OFF_EVERY_MS, bladeTold, BladeWatch, type Kept} from '@/lib/blade';
import {getMqttClient, onTopic, withPrefix} from '@/lib/mqttClient';
import {isMowbiteOs, knownSystemInfo} from '@/lib/mowerOs';
import {keptOs, mowerKey} from '@/lib/mowers';
import {omActionId, TOPIC} from '@/lib/openmower';
import {useSyncExternalStore} from 'react';
import {keepActions} from './useMowerActions';
import {liveNow, stateFrom} from './useMowerState';

// The watch over the blade of mowing by hand (lib/blade) for the whole app, whichever page is open: it sends the off
// as long as that's due, only with a connection and a fresh state

// by mower, in this tab only: the page that switched the blade on stays it when it's loaded again
const KEY = 'bladeWatch';
const storage = () => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
};
function load(): Kept | null {
  try {
    const k = JSON.parse(storage()?.getItem(mowerKey(KEY)) ?? 'null') as Kept | null;
    const mine = k?.mine && typeof k.mine.at === 'number' ? {at: k.mine.at, on: k.mine.on === true} : null;
    return k && typeof k.seenAt === 'number' ? {must: k.must === true, mine, seenAt: k.seenAt} : null;
  } catch {
    return null;
  }
}
let saved: string | null = null;
function save() {
  const kept = watch!.keep();
  const text = kept ? JSON.stringify(kept) : '';
  if (text === saved) return;
  saved = text;
  try {
    if (text) storage()?.setItem(mowerKey(KEY), text);
    else storage()?.removeItem(mowerKey(KEY));
  } catch {
    // without it a page loaded again doesn't know
  }
}

let watch: BladeWatch | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

// known now or from the last time. a mower that hasn't said counts as OpenMower: its oldest versions never answer
function os(): boolean {
  const i = knownSystemInfo();
  return i === undefined ? keptOs() === true : isMowbiteOs(i);
}

// after each change and when the next off is due
function step() {
  const w = watch!;
  const now = Date.now();
  if (os()) w.over();
  const send = w.due(now) && liveNow();
  if (send) w.sent(now);
  clearTimeout(timer);
  if (w.must) timer = setTimeout(step, w.due(now) ? BLADE_OFF_EVERY_MS : w.wait(now));
  save();
  // (once it counts as sent: the demo mower answers before publish is back)
  if (send) getMqttClient().publish(withPrefix(TOPIC.action), BLADE_OFF);
  listeners.forEach((l) => l());
}

export function watchBlade() {
  if (watch) return;
  watch = new BladeWatch(load());
  // (first, its own listener makes a state that comes the fresh one)
  liveNow();
  // (first too, the actions come retained and once: the pages' buttons go by what's kept there)
  keepActions();
  onTopic(TOPIC.actions, (payload, _, retained) => {
    let list: {action_id: string; enabled: unknown}[];
    try {
      list = JSON.parse(payload.toString());
      if (!Array.isArray(list)) return;
    } catch {
      return;
    }
    watch!.list(bladeTold(Object.fromEntries(list.map((a) => [omActionId(a.action_id), !!a.enabled]))), !retained);
    step();
  });
  onTopic(TOPIC.robotState, (payload, _, retained) => {
    if (retained) return;
    try {
      const s = stateFrom(payload.toString());
      watch!.state({recording: s.current_state === 'AREA_RECORDING', emergency: !!s.emergency}, Date.now());
    } catch {
      return;
    }
    step();
  });
}

// this page sends the start of mowing by hand (only with a fresh state, hooks/useMowerActions)
export function bladeStarted() {
  watchBlade();
  if (!liveNow()) return;
  watch!.started(Date.now());
  step();
}

export const bladeMust = (): boolean => !!watch?.must;

function subscribe(l: () => void) {
  watchBlade();
  listeners.add(l);
  return () => listeners.delete(l);
}

// the blade of mowing by hand on OpenMower, on until the mower confirmed it's off
export const useBladeOn = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => !!watch?.on,
    () => false,
  );
