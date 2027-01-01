import {describe, expect, it} from 'vitest';
import {between, cameRound, dockLawn, followed, growing, lookedAt, near, onStage, reachFor, SMALL_LIMITS, slidBy, LARGE_LIMITS, spinOf, spun, swingOf, swungBy, turnedBy, type Follow, withStation, zoomedBy} from './camera';
import {MOWERS} from './mowers';

const {start: START, small: SMALL} = MOWERS.tron.views;

describe('looking at the mower', () => {
  it('turns and zooms within its limits', () => {
    expect(turnedBy(SMALL, 0, 9999, SMALL_LIMITS).pitch).toBe(1.3);
    expect(turnedBy(SMALL, 0, -9999, SMALL_LIMITS).pitch).toBe(-1.45);
    expect(turnedBy(START, 10, 0, LARGE_LIMITS).yaw).toBeCloseTo(START.yaw - 0.09);
    expect(zoomedBy(SMALL, 0.01, SMALL_LIMITS).distance).toBe(0.55);
    expect(zoomedBy(START, 100, LARGE_LIMITS).distance).toBe(5);
  });

  it('goes back the short way round', () => {
    const far = {...START, yaw: START.yaw + 2 * Math.PI - 0.2};
    expect(between(far, START, 0.5).yaw).toBeCloseTo(far.yaw + 0.1);
    expect(near(between(far, START, 1), START)).toBe(true);
  });

  it('goes on turning after a swing, as far with few pictures as with many', () => {
    const turns = (spin: number, dt: number) => {
      let [look, seconds] = [START, 0];
      while (spin) {
        ({look, spin} = spun(look, spin, dt));
        seconds += dt;
      }
      return {by: look.yaw - START.yaw, pitch: look.pitch, seconds};
    };
    const swing = spinOf(500, LARGE_LIMITS);
    expect(swing).toBeCloseTo(-4.5);
    // on the way the finger went
    expect(turnedBy(START, 10, 0, LARGE_LIMITS).yaw).toBeLessThan(START.yaw);
    for (const dt of [1 / 60, 1 / 20]) {
      expect(turns(swing, dt).by).toBeCloseTo(-4.5 / 4, 1);
      expect(turns(swing, dt).pitch).toBe(START.pitch);
      expect(turns(swing, dt).seconds).toBeLessThan(1.5);
    }
    // no farther than that, however fast, and not at all after a slow one
    expect(Math.abs(turns(spinOf(1e5, SMALL_LIMITS), 1 / 60).by)).toBeLessThanOrEqual(1.5);
    expect(spinOf(30, SMALL_LIMITS)).toBe(0);
    expect(spinOf(-60, SMALL_LIMITS)).toBeGreaterThan(0);
  });

  it('takes the last moment of the finger for its swing', () => {
    const steady: [number, number][] = Array.from({length: 20}, (_, i) => [i * 10, i * 5]);
    expect(swungBy(steady, 190)).toBeCloseTo(500);
    // held still before it let go
    expect(swungBy(steady, 400)).toBe(0);
    expect(swungBy([...steady.slice(0, 10), ...steady.slice(10).map(([at]): [number, number] => [at, 45])], 190)).toBe(0);
    // so short that it came down and moved only once
    expect(swungBy([[0, 100], [30, 118]], 40)).toBeCloseTo(450);
    expect(swungBy([[0, 0]], 0)).toBe(0);
    expect(swungBy([], 0)).toBe(0);
  });

  it('keeps the mower in the picture when slid', () => {
    const t = slidBy(START, 1e6, 1e6, 100).target;
    expect(Math.abs(t[1])).toBeLessThanOrEqual(0.6);
    expect(t[0]).toBeLessThanOrEqual(0.9);
  });

  it('knows it turned, the values too close up', () => {
    expect(lookedAt(SMALL, SMALL)).toEqual({turned: false, close: false});
    expect(lookedAt({...SMALL, yaw: 2}, SMALL)).toEqual({turned: true, close: false});
    expect(lookedAt({...SMALL, distance: 0.6}, SMALL)).toEqual({turned: true, close: true});
  });

  // the camera's swing after each picture of a drive, heading: at a time (s)
  const drive = (heading: (t: number) => number, seconds: number, from: Follow | null = null, start = 0) => {
    const out: number[] = [];
    let f = from;
    for (let t = start; t <= start + seconds; t += 0.045) out.push(swingOf((f = followed(f, heading(t), t))));
    return {out, last: f};
  };

  it('comes after the mower in a bend, at most 35 degrees behind, and stands behind it again on the way ahead', () => {
    const {out} = drive((t) => Math.min(1.2 * t, Math.PI), 8);
    const most = Math.min(...out);
    expect(most).toBeLessThan(-0.5);
    expect(most).toBeGreaterThan(-0.611);
    expect(Math.abs(out[out.length - 1])).toBeLessThan(0.01);
    // the other way round the other way
    expect(Math.max(...drive((t) => -1.2 * t, 2).out)).toBeCloseTo(-Math.min(...drive((t) => 1.2 * t, 2).out));
    // never a jerk from one picture to the next
    for (let i = 1; i < out.length; i++) expect(Math.abs(out[i] - out[i - 1])).toBeLessThan(0.06);
  });

  it('takes a heading over ±180 degrees like any other', () => {
    const over = drive((t) => Math.atan2(Math.sin(3 + 0.8 * t), Math.cos(3 + 0.8 * t)), 3).out;
    drive((t) => 0.8 * t, 3).out.forEach((v, i) => expect(over[i]).toBeCloseTo(v));
  });

  it('goes on where it was after a pause, and starts over behind it when the heading was set anew', () => {
    const {last} = drive((t) => t, 1);
    expect(swingOf(last!)).toBeLessThan(-0.3);
    const on = drive(() => 1.4, 8, last, last!.at + 3).out;
    expect(on[0]).toBeCloseTo(swingOf(last!));
    expect(on.at(-1)).toBeCloseTo(0);
    expect(swingOf(followed(last, last!.heading + 2, last!.at + 0.045))).toBeCloseTo(0);
  });

  it('gets the station into the picture', () => {
    expect(withStation(START, {x: 0, y: 0})).toEqual({...START, field: 1.45});
    const r = reachFor({x: 0, y: 0}, {x: -1.5, y: 0, turn: 0}, 1);
    const l = withStation(START, r);
    expect(l.distance).toBeGreaterThan(START.distance);
    expect(l.field).toBeGreaterThan(2);
    expect(l.target[0]).toBeLessThan(START.target[0]);
  });

  it('comes round to the look in the station on the way in, over a lawn that shrinks with it', () => {
    const known = {live: true, charger: false, docking: true};
    const at = (x: number) => ({x, y: 0, turn: 0});
    expect([2, 1.55, 0.95, 0.35, 0].map((x) => +cameRound(null, known, at(x), 0.05, false)!.toFixed(3))).toEqual([0, 0, 0.5, 1, 1]);
    expect(cameRound(null, known, null, 0.05, false)).toBe(0);
    // mowing past the station it stays, a jump of the position is followed slowly
    expect(cameRound(0, {...known, docking: false}, at(0.5), 0.05, false)).toBe(0);
    expect(cameRound(0, known, at(0), 0.05, false)).toBeCloseTo(0.1);
    expect(cameRound(1, known, null, 0.05, false)).toBeCloseTo(0.9);
    expect([1.5, 0.6, 0].map((x) => +dockLawn({x, y: 0}, true).toFixed(2))).toEqual([1.6, 1.41, 1.15]);
    expect(dockLawn({x: 1.5, y: 0}, false)).toBe(1.15);
  });

  it('looks from behind at once when opened in the station, as it was without a connection, with no swing for less motion', () => {
    const inside = {live: true, charger: true, docking: false};
    expect(cameRound(null, {...inside, live: false}, null, 0.05, false)).toBeNull();
    expect(cameRound(null, inside, null, 0.05, false)).toBe(1);
    expect(cameRound(0.4, {live: false, charger: false, docking: false}, null, 0.05, false)).toBe(0.4);
    expect(cameRound(0, {live: true, charger: false, docking: true}, {x: 0, y: 0, turn: 0}, 0.05, true)).toBe(0);
    expect(cameRound(0, inside, null, 0.05, true)).toBe(1);
  });

  it('stands farther off on a lower stage, and stays where it is under a taller head', () => {
    const far = (h: number) => onStage(SMALL, 380, h, h).distance / SMALL.distance;
    expect([236, 279, 322, 360, 500].map((h) => +far(h).toFixed(3))).toEqual([1.45, 1.33, 1.21, 1.155, 1.155]);
    expect(onStage(SMALL, 380, 360, 360)).toMatchObject({yaw: SMALL.yaw, pitch: SMALL.pitch, shift: [0, 0]});
    // 40 px more: as big as before in px, its middle 20 px under the picture's
    const more = onStage(SMALL, 500, 360, 400);
    expect((more.distance / onStage(SMALL, 500, 360, 360).distance) * 360).toBeCloseTo(400);
    expect((-more.shift![1] * 400) / 2).toBeCloseTo(20);
  });

  it('grows out of the small picture: as big and at the same place first, the large one at the end', () => {
    const [from, to] = [{...SMALL, field: 0.78, grass: 0.85}, {...START, field: 1.45, grass: 1}];
    const [small, large] = [{left: 20, top: 100, width: 400, height: 200}, {left: 0, top: 0, width: 800, height: 600}];
    const first = growing(from, small, to, large, 0);
    expect(first).toMatchObject({yaw: from.yaw, pitch: from.pitch, target: from.target, field: 0.78});
    expect(first.distance).toBeCloseTo(3 * from.distance);
    expect(first.shift![0]).toBeCloseTo(-180 / 400);
    expect(first.shift![1]).toBeCloseTo(100 / 300);
    // one that isn't in the middle of the small picture
    expect(growing({...from, shift: [0, -0.2]}, small, to, large, 0).shift![1]).toBeCloseTo((100 - 20) / 300);
    const end = growing(from, small, to, large, 1);
    expect(end).toMatchObject({distance: to.distance, field: 1.45, grass: 1});
    expect(end.shift!.map(Math.abs)).toEqual([0, 0]);
  });
});
