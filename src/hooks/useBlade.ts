'use client';

import {BLADE_OFF, BLADE_OFF_EVERY_MS, bladeTold, BladeWatch, type Kept} from '@/lib/blade';
import {bladeKeep, KEEP_EVERY_MS, keepId} from '@/lib/bladeKeep';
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
// by the last live state
let recording = false;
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
  if (send) {
    bladeKeep.stop();
    getMqttClient().publish(withPrefix(TOPIC.action), BLADE_OFF);
  }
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
    const told = bladeTold(Object.fromEntries(list.map((a) => [omActionId(a.action_id), !!a.enabled])));
    watch!.list(told, !retained);
    bladeKeep.told(told);
    step();
  });
  onTopic(TOPIC.robotState, (payload, _, retained) => {
    if (retained) return;
    try {
      const s = stateFrom(payload.toString());
      recording = s.current_state === 'AREA_RECORDING';
      watch!.state({recording, emergency: !!s.emergency}, Date.now());
      if (s.emergency) bladeKeep.stop();
    } catch {
      return;
    }
    step();
  });
}

// send: the start of mowing by hand goes out from this page (only with a fresh state, hooks/useMowerActions). on OpenMower
// with this page's word for the container (lib/bladeKeep) right before it, and right after it: a start held up on its
// way brings one along
export function bladeStart(send: () => void) {
  watchBlade();
  if (!liveNow()) return send();
  const now = Date.now();
  watch!.started(now);
  step();
  if (os()) return send();
  watchTaken();
  const id = keepId();
  setOwn(id);
  bladeKeep.start(id, now);
  sayKeep(id);
  send();
  if (bladeKeep.running) sayKeep(id);
  clearInterval(keeping);
  keeping = setInterval(keep, KEEP_EVERY_MS);
}

const sayKeep = (id: string) => getMqttClient().publish(withPrefix(TOPIC.bladeKeep), id);
let keeping: ReturnType<typeof setInterval> | undefined;
function keep() {
  // (the page's own off when it's hidden is only sent with the blade known to be on)
  if (document.hidden) bladeKeep.stop();
  const id = bladeKeep.due(Date.now(), liveNow() && recording);
  if (id) sayKeep(id);
  if (!bladeKeep.running) clearInterval(keeping);
}

// the id of this page's last start, in this tab only: the blade the container switched off is told by it, also after the
// page was loaded again
const OWN = 'bladeKeep';
let own: string | null | undefined;
const ownId = () => (own === undefined ? (own = storage()?.getItem(mowerKey(OWN)) ?? null) : own);
function setOwn(id: string | null) {
  own = id;
  try {
    if (id) storage()?.setItem(mowerKey(OWN), id);
    else storage()?.removeItem(mowerKey(OWN));
  } catch {
    // without it a page loaded again doesn't know
  }
  listeners.forEach((l) => l());
}
let takenId: unknown;
let watchingTaken = false;
export function watchTaken() {
  if (watchingTaken || os()) return;
  watchingTaken = true;
  onTopic(TOPIC.bladeOff, (payload) => {
    try {
      takenId = JSON.parse(payload.toString())?.id;
    } catch {
      return;
    }
    listeners.forEach((l) => l());
  });
}
// the container switched off the blade this page had switched on, until its next start or until it's left
export const bladeTaken = (): boolean => !!ownId() && takenId === ownId();
export function bladeLeft() {
  bladeKeep.stop();
  setOwn(null);
}

export const bladeMust = (): boolean => !!watch?.must;

function subscribe(l: () => void) {
  watchBlade();
  listeners.add(l);
  return () => listeners.delete(l);
}

function subscribeTaken(l: () => void) {
  watchTaken();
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

// the same from this page's start on, before the mower confirmed that
export const useBladeMayTurn = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => !!watch?.mayTurn,
    () => false,
  );

export const useBladeTaken = (): boolean =>
  useSyncExternalStore(
    subscribeTaken,
    bladeTaken,
    () => false,
  );
