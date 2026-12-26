import {createServer, type Server, type Socket} from 'node:net';
import type {AddressInfo} from 'node:net';
import mqtt, {type MqttClient} from 'mqtt';
import {generate, parser, type Packet} from 'mqtt-packet';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';

// the stop with the real mqtt.js and a broker in a few lines: it takes a stop without telling (no PUBACK) while deaf
let server: Server;
let client: MqttClient;
let sockets: Socket[] = [];
let stops = 0;
let deaf = true;
let down = false;
vi.mock('./mqttClient', () => ({getMqttClient: () => client, reconnectHere: () => client.stream.destroy(), withPrefix: (t: string) => t}));
const {sendStop, STOP_ANSWER_MS, STOP_RESEND_MS} = await import('./remoteStop');

beforeEach(async () => {
  [sockets, stops, deaf, down] = [[], 0, true, false];
  server = createServer((s) => {
    s.on('error', () => {});
    if (down) return void s.destroy();
    sockets.push(s);
    const p = parser();
    const say = (packet: Packet) => s.write(generate(packet));
    p.on('packet', (k: Packet) => {
      if (k.cmd === 'connect') say({cmd: 'connack', returnCode: 0, sessionPresent: false});
      if (k.cmd === 'subscribe') say({cmd: 'suback', messageId: k.messageId!, granted: [1]});
      if (k.cmd === 'publish' && k.topic === 'mowbite/stop') {
        stops++;
        if (!deaf) say({cmd: 'puback', messageId: k.messageId!});
      }
    });
    s.on('data', (d) => p.parse(d));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  client = mqtt.connect(`mqtt://127.0.0.1:${(server.address() as AddressInfo).port}`, {reconnectPeriod: 40, clientId: 'mb_test'});
  await new Promise<void>((r) => client.once('connect', () => r()));
});
afterEach(() => {
  vi.useRealTimers();
  client.end(true);
  sockets.forEach((s) => s.destroy());
  server.close();
});

const news = () => sockets.forEach((s) => !s.destroyed && s.write(generate({cmd: 'publish', topic: 'robot_state/json', payload: '{}', qos: 0, dup: false, retain: false})));

// the press on a connection that breaks, back later: how often the stop reached the broker by then
async function brokenFor(ms: number) {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  const said = sendStop();
  await vi.waitFor(() => expect(stops).toBe(1), {interval: 5});
  down = true;
  sockets.forEach((s) => s.destroy());
  await new Promise<void>((r) => client.once('close', () => r()));
  await vi.advanceTimersByTimeAsync(ms);
  vi.useRealTimers();
  [deaf, down] = [false, false];
  await new Promise<void>((r) => client.once('connect', () => r()));
  await new Promise((r) => setTimeout(r, 150));
  return said;
}

it('goes out again when the connection is back soon after the press', async () => {
  expect(await brokenFor(STOP_ANSWER_MS + 1000)).toBe('unreached');
  expect(stops).toBe(2);
});

it("doesn't go out any more once that's too long ago", async () => {
  expect(await brokenFor(STOP_RESEND_MS + 100)).toBe('unreached');
  expect(stops).toBe(1);
});

it('leaves a stop the broker took alone', async () => {
  deaf = false;
  const removed = vi.spyOn(client, 'removeOutgoingMessage');
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  const taken = new Promise<void>((r) => client.on('packetreceive', (p) => p.cmd === 'puback' && r()));
  void sendStop();
  await taken;
  await new Promise((r) => setImmediate(r));
  await vi.advanceTimersByTimeAsync(STOP_RESEND_MS + 100);
  expect(removed).not.toHaveBeenCalled();
});

it('a stop pressed while an earlier one goes out again is never sent on a connection after its time', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  const cut = async () => {
    const closed = new Promise<void>((r) => client.once('close', () => r()));
    sockets.forEach((s) => s.destroy());
    await closed;
  };
  void sendStop();
  await vi.waitFor(() => expect(stops).toBe(1), {interval: 5});
  await cut();
  // the first one goes out again, still not taken: mqtt.js holds the second back behind it
  await vi.advanceTimersByTimeAsync(50);
  await vi.waitFor(() => expect(stops).toBe(2), {interval: 5});
  const connected = new Promise<void>((r) => client.once('connect', () => r()));
  void sendStop();
  // (the connection lives, only the stop isn't taken)
  for (let ms = 0; ms <= STOP_RESEND_MS; ms += 1000) {
    const heard = new Promise<void>((r) => client.once('packetreceive', () => r()));
    news();
    await heard;
    await vi.advanceTimersByTimeAsync(1000);
  }
  await connected;
  await vi.waitFor(() => expect(stops).toBe(3), {interval: 5});
  await cut();
  deaf = false;
  const again = new Promise<void>((r) => client.once('connect', () => r()));
  await vi.advanceTimersByTimeAsync(50);
  await again;
  vi.useRealTimers();
  await new Promise((r) => setTimeout(r, 100));
  expect(stops).toBe(3);
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
it('goes out again at once where the connection is dead without saying so, a press on the next dead one too', async () => {
  let closed = 0;
  client.on('close', () => closed++);
  expect(await sendStop()).toBe('unreached');
  await vi.waitFor(() => expect(stops).toBe(2), {interval: 5, timeout: 3000});
  await wait(100);
  expect([closed, client.connected]).toEqual([1, true]);
  void sendStop();
  await vi.waitFor(() => expect(closed).toBe(2), {interval: 20, timeout: 3000});
  await vi.waitFor(() => expect(stops).toBeGreaterThanOrEqual(3), {interval: 5});
}, 10000);

it('leaves a slow connection alone that still brings something', async () => {
  let closed = 0;
  client.on('close', () => closed++);
  const told = setInterval(news, 500);
  void sendStop();
  await wait(3000);
  clearInterval(told);
  expect([closed, stops]).toEqual([0, 1]);
}, 10000);
