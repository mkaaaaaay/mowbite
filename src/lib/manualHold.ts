import {COMMAND_MS} from '@/hooks/useMowerActions';
import {liveNow, stateNow} from '@/hooks/useMowerState';
import {type BladeLease, MANUAL, MANUAL_MOWING, MANUAL_REFUSED} from './manualMowing';
import {callCommand, callStop, RpcError} from './rpc';

// how often the device holding the blade says it's there (the mower waits lease_s for it)
export const ALIVE_MS = 500;

// This device's hold on the blade of mowing by hand (lib/manualMowing): from the answer to its blade_on it says every
// ALIVE_MS that it's there, while the page shows, the state is fresh and the mower mows by hand without an emergency.
// Ending it sends blade off too, so the blade doesn't turn on until the lease runs out; not when the mower turned alive
// down: it has the blade off for this token already, a second device may hold it by then
let held: {lease: BladeLease; timer: ReturnType<typeof setInterval>} | null = null;
const listeners = new Set<() => void>();

const end = () => {
  if (!held) return false;
  clearInterval(held.timer);
  held = null;
  document.removeEventListener('visibilitychange', hidden);
  window.removeEventListener('pagehide', letGo);
  listeners.forEach((l) => l());
  return true;
};

// blade off from this device: its hold ends first, no alive after it
export function bladeOff(): Promise<unknown> {
  end();
  return callStop(MANUAL.bladeOff, {client: 'app'}, COMMAND_MS);
}

function letGo() {
  if (end()) bladeOff().catch(() => {});
}

function hidden() {
  if (document.hidden) letGo();
}

function alive() {
  const s = stateNow();
  if (document.hidden || !liveNow() || s?.current_state !== MANUAL_MOWING || s.emergency) return letGo();
  const token = held!.lease.token;
  callCommand(MANUAL.alive, {client: 'app', token}, held!.lease.lease_s * 1000).catch((e) => {
    // (no answer in time isn't one: the mower decides, the next goes out as planned)
    if (!(e instanceof RpcError) || e.code === 'timeout' || held?.lease.token !== token) return;
    if (e.data?.event === MANUAL_REFUSED) end();
    else letGo();
  });
}

export function holdBlade(lease: BladeLease) {
  end();
  held = {lease, timer: setInterval(alive, ALIVE_MS)};
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('pagehide', letGo);
  listeners.forEach((l) => l());
  alive();
}

// leaving the page or the mower: the hold ends and blade off goes out, if there was a hold
export const letGoBlade = letGo;

// the lease this device holds the blade with, null while it holds none
export const heldBlade = (): BladeLease | null => held?.lease ?? null;

export function onHeldChange(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}
