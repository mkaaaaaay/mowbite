import {afterEach, describe, expect, it, vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import type {MowerMap} from '@/hooks/useMowerMap';
import {MANUAL, MANUAL_MOWING} from '../manualMowing';
import {ACTION, RPC, TOPIC} from '../openmower';
import {parseBattery} from '../battery';
import {parseKept} from '../mowerParams';
import {parseSchedule} from '../schedule';
import {demoFetch} from './api';
import {demoMap, DEMO_PARAMS} from './garden';
import {areaPaths, buildRoute, createWorld, demoMows, poseIndex, twistOf} from './world';

const NOW = Date.UTC(2026, 5, 15, 12, 0, 0);

function world(liveEvents = false) {
  const got: Record<string, string> = {};
  // with liveEvents every event as it happens
  const events: {type: string; [k: string]: unknown}[] = [];
  let now = NOW;
  const heard = (topic: string, text: string) => {
    got[topic] = text;
    if (topic === TOPIC.events) events.push(JSON.parse(text));
  };
  const w = createWorld(heard, {now, timer: false, liveEvents});
  const state = () => JSON.parse(w.retained(TOPIC.robotState)[0][1]);
  const actions = (): Record<string, number> =>
    Object.fromEntries(JSON.parse(w.retained(TOPIC.actions)[0][1]).map((a: {action_id: string; enabled: number}) => [a.action_id, a.enabled]));
  return {
    w,
    got,
    events,
    state,
    actions,
    // in steps, like the timer would
    pass(seconds: number, step = 5) {
      for (let s = 0; s < seconds; s += step) w.tick((now += step * 1000));
    },
    act: (id: string) => w.published(TOPIC.action, id),
    async rpc<T>(method: string, params: unknown = []): Promise<T> {
      delete got[TOPIC.rpcResponse];
      w.published(TOPIC.rpcRequest, JSON.stringify({jsonrpc: '2.0', id: 'x', method, params}));
      await new Promise((r) => setTimeout(r, 60));
      const answer = JSON.parse(got[TOPIC.rpcResponse]);
      if (answer.error) throw Object.assign(new Error(answer.error.message), {code: answer.error.code, data: answer.error.data});
      return answer.result;
    },
  };
}

const inside = (p: {x: number; y: number}, ring: {x: number; y: number}[]) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
};

describe('the demo garden', () => {
  const map = demoMap();
  const obstacles = map.areas.filter((a) => a.properties.type === 'obstacle').map((a) => a.outline);

  it('plans every lawn with outline passes and lanes, inside the lawn and around the obstacles', () => {
    for (const area of map.areas.filter((a) => a.properties.type === 'mow')) {
      const paths = areaPaths(area, obstacles);
      expect(paths.filter((p) => p.outline).length).toBeGreaterThanOrEqual(3);
      expect(paths.some((p) => !p.outline)).toBe(true);
      for (const p of paths.flatMap((x) => x.points)) {
        expect(inside(p, area.outline)).toBe(true);
        expect(obstacles.some((o) => inside(p, o))).toBe(false);
      }
    }
  });

  it('drives a job from the station through both lawns and back, never across an obstacle', () => {
    const legs = buildRoute(map);
    const dock = map.docking_stations[0].position;
    expect(legs[0].pts[0]).toEqual(dock);
    expect(legs[legs.length - 1].pts.at(-1)).toEqual(dock);
    expect(new Set(legs.map((l) => l.area))).toEqual(new Set([-1, 0, 1]));
    // each leg starts where the one before ended
    for (let i = 1; i < legs.length; i++) expect(legs[i].pts[0]).toEqual(legs[i - 1].pts.at(-1));
    // sampled every 5 cm
    for (const l of legs) {
      for (let i = 1; i < l.pts.length; i++) {
        const [a, b] = [l.pts[i - 1], l.pts[i]];
        const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05);
        for (let k = 0; k <= n; k++) {
          const p = {x: a.x + ((b.x - a.x) * k) / (n || 1), y: a.y + ((b.y - a.y) * k) / (n || 1)};
          if (obstacles.some((o) => inside(p, o))) throw new Error(`leg ${legs.indexOf(l)} of ${legs.length} (area ${l.area}, path ${l.path}, ${l.approach ? 'approach' : l.state}) crosses an obstacle at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`);
        }
      }
    }
    const minutes = legs.reduce((s, l) => s + l.len, 0) / 0.45 / 60;
    expect(minutes).toBeGreaterThan(15);
    expect(minutes).toBeLessThan(60);
  });

  it('numbers the poses of a path rising', () => {
    const index = poseIndex([{x: 0, y: 0}, {x: 0, y: 0.001}, {x: 1, y: 0.001}, {x: 1, y: 0.001}]);
    expect(index).toEqual([0, 1, 100, 101]);
  });
});

