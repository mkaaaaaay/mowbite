import type {Point} from '@/hooks/useMowerMap';
import {useSyncExternalStore} from 'react';
import {hostNow, hostOffers, onHost, osOff, refusedReason, restartRefused, trialText, type HostStatus, type Mower} from './hostOs';
import {tr} from './i18n';
import {rebootWay} from './mowerRestart';
import {mowerStore} from './mowers';
import {RPC} from './openmower';
import type {UpdateStatus} from './osUpdate';
import {dist} from './plannerGeometry';
import {REASONS} from './reasonTexts';
import {callCommand} from './rpc';
import {answerError} from './rpcText';

// The whole mower switched off from the app (host.power_off), where its host offers it. In its dock it drives out first
// (undocking.start, api 148). Off it can't say so itself: the app keeps that it saw it go off on this device for the
// mower looked at, until its host tells another start (boot_id)

// how far it drives out of the dock
export const OUT_CM = 20;

export interface PowerOff {
  // the start it goes off from
  boot: string;
  step: 'leaving' | 'off';
  // it drove out of its dock for it
  drove: boolean;
  // it stays on: called off, or it went wrong (power_off_failed)
  end?: 'canceled' | 'failed';
}
const STEPS: unknown[] = ['leaving', 'off'];
export const powerOff = mowerStore<PowerOff>('powerOff', (v) => (typeof v.boot === 'string' && STEPS.includes(v.step) && !v.end ? (v as PowerOff) : null));

// stopped by the app or a command, not a failure
const canceled = (h: HostStatus) => h.power_off_failed?.reason === 'STOPPED';
// a try that went wrong, until the next one
export const wentWrong = (h: HostStatus | undefined) => (h && !canceled(h) ? h.power_off_failed : undefined);

// what the host's status makes of it, the same one where nothing changed
export function followed(kept: PowerOff | null, h: HostStatus): PowerOff | null {
  if (!h.online || !h.boot_id) return kept;
  const mine = kept?.boot === h.boot_id ? kept : null;
  if (h.power_off) {
    const {step} = h.power_off;
    if (mine && !mine.end && mine.step === step) return mine;
    return {boot: h.boot_id, step, drove: step === 'leaving' || (!!mine && !mine.end && mine.drove)};
  }
  if (!mine || mine.end) return mine;
  return h.power_off_failed ? {...mine, end: canceled(h) ? 'canceled' : 'failed'} : null;
}
function look() {
  const kept = powerOff.get();
  const h = hostNow();
  const next = h ? followed(kept, h) : kept;
  if (next !== kept) powerOff.set(next);
}

// looked at with each status of the host, whatever page is open
let listening = false;
function subscribe(l: () => void) {
  if (!listening) {
    listening = true;
    onHost(look);
    look();
  }
  return powerOff.subscribe(l);
}
export const usePowerOff = () => useSyncExternalStore(subscribe, powerOff.get, () => null);
// on its way off: nothing else is started or restarted meanwhile
export const isGoingOff = (p: PowerOff | null) => !!p && !p.end;
export const useGoingOff = () => isGoingOff(usePowerOff());

// what to say of it now. off only where it was seen to switch itself off and is gone since: gone before that the
// connection may as well be lost. link: a page opened anew waits until the mower counts as unreachable
export function powerOffStage(p: PowerOff | null, h: HostStatus | undefined, link: {connected: boolean; unreachable: boolean}): 'leaving' | 'stopping' | 'off' | null {
  if (!p || p.end) return null;
  const gone = h?.online === false || (!link.connected && (!!h || link.unreachable));
  if (p.step === 'leaving') return gone || !h ? null : 'leaving';
  return gone ? 'off' : h ? 'stopping' : null;
}

// how it's offered, null not at all: open, locked while the mower works or holds an emergency stop (like the restart),
// dock: in its dock on a MowBite OS that doesn't drive out for it, stopped: MowBite OS is off, which alone tells the contacts
export type PowerOffWay = 'open' | 'locked' | 'dock' | 'stopped' | null;
export function powerOffWay(
  h: HostStatus | undefined,
  methods: Set<string> | null | undefined,
  mower: Mower & {charging: boolean},
  update: UpdateStatus | undefined,
  firmware: boolean,
): PowerOffWay {
  if (!hostOffers(h, RPC.hostPowerOff)) return null;
  const way = rebootWay(h, mower, update, firmware);
  if (way !== 'open') return way;
  if (osOff(h)) return 'stopped';
  return mower.charging && !methods?.has(RPC.undockingStart) ? 'dock' : 'open';
}

// not on the contacts, but maybe in a dock without power: near the dock or without a position to go by
const NEAR_DOCK = 0.5;
export const maybeInDock = (charging: boolean, at: Point | null, dock: Point | undefined) => !charging && (!at || !dock || dist(at, dock) < NEAR_DOCK);

// answered before it drives or goes off; never sent again by itself
export const switchOff = (leave: boolean) => callCommand<{powering_off: boolean; leaving: boolean}>(RPC.hostPowerOff, leave ? {leave_station: true} : {}, 20000);

export const IN_DOCK_TEXT = "The mower can't turn off in the dock. Drive it out first.";
export const OS_OFF_TEXT = "MowBite OS isn't running. Restart it first.";
const own = (reason: unknown) => (reason === 'NOT_RUNNING' ? OS_OFF_TEXT : undefined);
const notOff = (reason: string) => tr("Couldn't turn off: {reason}", {reason});

// why the host turned it down
export function powerOffError(e: unknown): string {
  const reason = restartRefused(e, (refused) => (refused.reason === 'ON_DOCK' ? IN_DOCK_TEXT : (own(refused.reason) ?? trialText(refused))));
  return reason === null ? answerError(e) : notOff(reason);
}
// why one the host had taken went wrong, null where it doesn't say in a word the app knows
export function powerOffFailed(failed: {reason?: string | null}): string | null {
  const {reason} = failed;
  return reason && (own(reason) || REASONS[reason]) ? notOff(refusedReason({id: '', t: 0, type: 'DRIVE_REFUSED', reason}, own(reason))) : null;
}
