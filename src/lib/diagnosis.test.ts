import {describe, expect, it} from 'vitest';
import {OM_WORDS} from './platformWords';
import {buildDiagnosis, collapse, type DiagnosisInput, gpsChanges, gpsSummary, mergePlanner, noise, planSpot, readKeptPlan, readKeptPlanner, rosEmergencies, utcOffset, whereOnMap} from './diagnosis';
import {readGpsLog} from './gpslog';
import type {Run} from './events';

// a bundle with nothing in it but what a test puts there
const BLANK: Omit<DiagnosisInput, 'span' | 'events'> = {
  appVersion: '1',
  created: 0,
  methods: null,
  params: {},
  kept: null,
  map: null,
  planner: null,
  gps: null,
  gpsLimit: 0.2,
  ros: [],
  plannerLines: [],
  sensors: [],
  snapshot: null,
  startMap: null,
  plans: [],
};

describe('diagnosis', () => {
  it('counts lines that come again within seconds, also flipping back and forth', () => {
    const l = (t: number, text: string) => ({t, src: 'ros WARN', text});
    const out = collapse([l(1, 'a'), l(1.5, 'b'), l(2, 'a'), l(2.5, 'b'), l(3, 'a'), l(20, 'a')]);
    expect(out.map((o) => [o.text, o.n, o.until])).toEqual([
      ['a', 3, 3],
      ['b', 2, 2.5],
      ['a', 1, 20],
    ]);
  });

  it('a gps line only when it gets better or worse', () => {
    const s = readGpsLog(['1 MOWING 1 2 0.020 -50', '2 MOWING 1 2 0.021 -50', '3 MOWING 1 2 0.300 -60', '4 DOCKING 1 2 999 -55'].join('\n'));
    expect(gpsChanges(s, 0.2).map((l) => l.text)).toEqual([
      'at most 5 cm (2.0 cm) at 1.00, 2.00, Wi-Fi -50 dBm',
      'too inaccurate, the mower ignores it (30 cm) at 1.00, 2.00, Wi-Fi -60 dBm',
      'off in the dock approach (normal) at 1.00, 2.00, Wi-Fi -55 dBm',
    ]);
    expect(gpsSummary(s, 0.2)[0]).toContain('at most 5 cm 67 %');
  });

  it('no worst accuracy without one, the zone with its minutes', () => {
    expect(gpsSummary(readGpsLog('1 MOWING 1 2 999 -50\n2 MOWING 1 2 999 -50'), 0.2)[0]).toContain('Worst accuracy -.');
    expect([-60, -330, 210, 0].map(utcOffset)).toEqual(['+01:00', '+05:30', '-03:30', '+00:00']);
  });

  it('one bump is one stop, and one without latch is no stop', () => {
    const r = (t: number, from: string, to: string) => ({t, level: 'WARN' as const, text: `mower_comms_v2: Emergency reason changed from: '${from}' to: '${to}'`});
    const stops = rosEmergencies([
      r(1, '', 'LATCH, COLLISION_MULTIPLE'),
      r(1.2, 'LATCH, COLLISION_MULTIPLE', 'LATCH'),
      r(1.5, 'LATCH', 'LATCH, COLLISION'),
      r(1.6, 'LATCH, COLLISION', 'LATCH'),
      r(10, '', 'TIMEOUT_HIGH_LEVEL'),
      r(90, '', 'LATCH, COLLISION_MULTIPLE'),
    ]);
    expect(stops.map((s) => [s.t, s.reasons, s.latched])).toEqual([
      [1, 'COLLISION_MULTIPLE, COLLISION', true],
      [10, 'TIMEOUT_HIGH_LEVEL', false],
      [90, 'COLLISION_MULTIPLE', true],
    ]);
  });

  it('says where on the map', () => {
    const map = {areas: [{id: 'g', properties: {type: 'mow', name: 'Garten'}, outline: [{x: 0, y: 0}, {x: 4, y: 0}, {x: 4, y: 4}, {x: 0, y: 4}]}], docking_stations: []};
    expect(whereOnMap(map, 1, 0.5)).toBe('(1.00, 0.50) in mow "Garten", 50 cm inside its edge');
    expect(whereOnMap(map, 5, 1)).toBe('(5.00, 1.00), 100 cm outside mow "Garten"');
    // a picture standing by itself isn't a place, on the lawn or next to it
    const lamp = (x: number, y: number) => ({id: `l${x}`, properties: {type: 'decor', pin: true, name: 'Lampe'}, outline: [{x: x - 0.05, y: y - 0.05}, {x: x + 0.05, y: y - 0.05}, {x: x + 0.05, y: y + 0.05}, {x: x - 0.05, y: y + 0.05}]});
    const lit = {...map, areas: [...map.areas, lamp(1, 0.5), lamp(5.1, 1)]};
    expect(whereOnMap(lit, 1, 0.5)).toBe('(1.00, 0.50) in mow "Garten", 50 cm inside its edge');
    expect(whereOnMap(lit, 5, 1)).toBe('(5.00, 1.00), 100 cm outside mow "Garten"');
  });

  it('a bump right before docking is a note, not a problem', () => {
    const run: Run = {start: 0, end: 100, events: [{id: 'd', type: 'DOCKED', t: 50.7}], areas: [], bladeSeconds: 0, problems: 0, outcome: 'done'};
    const text = buildDiagnosis({
      ...BLANK,
      run,
      span: {from: run.start - 60, to: run.end + 60},
      events: run.events,
      ros: [{t: 50, level: 'WARN', text: "mower_comms_v2: Emergency reason changed from: '' to: 'LATCH, COLLISION_MULTIPLE'"}],
    });
    expect(text).toContain('COLLISION_MULTIPLE while docking, docked 0.7 s later');
    expect(text).toMatch(/Problems\n-+\nnone/);
  });

  it("a mower paused while it undocks doesn't head home, sent home from mowing it does", () => {
    const e = (t: number, type: string, more = {}) => ({t, type, id: `${t}`, ...more});
    const run: Run = {start: 1000, end: 1100, events: [], areas: [], bladeSeconds: 0, problems: 0, outcome: 'returned'};
    const text = buildDiagnosis({
      ...BLANK,
      run,
      span: {from: 940, to: 1160},
      events: [
        e(1000, 'STATE', {state: 'UNDOCKING'}),
        ...[1005, 1005.5, 1006].map((t) => e(t, 'DOCKING', {reason: 'Manual pause'})),
        e(1007, 'STATE', {state: 'MOWING'}),
        e(1007.5, 'DOCKING', {reason: 'Manual pause'}),
        e(1007.5, 'NAVIGATION_ERROR'),
        e(1007.6, 'STATE', {state: 'DOCKING'}),
      ],
    });
    // (once, from mowing: repeats would be counted in its line)
    expect(text.match(/.*Sent home.*/g)).toEqual([expect.stringMatching(/:47\.5 .*DOCKING Sent home$/)]);
    // the drive canceled for it is none of the problems
    expect(text).toMatch(/Problems\n-+\nnone/);
  });

  it('a time span instead of a run: dates in the timeline, no raw data, no private parameter', () => {
    const run: Run = {start: 0, end: 90000, events: [{id: 'd', type: 'DOCKED', t: 86500}], areas: [], bladeSeconds: 0, problems: 0, outcome: 'done'};
    const text = buildDiagnosis({
      ...BLANK,
      span: {from: 0, to: 90000},
      events: run.events,
      params: {'/mower_logic/tool_width': 0.18, '/mower_logic/ntrip_password': 'x1', '/xbot_positioning/datum_lat': 52.1},
    });
    expect(text).toMatch(/^Time: \S+ \S+ to \S+ \S+, not one run$/m);
    expect(text).not.toContain('run starts');
    expect(text).not.toContain('Raw data');
    expect(text).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d  event +DOCKED /m);
    expect(text).toContain('tool_width');
    expect(text).not.toContain('ntrip_password');
    expect(text).not.toContain('datum_lat');
  });

  it('says when only pictures on the map changed since the run left the dock, without listing them', () => {
    const run: Run = {start: 0, end: 100, events: [], areas: [], bladeSeconds: 0, problems: 0, outcome: 'done'};
    const lawn = {id: 'g', properties: {type: 'mow', name: 'Garten'}, outline: [{x: 0, y: 0}, {x: 4, y: 0}, {x: 4, y: 4}]};
    const gnome = {id: 'z', properties: {type: 'decor', pin: true, name: 'Gartenzwerg'}, outline: [{x: 1, y: 1}, {x: 1.1, y: 1}, {x: 1.1, y: 1.1}, {x: 1, y: 1.1}]};
    const text = (map: {areas: (typeof lawn)[]; docking_stations: []}) =>
      buildDiagnosis({
        ...BLANK,
        run,
        span: {from: run.start - 60, to: run.end + 60},
        events: run.events,
        map,
        startMap: {areas: [lawn], docking_stations: []},
      });
    expect(text({areas: [lawn], docking_stations: []})).toContain('Map: as the run left the dock, unchanged since');
    expect(text({areas: [lawn, gnome], docking_stations: []})).toContain('Map: as the run left the dock, only pictures (pins) changed since');
    expect(text({areas: [{...lawn, outline: lawn.outline.slice(1)}, gnome], docking_stations: []})).toContain('CHANGED since then');
    expect(text({areas: [lawn, gnome], docking_stations: []})).not.toContain('Gartenzwerg');
  });

  it('leftovers only when the planner handed them out during the run', () => {
    const run: Run = {start: 1000, end: 2000, events: [], areas: ['Garten'], bladeSeconds: 900, problems: 0, outcome: 'done'};
    const input = (plannerLines: {t: number; level: string; msg: string}[]) => ({
      ...BLANK,
      run,
      span: {from: run.start - 60, to: run.end + 60},
      events: run.events,
      created: 3000,
      map: {areas: [{id: 'g', outline: [], properties: {type: 'mow', name: 'Garten'}}], docking_stations: []},
      plannerLines,
      plans: [{t: 1001, areaId: 'g', paths: [{points: [], poseIndex: [], poses: 10, segments: []}], kept: true}],
    });
    // armed by the check after the run, under the minimum, so it stayed in
    const after = buildDiagnosis(
      input([
        {t: 2059, level: 'INFO', msg: 'leftovers armed for 900 s: g 0.06 m2 in 2 passes'},
        {t: 2059, level: 'INFO', msg: '0.06 m2 of leftovers to mow, under 0.30: the mower stays in'},
      ]),
    );
    expect(after).not.toContain('leftover passes');
    const driven = buildDiagnosis(input([{t: 1001, level: 'INFO', msg: 'area g, the leftovers: 1 paths, 5 m, 2 passes'}]));
    expect(driven).toContain('the mower drove the leftover passes, not the whole plan above: "Garten"');
  });

  it('the planner lines the container kept and the ones in memory, each once', () => {
    const kept = readKeptPlanner('10.5 INFO planned\n12 ERROR failed\\nTraceback\nbroken');
    expect(kept).toEqual([
      {t: 10.5, level: 'INFO', msg: 'planned'},
      {t: 12, level: 'ERROR', msg: 'failed\nTraceback'},
    ]);
    expect(mergePlanner(kept, [{t: 12, level: 'ERROR', msg: 'failed\nTraceback'}, {t: 13, level: 'INFO', msg: 'new'}])?.map((l) => l.t)).toEqual([10.5, 12, 13]);
    expect(mergePlanner([], null)).toBeNull();
  });

  it('finds where the mower was against its plan', () => {
    const plan = readKeptPlan(0, 'g', {
      result: {
        paths: [{points: [[0, 0], [10, 0]], pose_index: [0, 100], poses: 101, segments: [{start: 0, end: 100, type: 'lane'}]}],
        kept: true,
        fingerprint: 'abc',
      },
    })!;
    const spot = planSpot(plan, 0, 50, 5.2, 0.3, Math.PI / 2)!;
    expect(spot.across).toBeCloseTo(0.3);
    expect(spot.behind).toBeCloseTo(Math.hypot(0.2, 0.3));
    expect(spot.headingOff).toBeCloseTo(90);
    expect(spot.where).toBe('lane, path 1 of 1, 50 % of it');
    expect(planSpot(plan, 3, 0, 0, 0)).toBeNull();
  });

  it('leaves out ros filler lines', () => {
    expect(noise('mower_comms_v2: Active Inputs bitmask: 32')).toBe(true);
    expect(noise('mower_comms_v2: "Bumper rear left" is active')).toBe(false);
  });

  it('puts it all in one file', () => {
    const run: Run = {
      start: 1000,
      end: 1100,
      events: [
        {id: 'a', type: 'EMERGENCY', t: 1050, emergency: true, reason: '64', x: 1, y: 2},
        {id: 'b', type: 'EMERGENCY', t: 1060, emergency: true, reason: '1024', x: 1, y: 2},
      ],
      areas: ['Garten'],
      bladeSeconds: 60,
      problems: 1,
      outcome: 'emergency',
      jobId: 'j',
    };
    const make = (os = false) => {
      const input: DiagnosisInput = {
        run,
        span: {from: run.start - 60, to: run.end + 60},
        events: run.events,
        appVersion: '1.3.0',
        created: 2000,
        methods: ['rpc.methods'],
        params: {'/mower_logic/gps_timeout': 15},
        kept: {},
        map: {areas: [], docking_stations: [{id: 'd', position: {x: 1, y: 2}, heading: 0}]},
        planner: null,
        gps: readGpsLog('1049 MOWING 1 2 0.020 -50\n1050 MOWING 1 2 0.020 -50'),
        gpsLimit: 0.2,
        ros: [
          {t: 1050, level: 'WARN', text: 'mower_comms_v2: Active Inputs bitmask: 4'},
          {t: 1055, level: 'WARN', text: 'blade slow'},
        ],
        plannerLines: [{t: 1040, level: 'INFO', msg: 'planned'}],
        sensors: [],
        snapshot: null,
        startMap: null,
        plans: [],
        os,
      };
      return buildDiagnosis(input);
    };
    const text = make();
    for (const part of ['MowBite diagnosis', 'Problems', 'GPS the minute before', 'planner INFO', '/mower_logic/gps_timeout = 15', 'dock d: 1.000, 2.000']) expect(text).toContain(part);
    // the filler line is left out of the summary
    expect(text).not.toContain('Active Inputs');
    // on MowBite OS the same file without OpenMower's names
    const os = make(true);
    expect(os).not.toMatch(OM_WORDS);
    expect(os).not.toMatch(/event_history|params\/json/);
    for (const part of ['Mower settings', '  gps_timeout = 15', 'mower log warnings/errors']) expect(os).toContain(part);
  });
});