describe('the demo mower', () => {
  it('is in the middle of a mow when it opens, with the days before in its history', async () => {
    const d = world();
    expect(d.state()).toMatchObject({current_state: 'MOWING', current_area: 0, emergency: 0, is_charging: 0});
    expect(d.state().battery_percentage).toBeCloseTo(0.91, 2);
    const jobs = await d.rpc<{job_id: string; timestamp: number}[]>(RPC.jobs);
    expect(jobs).toHaveLength(4);
    expect(jobs[0].timestamp).toBe(NOW / 1000 - 540);
    const days = await d.rpc<string[]>(RPC.eventDays);
    expect(days[0]).toBe('20260615');
    expect(days).toHaveLength(4);
    // the days before: the schedule's Monday, Wednesday and Friday at 10:00
    expect(jobs.slice(1).map((j) => new Date(j.timestamp * 1000).toString().slice(0, 3))).toEqual(['Fri', 'Wed', 'Mon']);
    expect(new Set(jobs.slice(1).map((j) => new Date(j.timestamp * 1000).getHours()))).toEqual(new Set([10]));
    const past = await d.rpc<{type: string}[]>(RPC.events, {date: days[1]});
    expect(past.map((e) => e.type)).toEqual(expect.arrayContaining(['UNDOCKED', 'AREA', 'BLADES', 'JOB_COMPLETE', 'DOCKED']));
    const track = await d.rpc<{segments: {attributes: {blades: boolean}; points: number[][]}[]}>(RPC.jobTrack, {job_id: jobs[0].job_id});
    expect(track.segments.some((s) => s.attributes.blades && s.points.length > 20)).toBe(true);
  });

  it('moves along the plan it hands out', async () => {
    const d = world();
    const before = d.state();
    d.pass(20, 1);
    const after = d.state();
    expect(Math.hypot(after.pose.x - before.pose.x, after.pose.y - before.pose.y)).toBeGreaterThan(0.5);
    const plan = await d.rpc<{paths: {points: [number, number][]; pose_index: number[]}[]}>(RPC.areaPlan, {area_id: demoMap().areas[0].id});
    const path = plan.paths[after.current_path];
    expect(path.pose_index).toHaveLength(path.points.length);
    expect(after.current_path_index).toBeLessThanOrEqual(path.pose_index.at(-1)! + 1);
    // on the path: not further from its points than its longest lane
    expect(Math.min(...path.points.map(([x, y]) => Math.hypot(after.pose.x - x, after.pose.y - y)))).toBeLessThan(12);
  });

  it('plans an area as it is in the editor', async () => {
    const d = world();
    const square = [{x: 20, y: 0}, {x: 24, y: 0}, {x: 24, y: 4}, {x: 20, y: 4}];
    const plan = await d.rpc<{paths: {is_outline: boolean}[]}>(RPC.areaPlan, {outline: square, obstacles: [], outline_count: 1, angle: 0});
    expect(plan.paths.filter((p) => p.is_outline)).toHaveLength(1);
    expect(plan.paths.some((p) => !p.is_outline)).toBe(true);
    await expect(d.rpc(RPC.areaPlan, {area_id: 'nope'})).rejects.toThrow();
    await expect(d.rpc('no.such.method')).rejects.toThrow('not found');
  });

  it('pauses and goes on', () => {
    const d = world();
    d.act(ACTION.pause);
    expect(d.state().current_state).toBe('PAUSED');
    expect(d.actions()[ACTION.resume]).toBe(1);
    const at = d.state().pose;
    d.pass(30);
    expect(d.state().pose).toMatchObject({x: at.x, y: at.y});
    d.act(ACTION.resume);
    d.pass(10, 1);
    expect(d.state().current_state).toBe('MOWING');
    expect(d.state().pose.x === at.x && d.state().pose.y === at.y).toBe(false);
  });

  it('goes home when sent, charges, and takes the job up again where it stopped', async () => {
    const d = world();
    const stopped = d.state();
    const [job] = await d.rpc<{job_id: string}[]>(RPC.jobs);
    d.act(ACTION.goHome);
    expect(d.state().current_state).toBe('DOCKING');
    d.pass(120);
    expect(d.state()).toMatchObject({current_state: 'IDLE', is_charging: 1, current_area: -1});
    expect(d.state().pose).toMatchObject(demoMap().docking_stations[0].position);
    expect(d.actions()).toMatchObject({[ACTION.startMowing]: 1, [ACTION.resetJob]: 1});
    // the job waits, its id stays in the position
    expect(JSON.parse(d.got[TOPIC.position]).attributes).toMatchObject({job_id: job.job_id, session_id: ''});
    const home = demoMows().at(-1)!;
    expect(home.end).toBeLessThan(Infinity);
    d.act(ACTION.startMowing);
    expect(d.state().current_state).toBe('UNDOCKING');
    d.pass(120);
    // the history counts it mowing again, not in the station
    const again = demoMows().at(-1)!;
    expect(again.start).toBeGreaterThanOrEqual(home.end);
    expect(again.end).toBe(Infinity);
    const back = d.state();
    expect(back).toMatchObject({current_state: 'MOWING', current_area: stopped.current_area});
    expect(back.current_path).toBeGreaterThanOrEqual(stopped.current_path);
    expect((await d.rpc<{job_id: string}[]>(RPC.jobs))[0].job_id).toBe(job.job_id);
    const today = await d.rpc<{type: string; reason?: string}[]>(RPC.events, {date: '20260615'});
    expect(today.find((e) => e.type === 'DOCKING')?.reason).toBe('Manual pause');
  });

  it('skips to the next area and finishes the job in the station', async () => {
    const d = world();
    d.act(ACTION.skipArea);
    d.pass(60);
    expect(d.state().current_area).toBe(1);
    d.act(ACTION.skipArea);
    d.pass(180);
    expect(d.state()).toMatchObject({current_state: 'IDLE', is_charging: 1});
    expect(d.actions()[ACTION.resetJob]).toBe(0);
    expect(JSON.parse(d.got[TOPIC.position]).attributes.job_id).toBe('');
    const today = await d.rpc<{type: string}[]>(RPC.events, {date: '20260615'});
    expect(today.map((e) => e.type).slice(-4)).toEqual(['JOB_COMPLETE', 'STATE', 'BLADES', 'DOCKED'].concat('STATE').slice(-4));
    d.act(ACTION.startMowing);
    expect(d.state().current_state).toBe('UNDOCKING');
    expect(await d.rpc<unknown[]>(RPC.jobs)).toHaveLength(5);
  });

  it('stays where it is when its undocking is stopped, the job waits', async () => {
    const d = world();
    const stopped = d.state();
    d.act(ACTION.goHome);
    d.pass(120);
    d.act(ACTION.startMowing);
    d.pass(2, 1);
    d.act(ACTION.abortUndocking);
    const {pose} = d.state();
    expect(d.state()).toMatchObject({current_state: 'IDLE', is_charging: 0});
    d.pass(60);
    expect(d.state()).toMatchObject({current_state: 'IDLE', pose: {x: pose.x, y: pose.y}});
    const today = await d.rpc<{type: string}[]>(RPC.events, {date: '20260615'});
    expect(today.at(-1)).toMatchObject({type: 'STATE', state: 'IDLE'});
    d.act(ACTION.startMowing);
    d.pass(120);
    expect(d.state()).toMatchObject({current_state: 'MOWING', current_area: stopped.current_area});
  });

  it('skips the area on the way back to where the job stopped', () => {
    const d = world();
    const stopped = d.state();
    d.act(ACTION.goHome);
    d.pass(120);
    d.act(ACTION.startMowing);
    while (d.state().current_state === 'UNDOCKING') d.pass(1);
    expect(d.actions()[ACTION.skipArea]).toBe(1);
    d.act(ACTION.skipArea);
    d.pass(60);
    expect(d.state()).toMatchObject({current_state: 'MOWING', current_area: stopped.current_area + 1});
  });

  it('mows a whole job through', () => {
    const d = world();
    d.pass(3600, 20);
    expect(d.state().current_state).toBe('IDLE');
    expect(d.state().battery_percentage).toBeGreaterThan(0.5);
  });

  it('takes settings set on the mower and plans with them', async () => {
    const d = world();
    const front = demoMap().areas[0].id;
    const before = await d.rpc<{angle: number; paths: {is_outline: boolean}[]}>(RPC.areaPlan, {area_id: front});
    expect(await d.rpc(RPC.setParams, {params: {'/mower_logic/outline_count': 5, '/mower_logic/mow_angle_offset': 90}})).toEqual({
      '/mower_logic/outline_count': 5,
      '/mower_logic/mow_angle_offset': 90,
    });
    expect(JSON.parse(d.got[TOPIC.params])['/mower_logic/outline_count']).toBe(5);
    const after = await d.rpc<{angle: number; paths: {is_outline: boolean}[]}>(RPC.areaPlan, {area_id: front});
    expect(after.angle).toBeCloseTo(before.angle + Math.PI / 2, 6);
    expect(after.paths.filter((p) => p.is_outline).length).toBeGreaterThan(before.paths.filter((p) => p.is_outline).length);
    await expect(d.rpc(RPC.setParams, {params: {'/other/x': 1}})).rejects.toThrow('No dynamic_reconfigure server');
    await expect(d.rpc(RPC.setParams, {})).rejects.toThrow('Expected');
    expect((await d.rpc<string[]>(RPC.methods)).includes(RPC.setParams)).toBe(true);
  });

  it('plans a saved area with the angle asked for in place of its own', async () => {
    const d = world();
    const front = demoMap().areas[0].id;
    const saved = await d.rpc<{angle: number; paths: unknown[]}>(RPC.areaPlan, {area_id: front});
    const turned = await d.rpc<{angle: number; paths: unknown[]}>(RPC.areaPlan, {area_id: front, angle: 2});
    expect(turned.angle).toBeCloseTo(2, 6);
    expect(turned.paths).not.toEqual(saved.paths);
    expect((await d.rpc<{angle: number}>(RPC.areaPlan, {area_id: front})).angle).toBe(saved.angle);
  });

  it('keeps a job it stopped when a map is saved, like mower_logic, until it is dropped', async () => {
    const d = world();
    d.act(ACTION.goHome);
    d.pass(120);
    expect(d.actions()[ACTION.resetJob]).toBe(1);
    await d.rpc(RPC.replaceMap, [demoMap()]);
    expect(d.actions()[ACTION.resetJob]).toBe(1);
    d.act(ACTION.resetJob);
    expect(d.actions()[ACTION.resetJob]).toBe(0);
  });

  it("says with the planner's settings whether it holds a job, until it's dropped", async () => {
    vi.stubGlobal('window', {mowbiteDemoPlanner: true});
    try {
      const d = world();
      expect(await d.rpc(RPC.plannerSettings)).toMatchObject({job_open: true});
      d.act(ACTION.goHome);
      d.pass(120);
      expect(await d.rpc(RPC.plannerSettings)).toMatchObject({job_open: true});
      d.act(ACTION.resetJob);
      expect(await d.rpc(RPC.plannerSettings)).toMatchObject({job_open: false});
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('takes a saved map: the job is gone, it comes home and plans the new one', async () => {
    const d = world();
    const map = demoMap();
    map.areas = map.areas.filter((a) => a.properties.name !== 'Back lawn');
    await d.rpc(RPC.replaceMap, [map]);
    expect(JSON.parse(d.got[TOPIC.map]).areas).toHaveLength(map.areas.length);
    // closed like the mower sends it
    const ring = JSON.parse(d.got[TOPIC.map]).areas[0].outline;
    expect(ring[0]).toEqual(ring.at(-1));
    expect(d.state().current_state).toBe('DOCKING');
    d.pass(120);
    expect(d.state().current_state).toBe('IDLE');
    expect(d.actions()[ACTION.resetJob]).toBe(0);
    d.act(ACTION.startMowing);
    d.pass(3600, 20);
    expect(d.state().current_state).toBe('IDLE');
    const today = await d.rpc<{type: string; area_name?: string}[]>(RPC.events, {date: '20260615'});
    expect(today.filter((e) => e.type === 'AREA').map((e) => e.area_name)).toEqual(['Front lawn', 'Front lawn']);
  });
});

// the stick's command as the app sends it (lib/teleop): bson {vx, vz}
function twist(vx: number, vz: number): Uint8Array {
  const b = new Uint8Array(29);
  const v = new DataView(b.buffer);
  v.setInt32(0, 29, true);
  let o = 4;
  for (const [key, value] of [['vx', vx], ['vz', vz]] as const) {
    b[o++] = 0x01;
    for (const ch of key) b[o++] = ch.charCodeAt(0);
    b[o++] = 0;
    v.setFloat64(o, value, true);
    o += 8;
  }
  return b;
}

describe('the demo mower recording', () => {
  const R = ACTION.recording;
  const recording = () => {
    const d = world();
    d.act(ACTION.goHome);
    d.pass(120);
    d.act(ACTION.startRecording);
    // with the stick, a fifth of a second at a time like the app sends it
    const drive = (vx: number, vz: number, seconds: number) => {
      for (let s = 0; s < seconds - 1e-9; s += 0.2) {
        d.w.published(TOPIC.teleop, twist(vx, vz));
        d.pass(0.2, 0.2);
      }
    };
    return {...d, drive, overlay: () => JSON.parse(d.w.retained(TOPIC.mapOverlay)[0][1]).polygons};
  };

  it("is on the station's contacts until it drives off", () => {
    const d = recording();
    const charge = () => Number(Object.fromEntries(d.w.retained(TOPIC.sensorData))['sensors/om_v_charge/data']);
    expect(charge()).toBeGreaterThan(20);
    d.drive(-0.4, 0, 2);
    expect(charge()).toBe(0);
    expect(d.state().is_charging).toBe(0);
  });

  it('reads the stick the way the app sends it', () => {
    expect(twistOf(twist(0.25, -0.5))).toEqual({vx: 0.25, vz: -0.5});
  });

  it('records an area driven with the stick and saves it in the map', () => {
    const d = recording();
    expect(d.state().current_state).toBe('AREA_RECORDING');
    expect(d.actions()).toMatchObject({[R('start_recording')]: 1, [R('record_dock')]: 1, [R('exit_recording_mode')]: 1, [R('stop_recording')]: 0});
    const start = d.state().pose;
    // out of the station backwards, then round a square of 3.2 m with quarter turns
    d.drive(-0.4, 0, 4);
    expect(Math.hypot(d.state().pose.x - start.x, d.state().pose.y - start.y)).toBeCloseTo(1.6, 1);
    d.act(R('start_recording'));
    expect(d.actions()).toMatchObject({[R('stop_recording')]: 1, [R('auto_point_collecting_disable')]: 1, [R('record_dock')]: 0});
    for (let side = 0; side < 4; side++) {
      d.drive(0.4, 0, 8);
      d.drive(0, Math.PI / 4, 2);
    }
    expect(d.overlay()[0]).toMatchObject({color: 'blue', is_closed: 0});
    d.act(R('stop_recording'));
    const [outline] = d.overlay();
    expect(outline).toMatchObject({color: 'green', is_closed: 1});
    expect(outline.poly.length).toBeGreaterThan(60);
    d.act(R('finish_mowing_area'));
    const map = JSON.parse(d.w.retained(TOPIC.map)[0][1]);
    expect(map.areas).toHaveLength(demoMap().areas.length + 1);
    expect(map.areas.at(-1).properties.type).toBe('mow');
    expect(d.overlay()).toEqual([]);
  });

  it('stops without the stick, takes the station, and drives home when recording ends', () => {
    const d = recording();
    d.w.published(TOPIC.teleop, twist(-0.4, 0));
    d.pass(3, 0.2);
    const stopped = d.state().pose;
    expect(Math.hypot(stopped.x - demoMap().docking_stations[0].position.x, stopped.y - demoMap().docking_stations[0].position.y)).toBeLessThan(0.5);
    d.pass(3, 0.2);
    expect(d.state().pose).toMatchObject({x: stopped.x, y: stopped.y});
    // the station anew: in front of it, then onto it
    d.drive(-0.4, 0, 3);
    d.act(R('record_dock'));
    expect(d.actions()).toMatchObject({[R('record_dock')]: 1, [R('start_recording')]: 0, [R('exit_recording_mode')]: 0});
    d.drive(0.4, 0, 2);
    d.act(R('record_dock'));
    const station = JSON.parse(d.w.retained(TOPIC.map)[0][1]).docking_stations[0];
    expect(Math.hypot(station.position.x - d.state().pose.x, station.position.y - d.state().pose.y)).toBeLessThan(0.01);
    d.act(R('start_manual_mowing'));
    expect(d.actions()[R('stop_manual_mowing')]).toBe(1);
    d.drive(-0.4, 0, 6);
    d.act(R('exit_recording_mode'));
    expect(d.state().current_state).toBe('DOCKING');
    d.pass(120);
    expect(d.state()).toMatchObject({current_state: 'IDLE'});
  });
});

describe("the demo mower's container", () => {
  it('keeps a schedule', async () => {
    expect(parseSchedule(await (await demoFetch('/cgi-bin/schedule')).text())).toMatchObject({enabled: true, plans: [{days: [1, 3, 5], time: '10:00'}]});
    await demoFetch('/cgi-bin/schedule', {method: 'POST', body: 'enabled 0\nplan 2 08:30\n'});
    const res = await demoFetch('/cgi-bin/schedule');
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(parseSchedule(await res.text())).toMatchObject({enabled: false, plans: [{days: [2], time: '08:30'}]});
  });

  it('keeps map backups', async () => {
    const list = async () => (await demoFetch('/cgi-bin/backups')).json() as Promise<{id: string; name: string}[]>;
    const before = await list();
    expect(before.length).toBeGreaterThan(0);
    await demoFetch('/cgi-bin/backups?name=mine&areas=7&auto=0', {method: 'POST', body: JSON.stringify(demoMap())});
    const [mine] = await list();
    expect(mine.name).toBe('mine');
    expect((await (await demoFetch(`/cgi-bin/backups?id=${mine.id}`)).json()).areas).toHaveLength(demoMap().areas.length);
    await demoFetch(`/cgi-bin/backups?action=delete&id=${mine.id}`, {method: 'POST'});
    expect(await list()).toHaveLength(before.length);
  });

  it("has its backups with the garden's datum, so restoring one doesn't warn", async () => {
    const [first] = (await (await demoFetch('/cgi-bin/backups')).json()) as {id: string}[];
    const b = await (await demoFetch(`/cgi-bin/backups?id=${first.id}`)).json();
    expect(b.datum).toEqual({lat: DEMO_PARAMS['/ll/services/gps/datum_lat'], lon: DEMO_PARAMS['/ll/services/gps/datum_long']});
  });

  it('has the histories its recorders would have kept', async () => {
    createWorld(() => {}, {now: Date.now(), timer: false});
    const lines = (await (await demoFetch('/cgi-bin/sensors')).text()).split('\n').map((l) => l.split('\t'));
    expect(lines.filter((l) => l[0] === 'om_v_battery')).toHaveLength(288);
    expect(lines.every((l) => l.length === 5 && Number(l[2]) <= Number(l[4]) && Number(l[4]) <= Number(l[3]))).toBe(true);
    // the blade ran during yesterday's mow
    expect(lines.some((l) => l[0] === 'om_mow_motor_rpm' && Number(l[4]) > 2000)).toBe(true);
    const cycles = parseBattery(await (await demoFetch('/cgi-bin/battery')).text());
    expect(cycles.filter((c) => c.kind === 'charge').length).toBeGreaterThan(20);
    // the last week of the logs and the gps
    const oldest = Number(await (await demoFetch('/cgi-bin/roslog?oldest')).text());
    expect(Date.now() / 1000 - oldest).toBeCloseTo(7 * 86400, -2);
    const t = Date.now() / 1000;
    expect((await (await demoFetch(`/cgi-bin/gpslog?from=${Math.round(t - 3600)}&to=${Math.round(t)}`)).text()).split('\n').length).toBeGreaterThanOrEqual(720);
    await demoFetch('/cgi-bin/params', {method: 'POST', body: 'enabled 1\n/mower_logic/gps_timeout 20\n'});
    expect(parseKept(await (await demoFetch('/cgi-bin/params')).text())).toEqual({enabled: true, values: {gps_timeout: 20}});
    expect(await (await demoFetch('/version.json')).json()).toHaveProperty('version');
  });
});

describe('a mow taken up again', () => {
  it('is mowing in the histories, not charging after the part before', async () => {
    let now = Date.now() - 3600_000;
    const w = createWorld(() => {}, {now, timer: false});
    // long enough that it would still be charging after it
    for (let s = 0; s < 1200; s += 5) w.tick((now += 5000));
    w.published(TOPIC.action, ACTION.goHome);
    for (let s = 0; s < 120; s += 5) w.tick((now += 5000));
    w.published(TOPIC.action, ACTION.startMowing);
    w.tick((now += 5000));
    const again = demoMows().at(-1)!.start;
    const lines = (await (await demoFetch('/cgi-bin/sensors')).text()).split('\n').map((l) => l.split('\t'));
    const rpm = lines.filter((l) => l[0] === 'om_mow_motor_rpm' && Number(l[1]) > again);
    expect(rpm.length).toBeGreaterThan(5);
    expect(rpm.every((l) => Number(l[4]) > 2000)).toBe(true);
  });
});

describe('the mower around it, for a mock mower', () => {
  // in the station with nothing behind it, every event as it happens
  function mower() {
    const events: {type: string; [k: string]: unknown}[] = [];
    let now = NOW;
    const w = createWorld((topic, text) => topic === TOPIC.events && events.push(JSON.parse(text)), {now, timer: false, start: 'docked', liveEvents: true});
    const state = () => JSON.parse(w.retained(TOPIC.robotState)[0][1]);
    return {
      w,
      events,
      state,
      types: () => events.map((e) => e.type),
      pass(seconds: number, step = 1) {
        for (let s = 0; s < seconds; s += step) w.tick((now += step * 1000));
      },
      act: (id: string) => w.published(TOPIC.action, id),
      // started and out on the lawn with the blade on
      mowing() {
        w.published(TOPIC.action, ACTION.startMowing);
        for (let s = 0; s < 120 && !(state().current_state === 'MOWING' && w.inspect().state === 'MOWING' && events.some((e) => e.type === 'BLADES' && e.enabled)); s++)
          w.tick((now += 1000));
      },
    };
  }

  it('starts in the station, full and with nothing behind it', () => {
    const m = mower();
    expect(m.state()).toMatchObject({current_state: 'IDLE', battery_percentage: 1, emergency: 0});
    expect(m.w.inspect()).toMatchObject({docked: true, away: false, job: null, emergency: 0});
    expect(m.events).toEqual([]);
  });

  // which way it faces against the way onto the contacts: 1 along it, -1 with its back to the station
  it.each([
    ['nose first, out backward', false, 1],
    ['the Tron tail first, out forward', true, -1],
  ])('docks %s, the station stays as it is', (_, backsIn, faces) => {
    const heard: Record<string, string> = {};
    let now = NOW;
    const w = createWorld((topic, text) => (heard[topic] = text), {now, timer: false, start: 'docked', backsIn: () => backsIn});
    const station = () => (JSON.parse(w.retained(TOPIC.map)[0][1]) as MowerMap).docking_stations[0];
    const {heading, position} = station();
    const seen: Record<string, number[]> = {};
    const look = () => {
      w.tick((now += 250));
      const {current_state, pose} = JSON.parse(w.retained(TOPIC.robotState)[0][1]);
      const sent = JSON.parse(heard[TOPIC.position]);
      expect(sent.heading).toBe(pose.heading);
      // on the straight before the station (undocking and docking end and start 1 m or more in front of it)
      if (Math.hypot(pose.x - position.x, pose.y - position.y) < 0.9) (seen[current_state] ??= []).push(Math.cos(pose.heading - heading));
    };
    for (let i = 0; i < 20; i++) look();
    w.published(TOPIC.action, ACTION.startMowing);
    for (let i = 0; i < 400 && w.inspect().state !== 'MOWING'; i++) look();
    w.published(TOPIC.action, ACTION.goHome);
    for (let i = 0; i < 2000 && !w.inspect().docked; i++) look();
    for (const state of ['IDLE', 'UNDOCKING', 'DOCKING']) {
      expect(seen[state]?.length, state).toBeGreaterThan(0);
      for (const c of seen[state]) expect(c, state).toBeCloseTo(faces, 5);
    }
    expect(station()).toMatchObject({heading, position});
  });

  it('sends its events as they happen', () => {
    const m = mower();
    m.mowing();
    expect(m.types()).toEqual(expect.arrayContaining(['STATE', 'UNDOCKED', 'AREA', 'BLADES']));
    expect(m.events[0]).toMatchObject({type: 'STATE', state: 'UNDOCKING'});
  });

  it('goes home with mower_logic’s reason when the battery runs low, and keeps the job', () => {
    const m = mower();
    m.mowing();
    m.w.set({battery: -0.01});
    // the highest voltage of a whole window of 20 s counts
    m.pass(45);
    const home = m.events.find((e) => e.type === 'DOCKING');
    expect(home?.reason).toMatch(/^Battery average voltage low: 24\.4\d* V$/);
    expect(m.state().current_state).toBe('DOCKING');
    m.pass(300, 5);
    expect(m.w.inspect()).toMatchObject({docked: true, charging: true});
    expect(m.w.inspect().job).not.toBeNull();
  });

  it('goes home at once below the critical voltage', () => {
    const m = mower();
    m.mowing();
    m.w.set({battery: -0.45});
    m.pass(1);
    expect(m.events.find((e) => e.type === 'DOCKING')?.reason).toMatch(/^Battery voltage critical: 22\.\d+ V$/);
  });

  it('goes home after rain all through rain_check_seconds', () => {
    const m = mower();
    m.mowing();
    m.w.set({rain: true});
    expect(m.state().rain_detected).toBe(1);
    m.pass(10);
    expect(m.types()).not.toContain('DOCKING');
    m.pass(35);
    expect(m.events.find((e) => e.type === 'DOCKING')?.reason).toBe('Rain detected');
  });

  it('goes home when the mow motor is hot', () => {
    const m = mower();
    m.mowing();
    m.w.set({motorTemp: 75});
    m.pass(1);
    expect(m.events.find((e) => e.type === 'DOCKING')?.reason).toBe('Mow motor over temp: 75 °C');
  });

  it('stops without a fix after gps_timeout and goes on once it is back', () => {
    const m = mower();
    m.mowing();
    m.w.set({accuracy: null});
    m.pass(12);
    expect(m.events.filter((e) => e.type === 'GPS')).toEqual([expect.objectContaining({available: false})]);
    const at = m.state().pose;
    m.pass(10);
    expect(m.state()).toMatchObject({current_state: 'MOWING', gps_percentage: 0});
    expect(m.state().pose).toMatchObject({x: at.x, y: at.y});
    m.w.set({accuracy: 0.02});
    m.pass(5);
    expect(m.events.filter((e) => e.type === 'GPS').at(-1)).toMatchObject({available: true});
    expect(m.state().pose.x === at.x && m.state().pose.y === at.y).toBe(false);
  });

  it('gives up undocking without a fix and starts mowing from where it stands', () => {
    const m = mower();
    m.w.set({accuracy: 0.5});
    m.act(ACTION.startMowing);
    m.pass(20);
    expect(m.events.find((e) => e.type === 'UNDOCKING_FAILED')).toMatchObject({reason: 'no_gps'});
    expect(m.state()).toMatchObject({current_state: 'IDLE', is_charging: 0});
    expect(m.w.inspect()).toMatchObject({away: true, docked: false});
    m.w.set({accuracy: 0.02});
    const before = m.events.length;
    m.act(ACTION.startMowing);
    m.pass(3);
    const next = m.events.slice(before).filter((e) => e.type !== 'GPS').map((e) => (e.type === 'STATE' ? e.state : e.type));
    expect(next[0]).toBe('MOWING');
    expect(next).not.toContain('UNDOCKING');
  });

  it('tries docking again and gives up after docking_retry_count', () => {
    const twice = mower();
    twice.mowing();
    twice.w.set({dockFails: {count: 2, at: 'dock'}});
    twice.act(ACTION.goHome);
    twice.pass(200, 2);
    expect(twice.events.filter((e) => e.type === 'DOCKING_RETRY').map((e) => e.attempts)).toEqual([1, 2]);
    expect(twice.types()).toContain('DOCKED');
    expect(twice.w.inspect().docked).toBe(true);

    const never = mower();
    never.mowing();
    never.w.set({dockFails: {count: 9, at: 'approach'}});
    never.act(ACTION.goHome);
    never.pass(200, 2);
    expect(never.events.find((e) => e.type === 'DOCKING_FAILED')).toMatchObject({reason: 'approach_failed', attempts: 5});
    expect(never.types()).not.toContain('DOCKED');
    expect(never.w.inspect()).toMatchObject({state: 'IDLE', away: true});
  });

  it('drives home from idle off the station on docking.start, and turns it down on the contacts or with the emergency stop', async () => {
    vi.stubGlobal('window', {mowbiteDemoDockTest: true});
    try {
      const answers: Record<string, unknown>[] = [];
      const events: {type: string; [k: string]: unknown}[] = [];
      let now = NOW;
      const heard = (topic: string, text: string) => {
        if (topic === TOPIC.rpcResponse) answers.push(JSON.parse(text));
        if (topic === TOPIC.events) events.push(JSON.parse(text));
      };
      const w = createWorld(heard, {now, timer: false, start: 'docked', liveEvents: true});
      const call = async () => {
        w.published(TOPIC.rpcRequest, JSON.stringify({jsonrpc: '2.0', id: 'h', method: RPC.dockingStart, params: {client: 'app'}}));
        await new Promise((r) => setTimeout(r, 60));
        return answers.at(-1) as {result?: object; error?: {code: number; data: Record<string, unknown>}};
      };
      // on the contacts
      expect((await call()).error).toMatchObject({code: -32600, data: {event: 'DRIVE_REFUSED', reason: 'ALREADY_THERE', state: 'IDLE'}});
      expect(events.at(-1)).toMatchObject({type: 'DRIVE_REFUSED', reason: 'ALREADY_THERE'});
      expect((answers.at(-1) as {error: {data: {event_id: string}}}).error.data.event_id).toBe(events.at(-1)!.id);
      w.displace(-3, 1);
      w.emergency(['STOP']);
      expect((await call()).error?.data.reason).toBe('EMERGENCY');
      w.published(TOPIC.action, ACTION.resetEmergency);
      expect((await call()).result).toEqual({state: 'DOCKING', sub_state: ''});
      expect(events.slice(-2)).toMatchObject([{type: 'DOCKING', reason: 'MANUAL', client: 'app'}, {type: 'STATE', state: 'DOCKING'}]);
      // on its way it's busy
      expect((await call()).error?.data).toMatchObject({reason: 'BUSY', state: 'DOCKING'});
      for (let s = 0; s < 120; s++) w.tick((now += 1000));
      expect(events.map((e) => e.type)).toContain('DOCKED');
      expect(w.inspect()).toMatchObject({state: 'IDLE', docked: true});
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("drives MowBite OS's calibration drive: its checks, its phases, its stop and its result against the sizes", async () => {
    vi.stubGlobal('window', {mowbiteDemoCalibration: true, mowbiteDemoGeometry: true, mowbiteDemoDockTest: true});
    try {
      const answers: {result?: unknown; error?: {code: number; data: Record<string, unknown>}}[] = [];
      const events: {type: string; [k: string]: unknown}[] = [];
      let now = NOW;
      const heard = (topic: string, text: string) => {
        if (topic === TOPIC.rpcResponse) answers.push(JSON.parse(text));
        if (topic === TOPIC.events) events.push(JSON.parse(text));
      };
      const w = createWorld(heard, {now, timer: false, start: 'docked'});
      const call = async (method: string, params: object = {}) => {
        w.published(TOPIC.rpcRequest, JSON.stringify({jsonrpc: '2.0', id: 'c', method, params}));
        await new Promise((r) => setTimeout(r, 60));
        return answers.at(-1)!;
      };
      const pass = (seconds: number) => {
        for (let s = 0; s < seconds; s++) w.tick((now += 1000));
      };
      const state = () => JSON.parse(w.retained(TOPIC.robotState)[0][1]);
      expect((await call(RPC.methods)).result).toEqual(expect.arrayContaining([RPC.calibrationCheck, RPC.calibrationStart, RPC.calibrationAbort, RPC.calibrationResult]));
      expect((await call(RPC.calibrationResult)).result).toBeNull();
      // on the station: named by the check, the start turned down with it, its answer names the event it went out as
      expect((await call(RPC.calibrationCheck)).result).toMatchObject({ok: false, problems: [{reason: 'ON_DOCK'}]});
      expect((await call(RPC.calibrationStart, {client: 'app'})).error).toMatchObject({code: -32600, data: {event: 'CALIBRATION_REFUSED', reason: 'ON_DOCK', client: 'app'}});
      expect(events.at(-1)).toMatchObject({type: 'CALIBRATION_REFUSED', reason: 'ON_DOCK', client: 'app', id: answers.at(-1)!.error!.data.event_id});
      w.displace(-3, 1);
      expect((await call(RPC.calibrationCheck)).result).toEqual({ok: true, problems: [], space: {length: 4.9, width: 1.9, lane_length: 3, heading: expect.any(Number)}});

      expect((await call(RPC.calibrationStart)).result).toEqual({state: 'CALIBRATING'});
      expect(state()).toMatchObject({current_state: 'IDLE', current_sub_state: 'CALIBRATING'});
      // busy with it: no second start, no way home, no mowing
      expect((await call(RPC.calibrationStart)).error?.data).toMatchObject({reason: 'BUSY', state: 'calibrating'});
      expect((await call(RPC.dockingStart)).error?.data).toMatchObject({reason: 'BUSY', state: 'calibrating'});
      w.published(TOPIC.action, ACTION.startMowing);
      expect(state().current_state).toBe('IDLE');
      const from = {...state().pose};
      pass(5);
      expect(Math.hypot(state().pose.x - from.x, state().pose.y - from.y)).toBeGreaterThan(0.5);
      // stopped where it is
      expect((await call(RPC.calibrationAbort)).result).toEqual({ok: true});
      expect(state().current_sub_state).toBe('');
      expect(events.slice(-2)).toMatchObject([{type: 'CALIBRATION_FAILED', reason: 'STOPPED'}, {type: 'CALIBRATION', phase: 'end'}]);
      expect((await call(RPC.calibrationResult)).result).toMatchObject({status: 'failed', reason: 'STOPPED', values: []});
      expect((await call(RPC.calibrationAbort)).result).toEqual({ok: false});

      // a whole drive: every phase, back where it began, a result against the sizes set
      const start = {...state().pose};
      const before = events.length;
      await call(RPC.calibrationStart);
      pass(60);
      const phases = events.slice(before).filter((e) => e.type === 'CALIBRATION').map((e) => e.phase);
      expect([...new Set(phases)]).toEqual(['start', 'align', 'stand', 'line', 'spin_left', 'spin_right', 'evaluate', 'end']);
      expect(events.slice(before).find((e) => e.type === 'CALIBRATION')).toMatchObject({phase: 'start', rounds: 4, expected_s: expect.any(Number)});
      expect(events.at(-2)).toMatchObject({type: 'CALIBRATED', status: 'done'});
      expect(Math.hypot(state().pose.x - start.x, state().pose.y - start.y)).toBeLessThan(0.05);
      const result = (await call(RPC.calibrationResult)).result as {status: string; station_again: boolean; values: {key: string; ok: boolean; value: number; old: number}[]};
      expect(result).toMatchObject({status: 'done', station_again: true});
      expect(result.values.map((v) => [v.key, v.ok])).toEqual([
        ['ticks_per_m', true],
        ['track', false],
        ['antenna_x', true],
        ['antenna_y', true],
        ['imu_roll', true],
        ['imu_pitch', true],
      ]);
      // the values before are the mower's sizes
      const geometry = (await call(RPC.geometry)).result as {version: number; settings: Record<string, {value: number}>};
      for (const v of result.values) expect(v.old, v.key).toBe(geometry.settings[v.key].value);
      expect(result).toMatchObject({geometry_version: geometry.version, applied: null});

      // taken by key, all or nothing: one not ok turns all down, then the ones asked for go in with the version after
      expect((await call(RPC.calibrationApply, {keys: ['ticks_per_m', 'track']})).error).toMatchObject({code: -32602, data: {reason: 'NOT_OK', key: 'track'}});
      const took = (await call(RPC.calibrationApply, {keys: ['ticks_per_m'], client: 'app'})).result as {applied: {keys: string[]; geometry_version: number}; geometry: {version: number; settings: Record<string, {value: number}>}};
      expect(took.applied).toMatchObject({keys: ['ticks_per_m'], geometry_version: geometry.version + 1});
      expect(took.geometry.settings.ticks_per_m.value).toBe(result.values[0].value);
      expect((await call(RPC.calibrationResult)).result).toMatchObject({applied: {keys: ['ticks_per_m']}});
      // changed elsewhere since: turned down until a new drive
      await call(RPC.geometrySet, {version: took.geometry.version, settings: {antenna_y: 0.02}});
      expect((await call(RPC.calibrationApply, {keys: []})).error).toMatchObject({code: -32600, data: {reason: 'OUTDATED'}});

      // the emergency stop ends it
      await call(RPC.calibrationStart);
      pass(3);
      w.emergency(['STOP']);
      expect(events.some((e) => e.type === 'CALIBRATION_FAILED' && e.reason === 'EMERGENCY')).toBe(true);
      expect(state()).toMatchObject({current_sub_state: '', emergency: 1});
      expect((await call(RPC.calibrationCheck)).result).toMatchObject({ok: false, problems: [{reason: 'EMERGENCY'}]});
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("docks several times in a row as MowBite OS's docking test, a run that fails or is stopped ends it", () => {
    vi.stubGlobal('window', {mowbiteDemoDockTest: true});
    const away = () => {
      const m = mower();
      m.w.displace(-1.5, 0);
      return {...m, test: (params: object) => m.w.published(TOPIC.rpcRequest, JSON.stringify({jsonrpc: '2.0', id: 't', method: RPC.dockingTest, params}))};
    };
    const runs = (m: ReturnType<typeof away>) => m.events.filter((e) => e.type === 'DOCKING_TEST_RUN').map(({run, of, ok, reason}) => ({run, of, ok, reason}));
    try {
      const three = away();
      // not a number of runs it takes: nothing starts
      three.test({runs: 11});
      expect(three.state().current_state).toBe('IDLE');
      three.test({runs: 3});
      expect(three.events.slice(0, 2)).toMatchObject([{type: 'DOCKING', reason: 'TEST'}, {type: 'STATE', state: 'DOCKING'}]);
      three.pass(120);
      expect(runs(three)).toEqual([1, 2, 3].map((run) => ({run, of: 3, ok: true, reason: undefined})));
      expect(three.types().filter((t) => t === 'DOCKED')).toHaveLength(3);
      // idle only after the last one
      expect(three.events.filter((e) => e.type === 'STATE').map((e) => e.state)).toEqual(['DOCKING', 'IDLE']);
      expect(three.w.inspect().docked).toBe(true);

      const failing = away();
      failing.w.set({dockFails: {count: 1, at: 'dock'}});
      failing.test({runs: 4});
      failing.pass(120);
      expect(runs(failing)).toEqual([{run: 1, of: 4, ok: false, reason: 'dock_failed'}]);
      expect(failing.types()).toContain('DOCKING_FAILED');
      expect(failing.types()).not.toContain('DOCKING_RETRY');
      expect(failing.w.inspect()).toMatchObject({state: 'IDLE', away: true});

      const stopped = away();
      stopped.test({runs: 2});
      stopped.pass(1);
      stopped.act(ACTION.abortDocking);
      expect(runs(stopped)).toEqual([{run: 1, of: 2, ok: false, reason: 'STOPPED'}]);
      expect(stopped.state().current_state).toBe('IDLE');

      // one run is the plain test: it tries again, no run events
      const one = away();
      one.w.set({dockFails: {count: 1, at: 'dock'}});
      one.test({});
      one.pass(120);
      expect(one.types()).toContain('DOCKING_RETRY');
      expect(one.types()).toContain('DOCKED');
      expect(runs(one)).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('latches the stop when the blade does not spin up, and says so when it lets go', () => {
    const m = mower();
    m.w.set({spinupFails: true});
    m.mowing();
    m.pass(5);
    expect(m.types()).toContain('MOW_MOTOR_SPINUP_FAILED');
    expect(m.events.find((e) => e.type === 'EMERGENCY')).toMatchObject({emergency: true, reason: 1024});
    expect(m.w.inspect().emergency).toBe(1 | 1024);
    expect(m.state().emergency).toBe(1);
    m.act(ACTION.resetEmergency);
    expect(m.events.at(-1)).toMatchObject({type: 'EMERGENCY', emergency: false, reason: 0});
    expect(m.w.inspect().emergency).toBe(0);
  });

  it('latches a bumper with its bits but without an event, like the firmware does', () => {
    const m = mower();
    m.w.emergency(['COLLISION']);
    expect(m.w.inspect().emergency).toBe(1 | 32);
    expect(m.types()).not.toContain('EMERGENCY');
  });

  it('pauses a moment after a navigation error and goes on by itself', () => {
    const m = mower();
    m.w.set({navError: true});
    m.mowing();
    expect(m.types()).toContain('NAVIGATION_ERROR');
    m.pass(5);
    expect(m.state().current_state).toBe('MOWING');
  });

  it('drives at the speed it is given and sends its state once a second however often it ticks', () => {
    const states: number[] = [];
    let now = NOW;
    const w = createWorld((topic) => topic === TOPIC.robotState && states.push(now), {now, timer: false, start: 'docked', speed: 0.9});
    w.published(TOPIC.action, ACTION.startMowing);
    const from = JSON.parse(w.retained(TOPIC.position)[0][1]);
    for (let i = 0; i < 70; i++) w.tick((now += 1000 / 7));
    const to = JSON.parse(w.retained(TOPIC.position)[0][1]);
    expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeGreaterThan(5);
    const steady = states.filter((t, i) => i && t - states[i - 1] < 900);
    expect(states.length).toBeGreaterThanOrEqual(10);
    expect(steady.length).toBeLessThanOrEqual(4);
  });

  it('is pushed aside: back onto its way while mowing, off the contacts on the station', () => {
    const m = mower();
    m.w.set({battery: 0.5});
    m.w.displace(0.5, 0);
    expect(m.w.inspect()).toMatchObject({away: true, charging: false});
    m.w.displace(-0.5, 0);
    expect(m.w.inspect()).toMatchObject({docked: true, charging: true});
    const n = mower();
    n.mowing();
    const at = n.state().pose;
    n.w.displace(0, 1);
    expect(n.state().pose.y).toBeCloseTo(at.y + 1, 5);
    n.pass(10);
    expect(n.state().current_state).toBe('MOWING');
  });
});

describe("the demo mower's calibration", () => {
  it('says which way it records, like the planner from 0.4.0', async () => {
    for (const mode of ['joystick', 'mow']) {
      const d = world();
      await d.rpc(RPC.plannerCalibStart, {mode});
      expect(JSON.parse(d.got[TOPIC.plannerCalib])).toMatchObject({phase: 'recording', mode});
    }
  });
});

describe('the demo mower mowing by hand as a mode, MowBite OS on a Tron', () => {
  // idle in the station, or idle out on the lawn
  const idle = (platform = 'airseekers_tron') => {
    vi.stubGlobal('window', {mowbiteDemoOs: true, mowbiteDemoPlatform: platform});
    const d = world(true);
    d.act(ACTION.goHome);
    d.pass(120);
    return d;
  };
  const out = async () => {
    const d = idle();
    await d.rpc(MANUAL.start);
    d.w.published(TOPIC.teleop, twist(-0.5, 0));
    d.pass(2, 1);
    return d;
  };
  const refusal = (d: ReturnType<typeof world>, method: string, params: unknown = {}) =>
    d.rpc(method, params).then(
      () => null,
      (e: {code: number; data: Record<string, unknown>}) => ({code: e.code, ...e.data}),
    );
  const offs = (d: ReturnType<typeof world>) => d.events.filter((e) => e.type === 'MANUAL_BLADE_OFF').map((e) => e.reason);
  afterEach(() => vi.unstubAllGlobals());

  it('lists its calls on a Tron only', async () => {
    expect(await idle().rpc<string[]>(RPC.methods)).toEqual(expect.arrayContaining(Object.values(MANUAL)));
    const other = await idle('nx60i').rpc<string[]>(RPC.methods);
    for (const m of Object.values(MANUAL)) expect(other).not.toContain(m);
  });

  it('reports its state in the types MowBite OS gives it (the pinned schema): the blade as a number, like every flag', async () => {
    const schema = JSON.parse(readFileSync(join(__dirname, '../os-api.schema.json'), 'utf8')) as {$defs: {robot_state: {properties: Record<string, {type: string}>}}};
    const state = (await out()).state() as unknown as Record<string, unknown>;
    expect(state).toHaveProperty('blade_running');
    const kind = (v: unknown) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
    for (const [key, {type}] of Object.entries(schema.$defs.robot_state.properties))
      if (key in state) expect([type].flat().map((t) => (t === 'integer' ? 'number' : t)), key).toContain(kind(state[key]));
  });

  it('is entered from idle, measures its blade and offers nothing that sets the mower off', async () => {
    const d = await out();
    expect(d.state()).toMatchObject({current_state: MANUAL_MOWING, blade_running: 0});
    expect(d.actions()).toMatchObject({[ACTION.startMowing]: 0, [ACTION.startRecording]: 0, [ACTION.resume]: 0, [ACTION.goHome]: 0});
    const lease = await d.rpc<Record<string, unknown>>(MANUAL.bladeOn);
    expect(lease).toEqual({token: expect.any(String), lease_s: 2, idle_s: 30, max_forward: 0.55, max_reverse: 0.12});
    expect(d.state().blade_running).toBe(1);
    // (an action it doesn't offer does nothing)
    d.act(ACTION.goHome);
    expect(d.state()).toMatchObject({current_state: MANUAL_MOWING, blade_running: 1});
    expect(await d.rpc(MANUAL.bladeOff)).toEqual({blade_wanted: false});
    expect(d.state().blade_running).toBe(0);
    await d.rpc(MANUAL.stop);
    expect(d.state()).toMatchObject({current_state: 'IDLE', blade_running: 0});
    expect(offs(d)).toEqual(['REQUESTED']);
  });

  it('turns down what does not fit, the way MowBite OS does', async () => {
    const d = idle();
    expect(await refusal(d, MANUAL.bladeOn)).toMatchObject({code: -32600, event: 'MANUAL_MOWING_REFUSED', reason: 'NOT_MANUAL'});
    expect(await refusal(d, MANUAL.stop)).toMatchObject({reason: 'NOT_MANUAL'});
    await d.rpc(MANUAL.start);
    expect(await refusal(d, MANUAL.start)).toMatchObject({reason: 'ALREADY_THERE', state: MANUAL_MOWING});
    // (in the station the blade isn't allowed)
    expect(await refusal(d, MANUAL.bladeOn)).toMatchObject({reason: 'BLADE_NOT_ALLOWED', cause: 'dock_contact'});
    d.w.emergency();
    expect(await refusal(d, MANUAL.bladeOn)).toMatchObject({reason: 'EMERGENCY'});
  });

  it('is not entered while the mower does something else, and has no blade outside the mode', async () => {
    vi.stubGlobal('window', {mowbiteDemoOs: true, mowbiteDemoPlatform: 'airseekers_tron'});
    const d = world();
    expect(d.state().current_state).toBe('MOWING');
    expect(await refusal(d, MANUAL.start)).toMatchObject({reason: 'BUSY', state: 'MOWING'});
    expect(await refusal(d, MANUAL.bladeOn)).toMatchObject({reason: 'NOT_MANUAL'});
    expect(d.state().current_state).toBe('MOWING');
  });

  it('takes blade off in any state, it ends nothing', async () => {
    const d = idle();
    expect(await d.rpc(MANUAL.bladeOff)).toEqual({blade_wanted: false});
    expect(d.state().current_state).toBe('IDLE');
  });

  it("keeps the blade only while its device says it's there, and only for that one's token", async () => {
    const d = await out();
    const {token} = await d.rpc<{token: string}>(MANUAL.bladeOn);
    for (let i = 0; i < 4; i++) {
      d.pass(1, 1);
      await d.rpc(MANUAL.alive, {token});
    }
    expect(d.state().blade_running).toBe(1);
    expect(await refusal(d, MANUAL.alive, {token: 'someone else'})).toMatchObject({reason: 'BLADE_TOKEN_EXPIRED'});
    d.pass(3, 1);
    expect(d.state().blade_running).toBe(0);
    expect(offs(d)).toEqual(['ALIVE_TIMEOUT']);
    // gone for good: a late one does nothing
    expect(await refusal(d, MANUAL.alive, {token})).toMatchObject({reason: 'BLADE_TOKEN_EXPIRED'});
    expect(d.state().blade_running).toBe(0);
  });

  it('switches the blade off after its idle time without a drive, a zero keeps nothing going', async () => {
    const d = await out();
    const {token} = await d.rpc<{token: string}>(MANUAL.bladeOn);
    const keep = async (seconds: number, vx = 0) => {
      for (let i = 0; i < seconds; i++) {
        d.w.published(TOPIC.teleop, twist(vx, 0));
        d.pass(1, 1);
        await d.rpc(MANUAL.alive, {token}).catch(() => {});
      }
    };
    await keep(25, 0);
    await keep(1, 0.1);
    await keep(25, 0);
    expect(d.state().blade_running).toBe(1);
    await keep(10, 0);
    expect(d.state().blade_running).toBe(0);
    expect(offs(d)).toEqual(['IDLE_TIMEOUT']);
  });

  it('holds the blade for the device that switched it on, a second one is turned down until it is free', async () => {
    const d = await out();
    await d.rpc(MANUAL.bladeOn);
    expect(await refusal(d, MANUAL.bladeOn)).toMatchObject({reason: 'BLADE_HELD'});
    await d.rpc(MANUAL.bladeOff);
    expect(await d.rpc<{token: string}>(MANUAL.bladeOn)).toMatchObject({token: expect.any(String)});
  });

  it('drives back slower while the blade turns, forward up to the top speed, as its configuration says', async () => {
    const d = await out();
    const at = () => ({...d.state().pose});
    const {token} = await d.rpc<{token: string}>(MANUAL.bladeOn);
    let from = at();
    d.w.published(TOPIC.teleop, twist(-0.5, 0));
    d.pass(1, 1);
    await d.rpc(MANUAL.alive, {token});
    expect(Math.hypot(at().x - from.x, at().y - from.y)).toBeCloseTo(0.12, 2);
    from = at();
    d.w.published(TOPIC.teleop, twist(0.7, 0));
    d.pass(1, 1);
    expect(Math.hypot(at().x - from.x, at().y - from.y)).toBeCloseTo(0.55, 2);
  });

  it('lets go of the blade on an emergency stop, it stays off after the reset', async () => {
    const d = await out();
    await d.rpc(MANUAL.bladeOn);
    d.w.emergency();
    expect(d.state()).toMatchObject({current_state: MANUAL_MOWING, emergency: 1, blade_running: 0});
    expect(offs(d)).toEqual(['EMERGENCY']);
    expect(await refusal(d, MANUAL.bladeOn)).toMatchObject({reason: 'EMERGENCY'});
    d.act(ACTION.resetEmergency);
    expect(d.state()).toMatchObject({current_state: MANUAL_MOWING, emergency: 0, blade_running: 0});
  });

  it('switches the blade off on the station and stops idle where it is', async () => {
    const d = await out();
    const {token} = await d.rpc<{token: string}>(MANUAL.bladeOn);
    // (half a metre out: back the same way)
    for (const vx of [0.3, 0.2]) {
      d.w.published(TOPIC.teleop, twist(vx, 0));
      d.pass(1, 1);
      await d.rpc(MANUAL.alive, {token}).catch(() => {});
    }
    expect(d.state().blade_running).toBe(0);
    expect(offs(d)).toEqual(['DOCK_CONTACT']);
    d.w.published(TOPIC.teleop, twist(-0.5, 0));
    d.pass(2, 1);
    await d.rpc(MANUAL.stop);
    expect(d.state()).toMatchObject({current_state: 'IDLE', emergency: 0});
  });
});

describe('demo obstacles', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gives each entry the job it was seen on, a bird comes on no job once the job is over', async () => {
    vi.stubGlobal('window', {mowbiteDemoOs: true, mowbiteDemoObstacles: true});
    const d = world();
    type Seen = {obstacles: {id: number; job_id: string | null}[]};
    const job = (await d.rpc<{job_id: string}[]>(RPC.jobs))[0].job_id;
    expect((await d.rpc<Seen>(RPC.obstaclesList, {})).obstacles.map((o) => [o.id, o.job_id])).toEqual([[3, job], [2, job], [1, job], [4, null]]);
    d.act(ACTION.goHome);
    d.pass(60);
    expect((await d.rpc<Seen>(RPC.obstaclesList, {})).obstacles.map((o) => [o.id, o.job_id])[0]).toEqual([5, null]);
    expect(d.events.filter((e) => e.type === 'OBSTACLE_SEEN')).toMatchObject([{obstacle_id: 5, kind: 'ANIMAL'}]);
  });
});

describe('the demo mower leaving a piece out, MowBite OS', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves one out with retry, lists it in its state and mows it again once the area is done', () => {
    vi.stubGlobal('window', {mowbiteDemoOs: true});
    const d = world(true);
    const seen: unknown[] = [];
    for (let i = 0; i < 400 && !d.events.some((e) => e.type === 'PIECE_MOWED'); i++) {
      d.pass(10, 1);
      seen.push(d.state().left_out);
    }
    const out = d.events.find((e) => e.type === 'PIECE_LEFT_OUT');
    expect(out).toMatchObject({reason: 'POSITION_UNSTABLE', retry: true, severity: 'warning'});
    expect(d.events.find((e) => e.type === 'PIECE_MOWED')).toMatchObject({path: out?.path, first: out?.first, last: out?.last});
    expect(seen).toContainEqual([{path: out?.path, first: out?.first, last: out?.last, retry: true}]);
    expect(d.state().left_out).toEqual([]);
  });

  it('sends none without MowBite OS', () => {
    const d = world(true);
    d.pass(600, 1);
    expect(d.events.some((e) => e.type === 'PIECE_LEFT_OUT')).toBe(false);
    expect(d.state().left_out).toBeUndefined();
  });
});
