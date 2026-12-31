import mqtt from 'mqtt';
import {stateFrom, type MowerState} from '@/hooks/useMowerState';
import {AWAY_PORT, isPublic, mowerIdOf, type AwayAddress} from './away';
import {parseAddress, WS_PORT} from './mowers';
import {isObj} from './mergeChanges';
import {TOPIC} from './openmower';
import type {OtherMower} from './settings';

// what a mower says about itself at an address: its id (MowBite OS) and what it's at
export interface Heard {
  port: number;
  mowerId: string | null;
  state: MowerState | null;
  areas: number | null;
}

// how long an address has to answer, and how much longer after the first word for the rest (what the broker kept comes
// right after subscribing)
const ANSWER_MS = 8000;
const REST_MS = 1500;

// asks the broker at an address without any access and leaves again, null when no mower answers there
export function hear(host: string, port: number, prefix = ''): Promise<Heard | null> {
  return new Promise((resolve) => {
    const c = mqtt.connect(`ws://${host}:${port}`, {connectTimeout: ANSWER_MS, reconnectPeriod: 0, clean: true});
    const heard: Heard = {port, mowerId: null, state: null, areas: null};
    let rest: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(limit);
      clearTimeout(rest);
      c.end(true);
      resolve(heard.mowerId || heard.state ? heard : null);
    };
    const limit = setTimeout(finish, ANSWER_MS);
    c.on('connect', () => c.subscribe([TOPIC.authStatus, TOPIC.robotState, TOPIC.map].map((t) => prefix + t)));
    c.on('message', (topic, payload) => {
      try {
        if (topic === prefix + TOPIC.robotState) heard.state = stateFrom(payload.toString());
        else {
          const said: unknown = JSON.parse(payload.toString());
          if (!isObj(said)) return;
          if (topic === prefix + TOPIC.authStatus) heard.mowerId = mowerIdOf(payload.toString()) ?? heard.mowerId;
          if (topic === prefix + TOPIC.map && Array.isArray(said.areas)) heard.areas = said.areas.length;
        }
      } catch {
        return;
      }
      if (heard.mowerId || heard.state) rest ??= setTimeout(finish, REST_MS);
    });
    c.on('error', finish);
    c.on('close', finish);
  });
}

export type Tested =
  // the mower itself, by its id
  | {is: 'mine'; address: AwayAddress}
  // OpenMower: the owner says whether it's theirs
  | {is: 'ask'; address: AwayAddress; heard: Heard}
  // home: MowBite OS there, but the one at home doesn't answer to compare it with
  | {is: 'none' | 'other' | 'public' | 'bad' | 'home'};

// a second address as typed for a mower, tried: MowBite OS from away on AWAY_PORT, else on the port at home. known: the id of
// that mower where this device has it already
export async function testAway(typed: string, m: OtherMower, known: string | null, ask = hear): Promise<Tested> {
  const at = parseAddress(typed);
  if (!at) return {is: 'bad'};
  if (isPublic(at.host)) return {is: 'public'};
  const ports = at.port !== null ? [at.port] : [AWAY_PORT, m.wsPort ?? WS_PORT];
  const [home, ...there] = await Promise.all([known ? null : ask(m.host, m.wsPort ?? WS_PORT, m.prefix), ...ports.map((p) => ask(at.host, p, m.prefix))]);
  const heard = there.find((h) => h?.mowerId) ?? there.find((h) => h !== null);
  if (!heard) return {is: 'none'};
  const address = {host: at.host, wsPort: heard.port};
  const mine = known ?? home?.mowerId ?? null;
  if (heard.mowerId) {
    if (mine) return mine === heard.mowerId ? {is: 'mine', address: {...address, mowerId: heard.mowerId}} : {is: 'other'};
    return {is: home ? 'other' : 'home'};
  }
  return mine ? {is: 'other'} : {is: 'ask', address, heard};
}
