'use client';

import {actionRefused} from '@/lib/away';
import {homeHolds} from '@/lib/homeMower';
import {BLADE_OFF} from '@/lib/blade';
import {bladeKeep} from '@/lib/bladeKeep';
import {describe, reasonSentence, reasonText} from '@/lib/events';
import {tr} from '@/lib/i18n';
import {getMqttClient, topicStore, withPrefix} from '@/lib/mqttClient';
import {useCallback, useEffect, useState, useSyncExternalStore} from 'react';
import {ACTION, COMMAND, omActionId, ownActionId, OWN_NAMES_API, PARAM, RPC, TOPIC} from '@/lib/openmower';
import {knownSystemInfo, isMowbiteOs, askRunsMowbiteOs} from '@/lib/mowerOs';
import {runningMisfit} from '@/lib/osUpdate';
import {callCommand, knownMethods, RpcError} from '@/lib/rpc';
import {ONLY_AT_HOME, OTHER_MOWER_TEXT, refusalEvent, rpcErrorText} from '@/lib/rpcText';
import {knownParams} from './useMowerParams';
import {liveNow, onState, onWayJustNow, stateNow, type MowerState} from './useMowerState';

interface ActionInfo {
  action_id: string;
  action_name: string;
  // 1/0, not a bool
  enabled: boolean | 0 | 1;
  // MowBite OS at a start it doesn't take right now: why
  reason?: string;
}

// kept for the whole run, actions/json is retained and comes only once
const store = topicStore<{on: Record<string, boolean>; noStart: string | null}>(TOPIC.actions, {on: {}, noStart: null}, (payload) => {
  const list: ActionInfo[] = JSON.parse(payload.toString());
  const start = list.find((a) => omActionId(a.action_id) === ACTION.startMowing);
  return {
    on: Object.fromEntries(list.map((a) => [omActionId(a.action_id), !!a.enabled])),
    noStart: start && !start.enabled && typeof start.reason === 'string' ? start.reason : null,
  };
});
// for the blade's watch (hooks/useBlade), which listens for the actions on every page: kept first, a page with buttons
// opened later has them then
export const keepActions = () => store.start();

// what the mower answered to the last command sent as a call (MowBite OS): why it turned it down, no answer in time, or
// one that came late. event and eventId when the refusal also went out as that event, a page that shows it doesn't
// need this line too
export interface CommandNote {
  at: number;
  text: string;
  warn: boolean;
  event?: string;
  eventId?: string;
}
let note: CommandNote | null = null;
export const commandNote = () => note;
const noteListeners = new Set<() => void>();
function setNote(n: CommandNote | null) {
  note = n;
  noteListeners.forEach((l) => l());
}
const NOTE_MS = 15000;
// how long a command sent as a call waits for its answer
export const COMMAND_MS = 10000;

// the refusal in the words of its event (data.event, COMMAND_REFUSED for those that only come in the answer)
function refusalNote(e: RpcError): CommandNote {
  const ev = refusalEvent(e);
  if (!ev || ev.reason === 'HOME_ONLY') return {at: Date.now(), text: rpcErrorText(e), warn: true, event: ev?.type, eventId: ev?.id || undefined};
  const said = describe(ev, undefined, true);
  // a continue turned down comes as MOWING_REFUSED like a start
  const why = e.method === COMMAND[ACTION.resume].method && ev.type === 'MOWING_REFUSED' ? reasonText(ev) : '';
  // home from idle turned down comes as DRIVE_REFUSED like a drive to a point
  const home = e.method === RPC.dockingStart && ev.type === 'DRIVE_REFUSED' ? reasonText(ev) : '';
  const text = why ? tr('Not continued: {reason}', {reason: why}) : home ? tr('Not heading home: {reason}', {reason: home}) : said.text;
  return {at: Date.now(), text, warn: said.severity !== 'info', event: ev.type, eventId: ev.id || undefined};
}

