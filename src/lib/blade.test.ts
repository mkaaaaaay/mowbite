import {describe, expect, it} from 'vitest';
import {BLADE_AWAY_MS, BLADE_OFF, BladeWatch, bladeTold} from './blade';

const T = 1_000_000;
const driving = {recording: true, emergency: false};
const stopped = {recording: true, emergency: true};
const idle = {recording: false, emergency: false};

// the blade on in recording mode, by this page or another one
function on(mine = false): BladeWatch {
  const w = new BladeWatch();
  w.list('off', true);
  w.state(driving, T - 2000);
  if (mine) w.started(T - 1500);
  w.list('on', true);
  w.state(driving, T - 1000);
  w.state(driving, T);
  return w;
}
// an off when it's due, as it goes out
function off(w: BladeWatch, now: number): boolean {
  if (!w.due(now)) return false;
  w.sent(now);
  return true;
}

describe('what the list of actions says about the blade', () => {
  it('is on or off only with the entry there, no entry says nothing', () => {
    expect(bladeTold({[BLADE_OFF]: true})).toBe('on');
    expect(bladeTold({[BLADE_OFF]: false})).toBe('off');
    expect(bladeTold({})).toBe(null);
    expect(bladeTold({'mower_logic/reset_emergency': true})).toBe(null);
  });
  it('tells a mower without mowing by hand from an empty list', () => {
    expect(bladeTold({'mower_logic:area_recording/start_recording': true})).toBe('none');
  });
});

