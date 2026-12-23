import {ACTION} from './openmower';

// Mowing by hand on OpenMower: in recording mode the blade follows a flag that an emergency stop leaves set, so it
// starts again once the stop is reset, by whomever. Here is when it has to go off: from an emergency stop on, and when
// the page that switched it on was away. Only its off comes from here, never its on (hooks/useBlade sends it)
export const BLADE_OFF = ACTION.recording('stop_manual_mowing');
// without a state for longer than this, the page that switched the blade on switches it off once it's back
export const BLADE_AWAY_MS = 6000;
export const BLADE_OFF_EVERY_MS = 2000;
// so many states of another mode in a row end it, a single one may be old
const OTHER_MODE_STATES = 3;
// a start the mower says nothing about for this long didn't reach it: longer than a dead connection takes to show (15 s
// with mqttClient's keepalive), a start held up in it may still come until then
const START_MS = 20_000;

// what the list of actions says: none where it has the recording's actions without the blade's, null where it says
// nothing (OpenMower's comes back empty when the node that sends it starts again, the blade goes on turning)
export type Told = 'on' | 'off' | 'none' | null;
export function bladeTold(list: Record<string, boolean>): Told {
  if (BLADE_OFF in list) return list[BLADE_OFF] ? 'on' : 'off';
  return Object.keys(list).some((id) => id.startsWith(ACTION.recording(''))) ? 'none' : null;
}

// what a page loaded again goes on with
export interface Kept {
  must: boolean;
  // switched on from this page: when, and whether the mower has said on since
  mine: {at: number; on: boolean} | null;
  seenAt: number;
}

export class BladeWatch {
  // it has to go off, until the mower confirms that or the mode is over
  must = false;
  private mine: Kept['mine'] = null;
  // when the last state came
  private seenAt = 0;
  private told: Told = null;
  private stopped = false;
  private others = 0;
  // when the last off went out, 0 for none since it has to go off
  private sentAt = 0;
  // the mower said off after that, confirmed with the next state
  private heard = false;

  constructor(kept?: Kept | null) {
    if (kept) ({must: this.must, mine: this.mine, seenAt: this.seenAt} = kept);
  }

  // on as far as the mower told: what isn't confirmed off counts as on
  get on(): boolean {
    return this.must || (this.told === 'on' && this.others < OTHER_MODE_STATES);
  }

  // also from this page's start on, before the mower says on
  get mayTurn(): boolean {
    return this.on || !!this.mine;
  }

  // live: sent now, not the list the broker kept
  list(told: Told, live: boolean) {
    // an on outlasts a list that says nothing, an off doesn't: it may have been switched on unheard meanwhile
    if (told === 'on' || told === 'off' || this.told === null || (this.told === 'off' && told === null)) this.told = told;
    if (told !== 'off') this.heard = false;
    else if (live && this.sentAt) this.heard = true;
    if (this.mine && told === 'on') this.mine = {...this.mine, on: true};
    else if (this.mine?.on && told === 'off') this.mine = null;
    // (with the one the broker kept the last state may be old, the next one looks)
    if (live) this.check();
  }

  // a live state, not one the broker kept
  state({recording, emergency}: {recording: boolean; emergency: boolean}, now: number) {
    // (a clock set back counts as away)
    const away = this.seenAt > 0 && Math.abs(now - this.seenAt) > BLADE_AWAY_MS;
    this.seenAt = now;
    this.stopped = recording && emergency;
    this.others = recording ? 0 : this.others + 1;
    if (this.heard || this.others >= OTHER_MODE_STATES) this.over();
    // (its off can't have been missed: the lists sent before this state have come)
    if (this.mine && !this.mine.on && this.told === 'off' && now - this.mine.at > START_MS) this.mine = null;
    if (recording && this.mine && away && this.told !== 'off') this.must = true;
    this.check();
  }

  // this page sent the start
  started(now: number) {
    this.mine = {at: now, on: false};
  }

  due(now: number): boolean {
    return this.must && this.wait(now) <= 0;
  }

  // ms until the next off, none to wait for before the first (nor with the clock set back)
  wait(now: number): number {
    const since = now - this.sentAt;
    return this.sentAt && since >= 0 ? BLADE_OFF_EVERY_MS - since : 0;
  }

  sent(now: number) {
    this.sentAt = now;
  }

  keep(): Kept | null {
    return this.must || this.mine ? {must: this.must, mine: this.mine, seenAt: this.seenAt} : null;
  }

  // confirmed off, the mode over, or MowBite OS, which has no mowing by hand. what the list told stays: it can be about
  // the next mode already, the states come later
  over() {
    this.must = this.heard = false;
    this.sentAt = 0;
    this.mine = null;
  }

  private check() {
    if (this.stopped && (this.told === 'on' || this.told === null)) this.must = true;
  }
}
