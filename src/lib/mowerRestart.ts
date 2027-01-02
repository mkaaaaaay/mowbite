import {useEffect, useSyncExternalStore} from 'react';
import {hostNow, hostOffers, onHost, osOff, restartRefused, trialText, type HostStatus, type Mower} from './hostOs';
import {tr} from './i18n';
import {mowerStore} from './mowers';
import {REBOOT_MS, RPC} from './openmower';
import {onTrial, type RebootTimes, type UpdateStatus} from './osUpdate';
import {callCommand} from './rpc';
import {answerError} from './rpcText';
import {stillCounts} from './systemRestart';

// The whole mower restarted from the app (host.reboot, api 144), where its host offers it. It can't be reached meanwhile, so
// the app keeps the restart on this device for the mower looked at, until the host tells another start of it (boot_id)

export interface MowerRestart {
  // the start it was sent from
  boot: string;
  // when the mower took it, unix s by this device's clock
  heard: number;
  times: RebootTimes;
  // the failed one the host told of before
  failed: number | null;
  // back: another start of the mower, MowBite OS runs or stays off. stayed: still the same one after the time a restart
  // takes. missing while it's on its way
  end?: 'back' | 'stayed';
}
export const mowerRestart = mowerStore<MowerRestart>('mowerRestart', (v) =>
  typeof v.boot === 'string' && v.times && v.end !== 'back' && stillCounts(v.heard) ? (v as MowerRestart) : null,
);

// what the host's status makes of it, null where the host tells itself that it failed (reboot_failed)
export function settled(r: MowerRestart, h: HostStatus, now: number): MowerRestart | null {
  if (r.end === 'back' || !h.online) return r;
  if (h.boot_id !== r.boot) return osOff(h) || h.os?.state === 'running' ? {...r, end: 'back'} : r;
  if (h.reboot_failed && h.reboot_failed.t !== r.failed) return null;
  return r.end || now - r.heard < r.times.guide_after_s ? r : {...r, end: 'stayed'};
}
function look() {
  const r = mowerRestart.get();
  const h = hostNow();
  const next = r && h ? settled(r, h, Date.now() / 1000) : r;
  if (next !== r) mowerRestart.set(next);
}

// looked at with each status of the host, whatever page is open
let listening = false;
function subscribe(l: () => void) {
  if (!listening) {
    listening = true;
    onHost(look);
  }
  return mowerRestart.subscribe(l);
}
export function useMowerRestart(): MowerRestart | null {
  const restart = useSyncExternalStore(subscribe, mowerRestart.get, () => null);
  // (a mower that stayed has nothing new to tell)
  useEffect(() => {
    if (!restart || restart.end) return;
    const timer = setTimeout(look, (restart.heard + restart.times.guide_after_s) * 1000 - Date.now() + 100);
    return () => clearTimeout(timer);
  }, [restart]);
  return restart;
}

// how it's offered: open, locked while the mower works or holds an emergency stop, null not at all (a host without it, a
// system on trial, an update or a firmware on its way). An update that waits for its time gives way to it
export function rebootWay(h: HostStatus | undefined, mower: Mower, update: UpdateStatus | undefined, firmware: boolean): 'open' | 'locked' | null {
  if (!h?.os || !hostOffers(h, RPC.hostReboot) || !h.boot_id || !h.reboot_times || h.trial || firmware) return null;
  if (update && (onTrial(update) || (update.phase !== 'idle' && update.phase !== 'waiting_gate'))) return null;
  if (osOff(h)) return 'open';
  if (h.os.state !== 'running' || !mower.live) return null;
  return mower.state === 'IDLE' && !mower.emergency ? 'open' : 'locked';
}

// answered before the restart; never sent again by itself. An answer that comes late still counts
export async function rebootMower({boot_id, reboot_times, reboot_failed}: HostStatus) {
  const taken = () => mowerRestart.set({boot: boot_id!, heard: Date.now() / 1000, times: reboot_times!, failed: reboot_failed?.t ?? null});
  await callCommand(RPC.hostReboot, {}, REBOOT_MS, (answer) => !(answer instanceof Error) && taken());
  taken();
}
// why the host turned it down
export function rebootError(e: unknown): string {
  const reason = restartRefused(e, (refused) => (refused.reason === 'KERNEL_CRASH' ? 'the kernel crashed. Restart MowBite OS first.' : trialText(refused)));
  return reason === null ? answerError(e) : tr('Not restarted: {reason}', {reason});
}