describe('the blade after an emergency stop', () => {
  it('is switched off at once and every 2 s, the first ones lost, until the mower says off', () => {
    const w = on();
    expect(w.due(T)).toBe(false);
    w.state(stopped, T + 1000);
    expect(w.on).toBe(true);
    expect(off(w, T + 1000)).toBe(true);
    expect(off(w, T + 2999)).toBe(false);
    expect(off(w, T + 3000)).toBe(true);
    expect(off(w, T + 5000)).toBe(true);
    w.list('off', true);
    expect(w.on).toBe(true);
    w.state(stopped, T + 6000);
    expect(w.on).toBe(false);
    expect(off(w, T + 9000)).toBe(false);
  });

  it('is still switched off after a reset from elsewhere', () => {
    const w = on();
    w.state(stopped, T + 1000);
    off(w, T + 1000);
    w.state(driving, T + 2000);
    expect(off(w, T + 3000)).toBe(true);
    w.state(driving, T + 4000);
    expect(off(w, T + 5000)).toBe(true);
    expect(w.on).toBe(true);
  });

  it('counts as on with a list that is empty or has no entry', () => {
    const w = on();
    w.list(null, true);
    expect(w.on).toBe(true);
    w.state(stopped, T + 1000);
    expect(off(w, T + 1000)).toBe(true);
    for (const told of [null, 'none'] as const) {
      w.list(told, true);
      w.state(stopped, T + 2000);
      expect(w.on).toBe(true);
    }
    expect(off(w, T + 3000)).toBe(true);
  });

  it('a list without the entry after the one with off is no confirmation', () => {
    const w = on();
    w.state(stopped, T + 1000);
    off(w, T + 1000);
    w.list('off', true);
    w.list(null, true);
    w.state(stopped, T + 2000);
    expect(w.must).toBe(true);
  });

  it('only a live list after the first off counts, with a state after it', () => {
    const w = on();
    w.state(stopped, T + 1000);
    // before the first off
    w.list('off', true);
    w.state(stopped, T + 2000);
    expect(w.must).toBe(true);
    off(w, T + 2000);
    w.state(stopped, T + 3000);
    expect(w.must).toBe(true);
    // the one the broker kept, after connecting again
    w.list('off', false);
    w.state(stopped, T + 4000);
    expect(w.must).toBe(true);
    // on again before the state
    w.list('off', true);
    w.list('on', true);
    w.state(stopped, T + 5000);
    expect(w.must).toBe(true);
    w.list('off', true);
    w.state(stopped, T + 6000);
    expect(w.must).toBe(false);
  });

  it('an old state of another mode does not end it, three in a row do', () => {
    const w = on();
    w.state(stopped, T + 1000);
    off(w, T + 1000);
    w.state(idle, T + 2000);
    w.state(idle, T + 3000);
    w.state(stopped, T + 4000);
    w.state(idle, T + 5000);
    w.state(idle, T + 6000);
    expect(off(w, T + 6000)).toBe(true);
    expect(w.on).toBe(true);
    w.state(idle, T + 7000);
    expect(w.must).toBe(false);
    expect(w.on).toBe(false);
  });

  it('a blade told off stays left alone, one never told about does not', () => {
    const known = new BladeWatch();
    known.list('off', true);
    known.state(stopped, T);
    expect(known.due(T)).toBe(false);
    expect(known.on).toBe(false);
    const unknown = new BladeWatch();
    unknown.list(null, false);
    unknown.state(stopped, T);
    expect(unknown.due(T)).toBe(true);
    expect(unknown.on).toBe(true);
    const without = new BladeWatch();
    without.list('none', false);
    without.state(stopped, T);
    expect(without.due(T)).toBe(false);
  });

  it('an off does not outlast a list that says nothing, it may have been switched on unheard meanwhile', () => {
    for (const live of [true, false]) {
      const w = new BladeWatch();
      w.list('off', true);
      w.state(driving, T);
      w.list(null, live);
      w.state(driving, T + 1000);
      expect(w.on).toBe(false);
      w.state(stopped, T + 2000);
      expect(w.due(T + 2000)).toBe(true);
      expect(w.on).toBe(true);
    }
    // on from this page right before the connection went, the list never said so
    const mine = new BladeWatch();
    mine.list('off', true);
    mine.state(driving, T);
    mine.started(T + 500);
    mine.list(null, false);
    mine.state(driving, T + 10000);
    expect(mine.due(T + 10000)).toBe(true);
  });

  it('a blade switched on during the stop is switched off again', () => {
    const w = on();
    w.state(stopped, T + 1000);
    off(w, T + 1000);
    w.list('off', true);
    w.state(stopped, T + 2000);
    expect(w.must).toBe(false);
    w.list('on', true);
    expect(off(w, T + 2100)).toBe(true);
  });

  it('one switched on right as the mode begins is known, the states that come then are still of the mode before', () => {
    const w = new BladeWatch();
    for (let s = 1; s <= 4; s++) w.state(idle, T + s * 1000);
    w.list('off', true);
    w.list('on', true);
    w.state(idle, T + 5000);
    expect(w.on).toBe(false);
    w.state(driving, T + 6000);
    expect(w.on).toBe(true);
    w.state(stopped, T + 7000);
    expect(w.due(T + 7000)).toBe(true);
  });

  it('the list the broker kept waits for the next state, the stop may be over by then', () => {
    const w = new BladeWatch();
    w.list('off', true);
    w.state(stopped, T);
    w.list('on', false);
    expect(w.due(T + 3000)).toBe(false);
    w.state(driving, T + 3000);
    expect(w.due(T + 3000)).toBe(false);
    w.state(stopped, T + 4000);
    expect(w.due(T + 4000)).toBe(true);
  });

  it('is left alone in other modes', () => {
    const w = new BladeWatch();
    w.state({recording: false, emergency: true}, T);
    w.list('on', true);
    expect(w.due(T)).toBe(false);
  });

  it('goes on being switched off after a reload', () => {
    const w = on();
    w.state(stopped, T + 1000);
    off(w, T + 1000);
    const again = new BladeWatch(w.keep());
    expect(again.on).toBe(true);
    again.state(driving, T + 3000);
    expect(off(again, T + 3000)).toBe(true);
  });
});