// a tap on a command button holds back for a while the same button and what sets the mower off, like the continue that
// takes the place of pause. stopping, pausing and going home are never held back by a tap on another
export const TAP_LOCK_MS = 1000;
// (home from idle is a call without an action, its button goes by the call's name)
const SETS_OFF: string[] = [ACTION.startMowing, ACTION.resume, ACTION.startRecording, RPC.dockingStart];
export const setsOff = (id: string) => SETS_OFF.includes(id);
export const lockedAfter = (tapped: string, id: string) => id === tapped || setsOff(id);

// a change of the buttons this long after a tap came of it (the state the tap asked for), the lock starts again then
export const ROW_AFTER_TAP_MS = 10000;

// until when the button tapped (at) is held back: TAP_LOCK_MS, and again TAP_LOCK_MS once the buttons changed (rowAt)
// shortly after the tap, another one may be under the finger then
export function heldUntil(tapAt: number, rowAt: number): number {
  const changed = rowAt > tapAt && rowAt - tapAt < ROW_AFTER_TAP_MS;
  return Math.max(tapAt, changed ? rowAt : 0) + TAP_LOCK_MS;
}

// the command button tapped last while heldUntil holds it: what lockedAfter holds back meanwhile. row: the buttons shown
export function useTapLock(row = ''): [string | null, (id: string) => void] {
  const [tap, setTap] = useState<{id: string; at: number} | null>(null);
  const [rowAt, setRowAt] = useState(0);
  const [held, setHeld] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setRowAt(Date.now()));
    return () => clearTimeout(t);
  }, [row]);
  useEffect(() => {
    if (!tap) return;
    const until = heldUntil(tap.at, rowAt);
    const on = setTimeout(() => setHeld(Date.now() < until ? tap.id : null));
    const off = setTimeout(() => setHeld(null), until - Date.now());
    return () => {
      clearTimeout(on);
      clearTimeout(off);
    };
  }, [tap, rowAt]);
  const tapped = (id: string) => {
    setTap({id, at: Date.now()});
    setHeld(id);
  };
  return [held, tapped];
}

// what sets the mower or its blade off, or lets go of the emergency stop: only sent while the state is current, an old
// picture or a dead connection could send it into what the user can't see, and to a MowBite OS whose interface this app
// speaks (masterplan 3, api-Stand). stopping always goes
const NEEDS_LIVE: string[] = [...SETS_OFF, ACTION.resetEmergency, ACTION.recording('start_manual_mowing')];
const NEEDS_LIVE_CALLS = new Set<string>([...NEEDS_LIVE.flatMap((id) => COMMAND[id]?.method ?? []), RPC.dockingTest, RPC.dockingStart]);
export function heldBack(): CommandNote | null {
  const note = (text: string) => ({at: Date.now(), text, warn: true});
  if (!liveNow()) return note(getMqttClient().connected ? tr("Not sent, the mower hasn't reported for a while.") : tr('Not sent, no connection to the mower.'));
  const misfit = runningMisfit();
  return misfit ? note(tr('Not sent. {why}', {why: reasonSentence(misfit, 'UPDATE')})) : null;
}

// counts the commands sent: an answer only speaks while its command is the last one, a late one of an earlier command
// would read like the answer to the newer
let sent = 0;

// OpenMower idle after one of these sets off again by itself in its modes that start on their own: its own pause after
// the stop keeps it there until the next start
const ENDS_IDLE: string[] = [ACTION.abortUndocking, ACTION.abortDocking];
const FOLLOW_MS = 90000;
// the next state that comes, null for none within ms
const nextState = (ms: number): Promise<MowerState | null> =>
  new Promise((resolve) => {
    const done = (s: MowerState | null) => {
      off();
      clearTimeout(timer);
      resolve(s);
    };
    const off = onState(done);
    const timer = setTimeout(() => done(null), ms);
  });
