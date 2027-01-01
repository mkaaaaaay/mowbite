import {Buffer} from 'buffer';
import type {MqttClient} from 'mqtt';
import {settingsStore} from '../settings';
import {demoOn} from './flags';
import type {World} from './world';

// Stands in for the connection to a broker while the demo mower is picked: what the app subscribes to and publishes
// goes to lib/demo/world, loaded once it's needed. Only the part of the mqtt client the app uses.

type Listener = (...args: unknown[]) => void;

const matches = (pattern: string, topic: string) => {
  if (pattern === topic) return true;
  const p = pattern.split('/');
  const t = topic.split('/');
  return p.length === t.length && p.every((part, i) => part === '+' || part === t[i]);
};

export function demoClient(): MqttClient {
  const listeners = new Map<string, Set<Listener>>();
  // the wrappers of once(), so off() finds them by the listener it was given
  const wrapped = new Map<Listener, Listener>();
  const subscribed = new Set<string>();
  let world: World | null = null;

  const emit = (event: string, ...args: unknown[]) => [...(listeners.get(event) ?? [])].forEach((l) => l(...args));
  const deliver = (topic: string, text: string, retain = false) => {
    if (!client.connected) return;
    for (const s of subscribed) {
      if (matches(s, topic)) {
        emit('message', topic, Buffer.from(text), {retain});
        return;
      }
    }
  };

  const client = {
    connected: false,
    // MowBite OS answers its login to the client's own id (lib/auth/login), only the demo with it (lib/demo/auth) has one
    // (with talking, an access's name too: its own branch names it, lib/mqttClient appBranch)
    options:
      demoOn('Login') || demoOn('Talk')
        ? {clientId: `mb_demo${Math.random().toString(36).slice(2, 12)}`, ...(demoOn('Talk') && {username: 'd-demo000001'})}
        : {},
    on(event: string, l: Listener) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(l);
      return client;
    },
    once(event: string, l: Listener) {
      const w: Listener = (...args) => {
        client.off(event, l);
        l(...args);
      };
      wrapped.set(l, w);
      return client.on(event, w);
    },
    off(event: string, l: Listener) {
      listeners.get(event)?.delete(wrapped.get(l) ?? l);
      wrapped.delete(l);
      return client;
    },
    subscribe(topics: string | string[], opts?: unknown, cb?: unknown) {
      const done = typeof opts === 'function' ? opts : cb;
      for (const t of Array.isArray(topics) ? topics : [topics]) {
        if (subscribed.has(t)) continue;
        subscribed.add(t);
        // like retained messages, right after subscribing. as the mower is by then, so none comes after a newer one
        setTimeout(() => (world?.retained(t) ?? []).forEach(([topic, text]) => deliver(topic, text, true)), 0);
      }
      if (typeof done === 'function') setTimeout(() => done(null), 0);
      return client;
    },
    unsubscribe(topics: string | string[]) {
      for (const t of Array.isArray(topics) ? topics : [topics]) subscribed.delete(t);
      return client;
    },
    publish(topic: string, message: string | Buffer, opts?: {properties?: {responseTopic?: string}}) {
      // the stick's commands are bson, the rest text
      world?.published(topic, typeof message === 'string' ? message : new Uint8Array(message), opts?.properties?.responseTopic);
      return client;
    },
  };

  void Promise.all([import('./world'), demoOn('Login') ? import('./auth') : null]).then(([{createWorld}, auth]) => {
    world = createWorld((topic, text) => deliver(topic, text), {
      login: auth?.demoLogin,
      // the demo mower docks like the one its icon shows
      backsIn: () => settingsStore.snapshot().icons?.mower === 'tron',
    });
    // the click tests (e2e/) reach the demo mower with this, like another phone would, and set what goes on around it
    // (the gps's accuracy and the like)
    const {retained, published, tick, ahead, stick, emergency, refuseReset, cameras, set, login, remote, inspect} = world;
    // drop: the connection lost, as when the wifi goes, until back
    const drop = () => {
      client.connected = false;
      emit('close');
    };
    const back = () => {
      client.connected = true;
      emit('connect');
    };
    if (typeof window !== 'undefined')
      (window as {mowbiteDemo?: Partial<World> & {drop: () => void; back: () => void}}).mowbiteDemo = {retained, published, tick, ahead, stick, emergency, refuseReset, cameras, set, drop, back, login, remote, inspect};
    back();
  });
  return client as unknown as MqttClient;
}
