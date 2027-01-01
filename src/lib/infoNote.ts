import {useSyncExternalStore} from 'react';
import {type MowerEvent, parseEvent} from './events';
import {onTopic} from './mqttClient';
import {RPC, TOPIC} from './openmower';
import {askUntilAnswered, callRpc, methodsUnknown, onMethodsChanged, rpcMethods} from './rpc';

// which one is confirmed, where there can be several
type Which = Pick<MowerEvent, 'setting' | 'reason'>;

// something MowBite OS keeps in system.info until the user confirmed it (method). Read once, again when the methods
// change, the connection was lost or the mower tells its event, never in a rhythm. null without one
export function infoNote<T>(opts: {
  method: string;
  event: string;
  of: (info: Record<string, unknown>) => T | null;
  // what is left once the event says confirmed, here or on another phone
  left: (now: T, which: Which) => T | null;
}) {
  let now: T | null = null;
  const listeners = new Set<() => void>();
  function set(next: T | null) {
    if (next === now) return;
    now = next;
    listeners.forEach((l) => l());
  }

  // an answer only counts while it's the last one asked for
  let reading = 0;
  function confirmed(which: Which) {
    reading++;
    set(now && opts.left(now, which));
  }
  // false while the mower couldn't say (its methods timed out, system.info failed): the first read goes on until it could
  async function read(): Promise<boolean> {
    const n = ++reading;
    const methods = await rpcMethods();
    if (!methods && methodsUnknown()) return false;
    if (!methods?.has(opts.method)) {
      if (n === reading) set(null);
      return true;
    }
    try {
      const info = await callRpc<Record<string, unknown> | null>(RPC.systemInfo);
      if (n === reading) set(opts.of(info ?? {}));
      return true;
    } catch {
      // kept as it was
      return false;
    }
  }

  // reads until the mower could say, a newer ask takes the place of one still trying
  let stopAsking: (() => void) | undefined;
  function ask() {
    stopAsking?.();
    stopAsking = askUntilAnswered(read, () => undefined, (done) => !done);
  }

  let started = false;
  function start() {
    if (started) return;
    started = true;
    ask();
    onTopic(TOPIC.events, (payload) => {
      const text = payload.toString();
      if (!text.includes(opts.event)) return;
      const e = parseEvent(text);
      if (e?.type === opts.event && e.what === 'confirmed') confirmed(e);
      else ask();
    });
    onMethodsChanged(ask);
  }

  const get = () => now;
  // who shows it hears every change, the first one has it read
  function subscribe(l: () => void): () => void {
    start();
    listeners.add(l);
    return () => void listeners.delete(l);
  }
  return {
    now: get,
    subscribe,
    use: (): T | null => useSyncExternalStore(subscribe, get, () => null),
    // it goes for every client. throws what the mower answered
    async confirm(params: Which = {}): Promise<void> {
      await callRpc(opts.method, params);
      confirmed(params);
    },
  };
}