async function keepStill() {
  const mine = sent;
  const way = onWayJustNow();
  const tapped = liveNow() ? stateNow()?.current_state : undefined;
  if (await askRunsMowbiteOs()) return;
  const say = (text: string, warn = true) => mine === sent && setNote({at: Date.now(), text, warn});
  const noAnswer = () => say(tr("The mower didn't answer (yet)."));
  const noEffect = () => say(tr('Too late to stop it. That had no effect.'));
  const stays = () => say(tr('Stopped. The mower stays where it is until started again.'), false);
  const byHand = knownParams()[PARAM.automaticMode] === 0;
  // (the pause only by a current state: from mowing the mower drives home for it)
  const state = liveNow() ? stateNow() : await nextState(COMMAND_MS);
  if (mine !== sent) return;
  if (!state) return void noAnswer();
  const current = state.current_state;
  // on its way at the tap and mowing by the time it's known what it is: the stop came too late or it set off again by itself
  const setOff = current === 'MOWING' && (tapped === 'UNDOCKING' || tapped === 'DOCKING');
  const at = setOff ? tapped : current;
  if (at === 'IDLE') {
    // in the dock since before the stop: a pause would keep it in there unnoticed
    if (byHand || (state.is_charging && way !== 'UNDOCKING')) return;
  } else if (at !== 'UNDOCKING' && at !== 'DOCKING') return void noEffect();

  // OpenMower can miss the stop (its wait for the position after undocking doesn't look for one), only its state says
  // what came of it. pause: set or not, undefined while that isn't answered
  let now = current;
  let late = setOff;
  let pause = byHand ? false : undefined;
  const end = () => {
    off();
    clearTimeout(timer);
  };
  // mowing after the stop it missed: stopped as what it does now, once
  const hold = () => {
    getMqttClient().publish(withPrefix(TOPIC.action), actionName(ACTION.pause));
    const done = () => {
      offHold();
      clearTimeout(tooLong);
    };
    const offHold = onState(({current_state: next}) => {
      if (mine !== sent) return done();
      if (next !== 'PAUSED' && next !== 'IDLE') return;
      done();
      stays();
    });
    const tooLong = setTimeout(() => {
      done();
      noEffect();
    }, COMMAND_MS);
  };
  const decide = () => {
    if (!late && now !== 'IDLE') return;
    end();
    if (!pause && now === 'MOWING' && at === 'UNDOCKING') hold();
    else if (late && pause) say(tr('Too late to stop it. The mower is heading home now and will stay there until started again.'));
    // (mowing again after its docking was stopped, it set off before a state said idle)
    else if (late && (byHand || at !== 'DOCKING')) noEffect();
    else if (pause) stays();
    else if (!byHand) say(tr('Stopped, but the mower may start again on its own. Press STOP on the mower if you want it to stay stopped.'));
  };
  const off = onState(({current_state: next}) => {
    if (mine !== sent) return end();
    late ||= next !== 'IDLE' && next !== 'UNDOCKING' && !(next === 'DOCKING' && now === 'DOCKING');
    now = next;
    if (pause !== undefined) decide();
  });
  const timer = setTimeout(end, FOLLOW_MS);
  if (byHand) return decide();
  // (as a command: sent again after a lost connection it could reach a mower that mows by then)
  const took = knownMethods()?.has(RPC.setParams)
    ? await callCommand<Record<string, unknown> | null>(RPC.setParams, {params: {[PARAM.manualPause]: true}}, COMMAND_MS).catch(() => null)
    : null;
  pause = took?.[PARAM.manualPause] === true;
  if (mine !== sent) return end();
  // (idle from before the pause was set can be over: the next state counts then)
  if (pause) return;
  if (liveNow()) decide();
  else noAnswer();
}

