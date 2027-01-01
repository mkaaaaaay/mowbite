import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {amountsOf, countedSince, dueParts, fromOs, nextDue, osFrom, parseStats, partUse, periodStart} from './stats';

describe('stats', () => {
  // a wednesday at noon, local time
  const now = new Date(2026, 9, 14, 12);
  const at = (d: Date) => d.getTime() / 1000;
  const stats = parseStats(
    [
      'since 1700000000',
      'total 36000.0 9000.5 1200.0 12',
      `hour ${at(new Date(2026, 9, 1, 10))} 3600.0 1000.0 50.0 1`,
      `hour ${at(new Date(2026, 9, 12, 9))} 1800.0 500.0 20.0 1`,
      `hour ${at(new Date(2026, 9, 14, 11))} 600.0 100.0 10.0 0`,
      'hour bad line',
      'maint blade 80 7200.0 1790000000',
      'maint clean 10 0 0',
    ].join('\n'),
  );

  it('reads what stats.cgi says', () => {
    expect(stats.since).toBe(1700000000);
    expect(stats.total).toEqual({blade: 36000, mowed: 9000.5, driven: 1200, runs: 12});
    expect(stats.hours).toHaveLength(3);
    expect(stats.parts).toEqual([
      {key: 'blade', dueHours: 80, baseBlade: 7200, doneAt: 1790000000},
      {key: 'clean', dueHours: 10, baseBlade: 0, doneAt: 0},
    ]);
  });

  it('starts the week on monday', () => {
    expect(new Date(periodStart('week', now))).toEqual(new Date(2026, 9, 12));
    expect(new Date(periodStart('month', now))).toEqual(new Date(2026, 9, 1));
    expect(new Date(periodStart('year', now))).toEqual(new Date(2026, 0, 1));
  });

  it('sums the hours of a period', () => {
    expect(amountsOf(stats, 'week', now)).toEqual({blade: 2400, mowed: 600, driven: 30, runs: 1});
    expect(amountsOf(stats, 'month', now).blade).toBe(6000);
    expect(amountsOf(stats, 'total', now)).toBe(stats.total);
  });

  it('counts the blade hours since a part was done', () => {
    expect(partUse(stats, stats.parts[0])).toEqual({key: stats.parts[0].key, used: 8, most: 80, fraction: 0.1, due: false});
    expect(partUse(stats, stats.parts[1]).due).toBe(true);
  });

  it('knows what is due and when the next one is', () => {
    expect(dueParts(stats).map((p) => p.key)).toEqual(['clean']);
    expect(nextDue(stats)).toBe(0);
    expect(nextDue({...stats, parts: [stats.parts[0]]})).toBe(72);
    expect(nextDue({...stats, parts: [{...stats.parts[0], key: 'other'}]})).toBeNull();
  });

  it('knows when counting started, or that it is not known before the clock was set', () => {
    expect(countedSince(stats)).toBe(1700000000);
    expect(countedSince({...stats, since: 0})).toBeNull();
    expect(countedSince(parseStats(''))).toBeUndefined();
  });

  it("reads MowBite OS's statistics as the container's", () => {
    const amounts = {blade_s: 3600, mowed_m: 120.5, driven_m: 30, runs: 2};
    expect(
      fromOs({
        since: 1700000000,
        from: 1760000000,
        total: amounts,
        hours: [{t: 1760000400, ...amounts}],
        parts: [{key: 'blade', due_h: 80, base_blade_s: 600, done_at: 1750000000}],
      }),
    ).toEqual({
      since: 1700000000,
      total: {blade: 3600, mowed: 120.5, driven: 30, runs: 2},
      hours: [{t: 1760000400, blade: 3600, mowed: 120.5, driven: 30, runs: 2}],
      parts: [{key: 'blade', dueHours: 80, baseBlade: 600, doneAt: 1750000000}],
    });
  });

  it('asks MowBite OS for the hours of the week and the year, a day more', () => {
    expect(osFrom(now)).toBe(at(new Date(2026, 0, 1)) - 86400);
    // the week began in the year before
    expect(osFrom(new Date(2027, 0, 2, 12))).toBe(at(new Date(2026, 11, 28)) - 86400);
  });
});

// docker/stats.awk with the awk on the path, in the CI the container's busybox one (several times slower than mawk)
describe('what the container counts', {timeout: 30_000}, () => {
  const run = (input: string, state = '') => {
    const dir = mkdtempSync(join(tmpdir(), 'stats-'));
    const env = {...process.env, LC_ALL: 'C', HOURS: join(dir, 'hours'), STATE: join(dir, 'state')};
    if (state) writeFileSync(env.STATE, state);
    spawnSync('awk', ['-f', 'docker/stats.awk'], {input, env});
    const read = (f: string) => {
      try {
        return readFileSync(f, 'utf8').trim().split('\n').filter(Boolean);
      } catch {
        return [];
      }
    };
    return {hours: read(env.HOURS), state: read(env.STATE)[0]?.split(' ').map(Number)};
  };
  const pose = (t: number, state: string, x: number) =>
    `${t} robot_state/json {"current_state":"${state}","is_charging":0,"pose":{"heading":0,"pos_accuracy":0.02,"x":${x},"y":0}}\n`;
  const rpm = (t: number, v: number) => `${t} sensors/om_mow_motor_rpm/data ${v}\n`;
  // an hour starts at 3600, idle in the dock, then 100 s mowing at 0.5 m/s into the next hour, 10 s home without blade
  const day = () => {
    let input = pose(3500, 'IDLE', 0) + rpm(3500, 0);
    let x = 0;
    for (let t = 3550; t < 3650; t++, x += 0.5) input += pose(t, 'MOWING', x) + rpm(t, -2800);
    for (let t = 3650; t <= 3660; t++, x -= 0.5) input += pose(t, 'DOCKING', x) + rpm(t, 0);
    return input + pose(7300, 'IDLE', x);
  };

  it('counts blade time, distance and runs per hour', () => {
    const {hours, state} = run(day());
    expect(hours).toEqual(['0 49.0 24.5 0.0 1', '3600 51.0 25.5 5.0 0']);
    // since, then the totals, then the hour going on (empty)
    expect(state.slice(0, 5)).toEqual([3500, 100, 50, 5, 1]);
    expect(state.slice(5)).toEqual([7200, 0, 0, 0, 0]);
  });

  it('reads spaced out json like compact', () => {
    expect(run(day().replace(/":/g, '": '))).toEqual(run(day()));
  });

  it("doesn't count a jump of the position", () => {
    const {state} = run(pose(100, 'IDLE', 0) + pose(101, 'MOWING', 0) + pose(102, 'MOWING', 30) + pose(103, 'MOWING', 30.5));
    expect(state.slice(1, 5)).toEqual([0, 0, 0.5, 1]);
  });

  it('goes on from what it kept before a restart', () => {
    const {hours, state} = run(rpm(4000, 2800) + rpm(4010, 2800) + rpm(7300, 0), '100 600.0 10.0 2.0 3 3600 60.0 1.0 0.0 1\n');
    expect(hours).toEqual(['3600 70.0 1.0 0.0 1']);
    expect(state.slice(0, 5)).toEqual([100, 610, 10, 2, 3]);
  });
});