describe('the page that switched the blade on, back after a while', () => {
  it('switches it off after more than 6 s without a state', () => {
    expect(BLADE_AWAY_MS).toBe(6000);
    const short = on(true);
    short.state(driving, T + 6000);
    expect(short.due(T + 6000)).toBe(false);
    const long = on(true);
    long.state(driving, T + 6001);
    expect(off(long, T + 6001)).toBe(true);
    expect(off(long, T + 8001)).toBe(true);
    long.list('off', true);
    long.state(driving, T + 9000);
    expect(long.on).toBe(false);
    expect(long.keep()).toBe(null);
  });

  it('another page never does', () => {
    const w = on();
    w.state(driving, T + 60_000);
    expect(w.due(T + 60_000)).toBe(false);
    expect(w.keep()).toBe(null);
  });

  it('leaves it alone when it went off meanwhile, and what another one switches on later', () => {
    const w = on(true);
    // the list the broker kept comes first with the new connection
    w.list('off', false);
    w.state(driving, T + 20_000);
    expect(w.due(T + 20_000)).toBe(false);
    expect(w.keep()).toBe(null);
    w.list('on', true);
    w.state(driving, T + 40_000);
    expect(w.due(T + 40_000)).toBe(false);
  });

  it('a list without the entry on the way back counts as on', () => {
    const w = on(true);
    w.list(null, false);
    w.state(driving, T + 7000);
    expect(w.due(T + 7000)).toBe(true);
  });

  it('a start that went out just before counts once the mower says on', () => {
    const w = new BladeWatch();
    w.list('off', true);
    w.state(driving, T);
    w.started(T + 100);
    w.list('on', false);
    w.state(driving, T + 9000);
    expect(w.due(T + 9000)).toBe(true);
  });

  it('may turn from the start on, before the mower says so, until it says off again', () => {
    const w = new BladeWatch();
    w.list('off', true);
    w.state(driving, T);
    expect(w.mayTurn).toBe(false);
    w.started(T);
    expect([w.on, w.mayTurn]).toEqual([false, true]);
    w.list('on', true);
    expect([w.on, w.mayTurn]).toEqual([true, true]);
    w.list('off', true);
    expect([w.on, w.mayTurn]).toEqual([false, false]);
  });
  it('a start the mower never took is forgotten after 20 s', () => {
    const w = new BladeWatch();
    w.list('off', true);
    w.state(driving, T);
    w.started(T + 100);
    w.list('off', true);
    for (let s = 1; s <= 21; s++) w.state(driving, T + s * 1000);
    w.list('on', true);
    w.state(driving, T + 40_000);
    expect(w.due(T + 40_000)).toBe(false);
  });

  it('a start held up on a dying connection counts once it comes, then the page away switches it off', () => {
    const w = new BladeWatch();
    w.list('off', true);
    w.state(driving, T);
    w.started(T + 100);
    w.list('off', true);
    for (let s = 1; s <= 12; s++) w.state(driving, T + s * 1000);
    w.list('on', true);
    w.state(driving, T + 13_000);
    expect(w.due(T + 13_000)).toBe(false);
    w.state(driving, T + 21_000);
    expect(w.due(T + 21_000)).toBe(true);
  });

  it('is the same page after a reload: the time away counts, and from then on', () => {
    const long = new BladeWatch(on(true).keep());
    long.list('on', false);
    long.state(driving, T + 6500);
    expect(long.due(T + 6500)).toBe(true);
    const short = new BladeWatch(on(true).keep());
    short.list('on', false);
    short.state(driving, T + 3000);
    expect(short.due(T + 3000)).toBe(false);
    short.state(driving, T + 13_000);
    expect(short.due(T + 13_000)).toBe(true);
  });

  it('a clock set back counts as away', () => {
    const w = on(true);
    w.state(driving, T - 3_600_000);
    expect(w.due(T - 3_600_000)).toBe(true);
  });

  it('is over with the mode', () => {
    const w = on(true);
    for (let s = 1; s <= 3; s++) w.state(idle, T + s * 1000);
    expect(w.keep()).toBe(null);
    w.list('on', true);
    w.state(driving, T + 20_000);
    expect(w.due(T + 20_000)).toBe(false);
  });
});
