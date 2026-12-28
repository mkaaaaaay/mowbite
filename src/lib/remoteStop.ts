import type {MqttClient} from 'mqtt';
import {getMqttClient, reconnectHere, withPrefix} from './mqttClient';
import {TOPIC} from './openmower';

// MowBite OS stops on mowbite/stop without a login from this api on
export const REMOTE_STOP_API = 77;
// without an answer by then the stop isn't known to have arrived (contract: stop_response)
export const STOP_ANSWER_MS = 2000;
// a stop that went out as the connection broke goes out again with the next one, until this long after the last press.
// later it could hit a job started since
export const STOP_RESEND_MS = 10000;

export type StopResult = 'stopped' | 'at_rest' | 'unreached';

// the answer comes to mowbite/stop/response/<id>, the id is this client's own: with a login the broker lets a client read
// only its own (stop_response). the demo without a login has none, it gets one for the page
const pageId = `app.${Math.random().toString(36).slice(2, 12)}`;

// the stops the broker hasn't taken yet, by their packets' ids: mqtt.js sends them again itself, on every new connection
const open = new Set<number>();
// runs that long after the last press, none after it
let giveUp: ReturnType<typeof setTimeout> | undefined;
function resendAWhile(c: MqttClient) {
  clearTimeout(giveUp);
  giveUp = setTimeout(() => {
    giveUp = undefined;
    open.forEach((id) => c.removeOutgoingMessage(id));
    open.clear();
  }, STOP_RESEND_MS);
}

// While a stop isn't taken and nothing at all comes in for that long the connection is dead, mqtt.js would only notice after
// its keepalive: ended here, the stop goes out again on the next one at once. a slow one that still brings something stays
let quiet: ReturnType<typeof setTimeout> | undefined;
let watched: MqttClient | undefined;
function endWhenDead(c: MqttClient) {
  const stop = () => {
    clearTimeout(quiet);
    quiet = undefined;
  };
  const start = () => {
    quiet = setTimeout(() => {
      quiet = undefined;
      if (open.size && c.connected) reconnectHere();
    }, STOP_ANSWER_MS);
  };
  if (watched !== c) {
    watched = c;
    c.on('close', stop);
    c.on('packetreceive', () => {
      if (!quiet) return;
      stop();
      if (open.size) start();
    });
  }
  if (!quiet) start();
}

// the stops still waiting for their answer, whoever ends the connection on purpose lets them have it
const waiting = new Set<Promise<StopResult>>();
export async function stopAnswered() {
  while (waiting.size) await Promise.all(waiting);
}

// Sends one stop and says what came of it. Offline it goes out only if the connection is back within the time. The
// subscription stays: an answer counts for every press still waiting
export function sendStop(answerMs = STOP_ANSWER_MS): Promise<StopResult> {
  const c = getMqttClient();
  const id = c.options?.clientId || pageId;
  const stopTopic = withPrefix(TOPIC.stop);
  const answerTopic = withPrefix(`${TOPIC.stopResponse}/${id}`);
  const said = new Promise<StopResult>((resolve) => {
    let finished = false;
    const finish = (r: StopResult) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      c.off('connect', go);
      c.off('message', onMessage);
      resolve(r);
    };
    const onMessage = (topic: string, payload: Buffer) => {
      if (topic !== answerTopic) return;
      let a: {stopped?: unknown; at_rest?: unknown} | null = null;
      try {
        a = JSON.parse(payload.toString());
      } catch {
        return;
      }
      if (a?.stopped === true) finish('stopped');
      else if (a?.stopped === false && a.at_rest === true) finish('at_rest');
    };
    c.on('message', onMessage);
    // the answer comes once and isn't retained. the broker handles the SUBSCRIBE before the stop, so the stop doesn't
    // wait for the SUBACK
    function go() {
      if (finished) return;
      c.subscribe(answerTopic, {qos: 1});
      resendAWhile(c);
      let packet = 0;
      const noted = (p: {cmd: string; topic?: string; messageId?: number}) => {
        if (packet || p.cmd !== 'publish' || p.topic !== stopTopic || !p.messageId || open.has(p.messageId)) return;
        packet = p.messageId;
        c.off('packetsend', noted);
        // (mqtt.js can hold it back behind an earlier one until the time is over: not kept for the next connection then)
        if (giveUp) open.add(packet);
        else queueMicrotask(() => c.removeOutgoingMessage(packet));
      };
      c.on('packetsend', noted);
      c.publish(stopTopic, JSON.stringify({client: id}), {qos: 1, retain: false}, () => {
        c.off('packetsend', noted);
        open.delete(packet);
      });
      endWhenDead(c);
    }
    const timer = setTimeout(() => finish('unreached'), answerMs);
    if (c.connected) go();
    else c.once('connect', go);
  });
  waiting.add(said);
  void said.then(() => waiting.delete(said));
  return said;
}
