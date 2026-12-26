import {describe, expect, it} from 'vitest';
import {
  justSeen,
  lostSince,
  mergeObstacles,
  modeMax,
  obstacleName,
  sameObstacles,
  seenOnJob,
  detectionGone,
  sightLost,
  sightRow,
  sightWarns,
  sinceOf,
  withoutObstacle,
  wouldStop,
  type Obstacle,
} from './obstacles';

const seen = (id: number, last_t: number, more: Partial<Obstacle> = {}): Obstacle => ({
  id,
  t: last_t,
  last_t,
  count: 1,
  x: 0,
  y: 0,
  r: 0.2,
  kind: 'OBJECT',
  class: 'sports ball',
  confidence: 0.9,
  camera_id: 'stereo',
  action: 'seen',
  image: null,
  ...more,
});

describe('obstacles', () => {
  it('without their job: keeps the ones seen since the job started, also when first seen before it, none while unknown', () => {
    const list = [seen(3, 500), seen(2, 400, {t: 100}), seen(1, 200)];
    expect(seenOnJob(list, 'a', 300)?.map((o) => o.id)).toEqual([3, 2]);
    expect(seenOnJob(list, 'a', null)).toBeUndefined();
    expect(seenOnJob(undefined, 'a', 300)).toBeUndefined();
  });

  it('with their job: only the ones last seen on the job, not those seen after it, none while the job is unknown', () => {
    const list = [seen(4, 900, {job_id: null}), seen(3, 500, {job_id: 'b'}), seen(2, 400, {t: 100, job_id: 'b'}), seen(1, 200, {job_id: 'a'})];
    expect(seenOnJob(list, 'b', 300)?.map((o) => o.id)).toEqual([3, 2]);
    expect(seenOnJob(list, 'a', 100)?.map((o) => o.id)).toEqual([1]);
    expect(seenOnJob(list, 'b', null)?.map((o) => o.id)).toEqual([3, 2]);
    expect(seenOnJob(list, null, 300)).toBeUndefined();
  });

  it('puts the ones seen anew over the known, last seen first', () => {
    const known = [seen(2, 200), seen(1, 100)];
    const merged = mergeObstacles(known, [seen(1, 300, {count: 2}), seen(3, 250)]);
    expect(merged.map((o) => [o.id, o.count])).toEqual([
      [1, 2],
      [3, 1],
      [2, 1],
    ]);
  });

  it('asks from a second before the newest, nothing known: all', () => {
    expect(sinceOf([seen(2, 250), seen(1, 100)])).toBe(249);
    expect(sinceOf([])).toBeUndefined();
  });

  it('offers the modes up to what the platform can do, show before api 51', () => {
    expect([modeMax(undefined), modeMax({}), modeMax({mode_max: 'off'}), modeMax({mode_max: 'stop'}), modeMax({mode_max: 'avoid'})]).toEqual([1, 1, 1, 2, 3]);
  });

  it('draws anew when a circle it drives around comes or ends', () => {
    const o = (keep_out_r: number | null) => ({id: 1, last_t: 5, count: 1, action: 'avoided', image: null, keep_out_r}) as Obstacle;
    expect(sameObstacles([o(0.5)], [o(0.5)])).toBe(true);
    expect(sameObstacles([o(0.5)], [o(null)])).toBe(false);
  });

  it('counts the entries it would have stopped for', () => {
    const o = (id: number, action: Obstacle['action']) => ({id, action}) as Obstacle;
    expect(wouldStop([o(1, 'seen'), o(2, 'would_stop'), o(3, 'stopped'), o(4, 'would_stop')])).toBe(2);
  });

  it('forgets one or all', () => {
    const list = [seen(2, 200), seen(1, 100)];
    expect(withoutObstacle(list, 2).map((o) => o.id)).toEqual([1]);
    expect(withoutObstacle(list, null)).toEqual([]);
  });

  it('is there now for 10 s after it was seen last', () => {
    expect(justSeen(seen(1, 100), 109)).toBe(true);
    expect(justSeen(seen(1, 100), 110)).toBe(false);
  });

  it("names what the model saw in the app's words, else as the mower does, else by its kind", () => {
    expect(obstacleName({kind: 'OBJECT', class: 'sports ball'})).toBe('Sports ball');
    expect(obstacleName({kind: 'OBJECT', class: 'bicycle'})).toBe('bicycle');
    expect(obstacleName({kind: 'UNKNOWN', class: ''})).toBe('Something');
  });

  it('says the sight gone only after 5 s without it, and not with obstacle_mode off', () => {
    const dark = {ok: false, reason: 'TOO_DARK'};
    // kept from when it went, not moved on by each answer
    expect(lostSince(dark, undefined, 1000)).toBe(1000);
    expect(lostSince(dark, 1000, 4000)).toBe(1000);
    expect(lostSince({ok: true, reason: null}, 1000, 4000)).toBeUndefined();
    expect(lostSince(undefined, 1000, 4000)).toBeUndefined();
    expect(sightLost({mode: 'stop', sight: dark}, 1000, 5999)).toBeUndefined();
    expect(sightLost({mode: 'stop', sight: dark}, 1000, 6000)).toBe(dark);
    expect(sightLost({mode: 'off', sight: dark}, 1000, 9000)).toBeUndefined();
    expect(sightLost({mode: 'show', sight: {ok: true, reason: null}}, 1000, 9000)).toBeUndefined();
    expect(sightLost(undefined, 1000, 9000)).toBeUndefined();
  });

  it('warns of no sight while the mower is out, only not for a heading it gets on the way out of the dock', () => {
    expect(sightWarns({reason: 'NO_POSE'}, 'UNDOCKING')).toBe(false);
    expect(sightWarns({reason: 'NO_POSE'}, 'ALIGNING')).toBe(false);
    expect(sightWarns({reason: 'TOO_DARK'}, 'ALIGNING')).toBe(true);
    expect(sightWarns({reason: 'NO_POSE'}, 'MOWING')).toBe(true);
    expect(sightWarns({reason: 'NO_POSE'}, 'DOCKING')).toBe(true);
    expect(sightWarns({reason: 'TOO_DARK'}, 'UNDOCKING')).toBe(true);
    expect(sightWarns({reason: null}, 'UNDOCKING')).toBe(true);
  });
});

describe('the detection gone', () => {
  it('is without sight once its methods are gone, with the mode it had, none where it never was', () => {
    const head = {mode: 'stop', sight: {ok: true, reason: null}};
    const gone = detectionGone(head)!;
    expect(gone).toEqual({mode: 'stop', sight: {ok: false, reason: null}});
    expect(sightLost(gone, 1000, 6000)).toBe(gone.sight);
    expect(sightLost(detectionGone({...head, mode: 'off'}), 1000, 9000)).toBeUndefined();
    expect(detectionGone(undefined)).toBeUndefined();
  });
});

describe('the sensor of the sight', () => {
  it('runs, is off or cannot see with the reason under it, nothing said without a value', () => {
    expect(['ok', 'off', '', undefined].map(sightRow)).toEqual([{state: 'Running'}, {state: 'Off'}, {state: '–'}, {state: '–'}]);
    const notes = ['Obstacle detection not reporting', 'Too dark to see', "The mower doesn't know its position or heading yet"];
    expect(['STATUS_MISSING', 'TOO_DARK', 'NO_POSE'].map(sightRow)).toEqual(notes.map((note) => ({state: "Can't see", note})));
  });
});
