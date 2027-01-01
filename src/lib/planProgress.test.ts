import {describe, expect, it, vi} from 'vitest';
import type {MowerEvent} from './events';
import {bladeSeconds, jobDays, planPieces, saveRate, savedRate, splitPlan, withDaysBefore, type PlanPath} from './planProgress';

const store = new Map<string, string>();
vi.stubGlobal('window', {});
vi.stubGlobal('localStorage', {getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k)});

const line = (y: number, n: number): PlanPath => ({
  outline: false,
  // a straight line of n + 1 poses, simplified to its ends
  points: [
    {x: 0, y},
    {x: n, y},
  ],
  index: [0, n],
});

describe('planPieces', () => {
  it('cuts where a lane starts between two points, the turn before it keeps only its own stretch', () => {
    const path: PlanPath = {
      outline: false,
      // up a lane, the turn, back down: the last point kept of the turn is followed by the far end of the lane
      points: [
        {x: 0, y: 0},
        {x: 0, y: 10},
        {x: 0.5, y: 10.5},
        {x: 1, y: 10},
        {x: 1, y: 0},
      ],
      index: [0, 100, 105, 110, 210],
      segments: [
        {type: 'lane', start: 0, end: 98},
        {type: 'turn', start: 98, end: 112},
        {type: 'lane', start: 112, end: 210},
      ],
    };
    const pieces = planPieces(path);
    expect(pieces.map((p) => p.type)).toEqual(['lane', 'turn', 'lane']);
    expect(pieces[0].points).toEqual([
      {x: 0, y: 0},
      {x: 0, y: 9.8},
    ]);
    expect(pieces[1].points[0]).toEqual({x: 0, y: 9.8});
    expect(pieces[1].points.at(-1)).toEqual({x: 1, y: 9.8});
    expect(pieces[2].points).toEqual([
      {x: 1, y: 9.8},
      {x: 1, y: 0},
    ]);
  });
});

describe('splitPlan', () => {
  it('splits the current path at the pose the mower is at', () => {
    const r = splitPlan([line(0, 10), line(1, 10), line(2, 10)], 1, 4);
    expect(r).not.toBeNull();
    if (!r) return;
    expect(r.done).toHaveLength(2);
    expect(r.todo).toHaveLength(2);
    expect(r.done[1].at(-1)).toEqual({x: 4, y: 1});
    expect(r.todo[0][0]).toEqual({x: 4, y: 1});
    expect(r.fraction).toBeCloseTo(14 / 30);
  });

  it('is all to do before the first pose and all done after the last', () => {
    expect(splitPlan([line(0, 10)], 0, 0)?.fraction).toBe(0);
    expect(splitPlan([line(0, 10)], 0, 10)?.fraction).toBe(1);
    expect(splitPlan([line(0, 10)], 1, 0)?.fraction).toBe(1);
  });

  it('counts a piece left out as to do, and the part of it mowed again as done', () => {
    // the plan is done (current pose at the end of the last path), poses 3 to 7 of the second path were left out
    const paths = [line(0, 10), line(1, 10)];
    const out = [{path: 1, first: 3, last: 7}];
    const r = splitPlan(paths, 1, 10, out);
    expect(r?.todo).toEqual([[{x: 3, y: 1}, {x: 7, y: 1}]]);
    expect(r?.doneLength).toBeCloseTo(16);
    expect(r?.todoLength).toBeCloseTo(4);
    // mowed again up to pose 5
    const again = splitPlan(paths, 1, 10, out, {...out[0], index: 5});
    expect(again?.todo).toEqual([[{x: 5, y: 1}, {x: 7, y: 1}]]);
    expect(again?.doneLength).toBeCloseTo(18);
    // while the path is still being mowed: ahead of the mower and the piece are to do
    const early = splitPlan(paths, 1, 2, out);
    expect(early?.done[1]).toEqual([{x: 0, y: 1}, {x: 2, y: 1}]);
    expect(early?.todo[0].at(0)).toEqual({x: 2, y: 1});
    expect(early?.todoLength).toBeCloseTo(8);
    // a piece of a path not reached yet is no different
    expect(splitPlan(paths, 0, 5, out)?.todoLength).toBeCloseTo(15);
  });

  it('tells how much of what is to do stays unmowed in this job', () => {
    const paths = [line(0, 10), line(1, 10)];
    const r = splitPlan(paths, 1, 5, [{path: 0, first: 2, last: 5, retry: false}, {path: 0, first: 7, last: 9, retry: true}, {path: 1, first: 8, last: 99, retry: false}]);
    expect(r?.todoLength).toBeCloseTo(10);
    expect(r?.unmowedLength).toBeCloseTo(5);
    // an OpenMower that doesn't say leaves none
    expect(splitPlan(paths, 1, 5, [{path: 0, first: 2, last: 5}])?.unmowedLength).toBe(0);
  });

  it("can't tell without the pose index of the points", () => {
    expect(splitPlan([{...line(0, 10), index: undefined}], 0, 5)).toBeNull();
  });
});

