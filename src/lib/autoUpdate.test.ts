import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {forget} from './fresh';
import de from './i18n/de';
import {
  HELD_WAIT,
  OS_TEXTS,
  bothOffer,
  firmwareFresh,
  heldText,
  loadOsModels,
  loadUpdate,
  lookHeld,
  osBackLeft,
  osModelMissing,
  osModelOf,
  osModelsOf,
  osOnItsPage,
  osResult,
  osStepWords,
  osSteps,
  osSwitchOf,
  osWayOf,
  lookingSince,
  missingOf,
  noFirmware,
  noKeep,
  taken,
  working,
  freeMb,
  answerTo,
  kindOf,
  lacksPlanner,
  openMowerChoices,
  outOfReach,
  reachLine,
  partInfo,
  partResult,
  partsOf,
  progressOf,
  readState,
  restartsOpenMower,
  roomLoose,
  roomTotal,
  runResult,
  runSteps,
  selfInfo,
  silentSince,
  stepDetail,
  stepLabel,
  updaterAlive,
  type Held,
  type RoomItem,
  type UpdateState,
} from './autoUpdate';

const state = (status: Record<string, string>, openmower = 'edge'): UpdateState => ({
  conf: {mowbite: 'beta', mowbite_auto: 0, openmower, openmower_auto: 0, planner_auto: 0, at: '03:00', days: 'daily'},
  parts: [
    {id: 'openmower', name: 'OpenMower', kind: 'openmower', container: 'open_mower_ros', gate: 'mower'},
    {id: 'mowbite', name: 'MowBite', kind: 'image', container: 'mowbite', gate: 'mower'},
    {id: 'planner', name: 'MowBite Planner', kind: 'build', container: 'mowbite_planner', gate: 'mower'},
  ],
  requested: false,
  status,
  log: [],
});

describe('loadUpdate', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks each time, unless the answer somebody else got a moment ago will do', async () => {
    vi.useFakeTimers();
    const fetched = vi.fn(async () => new Response('{"conf":{},"status":{"mode_value":"0"}}'));
    vi.stubGlobal('fetch', fetched);
    await loadUpdate();
    await loadUpdate();
    expect(fetched).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5000);
    expect(await loadUpdate(undefined, 6000)).toMatchObject({status: {mode_value: '0'}});
    expect(fetched).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1000);
    await loadUpdate(undefined, 6000);
    expect(fetched).toHaveBeenCalledTimes(3);
  });
});

