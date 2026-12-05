import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

// a broker in a few lines: subscriptions, what went out, and an answer handed back as the mower would
const broker = vi.hoisted(() => {
  type L = (...a: unknown[]) => void;
  const on = new Map<string, Set<L>>();
  const b = {
    connected: true,
    subscribed: [] as string[],
    unsubscribed: [] as string[],
    sent: [] as {topic: string; text: string; opts: unknown}[],
    on(e: string, l: L) {
      if (!on.has(e)) on.set(e, new Set());
      on.get(e)!.add(l);
      return b;
    },
    once(e: string, l: L) {
      const w: L = (...a) => {
        b.off(e, w);
        l(...a);
      };
      return b.on(e, w);
    },
    off(e: string, l: L) {
      on.get(e)?.delete(l);
      return b;
    },
    emit: (e: string, ...a: unknown[]) => [...(on.get(e) ?? [])].forEach((l) => l(...a)),
    subscribe(t: string, _o: unknown, done: () => void) {
      b.subscribed.push(t);
      done();
      return b;
    },
    unsubscribe(t: string) {
      b.unsubscribed.push(t);
      return b;
    },
    publish(topic: string, text: string, opts: unknown) {
      b.sent.push({topic, text, opts});
      return b;
    },
    answer(text: string) {
      const id = JSON.parse(b.sent[b.sent.length - 1].text).client;
      b.emit('message', `p/mowbite/stop/response/${id}`, Buffer.from(text));
    },
    reset() {
      on.clear();
      b.connected = true;
      b.subscribed = [];
      b.unsubscribed = [];
      b.sent = [];
    },
  };
  return b;
});
vi.mock('./mqttClient', () => ({getMqttClient: () => broker, withPrefix: (t: string) => `p/${t}`}));

const {sendStop, STOP_ANSWER_MS} = await import('./remoteStop');

describe('the stop without a login', () => {
  beforeEach(() => {
    broker.reset();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('listens for its answer before it sends, with a fresh valid client id, qos 1 and not retained', async () => {
    const first = sendStop();
    expect(broker.sent).toHaveLength(1);
    const {topic, text, opts} = broker.sent[0];
    const id = JSON.parse(text).client;
    expect(topic).toBe('p/mowbite/stop');
    expect(id).toMatch(/^[A-Za-z0-9._-]{1,64}$/);
    expect(broker.subscribed).toEqual([`p/mowbite/stop/response/${id}`]);
    expect(opts).toEqual({qos: 1, retain: false});
    broker.answer('{"stopped":true,"t":1}');
    await expect(first).resolves.toBe('stopped');
    expect(broker.unsubscribed).toEqual([`p/mowbite/stop/response/${id}`]);

    void sendStop();
    expect(JSON.parse(broker.sent[1].text).client).not.toBe(id);
  });

  it('says at rest when the mower stood and nothing was latched', async () => {
    const r = sendStop();
    broker.answer('{"stopped":false,"at_rest":true,"t":1}');
    await expect(r).resolves.toBe('at_rest');
  });

  it('says unreached without an answer in time, also when one comes later', async () => {
    const r = sendStop();
    vi.advanceTimersByTime(STOP_ANSWER_MS);
    await expect(r).resolves.toBe('unreached');
    broker.answer('{"stopped":true,"t":1}');
  });

  it("doesn't take another client's answer, a broken one or stopped false without at_rest for an answer", async () => {
    const r = sendStop();
    broker.emit('message', 'p/mowbite/stop/response/someone', Buffer.from('{"stopped":true,"t":1}'));
    broker.answer('not json');
    broker.answer('{"stopped":false,"t":1}');
    vi.advanceTimersByTime(STOP_ANSWER_MS);
    await expect(r).resolves.toBe('unreached');
  });

  it('offline it sends once connected within the time, never after', async () => {
    broker.connected = false;
    const late = sendStop();
    vi.advanceTimersByTime(STOP_ANSWER_MS);
    await expect(late).resolves.toBe('unreached');
    broker.emit('connect');
    expect(broker.sent).toHaveLength(0);

    const soon = sendStop();
    broker.emit('connect');
    expect(broker.sent).toHaveLength(1);
    broker.answer('{"stopped":true,"t":1}');
    await expect(soon).resolves.toBe('stopped');
  });
});