describe('bladeSeconds', () => {
  const ev = (t: number, type: string, more: Partial<MowerEvent> = {}): MowerEvent => ({id: String(t), t, type, job_id: 'j', ...more});

  it('adds up the blade time in the area over the whole job, breaks left out', () => {
    const events = [
      ev(0, 'AREA', {area_id: 'a'}),
      ev(10, 'BLADES', {enabled: true}),
      ev(110, 'BLADES', {enabled: false}),
      // docked to charge, resumed later
      ev(500, 'AREA', {area_id: 'a'}),
      ev(510, 'BLADES', {enabled: true}),
    ];
    expect(bladeSeconds(events, 'a', 560)).toBe(150);
  });

  it('only counts the area asked for and the job it is in', () => {
    const events = [
      ev(0, 'AREA', {area_id: 'old', job_id: 'x'}),
      ev(5, 'BLADES', {enabled: true, job_id: 'x'}),
      ev(100, 'AREA', {area_id: 'a'}),
      ev(110, 'BLADES', {enabled: true}),
      ev(210, 'AREA', {area_id: 'b'}),
    ];
    expect(bladeSeconds(events, 'a', 300)).toBe(100);
    expect(bladeSeconds(events, 'c', 300)).toBe(0);
  });

  it.each(['JOB_COMPLETE', 'JOB_RESET'])('starts over after %s, the next job can have the same id', (end) => {
    const events = [
      ev(0, 'AREA', {area_id: 'a'}),
      ev(10, 'BLADES', {enabled: true}),
      ev(3000, 'BLADES', {enabled: false}),
      ev(3010, end),
      ev(9000, 'AREA', {area_id: 'a'}),
      ev(9010, 'BLADES', {enabled: true}),
    ];
    expect(bladeSeconds(events, 'a', 9110)).toBe(100);
    expect(bladeSeconds(events.slice(0, 4), 'a', 3020)).toBe(0);
  });

  it('counts blades running at a restart up to the last event before it', () => {
    const events = [
      ev(0, 'AREA', {area_id: 'a', session_id: '1'}),
      ev(10, 'BLADES', {enabled: true, session_id: '1'}),
      ev(610, 'GPS', {session_id: '1'}),
      // off for hours, on the same job again
      ev(9000, 'STATE'),
      ev(9010, 'UNDOCKED', {session_id: '2'}),
      ev(9100, 'AREA', {area_id: 'a', session_id: '2'}),
      ev(9110, 'BLADES', {enabled: true, session_id: '2'}),
    ];
    expect(bladeSeconds(events, 'a', 9210)).toBe(700);
  });

  it('goes on counting when the blades are reported on again while they run', () => {
    const events = [ev(0, 'AREA', {area_id: 'a'}), ev(10, 'BLADES', {enabled: true}), ev(500, 'BLADES', {enabled: true})];
    expect(bladeSeconds(events, 'a', 610)).toBe(600);
  });
});