describe('the updater on the mower', () => {
  it("reads its state after a request to write mower_params.yaml", () => {
    expect(readState('waiting 1793700000')).toEqual({what: 'waiting', at: 1793700000, why: null});
    expect(readState('refused 1793700000 anchors_ll/x')).toEqual({what: 'refused', at: 1793700000, why: 'anchors_ll/x'});
    expect(readState('done 1')).toBeNull();
    // an answer is a change after the request, whatever its time says
    expect(answerTo('written 1793700000', 'written 1793700000')).toBeNull();
    expect(answerTo('waiting 1693700000', 'written 1793700000')).toEqual({what: 'waiting', at: 1693700000, why: null});
    expect(answerTo('written 1793700000', '')).toEqual({what: 'written', at: 1793700000, why: null});
    expect(answerTo(undefined, '')).toBeNull();
    expect(answerTo('back 1793700000', null)).toEqual({what: 'back', at: 1793700000, why: null});
  });

  it('deletes all of what nothing needs but the ways back, those one at a time', () => {
    const item = (id: string, kind: RoomItem['kind'], bytes: number): RoomItem => ({id, kind, bytes, refs: `x:${id}`});
    const s = {
      ...state({}),
      room: {items: [item('a', 'rollback', 10), item('b', 'planner', 20), item('c', 'unused', 30), item('d', 'dangling', 40), item('e', 'old', 50)], cache: 0},
    };
    expect(roomLoose(s).map((i) => i.id)).toEqual(['c', 'd', 'e']);
    expect(roomTotal(roomLoose(s))).toBe(120);
  });

  it("is on something from a request until it's done with it: asked, taken, a run, a look", () => {
    const now = 10_000;
    const at = (status: Record<string, string>, requested = false) => working({...state({alive: String(now), ...status}), requested}, now);
    expect(at({}, true)).toBe(true);
    // (taken before its run or look shows, and room and free all the time)
    expect(taken(state({taken: `${now - 5} free:img`}), now)).toEqual({since: now - 5, what: ['free:img']});
    expect(at({taken: `${now - 5} room`})).toBe(true);
    expect(at({result: 'running'})).toBe(true);
    expect(at({looking: String(now - 20)})).toBe(true);
    expect(at({updater: `restarting ${now - 20}`, updater_running: '7cce417 2026-11-14'})).toBe(true);
    expect(at({result: 'done'})).toBe(false);
    // (one left from a stop halfway an hour ago isn't)
    expect(at({taken: `${now - 4000} now:mowbite`})).toBe(false);
    expect(taken(state({taken: ''}), now)).toBeNull();
  });

  it("offers OpenMower without a copy with what goes, or says why not, and how it's put back by hand", () => {
    const s = state({openmower_nokeep: 'yes 5800 planner rb-1:x,mowbite_planner:edge -'});
    expect(noKeep(s, 'openmower')).toEqual({ok: true, size: '6.1 GB', parts: ['MowBite Planner'], back: ['rb-1:x', 'mowbite_planner:edge'], gone: []});
    expect(noKeep(state({openmower_nokeep: 'no room 7179 2942'}), 'openmower')).toEqual({ok: false, why: expect.stringContaining('needs about 7.5 GB')});
    expect(noKeep(state({}), 'openmower')).toBeNull();
    const m = missingOf(state({openmower_missing: '2 - new ghcr.io/x/om:edge ghcr.io/x/om@sha256:1 ghcr.io/x/om:edge /opt/stacks/openmower'}))!;
    expect(m.next).toBeNull();
    expect(m.fresh).toBe('docker pull ghcr.io/x/om:edge && cd /opt/stacks/openmower && docker compose up -d');
    expect(m.before).toBe('docker pull ghcr.io/x/om@sha256:1 && docker tag ghcr.io/x/om@sha256:1 ghcr.io/x/om:edge && cd /opt/stacks/openmower && docker compose up -d');
    expect(partInfo(state({openmower_running: 'missing'}), 'openmower').running).toContain("isn't on the mower");
  });

  it('counts as there while it wrote alive lately, longer while it updates', () => {
    expect(updaterAlive(state({alive: '1000'}), 1100)).toBe(true);
    expect(updaterAlive(state({alive: '1000'}), 1400)).toBe(false);
    expect(updaterAlive(state({alive: '1000', result: 'running'}), 2000)).toBe(true);
    expect(updaterAlive(state({}), 1100)).toBe(false);
    expect(updaterAlive(null)).toBe(false);
    // a look for updates or a request it took can take longer than a few minutes
    expect(updaterAlive(state({alive: '1000', looking: '1100'}), 2000)).toBe(true);
    expect(updaterAlive(state({alive: '1000', taken: '1100 now:all'}), 2000)).toBe(true);
    expect(updaterAlive(state({alive: '1000', looking: '1100'}), 5000)).toBe(false);
    expect(updaterAlive(state({alive: '1000', looking: ''}), 2000)).toBe(false);
    // looking for updates now: while it says so, not one left from a look that never ended
    expect(lookingSince(state({looking: '1100'}), 1200)).toBe(1100);
    expect(lookingSince(state({looking: ''}), 1200)).toBeNull();
    expect(lookingSince(state({looking: '1100'}), 5000)).toBeNull();
    expect(silentSince(state({alive: '1792831337'}))).toBeTruthy();
    expect(silentSince(state({}))).toBeNull();
  });

  it('tells what runs and whether there is something new, for each part', () => {
    const s = state({
      mowbite_running: '1.4.0-beta.11 2026-10-24',
      mowbite_available: 'yes ghcr.io/mkaaaaaay/mowbite:latest',
      openmower_running: 'edge 2026-10-13',
      openmower_available: 'no ghcr.io/clemenselflein/open_mower_ros:edge',
      planner_running: 'b187b88852a005ef1335dbdf8a09ba71ae35fb9d 2026-10-24',
      planner_available: 'unknown main',
      planner_source: 'github',
    });
    expect(partInfo(s, 'mowbite')).toMatchObject({available: 'yes'});
    expect(partInfo(s, 'mowbite').running).toContain('1.4.0-beta.11');
    expect(partInfo(s, 'openmower').running).toContain('Edge');
    expect(partInfo(s, 'planner')).toMatchObject({available: 'unknown', source: 'github'});
    expect(partInfo(s, 'planner').running).toContain('b187b88');
    expect(partInfo(state({}), 'openmower').running).toBeNull();
    // in short: the version, without one the day
    const short = (part: string, status: Record<string, string>) => partInfo(state(status), part).short;
    expect(short('mowbite', {mowbite_running: '1.5.0-beta.6 2026-12-20'})).toBe('1.5.0-beta.6');
    expect(short('openmower', {openmower_running: '1.5.0 2026-12-12'})).toBe('1.5.0');
    expect(short('openmower', {openmower_running: 'edge 2026-12-12'})).toMatch(/^Edge of /);
    expect(short('planner', {planner_running: 'b187b88a1 2026-12-22'})).toMatch(/^Version from /);
    expect(short('planner', {planner_running: 'b187b88a1'})).toBe('commit b187b88');
    expect(short('planner', {planner_running: '? 2026-12-22'})).toMatch(/^built /);
    expect(short('planner', {planner_running: '?'})).toBe('state unknown');
  });

  it("tells OpenMower's new version that isn't compatible with the board's firmware", () => {
    const needs = (available: string, said = 'sha256:ab sha256:cd yes') =>
      partInfo(state({openmower_running: 'edge 2026-12-13', openmower_available: `${available} ghcr.io/clemenselflein/open_mower_ros:edge`, openmower_needs: said}), 'openmower').available;
    for (const a of ['yes', 'switch', 'failed']) {
      expect(needs(a)).toBe('firmware');
      expect(needs(a, 'sha256:ab sha256:cd no')).toBe(a);
      // (a board of v1 has no firmware to compare)
      expect(needs(a, '')).toBe(a);
    }
    for (const a of ['no', 'unknown', 'local']) expect(needs(a)).toBe(a);
    // only OpenMower's
    expect(partInfo(state({mowbite_running: '1.6.0', mowbite_available: 'yes x', openmower_needs: 'a b yes'}), 'mowbite').available).toBe('yes');
  });

  it("says that a version isn't compatible with the board's firmware, once", () => {
    const at = {openmower_available: 'yes x', openmower_needs: 'a b yes'};
    const r = (openmower: string, more: Record<string, string> = {}) => partResult(state({openmower, ...more}), 'openmower');
    expect(r('error firmware')).toMatchObject({level: 'warn', text: expect.stringContaining('the new version')});
    expect(r('error firmware back')).toMatchObject({level: 'warn', text: expect.stringContaining('the previous version')});
    expect(r('rolled_back firmware')).toMatchObject({level: 'warn', text: expect.stringContaining('went back to the previous one')});
    expect(r('error firmware', at)).toBeNull();
    expect(r('skipped_failed', at)).toBeNull();
    expect(r('error firmware back', at)).not.toBeNull();
    expect(r('rolled_back firmware', at)).not.toBeNull();
  });

  // OpenMower and the board's firmware in one go, on the updater's page
  describe('with the firmware it needs', () => {
    const at = {openmower_available: 'yes x', openmower_needs: 'a b yes', openmower_both: 'v1.6.1 v1.5.0', openmower_line: '1.5 1.6'};
    const r = (openmower: string, more: Record<string, string> = {}) => partResult(state({openmower, ...more}), 'openmower');

    it('is offered with both versions, not without the firmware for the way back or while none is on the board', () => {
      expect(bothOffer(state(at))).toEqual({v: '1.6', fw: '1.6.1', old: '1.5.0'});
      // (its version line not known: the channel's name)
      expect(bothOffer(state({...at, openmower_line: ''}))).toMatchObject({v: 'Edge'});
      expect(bothOffer(state({...at, openmower_available: 'failed x'}))).not.toBeNull();
      expect(bothOffer(state({...at, openmower_both: ''}))).toBeNull();
      expect(bothOffer(state({...at, openmower_needs: 'a b no'}))).toBeNull();
      expect(bothOffer(state({...at, openmower_fw_put: 'old v1.6.1 v1.5.0'}))).toBeNull();
    });

    it('says what came of it, never that the version is skipped', () => {
      expect(r('updated 1792831337 latest v1.6.1', {openmower_at: '1792831337'})).toMatchObject({level: 'ok', text: 'updated to Release with firmware 1.6.1', at: expect.any(String)});
      expect(r('rolled_back both', at)).toMatchObject({level: 'warn', text: "Updating OpenMower and the firmware didn't work. The previous version is running again with matching firmware."});
      expect(r('rolled_back both data')!.text).toMatch(/^Updating OpenMower and the firmware didn't work.*changed its data format/);
      expect(r('error fw_none')).toMatchObject({level: 'warn', text: 'nothing changed: no matching firmware found'});
      expect(r('error fw_load')).toMatchObject({level: 'warn', text: "nothing changed: the firmware couldn't be downloaded"});
    });

    it('knows when no firmware runs on the board, its note says it then', () => {
      const lost = {openmower: 'error fw', openmower_fw_put: 'old v1.6.1 v1.5.0'};
      expect(noFirmware(state(lost))).toBe(true);
      expect(partResult(state(lost), 'openmower')).toBeNull();
      // (on its way there, or carried on by itself)
      expect(noFirmware(state({...lost, result: 'running'}))).toBe(false);
      expect(noFirmware(state({...lost, pending_openmower: 'x'}))).toBe(false);
      expect(noFirmware(state({openmower: 'error fw'}))).toBe(false);
    });

    it('has the emergency stop tested for 3 days once firmware went onto the board', () => {
      const day = 86400;
      const fresh = (openmower: string, later: number) => firmwareFresh(state({openmower, openmower_at: '1000000'}), 1000000 + later);
      for (const done of ['updated 1000000 1.6.0 v1.6.1', 'rolled_back both', 'rolled_back both data']) {
        expect(fresh(done, 2 * day), done).toBe(true);
        expect(fresh(done, 4 * day), done).toBe(false);
      }
      for (const other of ['updated 1000000 1.6.0', 'rolled_back firmware', 'error fw_none', '']) expect(fresh(other, day), other).toBe(false);
    });

    it('has its step after the download and again on the way back', () => {
      const steps = (step: string, more: Record<string, string>) => {
        const s = state({result: 'running', progress: `openmower ${step} - 1000`, ...more});
        const p = progressOf(s)!;
        return {...runSteps(s, p), label: stepLabel(p)};
      };
      expect(steps('firmware', {openmower_fw_put: 'new v1.6.1 v1.5.0', pending_openmower: 'x'})).toEqual({
        steps: ['prepare', 'download', 'extract', 'firmware', 'restart', 'wait'],
        now: 3,
        back: false,
        label: 'Installing the firmware',
      });
      expect(steps('firmware', {openmower_fw_put: 'old v1.6.1 v1.5.0', pending_openmower: 'x'})).toEqual({
        steps: ['back', 'firmware', 'restart', 'wait'],
        now: 1,
        back: true,
        label: 'Installing the previous firmware',
      });
      // (the one before put on again by hand)
      expect(steps('firmware', {openmower_fw_put: 'old v1.6.1 v1.5.0'})).toMatchObject({steps: ['prepare', 'firmware', 'restart', 'wait'], now: 1, back: false});
      expect(steps('restart', {})).toMatchObject({steps: ['prepare', 'download', 'extract', 'restart', 'wait']});
    });
  });

  it('a version left out is said once, by the note on it', () => {
    const r = (available: string) => partResult(state({openmower: 'skipped_failed', openmower_available: available}), 'openmower');
    expect(r('failed x')).toBeNull();
    expect(r('unknown x')).toMatchObject({level: 'warn', text: expect.stringContaining('failed to start before')});
  });

  it('says what it did with each part', () => {
    expect(partResult(state({mowbite: 'updated 1792831337 1.4.0-beta.12'}), 'mowbite')).toMatchObject({level: 'ok', at: null});
    expect(partResult(state({mowbite: 'updated 1792831337 1.4.0-beta.12'}), 'mowbite')!.text).toContain('1.4.0-beta.12');
    expect(partResult(state({openmower: 'nospace 2400 1300'}), 'openmower')).toMatchObject({level: 'warn', text: expect.stringContaining('1 GB to spare')});
    expect(partResult(state({planner: 'error base_missing'}), 'planner')).toMatchObject({level: 'error', text: expect.stringContaining('OpenMower')});
    expect(partResult(state({}), 'planner')).toBeNull();
    // up to date: the badge says it already
    expect(partResult(state({openmower: 'current'}), 'openmower')).toBeNull();
    expect(runResult(state({result: 'waiting'}))).toContain('dock');
    expect(runResult(state({result: 'done'}))).toBeNull();
  });

  it("offers OpenMower's tags: edge, its release and its own one from the .env", () => {
    expect(openMowerChoices(state({openmower_env: 'edge'}))).toEqual(['edge', 'latest']);
    expect(openMowerChoices(state({openmower_env: 'pr-363'}, 'pr-363'))).toEqual(['edge', 'latest', 'pr-363']);
    expect(freeMb(state({disk_free: '1536'}))).toBe(1536);
    expect(freeMb(state({disk_free: 'x'}))).toBeNull();
  });

  it('says the planner needs another OpenMower only for a release before 1.5.0', () => {
    for (const tag of ['edge', 'latest', 'v1.5.0', '1.5.0', 'v1.6', '2.0.1']) expect(lacksPlanner(tag)).toBe(false);
    // one that isn't a version can't be told
    for (const tag of ['v1.4.2', '1.4.0', 'pr-363', 'releases-v1']) expect(lacksPlanner(tag)).toBe(true);
  });

  it('shows the step it is on while a run goes on, with its percent, how many of how many or the time', () => {
    const run = (progress: string, run_parts = 'openmower planner mowbite') => state({result: 'running', run_parts, progress});
    const download = progressOf(run('openmower download 37 1000'))!;
    expect(download).toMatchObject({part: 'openmower', step: 'download', pct: 37, since: 1000});
    expect(stepDetail(download, 1000)).toBe('37 % · 0:00');
    expect(stepDetail(progressOf(run('openmower extract 50 1000 3 12'))!, 1010)).toBe('3 of 12 layers · 0:10');
    expect(stepDetail(progressOf(run('planner build 44 1000 4 9'))!, 1000)).toBe('step 5 of 9 · 0:00');
    // no telling how far: the time it has taken
    const wait = progressOf(run('openmower wait - 1000'))!;
    expect(wait.pct).toBeNull();
    expect(stepLabel(wait)).toContain('OpenMower');
    expect(stepDetail(wait, 1075)).toBe('1:15');
    // without a time not known
    expect(stepDetail({part: '', step: 'prepare', pct: null, since: 0}, 1075)).toBe('');
    expect(runResult(run('planner build 44 1000 4 9'))).toBe('Updating MowBite Planner (2 of 3)…');
    // only while it runs, and only what it knows
    expect(progressOf(state({result: 'done', progress: 'mowbite download 37 1000'}))).toBeNull();
    expect(progressOf(run('mowbite explode 37 1000'))).toBeNull();
    expect(progressOf(run('mowbite download 250 1000'))!.pct).toBe(100);
  });

  it('lists the steps of a run by how the part is made, a way back after the wait', () => {
    const at = (progress: string, asked = false) => {
      const s = state({result: 'running', run_parts: 'mowbite planner', progress});
      return runSteps(s, progressOf(s)!, asked);
    };
    expect(at('mowbite download 37 1000')).toEqual({steps: ['prepare', 'download', 'extract', 'restart', 'wait'], now: 1, back: false});
    expect(at('planner build 44 1000 4 9')).toEqual({steps: ['prepare', 'build', 'restart', 'wait'], now: 1, back: false});
    // the new version didn't come up
    expect(at('mowbite back - 1000')).toEqual({steps: ['prepare', 'download', 'extract', 'restart', 'wait', 'back'], now: 5, back: true});
    // asked to go back
    expect(at('mowbite restart - 1000', true)).toEqual({steps: ['back', 'restart', 'wait'], now: 1, back: true});
  });

  it('says when it went back, or could not', () => {
    expect(partResult(state({mowbite: 'back 1792831337 1.4.0-beta.11'}), 'mowbite')!.text).toContain('1.4.0-beta.11');
    expect(partResult(state({mowbite: 'error not_docked'}), 'mowbite')).toMatchObject({level: 'warn', text: expect.stringContaining('dock')});
    // after "update all" with the mower out: the run's line says it once, each part only in passing
    expect(partResult(state({mowbite: 'error not_docked', result: 'waiting'}), 'mowbite')!.level).toBe('ok');
    // OpenMower left alone before a start of the schedule: said with its time, the run waited for it
    expect(partResult(state({openmower: 'error schedule 1792831337'}), 'openmower')).toMatchObject({level: 'ok', text: expect.stringContaining('schedule')});
    expect(runResult(state({openmower: 'error schedule 1792831337', result: 'waiting'}))).toContain('schedule');
    expect(runResult(state({openmower: 'error schedule 1792831337', mowbite: 'error not_docked', result: 'waiting'}))).toContain('dock');
    // not restarted by itself, it could set off after that: something to know, with what to tap
    for (const why of ['paused', 'params', 'automatic']) {
      const r = partResult(state({openmower: `error ${why}`}), 'openmower')!;
      expect(r).toMatchObject({level: 'warn', text: expect.stringMatching(/^not started automatically: .*Tap "Update" to install anyway\.$/)});
      expect(de[r.text]).toMatch(/^nicht automatisch gestartet: /);
    }
    // went back by itself, the one before runs: something to know. couldn't go back: something wrong
    expect(partResult(state({mowbite: 'rolled_back'}), 'mowbite')!.level).toBe('warn');
    expect(partResult(state({mowbite: 'error back'}), 'mowbite')!.level).toBe('warn');
    expect(partResult(state({mowbite: 'error rollback'}), 'mowbite')!.level).toBe('error');
    // rolled back with its data, data put back by hand
    expect(partResult(state({mowbite: 'rolled_back data'}), 'mowbite')).toMatchObject({level: 'warn', text: expect.stringContaining('data format')});
    expect(partResult(state({openmower: 'data_back 1792831337 1792800000'}), 'openmower')).toMatchObject({level: 'ok', text: expect.stringContaining('restored')});
    expect(partResult(state({mowbite: 'error data'}), 'mowbite')!.text).toContain("couldn't be backed up first");
    expect(partResult(state({mowbite: 'error data_put'}), 'mowbite')!.level).toBe('error');
    expect(runResult(state({result: 'interrupted'}))).toContain('halfway');
  });

  it('says what went wrong in words, with when it was when the updater writes that', () => {
    const r = (status: Record<string, string>, part = 'mowbite') => partResult(state(status), part)!;
    expect(r({mowbite: 'error pull'})).toMatchObject({level: 'error', text: expect.stringContaining('internet'), at: null});
    expect(r({mowbite: 'error pull', mowbite_at: '1792831337'}).at).toBeTruthy();
    expect(r({mowbite: 'error pull', mowbite_at: 'x'}).at).toBeNull();
    expect(r({planner: 'error github'}, 'planner').text).toContain('GitHub');
    expect(r({openmower: 'error planner'}, 'openmower')).toMatchObject({level: 'error', text: "nothing changed: the planner couldn't be built on the new version first"});
    expect(r({openmower: 'error registry'}, 'openmower').text).toContain('internet');
    expect(r({mowbite: 'error compose'}).text).toContain('compose file');
    expect(r({updater: 'error compose'}, 'updater').text).toContain("can't update itself");
    expect(r({mowbite: 'stopped'})).toMatchObject({level: 'warn', text: expect.stringContaining('stopped')});
    // the planner made anew on OpenMower's new version while stopped: as it should. one stopped when its own update came
    // was left out
    expect(r({planner: 'stopped', planner_available: 'no main', planner_source: 'github'}, 'planner')).toMatchObject({level: 'ok', text: 'stopped, it stays stopped as it was'});
    expect(r({planner: 'stopped', planner_available: 'yes main', planner_source: 'github'}, 'planner').level).toBe('warn');
    // a build changes no compose file
    expect(r({planner: 'error compose', planner_source: 'github'}, 'planner').text).toContain('rebuilt');
    // one it doesn't know: its code, and the log
    expect(r({mowbite: 'error weird 42'}).text).toBe('failed (weird 42), see the log');
    // the room it needs: OpenMower with 1 GB to spare, an app with some, a build counts it in
    expect(r({mowbite: 'nospace 120 400'}).text).toContain('some to spare');
    expect(r({planner: 'nospace 800 700', planner_source: 'github'}, 'planner').text).toBe('not enough room on the mower: needs about 800 MB, 700 MB free');
    // the updater's own step back has its time along
    expect(r({updater: 'rolled_back 1792831337'}, 'updater').at).toBeTruthy();
  });

  it('shows every part the updater lists, OpenMower\'s apps too', () => {
    const s = state({xtechapp_running: 'edge 2026-10-20', xtechapp_available: 'yes ghcr.io/xtech/openmower-app:edge', openmower_running: 'os'});
    s.parts = [
      {id: 'openmower', name: 'OpenMower', kind: 'os', container: '-', gate: 'mower'},
      {id: 'xtechapp', name: 'OpenMower App (xtech)', kind: 'image', container: 'app', gate: 'mower'},
    ];
    expect(partsOf(s).map((p) => p.id)).toEqual(['openmower', 'xtechapp']);
    expect(partInfo(s, 'xtechapp')).toMatchObject({available: 'yes'});
    expect(partInfo(s, 'openmower').running).toContain('OpenMowerOS');
    expect(partsOf({...s, parts: undefined})).toEqual([]);
    expect(kindOf(s, 'xtechapp')).toBe('image');
    expect(runResult({...s, status: {...s.status, result: 'running', run_parts: 'xtechapp', progress: 'xtechapp download 5 1000'}})).toContain('OpenMower App (xtech)');
  });

  it('shows the updater itself: what it runs, something new, its restart and what came of it', () => {
    expect(selfInfo(state({}))).toBeNull();
    const s = state({updater_running: '70cb346 2026-10-26', updater_available: 'yes ghcr.io/mkaaaaaay/mowbite-updater:latest'});
    expect(selfInfo(s)).toMatchObject({available: 'yes', tag: 'latest', result: null, restarting: null});
    expect(selfInfo(s)!.running).toContain('70cb346');
    expect(selfInfo(state({updater_running: '? 2026-10-26'}))!.running).toContain('state unknown');
    expect(selfInfo(s)!.short).toMatch(/^Version from /);
    // restarting on the new version: since when, for a few minutes at most
    expect(selfInfo(state({updater_running: '70cb346 2026-10-26', updater: 'restarting 1000'}), 1100)!.restarting).toBe(1000);
    expect(selfInfo(state({updater_running: '70cb346 2026-10-26', updater: 'restarting 1000'}), 1400)!.restarting).toBeNull();
    expect(selfInfo(state({updater_running: '70cb346 2026-10-26', updater: 'updated 1792831337 70cb346'}))!.result!.text).toContain('70cb346');
    expect(selfInfo(state({updater_running: '70cb346 2026-10-26', updater: 'rolled_back 1792831337'}))!.result!.text).toContain("didn't start");
    // asked and nothing new: said once
    expect(selfInfo(state({updater_running: '70cb346 2026-10-26', updater: 'current', updater_at: '1792831337'}))!.result).toMatchObject({level: 'ok', text: 'nothing new, it was already up to date'});
    const run = state({result: 'running', run_parts: 'updater', progress: 'updater download 40 1000'});
    expect(runResult(run)).toBe('Updating MowBite Updater…');
  });

  it("says what the updater can't reach, with the line that gives it the folder", () => {
    expect(outOfReach(state({}))).toBeNull();
    const s = state({unreachable: 'mowbite@/home/openmower/mowbite app2@-', reach: '/opt/stacks '});
    expect(outOfReach(s)).toEqual({far: [{name: 'mowbite', dir: '/home/openmower/mowbite'}, {name: 'app2', dir: '-'}], self: null, reach: '/opt/stacks'});
    expect(outOfReach(state({updater_away: '/home/openmower/mowbite'}))!.self).toBe('/home/openmower/mowbite');
    expect(outOfReach(state({updater_away: '-'}))).toBeNull();
    expect(reachLine('/home/openmower/mowbite')).toBe('      - /home/openmower/mowbite:/home/openmower/mowbite');
  });
});

// the MowBite Updater's contract as it has it (test/contract.txt), copied from the commit below. a newer one: copy it
// over updater-contract.txt and put its commit and checksum here, the tests then say which texts are missing
const PINNED = {
  repo: 'mkaaaaaay/mowbite-updater',
  path: 'test/contract.txt',
  commit: '32f69b2700323ba25fc263feaa182327d6105279',
  sha256: 'c0efea5af96b6ef685e8cd180a105340601d1d4e0f1dae343caacc010485c480',
};
const contract = readFileSync(join(__dirname, 'updater-contract.txt'));
const form = (key: string) => contract.toString().split('\n').filter((l) => l.startsWith(`form status ${key} `)).map((l) => l.slice(`form status ${key} `.length));
// the words of "a|b <value>|c": a, b and c
const words = (alternatives: string) => alternatives.split('|').map((x) => x.split(' ')[0]);

// before a restart of OpenMower by hand: the updater looks whether that ends its pause
describe("OpenMower's pause before its restart", () => {
  const om = (status: Record<string, string>) => state({openmower_running: 'edge', ...status});

  it('has a text in english and german for every reason of the form lines', () => {
    const held = words(form('openmower_held')[0].replace(' <unix s>', '')).filter((w) => w !== 'none') as Held[];
    expect(held).toEqual(['paused', 'automatic', 'params']);
    for (const why of held) expect(de[heldText(why)], why).toBeTruthy();
    const asked = form('openmower').find((f) => f.endsWith(' [asked]'))!;
    for (const why of words(asked.replace(/^error | \[asked\]$/g, ''))) {
      const said = [`error ${why}`, `error ${why} asked`].map((openmower) => partResult(om({openmower}), 'openmower')!);
      expect(said.map((r) => r.level), why).toEqual(['warn', 'warn']);
      expect(said[0].text, why).toContain('not started automatically');
      expect(said[1].text, why).toContain('not restarted');
      for (const r of said) expect(de[r.text], why).toBeTruthy();
    }
  });

  it('knows what restarts OpenMower', () => {
    const news = om({openmower_available: 'yes edge', mowbite_available: 'yes beta'});
    expect(['now:openmower', 'now:all', 'nokeep:openmower', 'back:openmower'].map((w) => restartsOpenMower(news, w))).toEqual([true, true, true, true]);
    expect(['now:mowbite', 'back:mowbite', 'self', 'check', 'room'].map((w) => restartsOpenMower(news, w))).toEqual([false, false, false, false, false]);
    // (all of them without anything new for it)
    expect(restartsOpenMower(om({openmower_available: 'no edge'}), 'now:all')).toBe(false);
    expect(restartsOpenMower(om({openmower_available: 'no edge'}), 'now:openmower')).toBe(true);
    // (no OpenMower there: no pause)
    expect(restartsOpenMower(om({openmower_running: 'missing', openmower_missing: '3 - new a b a /opt/x'}), 'now:openmower')).toBe(false);
  });

  // answers: the updater's openmower_held with each look, the last one stays. null: it doesn't answer. knows: it has held
  const looks = async (answers: (string | null)[], {takes = 'ok', after = HELD_WAIT, knows = true}: {takes?: string; after?: number; knows?: boolean} = {}) => {
    vi.useFakeTimers();
    forget('update');
    const sent: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        sent.push(url.split('?')[1]);
        return {ok: true, text: async () => takes};
      }
      const now = answers.length > 1 ? answers.shift()! : answers[0];
      if (now === null) throw new Error('gone');
      return {ok: true, headers: new Headers(), json: async () => ({conf: {}, status: {...(knows && {held: '1'}), ...(now && {openmower_held: now})}})};
    });
    let why: Held | null = null;
    const look = new AbortController();
    void lookHeld(look.signal).then((w) => (why = w));
    await vi.advanceTimersByTimeAsync(after);
    look.abort();
    return {why, sent};
  };
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('takes only an answer from after the question', async () => {
    expect(await looks(['none 100', 'none 100', 'paused 200'], {after: 4000})).toEqual({why: 'paused', sent: ['held']});
    expect(await looks(['', '', 'none 200'], {after: 4000})).toEqual({why: 'none', sent: ['held']});
    // (an old one isn't one, nor is a look that fails meanwhile)
    expect((await looks(['none 100'], {after: HELD_WAIT - 1})).why).toBeNull();
    expect((await looks(['none 100', null, 'automatic 200'], {after: 4000})).why).toBe('automatic');
  });

  it('asks as if it could not tell without an answer it knows', async () => {
    // (an older updater isn't asked, an older container turns the question down)
    expect(await looks([''], {knows: false, after: 100})).toEqual({why: 'params', sent: []});
    expect(await looks([''], {takes: 'bad', after: 100})).toEqual({why: 'params', sent: ['held']});
    expect((await looks([''])).why).toBe('params');
    expect((await looks(['none 100', 'something 200'], {after: 2000})).why).toBe('params');
    // (no word before the question: what comes later can't be told from an old one)
    expect(await looks([null, 'none 100'], {after: 100})).toEqual({why: 'params', sent: []});
  });
});

