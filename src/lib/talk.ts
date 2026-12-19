import {parseEvent, refusalText} from './events';
import {tr} from './i18n';
import {brokerHost, onTopic} from './mqttClient';
import {isDemo, readStored, writeStored} from './mowers';
import {RPC, TOPIC} from './openmower';
import {TALK_LET_GO} from './reasonTexts';
import {callApp, RpcError} from './rpc';
import {refusalEvent} from './rpcText';
import {streamUrl} from './camera';

// talking through the mower's speaker (talk.*, masterplan 3.9a): the microphone first, then talk.start for a place to
// send to, then the sound over WHIP while the button is held. a let go in any phase gives everything back: the
// microphone, the connection and the mower's place

export interface TalkState {
  // connecting: from the press until the sound goes out
  phase: 'idle' | 'connecting' | 'talking';
  // when talking began (ms) and how long it may last (s)
  since: number;
  seconds: number;
  // a sentence for a few seconds after, why it ended or couldn't start
  notice: string;
  // what the button's note shows besides: the explanation before the first talk, or for a few seconds why it is locked
  hint: 'ask' | 'lock' | null;
}

export const NOTICE_MS = 4000;
export const ENDED_MS = 1500;
// how long talk.start may take, the mower answers within 2 s
const START_MS = 10000;
const STOP_MS = 5000;
const MAX_SECONDS = 600;
// leeway for TALK_ENDED's seconds against this device's own count
const LATE_S = 2;
export const EXPLAINED_KEY = 'mowbite-talk-explained';

let state: TalkState = {phase: 'idle', since: 0, seconds: 0, notice: '', hint: null};
const listeners = new Set<() => void>();
const set = (change: Partial<TalkState>) => {
  state = {...state, ...change};
  listeners.forEach((l) => l());
};
export const talkStore = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

// one press from its start to everything given back. seat: whether the mower holds a place for it, maybe while talk.start
// has no answer yet
interface Run {
  released: boolean;
  over: boolean;
  seat: 'none' | 'maybe' | 'yes';
  mic?: MediaStream;
  close?: () => Promise<void>;
  asking?: Promise<unknown>;
  // when talk.start went out (ms)
  asked?: number;
  timer?: ReturnType<typeof setTimeout>;
  done: Promise<void>;
  finished: () => void;
}
let run: Run | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

function say(text: string, ms: number) {
  clearTimeout(noticeTimer);
  set({notice: text});
  noticeTimer = setTimeout(() => set({notice: ''}), ms);
}

let hintTimer: ReturnType<typeof setTimeout> | undefined;
export function showHint(hint: TalkState['hint']) {
  clearTimeout(hintTimer);
  set({hint});
  if (hint === 'lock') hintTimer = setTimeout(() => set({hint: null}), NOTICE_MS);
}

const MIC = {audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1}};
const denied = (e: unknown) => e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
const stopTracks = (mic?: MediaStream) => mic?.getTracks().forEach((t) => t.stop());

// the sentence for an ending the mower names (TALK_ENDED) or a refusal (TALK_REFUSED)
export const wording = (type: 'TALK_ENDED' | 'TALK_REFUSED', reason: string) => refusalText({id: '', t: 0, type, reason});

// the question for the microphone asked on its own, so the app's explanation comes before Android's question: true once
// it's allowed
export async function askMicrophone(): Promise<boolean> {
  try {
    stopTracks(await navigator.mediaDevices.getUserMedia(MIC));
    return true;
  } catch {
    return false;
  }
}

export const explained = () => readStored<boolean>(EXPLAINED_KEY) === true;
export const markExplained = () => writeStored(EXPLAINED_KEY, true);

// gives all of a run back, once: the microphone, the connection, the place on the mower (not after the mower ended it
// itself, or turned it down)
async function finish(r: Run, text: string, ms = NOTICE_MS) {
  if (r.over) return r.done;
  r.over = true;
  clearTimeout(r.timer);
  stopTracks(r.mic);
  if (run === r) {
    if (text) say(text, ms);
    set({phase: 'idle', since: 0, seconds: 0});
  }
  try {
    await r.close?.().catch(() => {});
    await r.asking?.catch(() => {});
    if (r.seat !== 'none') await callApp(RPC.talkStop, {}, STOP_MS).catch(() => {});
  } finally {
    r.finished();
  }
}

