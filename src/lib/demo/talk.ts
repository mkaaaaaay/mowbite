import {RPC, TOPIC} from '../openmower';
import {demoFlags} from './flags';

// Talking through the mower for the click tests (talk.*, over the app's own branch), like MowBite OS answers it. It is
// switched on with window.mowbiteDemoTalk: true lets it work, a reason's name (BUSY and so on) has talk.start turned down
// with it. The demo has no media server, so the sound goes nowhere: demoWhip stands in for the WHIP connection and
// window.mowbiteDemoTalking tells whether one is open.

// a refusal as the mower sends it: -32600 with the event in its data
class Refused extends Error {
  code = -32600;
  data: Record<string, unknown>;
  constructor(reason: string) {
    super(`Talking refused: ${reason}`);
    this.data = {event: 'TALK_REFUSED', reason, message: this.message, severity: 'info', resume: 'auto'};
  }
}

export function demoTalk(deliver: (topic: string, text: string) => void) {
  // when talk.start gave the place (s), 0 without one
  let since = 0;
  let n = 0;
  const event = (type: string, fields: object = {}) =>
    deliver(TOPIC.events, JSON.stringify({id: `talk${++n}`, t: Date.now() / 1000, type, ...fields, severity: 'info', resume: 'auto'}));
  return {
    methods: {
      [RPC.talkStart]: () => {
        const flag = demoFlags().mowbiteDemoTalk;
        if (typeof flag === 'string') throw new Refused(flag);
        if (since) throw new Refused('BUSY');
        since = Date.now() / 1000;
        event('TALK_STARTED');
        return {url: `http://demo.invalid:8890/talk?t=demo${++n}`, protocol: 'whip', seconds: 600, expires: Math.floor(since) + 10};
      },
      [RPC.talkStop]: () => {
        if (since) event('TALK_ENDED', {reason: 'STOPPED', seconds: Date.now() / 1000 - since, detail: ''});
        since = 0;
        return {};
      },
    } as Record<string, (params: unknown) => unknown>,
  };
}

// the sound's connection of the demo: open until closed
export async function demoWhip(): Promise<() => Promise<void>> {
  const flags = demoFlags();
  flags.mowbiteDemoTalking = true;
  return async () => void (flags.mowbiteDemoTalking = false);
}