// MowBite OS in OpenMower's place: the updater's os_switch, switch_os, progress os and os as its form lines say
describe("MowBite OS in OpenMower's place", () => {
  it('is the copy of the commit pinned', () => {
    expect(createHash('sha256').update(contract).digest('hex'), `${PINNED.repo} ${PINNED.path} @ ${PINNED.commit}`).toBe(PINNED.sha256);
  });

  it('has a text in english and german for every reason of the form lines', () => {
    const no = form('os_switch').find((f) => f.startsWith('no '))!.slice(3);
    const os = form('os');
    const rolledBack = os.map((f) => f.match(/rolled_back ((?:[a-z_]+\|)*[a-z_]+)\|back /)?.[1]).find(Boolean)!;
    const error = os.find((f) => f.startsWith('error '))!.slice(6);
    const took = os.map((f) => f.match(/^switched <unix s> import \[([a-z|]+)\]/)?.[1]).find(Boolean)!;
    // (unsafe has its own sentence, silent the one of no reason)
    const kept = words(os.map((f) => f.match(/\|old \[([a-z|]+)\]/)?.[1]).find(Boolean)!).filter((r) => !['unsafe', 'silent'].includes(r));
    const reasons = {no: words(no), rolled_back: words(rolledBack), error: words(error), took: words(took), kept};
    for (const [kind, list] of Object.entries(reasons) as [keyof typeof OS_TEXTS, string[]][]) {
      expect(list.length, kind).toBeGreaterThan(1);
      expect(list.filter((r) => !OS_TEXTS[kind][r] || !de[OS_TEXTS[kind][r]]), kind).toEqual([]);
    }
  });

  it('reads the offer, why not, and MowBite OS running', () => {
    expect(osSwitchOf(state({}))).toBeNull();
    expect(osSwitchOf(state({os_switch: 'yes 230 keep import'}))).toEqual({state: 'yes', size: '241 MB', drop: false, kept: false});
    expect(osSwitchOf(state({os_switch: 'yes 0 drop kept'}))).toEqual({state: 'yes', size: null, drop: true, kept: true});
    expect(osSwitchOf(state({os_switch: 'no datum'}))).toEqual({state: 'no', code: 'datum', why: OS_TEXTS.no.datum});
    expect(osSwitchOf(state({os_switch: 'no room 2300 1400'}))).toMatchObject({why: expect.stringContaining('needs about 2.4 GB, 1.5 GB free')});
    expect(osSwitchOf(state({os_switch: 'on 1792831337'}))!.state).toBe('on');
    expect(osBackLeft(state({switch_os: 'openmower stop old'}))).toBe(true);
    expect(osBackLeft(state({switch_os: 'openmower stop old', result: 'running'}))).toBe(false);
    expect(osBackLeft(state({switch_os: 'os wait'}))).toBe(false);
  });

  it('reads the models that fit, the one chosen, and locks the switch without one', () => {
    const chose = (os_model: string, status: Record<string, string>) => {
      const s = state(status);
      return {...s, conf: {...s.conf, os_model}};
    };
    expect(osModelsOf(state({}))).toBeNull();
    expect(osModelsOf(state({os_models: '-'}))).toEqual([]);
    expect(osModelsOf(state({os_models: 'nx60i,openmower-v2,Bad key,sa_650'}))).toEqual(['nx60i', 'openmower-v2']);
    expect(osModelOf(chose('openmower-v2', {os_models: 'nx60i,openmower-v2'}))).toBe('openmower-v2');
    // (one chosen before that doesn't fit any more)
    expect(osModelOf(chose('sa650', {os_models: 'nx60i'}))).toBeNull();
    expect(osModelMissing(chose('sa650', {os_models: 'nx60i'}))).toBe(true);
    expect(osModelMissing(chose('nx60i', {os_models: 'nx60i'}))).toBe(false);
    expect(osModelMissing(state({os_models: '-'}))).toBe(true);
    // (an updater without the choice: nothing locked)
    expect(osModelMissing(state({os_switch: 'yes 230 keep import'}))).toBe(false);
    expect(osSwitchOf(state({os_switch: 'no model', os_models: 'nx60i'}))).toEqual({state: 'no', code: 'model', why: OS_TEXTS.no.model});
    expect(osSwitchOf(state({os_switch: 'no model', os_models: '-'}))).toEqual({state: 'no', code: 'model', why: 'none of its models fits this mower yet'});
    expect(de[OS_TEXTS.no.model]).toBeTruthy();
    expect(de['none of its models fits this mower yet']).toBeTruthy();
  });

  it('loads the models listed, their words by language and whether each has a picture', async () => {
    const answer = {
      release: 'os-0123456789ab',
      models: {
        'openmower-v2': {texts: {en: {name: 'OpenMower v2', board: 'xCore', warning: 'Only xCore'}, de: {board: 'xCore-Platine'}}, image: {type: 'image/png'}},
        nx60i: {texts: {en: {name: 'NX60i', text: 'A YardForce'}}, image: {type: 'text/html'}},
        sa650: {texts: {en: {name: 'SA650'}}},
      },
    };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(answer)));
    expect(await loadOsModels(['nx60i', 'openmower-v2', 'gone'])).toEqual([
      {key: 'nx60i', texts: {en: {name: 'NX60i', text: 'A YardForce'}}, picture: false, warning: {}},
      {key: 'openmower-v2', texts: {en: {name: 'OpenMower v2', board: 'xCore'}, de: {board: 'xCore-Platine'}}, picture: true, warning: {en: 'Only xCore'}},
    ]);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the steps of each way, OpenMower going first with drop, back alone when MowBite OS failed', () => {
    const p = (step: string) => progressOf(state({result: 'running', progress: `os ${step} - 1000`}))!;
    const run = (status: Record<string, string>) => state({result: 'running', run_parts: 'os', ...status});
    expect(osWayOf(run({}), p('prepare'), 'switch:os')).toBe('there');
    expect(osSteps(run({switch_os: 'os pull'}), p('download'), 'there')).toEqual({steps: ['prepare', 'download', 'extract', 'stop', 'start', 'wait'], now: 1});
    expect(osSteps(run({switch_os: 'os drop', os_drop: 'x@sha256:1 x:edge'}), p('drop'), 'there')).toEqual({
      steps: ['prepare', 'stop', 'drop', 'download', 'extract', 'start', 'wait'],
      now: 2,
    });
    // (going back from the way there, as the updater notes it: from OpenMower's stop on on the updater's page)
    expect(osWayOf(run({switch_os: 'os stop'}), p('stop'))).toBe('there');
    expect(osWayOf(run({switch_os: 'os back rolled_back health'}), p('stop'))).toBe('undo');
    expect(osWayOf(run({switch_os: 'os back error broker'}), p('download'))).toBe('undo');
    expect(osSteps(run({}), p('stop'), 'undo')).toEqual({steps: ['back'], now: 0});
    expect(osOnItsPage(run({switch_os: 'os pull'}), p('download'), 'there')).toBe(false);
    expect(osOnItsPage(run({switch_os: 'os stop'}), p('stop'), 'there')).toBe(true);
    expect(osOnItsPage(run({switch_os: 'os stop', os_drop: 'x@sha256:1 x:edge'}), p('stop'), 'there')).toBe(true);
    expect(osOnItsPage(run({}), p('back'), 'undo')).toBe(true);
    // (OpenMower downloaded again on the way back after drop: a step not in the list)
    expect(osSteps(run({switch_os: 'openmower om map'}), p('download'), 'back').now).toBe(-1);
    expect(osOnItsPage(run({switch_os: 'openmower om map'}), p('download'), 'back')).toBe(false);
    expect(osWayOf(run({switch_os: 'openmower export'}), p('export'))).toBe('back');
    expect(osWayOf(run({os_switch: 'on 1'}), null, 'switch:openmower')).toBe('back');
    expect(osSteps(run({switch_os: 'openmower om map'}), p('back'), 'back')).toEqual({steps: ['export', 'stop', 'back'], now: 2});
    expect(osStepWords(p('stop'), 'there')[0]).toBe('Stopping OpenMower');
    expect(osStepWords(p('stop'), 'back')[0]).toBe('Stopping MowBite OS');
    expect(runResult(run({switch_os: 'os pull', progress: 'os download 40 1000'}))).toBe('Switching to MowBite OS…');
  });

  it('says what came of a switch', () => {
    const r = (os: string) => osResult(state({os, os_at: '1792831337'}))!;
    expect(osResult(state({}))).toBeNull();
    expect(r('switched 1792831337 import')).toMatchObject({level: 'ok', text: expect.stringContaining("It took over OpenMower's map")});
    expect(r('back 1792831337 map')).toMatchObject({level: 'ok', text: expect.stringContaining('with the map from MowBite OS.')});
    expect(r('back 1792831337 map lost').level).toBe('warn');
    expect(r('back 1792831337 map lost').text).toContain('part of the map is missing');
    expect(r('back 1792831337 old').text).toContain('what was changed in MowBite OS is lost');
    // its map kept back because the OS's would have OpenMower mow an area it shouldn't (updater 1.6.0)
    expect(r('back 1792831337 old unsafe')).toMatchObject({level: 'warn', text: expect.stringContaining('would have made an area mowed')});
    // not all of OpenMower's came along: said instead of what it took over
    for (const [what, text] of [['nomap', "OpenMower's map couldn't be imported."], ['part', 'but not all settings.'], ['unknown', "couldn't be read."]]) {
      expect(r(`switched 1792831337 import ${what}`)).toMatchObject({level: 'warn', text: expect.stringContaining(text)});
      expect(r(`switched 1792831337 import ${what}`).text).not.toContain('It took over');
    }
    expect(r('back 1792831337 old datum')).toMatchObject({level: 'warn', text: expect.stringContaining('before the switch. The MowBite OS map has a different reference point')});
    expect(r('back 1792831337 old empty').text).toContain('The MowBite OS map has no areas.');
    expect(r('back 1792831337 old silent').text).toContain('what was changed in MowBite OS is lost');
    // the board's own sounds not handed back by the OS
    expect(osResult(state({os: 'back 1792831337 map', os_at: '1792831337', os_sounds: 'quiet'}))).toMatchObject({level: 'warn', text: expect.stringContaining("own sounds stay off")});
    expect(r('rolled_back health').text).toContain("its health check failed");
    expect(r('error busy')).toMatchObject({level: 'warn', text: "Not done: MowBite OS isn't idle, it stays."});
    expect(r('error back').level).toBe('error');
    expect(r('error schedule 1792831337').text).not.toContain('{when}');
    expect(r('error battery 50')).toMatchObject({level: 'warn', text: expect.stringContaining('below 50 %')});
    expect(r('error firmware').text).toContain('firmware');
    expect(r('error room 2300 1400').text).toContain('needs about 2.4 GB, 1.5 GB available');
    expect(r('error held 1792831337').text).not.toContain('{when}');
    expect(r('error emergency 1792831337').text).toBe('Not done: emergency stop in MowBite OS. Reset it first.');
    expect(r('error silent')).toMatchObject({level: 'warn', text: expect.stringContaining("isn't responding")});
    expect(r('error new_one').text).toContain('new_one');
    // (a part left alone while MowBite OS runs)
    expect(partResult(state({openmower: 'error os'}), 'openmower')!.text).toContain('MowBite OS runs in place of OpenMower');
  });
});