// sends what the action does: as its call where the mower names it in rpc.methods, else the action as ever (OpenMower,
// MowBite OS before the calls, a list that hasn't come yet). seen: the area and path the tap was meant for, a skip
// doesn't hit the next one then. never sent again by itself
export function sendCommand(id: string, seen?: {area?: number; path?: number}) {
  // (whether it gets there or not, this page doesn't keep the blade on any more)
  if (id === BLADE_OFF) bladeKeep.stop();
  const cmd = COMMAND[id];
  if (!cmd || !knownMethods()?.has(cmd.method)) {
    ++sent;
    const held = NEEDS_LIVE.includes(id) && heldBack();
    if (held) return setNote(held);
    if (actionRefused(id)) return setNote({at: Date.now(), text: tr(ONLY_AT_HOME), warn: true});
    const at = homeHolds(TOPIC.action, id);
    if (at) return setNote({at: Date.now(), text: tr(at === 'other' ? OTHER_MOWER_TEXT : 'Not sent, no connection to the mower.'), warn: true});
    setNote(null);
    const online = getMqttClient().connected;
    // plain text, not json. offline it's dropped, not kept for later
    if (!online) setNote({at: Date.now(), text: tr('Not sent, no connection to the mower.'), warn: true});
    getMqttClient().publish(withPrefix(TOPIC.action), actionName(id));
    if (online && ENDS_IDLE.includes(id)) void keepStill();
    return;
  }
  const params: Record<string, unknown> = {...cmd.params};
  if (cmd.method === 'mowing.skip_area' && typeof seen?.area === 'number') params.area = seen.area;
  if (cmd.method === 'mowing.skip_path' && typeof seen?.path === 'number') params.path = seen.path;
  sendCall(cmd.method, params);
}

// the action as the mower takes it: MowBite OS's own id from that api on
function actionName(id: string): string {
  const i = knownSystemInfo();
  return isMowbiteOs(i) && (i!.api ?? 0) >= OWN_NAMES_API ? ownActionId(id) : id;
}

// what a command sent as a call failed with, in words: not sent, no answer in time, or why the mower turned it down
export function failureNote(e: unknown): CommandNote {
  if (e instanceof RpcError && e.code === 'timeout')
    return {at: Date.now(), text: e.message === 'offline' ? tr('Not sent, no connection to the mower.') : tr("The mower didn't answer (yet)."), warn: true};
  return e instanceof RpcError ? refusalNote(e) : {at: Date.now(), text: String(e), warn: true};
}

// asked before it's sent home from idle (docking.start)
export const HOME_QUESTION =
  'The mower drives to the dock by itself, the blade stays off. Is the way clear and nobody close to it?';

// a command that is only a call (no action behind it), answered like the others
export function sendCall(method: string, extra: Record<string, unknown> = {}) {
  const mine = ++sent;
  const held = NEEDS_LIVE_CALLS.has(method) && heldBack();
  if (held) return setNote(held);
  setNote(null);
  const params = {client: 'app', ...extra};
  const say = (n: CommandNote) => mine === sent && setNote(n);
  const late = (a: unknown) =>
    say(a instanceof RpcError ? refusalNote(a) : {at: Date.now(), text: tr('The mower answered late, the command was carried out after all.'), warn: false});
  callCommand(method, params, COMMAND_MS, late).catch((e) => say(failureNote(e)));
}

// the last note while it's fresh, left out when the page shows its event anyway (shown: those event types)
export function useCommandNote(shown: readonly string[] = []): CommandNote | null {
  const n = useSyncExternalStore(
    (l) => {
      noteListeners.add(l);
      return () => noteListeners.delete(l);
    },
    commandNote,
    () => null,
  );
  const [, tick] = useState(0);
  useEffect(() => {
    if (!n) return;
    const t = setTimeout(() => tick((x) => x + 1), Math.max(0, n.at + NOTE_MS - Date.now()));
    return () => clearTimeout(t);
  }, [n]);
  // eslint-disable-next-line react-hooks/purity -- the timer above draws it again when it's over
  if (!n || Date.now() - n.at >= NOTE_MS) return null;
  return n.eventId && n.event && shown.includes(n.event) ? null : n;
}

export function useMowerActions(): {
  hasAction: (id: string) => boolean;
  // the mower has it, enabled right now or not
  knowsAction: (id: string) => boolean;
  // why it doesn't take a start right now, null where it does or doesn't say
  noStart: string | null;
  publishAction: (id: string, seen?: {area?: number; path?: number}) => void;
} {
  const {on: actions, noStart} = useSyncExternalStore(store.subscribe, store.get, store.initial);

  const hasAction = useCallback((id: string) => !!actions[id], [actions]);
  const knowsAction = useCallback((id: string) => id in actions, [actions]);

  return {hasAction, knowsAction, noStart, publishAction: sendCommand};
}