// the sentence for what went wrong before or while the sound went out
function failure(e: unknown): string {
  if (denied(e)) return tr("MowBite isn't allowed to use the microphone. Allow it in Android's settings for MowBite.");
  // (the login off or not the app's account: the bridge turns it down before talk.start does, with the same reasons)
  const refused = refusalEvent(e);
  const reason = refused?.type === 'TALK_REFUSED' || refused?.type === 'REQUEST_REFUSED' ? String(refused.reason ?? '') : '';
  return reason ? wording('TALK_REFUSED', reason) : wording('TALK_ENDED', 'FAILED');
}

async function begin(r: Run, before: Promise<void>) {
  try {
    r.mic = await navigator.mediaDevices.getUserMedia(MIC);
    if (r.released) return void finish(r, '');
    // (a place the last press still holds is given back before asking for one)
    await before;
    if (r.released) return void finish(r, '');
    r.seat = 'maybe';
    r.asked = Date.now();
    const asking = callApp<{url: string; seconds?: number}>(RPC.talkStart, {}, START_MS).catch((e) => {
      // (an answer that turned it down holds no place, one that never came may)
      if (e instanceof RpcError && typeof e.code === 'number') r.seat = 'none';
      throw e;
    });
    r.asking = asking;
    const offer = await asking;
    r.seat = 'yes';
    if (r.released) return void finish(r, '');
    const url = streamUrl(offer.url, brokerHost());
    const lost = () => void finish(r, wording('TALK_ENDED', 'LOST'));
    const connect = isDemo() ? (await import('./demo/talk')).demoWhip : (await import('./talkWhip')).playWhip;
    r.close = await connect(url, r.mic, lost);
    // (the mower ended it while connecting: finish is done already, the connection is still to close)
    if (r.over) return void r.close().catch(() => {});
    if (r.released) return void finish(r, '');
    const seconds = Math.min(MAX_SECONDS, Number(offer.seconds) > 0 ? Number(offer.seconds) : MAX_SECONDS);
    r.timer = setTimeout(() => void finish(r, wording('TALK_ENDED', 'TIME')), seconds * 1000);
    set({phase: 'talking', since: Date.now(), seconds, notice: ''});
  } catch (e) {
    void finish(r, failure(e));
  }
}

let listening = false;
// the mower ending it from its side: its reason in words, the microphone and connection given back
function listen() {
  if (listening) return;
  listening = true;
  onTopic(TOPIC.events, (payload) => {
    const text = payload.toString();
    if (!text.includes('TALK_ENDED')) return;
    const e = parseEvent(text);
    // (only once the mower gave this press its place: another one's end isn't this one's)
    if (e?.type !== 'TALK_ENDED' || !run || run.over || run.seat !== 'yes') return;
    const r = run;
    // (one that began before this press asked, or a letting go before this press let go, is the end of the last press,
    // come late)
    if (typeof e.seconds === 'number' && e.seconds > (Date.now() - (r.asked ?? 0)) / 1000 + LATE_S) return;
    if (TALK_LET_GO.includes(e.reason ?? '') && !r.released) return;
    r.seat = 'none';
    const quiet = !e.reason || TALK_LET_GO.includes(e.reason);
    void finish(r, wording('TALK_ENDED', e.reason ?? ''), quiet ? ENDED_MS : NOTICE_MS);
  });
}

// the button went down: the microphone, then a place on the mower, then the sound
export function press() {
  if (run && !run.over && !run.released) return;
  listen();
  const before = run?.done ?? Promise.resolve();
  let finished = () => {};
  const done = new Promise<void>((resolve) => (finished = resolve));
  const r: Run = {released: false, over: false, seat: 'none', done, finished};
  run = r;
  clearTimeout(noticeTimer);
  set({phase: 'connecting', notice: ''});
  void begin(r, before);
}

// the button came up, or the page went away
export function release() {
  const r = run;
  if (!r || r.released || r.over) return;
  r.released = true;
  // (before the connection is there nothing else needs ending here, the steps in flight see it and give back)
  if (r.close) void finish(r, wording('TALK_ENDED', 'STOPPED'), ENDED_MS);
  else {
    stopTracks(r.mic);
    set({phase: 'idle'});
  }
}
