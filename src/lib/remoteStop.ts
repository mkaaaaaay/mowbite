import {getMqttClient, withPrefix} from './mqttClient';
import {TOPIC} from './openmower';

// MowBite OS stops on mowbite/stop without a login from this api on
export const REMOTE_STOP_API = 77;
// without an answer by then the stop isn't known to have arrived (contract: stop_response)
export const STOP_ANSWER_MS = 2000;

export type StopResult = 'stopped' | 'at_rest' | 'unreached';

// the answer comes to mowbite/stop/response/<id>, the id is this client's own: with a login the broker lets a client read
// only its own (stop_response). the demo without a login has none, it gets one for the page
const pageId = `app.${Math.random().toString(36).slice(2, 12)}`;

// Sends one stop and says what came of it. Offline it goes out only if the connection is back within the time, a stop
// shown as unreached shouldn't hit a job started afterwards. The subscription stays: an answer counts for every press
// still waiting
export function sendStop(answerMs = STOP_ANSWER_MS): Promise<StopResult> {
  const c = getMqttClient();
  const id = c.options?.clientId || pageId;
  const answerTopic = withPrefix(`${TOPIC.stopResponse}/${id}`);
  return new Promise((resolve) => {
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
      c.publish(withPrefix(TOPIC.stop), JSON.stringify({client: id}), {qos: 1, retain: false});
    }
    const timer = setTimeout(() => finish('unreached'), answerMs);
    if (c.connected) go();
    else c.once('connect', go);
  });
}