describe('savedRate', () => {
  it("is the mower's own, the demo's isn't kept", async () => {
    saveRate(0.3);
    expect(savedRate()).toBe(0.3);
    // (the demo picked and left again: each time the page reloads)
    localStorage.setItem('mower', 'demo');
    vi.resetModules();
    const demo = await import('./planProgress');
    expect(demo.savedRate()).toBeNull();
    demo.saveRate(0.45);
    localStorage.removeItem('mower');
    vi.resetModules();
    expect((await import('./planProgress')).savedRate()).toBe(0.3);
    expect([...store.keys()]).toEqual(['mowRate']);
  });
});

describe('jobDays', () => {
  const ev = (t: number, type: string): MowerEvent => ({id: String(t), t, type, job_id: 'j'});

  it('goes back over days without the job until one a job ended on', async () => {
    const days: Record<string, MowerEvent[]> = {
      '20260911': [],
      '20260910': [ev(300, 'BLADES')],
      '20260909': [ev(100, 'JOB_COMPLETE'), ev(200, 'AREA')],
      '20260908': [ev(50, 'AREA')],
    };
    const asked: string[] = [];
    const events = await jobDays('20260912', async (day) => (asked.push(day), days[day] ?? []));
    expect(asked).toEqual(['20260911', '20260910', '20260909']);
    expect(events.map((e) => e.t)).toEqual([100, 200, 300]);
  });

  it('looks back a week at most', async () => {
    const asked: string[] = [];
    expect(await jobDays('20260912', async (day) => (asked.push(day), []))).toEqual([]);
    expect([asked.length, asked.at(-1)]).toEqual([7, '20260905']);
  });
});

describe('withDaysBefore', () => {
  const ev = (t: number, type: string, more: Partial<MowerEvent> = {}): MowerEvent => ({id: String(t), t, type, job_id: 'j', ...more});
  const yesterday = [ev(0, 'AREA', {area_id: 'a', job_id: 'old'}), ev(5, 'BLADES', {enabled: false, job_id: 'old'}), ev(10, 'AREA', {area_id: 'a'}), ev(20, 'BLADES', {enabled: true}), ev(3620, 'BLADES', {enabled: false})];

  it('puts the running job of the day before in front, its blade time counts whole', () => {
    const today = [ev(50000, 'AREA', {area_id: 'a'}), ev(50010, 'BLADES', {enabled: true})];
    const all = withDaysBefore(yesterday, today);
    expect(all.map((e) => e.t)).toEqual([10, 20, 3620, 50000, 50010]);
    expect(bladeSeconds(all, 'a', 50610)).toBe(4200);
  });

  it('finds the area of a job mowing past midnight without an event since, once the mower says which job it is on', () => {
    const night = [...yesterday.slice(0, 4)];
    const all = withDaysBefore(night, [], 'j');
    expect(all.filter((e) => e.type === 'AREA').pop()?.t).toBe(10);
    expect(bladeSeconds(all, 'a', 600)).toBe(580);
    expect(withDaysBefore(night, [])).toEqual([]);
  });

  it("takes no earlier job for the one just started while the day's list is behind", () => {
    // the first job of the day, nothing of it in the list yet
    expect(withDaysBefore(yesterday, [], 'new')).toEqual([]);
    expect(withDaysBefore(yesterday, [])).toEqual([]);
    // a second job of the day, the list still ends with the first
    const first = [ev(40000, 'AREA', {area_id: 'a'}), ev(40010, 'BLADES', {enabled: true}), ev(43000, 'BLADES', {enabled: false})];
    expect(bladeSeconds(withDaysBefore([], first, 'new'), 'a', 50000)).toBe(0);
    const both = [...first, ev(50000, 'AREA', {area_id: 'a', job_id: 'new'}), ev(50010, 'BLADES', {enabled: true, job_id: 'new'})];
    expect(bladeSeconds(withDaysBefore([], both, 'new'), 'a', 50610)).toBe(600);
  });

  it("leaves out another job, and what today's list has already", () => {
    const today = [ev(50000, 'AREA', {area_id: 'a', job_id: 'new'})];
    expect(withDaysBefore(yesterday, today)).toBe(today);
    expect(withDaysBefore(yesterday, yesterday)).toBe(yesterday);
  });
});
