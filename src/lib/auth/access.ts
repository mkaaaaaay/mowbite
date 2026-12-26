import {readStored, writeStored} from '../mowers';

// what this device logs in to MowBite OS with (FP56), kept only on this device per broker address and mower: the
// account the mower made for it and the device key, its MQTT password
export interface Access {
  mower_id: string;
  user: string;
  key: string;
  device_id: string;
  // when its own mower first turned the key down (ms)
  refused?: number;
  // its mower showed that it knows the key (auth.mower_proof): from then on the key goes out only after it did so again
  proves?: boolean;
}
// per broker address one access per mower, and the mower the address showed last: a connection takes its access
interface Kept {
  last: string | null;
  list: Access[];
}

// a key its mower turned down is tried once more this long after, when turned down again it goes
export const RETRY_MS = 60000;

const keyOf = (broker: string) => `mowbite.auth.${broker}`;
const isAccess = (a: Access) =>
  !!a && typeof a.mower_id === 'string' && typeof a.user === 'string' && typeof a.key === 'string' && typeof a.device_id === 'string' && (a.refused === undefined || typeof a.refused === 'number');
function kept(broker: string): Kept {
  const k = readStored<Partial<Kept>>(keyOf(broker));
  return {last: typeof k?.last === 'string' ? k.last : null, list: Array.isArray(k?.list) ? k.list.filter(isAccess) : []};
}

// who hears when what's kept here or a key turned down changes (accessStore.subscribe)
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  listeners.forEach((l) => l());
};
function keep(broker: string, k: Kept) {
  writeStored(keyOf(broker), k.list.length ? k : null);
  changed();
}
export const accessStore = {
  version: () => version,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

// the key the broker turned down last, until a status tells which mower is on the address
let turnedDown: string | null = null;
// the key the connection open now was taken with, null without one
let connectedWith: string | null = null;
// a key the mower at the address couldn't show it knows, until one there does or this device signs in again
let unproven: string | null = null;
// mowers whose access went here after it was turned down twice, for the note until the page goes
const signedOut = new Set<string>();
// turned down by its mower once, the one more try not yet due
const waiting = (a: Access, now = Date.now()) => a.refused !== undefined && now >= a.refused && now - a.refused < RETRY_MS;

export const accessOf = (broker: string, mowerId: string) => kept(broker).list.find((a) => a.mower_id === mowerId) ?? null;
export const anyAccess = (broker: string) => kept(broker).list.length > 0;
export const lastMower = (broker: string) => kept(broker).last;
// the access for calls to this mower: not turned down by it, nor by the broker just now
export function usableAccess(broker: string, mowerId: string) {
  const a = accessOf(broker, mowerId);
  return a && a.refused === undefined && a.key !== turnedDown && a.key !== unproven ? a : null;
}
// for the note on the sign-in page: the mower turned this device's key down
export function refusedBy(broker: string, mowerId: string) {
  const a = accessOf(broker, mowerId);
  return (!!a && (a.refused !== undefined || a.key === unproven)) || signedOut.has(mowerId);
}
// what the mower at the address answered when asked whether it knows this key
export function noteProof(broker: string, a: Access, knows: boolean) {
  if (!knows) unproven = a.key;
  else if (unproven === a.key) unproven = null;
  const k = kept(broker);
  if (knows && !a.proves) keep(broker, {...k, list: k.list.map((x) => (x.key === a.key ? {...x, proves: true} : x))});
  else changed();
}

// logged in to a mower: its access, the one a connection to the address takes from now on. another mower's stays
export function writeAccess(broker: string, a: Access) {
  signedOut.delete(a.mower_id);
  keep(broker, {last: a.mower_id, list: [...kept(broker).list.filter((x) => x.mower_id !== a.mower_id), a]});
}
// signed out or turned off there: that mower's access goes, another one's stays
export function dropAccess(broker: string, mowerId: string) {
  signedOut.delete(mowerId);
  const k = kept(broker);
  keep(broker, {...k, list: k.list.filter((x) => x.mower_id !== mowerId)});
}
// the mower taken out of the list: every access kept for the address
export const dropAllAccess = (broker: string) => keep(broker, {last: null, list: []});

// the access a connection to the address takes: the one of the mower it showed last, unless the broker turned its key
// down a moment ago or its mower did less than a minute ago
export function connectAccess(broker: string): Access | null {
  const k = kept(broker);
  const a = k.list.find((x) => x.mower_id === k.last);
  return a && a.key !== turnedDown && !waiting(a) ? a : null;
}
export const connectedKey = () => connectedWith;
// how many connections were taken so far, for what's due once on each
let taken = 0;
export const connectionNo = () => taken;
// connected without the key while the mower is asked for its proof: calls wait, on this connection the broker would drop
// them. what comes of it is another connection with the key, or settled here (settleKey), at the latest after a while
const KEY_WAIT_MS = 3000;
let awaited: ReturnType<typeof setTimeout> | null = null;
const settledHeard = new Set<() => void>();
export const keyAwaited = () => awaited !== null;
export function awaitKey(on: boolean) {
  if (awaited) clearTimeout(awaited);
  awaited = on ? setTimeout(settleKey, KEY_WAIT_MS) : null;
}
export function settleKey() {
  if (!awaited) return;
  awaitKey(false);
  [...settledHeard].forEach((l) => l());
}
export function onKeySettled(l: () => void) {
  settledHeard.add(l);
  return () => void settledHeard.delete(l);
}
// a connection taken, with this key or without one
export function accessConnected(key: string | null) {
  connectedWith = key;
  taken++;
}
// a connection turned down with this key (CONNACK 5, 0x86 or 0x87): the next ones go without it
export function accessTurnedDown(key: string) {
  turnedDown = key;
  changed();
}

// what a status of the mower mowerId on the address tells about its access. a key turned down counts only for the mower
// it belongs to: the first time it's tried once more a minute later, the second time it goes; turned down by another
// mower on the address it stays. taken with that key again, it's fine. open: none needed anymore (turned off, also
// from another device). returns when its one more try is due (ms), null without one waiting
export function noteStatus(broker: string, mowerId: string, open: boolean, now = Date.now()): number | null {
  const k = kept(broker);
  const a = k.list.find((x) => x.mower_id === mowerId);
  const was = turnedDown;
  const down = !!a && a.key === was;
  turnedDown = null;
  let next: Access | null | undefined = a;
  if (a && open) next = null;
  else if (a && down && a.refused === undefined) next = {...a, refused: now};
  else if (a && down && !waiting(a, now)) {
    next = null;
    signedOut.add(mowerId);
  } else if (a && a.refused !== undefined && !down && connectedWith === a.key) next = {mower_id: a.mower_id, user: a.user, key: a.key, device_id: a.device_id, ...(a.proves && {proves: true})};
  const list = next === a ? k.list : k.list.flatMap((x) => (x !== a ? [x] : next ? [next] : []));
  if (list !== k.list || (list.length && k.last !== mowerId)) keep(broker, {last: mowerId, list});
  else if (was) changed();
  return next?.refused !== undefined ? next.refused + RETRY_MS : null;
}
