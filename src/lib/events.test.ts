import {describe, expect, it, vi} from 'vitest';
import {clock, numericDayClock} from './dates';
import {OM_WORDS} from './platformWords';
import {setLangChoice} from './i18n';
import {SETTING_CHANGES} from './reasonTexts';
import {
  AFTER_CAMERA,
  chargeConfirmed,
  CONTINUE_WHEN,
  describe as describeEvent,
  EMERGENCY_HELP,
  emergencyFlags,
  emergencyText,
  endedMow,
  eventSource,
  explain,
  groupRuns,
  heldSince,
  homeReason,
  NOT_DRIVEN_HELP,
  listed,
  noteworthy,
  opens,
  parseEvent,
  rawLine,
  reasonSentence,
  reasonText,
  refusalReason,
  RESET_REFUSED_HELP,
  resetRefusedText,
  RESTART_CAUSE,
  stopReleaseText,
  type MowerEvent,
} from './events';

let id = 0;
const ev = (t: number, type: string, extra: Partial<MowerEvent> = {}): MowerEvent => ({id: String(id++), t, type, ...extra});

describe('groupRuns', () => {
  const day = [
    ev(0, 'BOOTED'),
    ev(100, 'STATE', {state: 'UNDOCKING'}),
    ev(110, 'UNDOCKED'),
    ev(120, 'STATE', {state: 'MOWING'}),
    ev(130, 'AREA', {area_name: 'Garden'}),
    ev(140, 'BLADES', {enabled: true}),
    ev(740, 'BLADES', {enabled: false}),
    ev(750, 'JOB_COMPLETE'),
    ev(800, 'DOCKED'),
    ev(900, 'SHUTDOWN'),
  ];

  it('makes one run from undocking to docking, the rest stays loose', () => {
    const entries = groupRuns(day, false);
    expect(entries.map((e) => e.kind)).toEqual(['event', 'run', 'event']);
    const run = entries[1].kind === 'run' ? entries[1].run : null;
    expect(run).toMatchObject({start: 100, end: 800, areas: ['Garden'], bladeSeconds: 600, outcome: 'done'});
  });

  it('shows a run that is still going as running', () => {
    const entries = groupRuns(day.slice(0, 6), true);
    const run = entries.find((e) => e.kind === 'run');
    expect(run?.kind === 'run' && run.run.outcome).toBe('running');
  });

  it('counts blade time up to the last event of an unfinished run', () => {
    const entries = groupRuns(day.slice(0, 6), false);
    const run = entries.find((e) => e.kind === 'run');
    expect(run?.kind === 'run' && run.run.bladeSeconds).toBe(0);
  });

  it('counts a run still going up to now, its blade time too', () => {
    const entries = groupRuns(day.slice(0, 6), true, 1000);
    const run = entries.find((e) => e.kind === 'run');
    expect(run?.kind === 'run' && run.run).toMatchObject({end: 1000, bladeSeconds: 860, outcome: 'running'});
  });

  it('ends a run where OpenMower started again, as interrupted', () => {
    const entries = groupRuns([...day.slice(1, 6), ev(500, 'BOOTED'), ev(600, 'STATE', {state: 'IDLE'})], true, 2000);
    const runs = entries.flatMap((e) => (e.kind === 'run' ? [e.run] : []));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({end: 140, bladeSeconds: 0, outcome: 'interrupted'});
    expect(groupRuns([...day.slice(1, 6), ev(500, 'SHUTDOWN')], false).find((e) => e.kind === 'run')).toMatchObject({
      run: {outcome: 'interrupted'},
    });
  });

  it('keeps a docking tried again in its run', () => {
    const entries = groupRuns(
      [
        ...day.slice(1, 8),
        ev(760, 'STATE', {state: 'DOCKING'}),
        ev(800, 'DOCKING_RETRY'),
        ev(801, 'STATE', {state: 'UNDOCKING'}),
        ev(820, 'STATE', {state: 'DOCKING'}),
        ev(860, 'DOCKED'),
      ],
      false,
    );
    const runs = entries.flatMap((e) => (e.kind === 'run' ? [e.run] : []));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({start: 100, end: 860, outcome: 'done'});
  });

  it('makes mowing by hand in recording mode a run of its own', () => {
    const entries = groupRuns(
      [
        ev(0, 'STATE', {state: 'AREA_RECORDING'}),
        ev(100, 'BLADES', {enabled: true}),
        ev(400, 'BLADES', {enabled: false}),
        ev(500, 'BLADES', {enabled: true}),
        ev(600, 'STATE', {state: 'IDLE'}),
      ],
      false,
    );
    const runs = entries.flatMap((e) => (e.kind === 'run' ? [e.run] : []));
    expect(runs.map((r) => [r.start, r.end, r.bladeSeconds, r.outcome])).toEqual([
      [100, 400, 300, 'manual'],
      [500, 600, 100, 'manual'],
    ]);
  });

  it('recognises a failed undock', () => {
    const entries = groupRuns(
      [ev(0, 'STATE', {state: 'UNDOCKING'}), ev(10, 'UNDOCKING_FAILED'), ev(20, 'STATE', {state: 'IDLE'})],
      false,
    );
    expect(entries[0].kind === 'run' && entries[0].run.outcome).toBe('undock_failed');
  });

  it('ends a run when docking failed, the next one starts when it leaves the dock again', () => {
    // docking gave up, the mower was put in the dock by hand (no DOCKED), it charged and went on mowing by itself
    const entries = groupRuns(
      [
        ev(0, 'STATE', {state: 'UNDOCKING'}),
        ev(10, 'STATE', {state: 'MOWING'}),
        ev(20, 'STATE', {state: 'DOCKING'}),
        ev(30, 'DOCKING_FAILED', {attempts: 4, reason: 'approach_failed'}),
        ev(31, 'STATE', {state: 'IDLE'}),
        ev(100, 'STATE', {state: 'UNDOCKING'}),
        ev(110, 'UNDOCKED'),
        ev(120, 'STATE', {state: 'MOWING'}),
        ev(130, 'AREA', {area_name: 'Back'}),
        ev(200, 'DOCKING', {reason: 'Battery average voltage low: 24.0 V'}),
        ev(210, 'STATE', {state: 'DOCKING'}),
        ev(300, 'DOCKING_FAILED', {attempts: 4, reason: 'dock_failed'}),
      ],
      false,
    );
    const runs = entries.flatMap((e) => (e.kind === 'run' ? [e.run] : []));
    expect(runs.map((r) => [r.start, r.end, r.outcome])).toEqual([
      [0, 31, 'dock_failed'],
      [100, 300, 'dock_failed'],
    ]);
    expect(runs[1].areas).toEqual(['Back']);
  });

  it('starts a new run on undocking even without an idle in between', () => {
    const entries = groupRuns(
      [ev(0, 'STATE', {state: 'UNDOCKING'}), ev(10, 'STATE', {state: 'MOWING'}), ev(50, 'STATE', {state: 'UNDOCKING'}), ev(60, 'STATE', {state: 'MOWING'})],
      false,
    );
    expect(entries.map((e) => (e.kind === 'run' ? e.run.start : null))).toEqual([0, 50]);
  });

  it('says why a run went home', () => {
    const home = (reason: string) =>
      groupRuns(
        [
          ev(0, 'STATE', {state: 'UNDOCKING'}),
          ev(10, 'UNDOCKED'),
          ev(20, 'STATE', {state: 'MOWING'}),
          ev(30, 'DOCKING', {reason}),
          ev(40, 'STATE', {state: 'DOCKING'}),
          ev(50, 'DOCKED'),
        ],
        false,
      )[0];
    const outcome = (reason: string) => {
      const e = home(reason);
      return e.kind === 'run' ? e.run.outcome : null;
    };
    expect(outcome('Battery average voltage low: 24.2 V')).toBe('battery');
    expect(outcome('Battery voltage critical: 23.1 V')).toBe('battery');
    expect(outcome('Rain detected')).toBe('rain');
    expect(outcome('Mow motor over temp: 71 °C')).toBe('hot');
    expect(outcome('Manual pause')).toBe('paused');
    expect(outcome('something new')).toBe('returned');
    // MowBite OS's names
    expect(outcome('BATTERY_CRITICAL')).toBe('battery');
    expect(outcome('BATTERY_HOT')).toBe('battery_hot');
    expect(outcome('DARK')).toBe('dark');
    expect(outcome('MANUAL')).toBe('paused');
  });

  it('leaves out that it heads home while it undocks, OpenMower says so twice a second for a pause set then', () => {
    const paused = (...at: number[]) => at.map((t) => ev(t, 'DOCKING', {reason: 'Manual pause'}));
    const run = (events: MowerEvent[]) => {
      const e = groupRuns(events, false)[0];
      return e.kind === 'run' ? [e.run.outcome, e.run.events.filter((x) => x.type === 'DOCKING').map((x) => x.t)] : null;
    };
    // stopped on its way out
    expect(run([ev(0, 'STATE', {state: 'UNDOCKING'}), ...paused(5, 5.5, 6), ev(6.2, 'STATE', {state: 'IDLE'})])).toEqual(['returned', []]);
    // the stop came to nothing: it does go home from mowing
    const lost = [ev(0, 'STATE', {state: 'UNDOCKING'}), ...paused(5, 5.5), ev(6, 'UNDOCKED'), ev(6, 'STATE', {state: 'MOWING'}), ...paused(6.4), ev(7, 'STATE', {state: 'DOCKING'}), ev(40, 'DOCKED')];
    expect(run(lost)).toEqual(['paused', [6.4]]);
    // another reason counts while it undocks too
    const low = ev(5, 'DOCKING', {reason: 'Battery average voltage low: 24.2 V'});
    expect(run([ev(0, 'STATE', {state: 'UNDOCKING'}), low, ev(6, 'STATE', {state: 'IDLE'})])).toEqual(['battery', [5]]);
  });

  it("says when MowBite OS gave up docking because no current came, it stays on the contacts", () => {
    const runs = groupRuns(
      [
        ev(0, 'STATE', {state: 'UNDOCKING'}),
        ev(20, 'STATE', {state: 'MOWING'}),
        ev(30, 'STATE', {state: 'DOCKING'}),
        ev(40, 'DOCKING_FAILED', {reason: 'NO_CHARGE_CURRENT', attempts: 3, current: 0.01, limit: 0.3}),
        ev(41, 'STATE', {state: 'IDLE'}),
      ],
      false,
    );
    expect(runs[0].kind === 'run' && runs[0].run.outcome).toBe('no_charge');
  });
});

describe('heading home and charging on MowBite OS', () => {
  const os = (type: string, extra: Partial<MowerEvent> = {}) => describeEvent(ev(0, type, extra), undefined, true).text;

  it('says why it goes home with its numbers', () => {
    expect(os('DOCKING', {reason: 'MANUAL'})).toBe('Sent home');
    expect(os('DOCKING', {reason: 'MANUAL', client: 'button'})).toBe('Sent home on the mower');
    expect(os('STATE', {state: 'PAUSED', reason: 'MANUAL', client: 'button'})).toBe('Paused on the mower');
    expect(os('STATE', {state: 'PAUSED', reason: 'MANUAL', client: 'app'})).toBe('Paused');
    expect(os('DOCKING', {reason: 'BATTERY_LOW', battery_voltage: 24.13, limit: 24.5})).toBe('Heading home to charge: battery low (24.1 V)');
    expect(os('DOCKING', {reason: 'BATTERY_CRITICAL', battery_voltage: 20.94, limit: 21})).toBe('Heading home to charge: battery critically low (20.9 V)');
    expect(os('DOCKING', {reason: 'MOTOR_HOT', temperature: 71.2, limit: 70})).toBe('Heading home: mow motor too hot (71 °C, the limit is 70 °C)');
    expect(os('DOCKING', {reason: 'BATTERY_HOT', temperature: 56, limit: 55})).toBe('Heading home: battery too hot (56 °C, the limit is 55 °C)');
    expect(os('DOCKING', {reason: 'RAIN'})).toBe('Heading home: rain');
    expect(os('DOCKING', {reason: 'DARK', sun_elevation: -1.1, limit: -0.833})).toBe('Heading home: the sun has set');
    expect(noteworthy(ev(0, 'DOCKING', {reason: 'DARK', severity: 'info'}), undefined, true)).toBe(true);
    expect(noteworthy(ev(0, 'DOCKING', {reason: 'MANUAL', severity: 'info'}), undefined, true)).toBe(false);
  });

  it("lists the login's events in the activity, also the ones that are no problem", () => {
    for (const type of ['AUTH_WINDOW_REQUESTED', 'AUTH_REQUEST_EXPIRED', 'AUTH_WINDOW_CLOSED', 'AUTH_DEVICE_ADDED', 'AUTH_DEVICE_REVOKED']) {
      const e = ev(0, type, {severity: 'info'});
      expect(listed(e, undefined, true)).toBe(true);
      // not among the problems of a support package
      expect(noteworthy(e, undefined, true)).toBe(false);
    }
    expect(listed(ev(0, 'AUTH_WINDOW_OPENED', {severity: 'warning'}), undefined, true)).toBe(true);
    expect(listed(ev(0, 'BLADES', {enabled: true}), undefined, true)).toBe(false);
    expect(listed(ev(0, 'DOCKING', {reason: 'MANUAL', severity: 'info'}), undefined, true)).toBe(false);
  });

  it('says why a start was turned down or it stayed out, without a way home', () => {
    expect(os('MOWING_REFUSED', {reason: 'MOTOR_HOT', temperature: 52, limit: 40})).toBe(
      'Mowing not started: mow motor still too hot (52 °C, it has to cool down to 40 °C)',
    );
    expect(os('BATTERY_LOW', {battery_voltage: 22.44, limit: 23})).toBe("Battery low (22.4 V), it can't go home and stays where it is");
    const rain = ev(0, 'STATE', {state: 'PAUSED', reason: 'RAIN', severity: 'info', resume: 'user'});
    expect(describeEvent(rain, undefined, true)).toEqual({text: 'Paused: rain', severity: 'info'});
    expect(explain(rain, undefined, undefined, true)).toContain("can't go home by itself");
    expect(explain(rain, undefined, undefined, true)).toContain('once the rain has stopped');
    expect(explain(ev(0, 'STATE', {state: 'PAUSED', reason: 'DARK', resume: 'user'}), undefined, undefined, true)).toContain('mows on in the dark');
    expect(explain(ev(0, 'STATE', {state: 'PAUSED', reason: 'BATTERY_LOW', resume: 'user'}), undefined, undefined, true)).toBe(
      "It can't go home by itself from here, so it waits where it is until you continue it.",
    );
    expect(explain(ev(0, 'STATE', {state: 'PAUSED', reason: 'RAIN', resume: 'auto'}), undefined, undefined, true)).toBe('It goes on by itself once that is over.');
  });

  it("doesn't count tries it never made, nor a position 999 m off", () => {
    expect(os('DOCKING_FAILED', {reason: 'NO_HEADING'})).toBe('Docking failed (heading not known yet)');
    expect(os('DOCKING_FAILED', {reason: 'POSITION_ACCURACY', accuracy: 999, limit: 0.1})).toBe('Docking failed (no position)');
    expect(os('DOCKING_FAILED', {reason: 'approach_failed', attempts: 3})).toBe('Docking failed after 3 tries (approach failed)');
  });

  it('says in the dock without current "not charging"', () => {
    expect(os('DOCKING_FAILED', {reason: 'NO_CHARGE_CURRENT', attempts: 3, current: 0.01, limit: 0.3})).toBe(
      'Docking failed after 3 tries (on the contacts but not charging)',
    );
    const hint = explain(ev(0, 'DOCKING_FAILED', {reason: 'NO_CHARGE_CURRENT', attempts: 3, current: 0.01, limit: 0.3}), undefined, undefined, true)!;
    expect(hint).toContain('only 0.01 A came, at least 0.30 A');
    expect(hint).toContain('stays on the contacts');
    expect(os('CHARGING_LOST', {reason: 'NO_CHARGE_CURRENT', battery_percentage: 64, current: 0, limit: 0.3})).toBe(
      'Not charging (64 %): in the dock, but no charge current (0.00 A, at least 0.30 A expected)',
    );
    expect(os('CHARGING_LOST', {reason: 'NO_DOCK_CONTACT', battery_percentage: 64})).toBe('Not charging (64 %): off the charging contacts');
  });

  it('says a planner without a way home and the straight way', () => {
    const hint = (type: string, f: Partial<MowerEvent>) => explain(ev(0, type, f), undefined, undefined, true);
    expect(os('DOCKING', {reason: 'PLANNER_TIMEOUT'})).toBe('Heading home: no answer from the planner');
    expect(hint('DOCKING', {reason: 'PLANNER_MISSING', resume: 'user'})).toMatch(/^The planner didn't answer while mowing/);
    expect(os('DOCKING_DIRECT', {cause: 'PLANNER_MISSING', distance: 7.4})).toBe('Heading straight home, the planner is not running');
    expect(hint('DOCKING_DIRECT', {cause: 'PLANNER_TIMEOUT', distance: 7.4})).toContain('(no answer from the planner), so the mower drives straight to the point in front of it');
    expect(hint('DOCKING_DIRECT', {cause: 'PLANNER_TIMEOUT', distance: 7.4})).toContain('(7 m)');
    const failed = {reason: 'approach_failed', attempts: 3, cause: 'PLANNER_TIMEOUT'};
    expect(hint('DOCKING_FAILED', {...failed, direct_blocked: true})).toBe(
      "The planner gave no path to the dock (no answer from the planner) and the straight way there wasn't clear. It waits where it is. Send it home again later. If it stays that way, restart MowBite OS.",
    );
    expect(hint('DOCKING_FAILED', {...failed, direct_blocked: false})).toContain("didn't get there on the straight way either");
    expect(hint('DOCKING_RETRY', {...failed, cause: 'PLANNER_MISSING'})).toBe(
      'The planner gave no path to the dock (the planner is not running). It tries again.',
    );
  });

  it('names what an incident was kept for, a safety one apart, with its detail below', () => {
    const hint = (f: Partial<MowerEvent>) => explain(ev(0, 'INCIDENT', f), undefined, undefined, true);
    expect(os('INCIDENT', {reason: 'DOCKING_FAILED', safety: false, incident: 'a1'})).toBe('Incident recorded: docking failed');
    expect(os('INCIDENT', {reason: 'EMERGENCY', safety: true, detail: 'LIFT'})).toBe('Safety incident kept: emergency stop');
    expect(hint({reason: 'EMERGENCY', detail: 'LIFT'})).toMatch(/to look into it later\. Details: LIFT$/);
    expect(hint({reason: 'MARK', detail: ''})).toMatch(/to look into it later\.$/);
  });

  it("docks by the dock camera: the test, what led it in, and why the camera failed in the catalog's words", () => {
    const hint = (type: string, f: Partial<MowerEvent>) => explain(ev(0, type, f), undefined, undefined, true);
    expect(os('DOCKING', {reason: 'TEST', severity: 'info'})).toBe('Docking test by camera');
    expect(hint('DOCKING', {reason: 'TEST'})).toContain('without map or position');
    expect(os('DOCKED', {guide: 'marker'})).toBe('Docked by the dock camera');
    expect(os('DOCKED', {guide: 'position'})).toBe('Docked by position');
    expect(os('DOCKED')).toBe('Docked');
    const lost = {reason: 'dock_failed', attempts: 1, cause: 'MARKER_LOST', guide: 'marker'};
    expect(os('DOCKING_RETRY', lost)).toBe('Docking attempt 1 (marker lost)');
    expect(hint('DOCKING_RETRY', lost)).toBe(
      'Led by the dock camera. The marker of the dock was out of sight for too long on the way in. The mower stopped and ended the attempt. It backs out and tries again. Clear the view between the mower and the dock.',
    );
    const dark = {reason: 'dock_failed', attempts: 3, cause: 'MARKER_UNAVAILABLE', detail: 'TOO_DARK'};
    expect(os('DOCKING_FAILED', dark)).toBe('Docking failed after 3 tries (dock camera not measuring)');
    expect(hint('DOCKING_FAILED', dark)).toBe(
      'The dock camera cannot measure the marker right now. The camera said: The image is too dark. It gave up and waits where it is. Check that the dock has power and the marker light is on; otherwise provide light at the dock.',
    );
    // a detail it doesn't know: the cause's own fix
    expect(hint('DOCKING_FAILED', {...dark, detail: 'NEW_ONE'})).toContain('the detail names the cause.');
    expect(hint('DOCKING_RETRY', {reason: 'dock_failed', guide: 'position'})).toMatch(/^Led by its position\. It was in front of the dock/);
    // MowBite OS without a cause: its message, the charger only on OpenMower
    const refused = {reason: 'dock_failed', attempts: 1, message: 'Docking test refused: saw no marker within 25 s'};
    expect(os('DOCKING_FAILED', refused)).toBe('Docking failed after 1 tries (Docking test refused: saw no marker within 25 s)');
    expect(hint('DOCKING_FAILED', refused)).toBeUndefined();
    expect(hint('DOCKING_FAILED', {...refused, guide: 'marker'})).toBe('Led by the dock camera.');
    expect(os('DOCKING_FAILED', {...refused, cause: 'TEST_START'})).toBe('Docking failed after 1 tries (Docking test refused: saw no marker within 25 s)');
    expect(os('DOCKING_FAILED', {reason: 'dock_failed', attempts: 1, cause: 'TEST_START'})).toBe('Docking failed after 1 tries (docking test refused)');
    expect(hint('DOCKING_FAILED', {...refused, cause: 'TEST_START'})).toBe(
      'The mower does not stand right in front of the dock for the docking test; the message names the reason. This is no fault of the hardware. Place the mower closer, straight and centered in front of the dock and start the test again.',
    );
    expect(os('DOCKING_FAILED', {...refused, cause: 'MARKER_LOST'})).toBe('Docking failed after 1 tries (marker lost)');
    expect(os('DOCKING_FAILED', {reason: 'dock_failed', attempts: 1})).toBe('Docking failed after 1 tries (no contact with the charger)');
    const mismatch = {reason: 'dock_failed', cause: 'MARKER_MISMATCH', guide: 'marker'};
    expect(os('DOCKING_FAILED', mismatch)).toBe('Docking failed (marker does not match the map)');
    expect(hint('DOCKING_FAILED', mismatch)).toContain('docks neither by camera nor by its position. It gave up');
    const without = {cause: 'MARKER_UNAVAILABLE', detail: 'NO_SIGNAL', severity: 'warning', resume: 'auto'};
    expect(os('DOCKING_WITHOUT_MARKER', without)).toBe('Docking without the dock camera');
    expect(hint('DOCKING_WITHOUT_MARKER', without)).toBe(
      'The dock camera cannot measure the marker right now. The camera said: No picture. The camera gives no picture right now. This time it docks by its position, which is less exact. Wait a moment. If it stays so, restart MowBite OS.',
    );
    expect(hint('DOCKING_WITHOUT_MARKER', {cause: 'NEW_ONE'})).toBeUndefined();
    expect(os('DRIVE_REFUSED', {reason: 'NO_CHARGE_CONTACTS'})).toBe('Drive not started: no charging contacts are set for this mower, it cannot dock');
  });

  it('says how each run of a docking test with several ended, and that the first failure ends it', () => {
    const run = (f: Partial<MowerEvent>) => ev(0, 'DOCKING_TEST_RUN', {run: 2, of: 5, ...f});
    const said = (f: Partial<MowerEvent>) => describeEvent(run(f), undefined, true);
    const hint = (f: Partial<MowerEvent>) => explain(run(f), undefined, undefined, true);
    expect(said({ok: true, severity: 'info'})).toEqual({text: 'Run 2 of 5: docked', severity: 'info'});
    expect(hint({ok: true})).toBeUndefined();
    expect(said({ok: false, reason: 'dock_failed', cause: 'MARKER_LOST', severity: 'error'})).toEqual({text: 'Run 2 of 5: marker lost', severity: 'error'});
    expect(said({ok: false, reason: 'NO_CHARGE_CURRENT', severity: 'error'}).text).toBe('Run 2 of 5: on the contacts but not charging');
    expect(said({ok: false, reason: 'approach_failed', cause: 'PLANNER_TIMEOUT', severity: 'error'}).text).toBe('Run 2 of 5: approach failed');
    expect(said({ok: false, reason: 'STOPPED', severity: 'info'})).toEqual({text: 'Run 2 of 5: stopped', severity: 'info'});
    expect(hint({ok: false, reason: 'dock_failed'})).toBe('The test ended here, the runs after it were not driven.');
    expect(hint({ok: false, reason: 'dock_failed', run: 5})).toBe('The test ended here.');
    // without the rating of MowBite OS: a run that docked or was stopped is no problem
    expect(describeEvent(run({ok: true})).severity).toBe('info');
    expect(describeEvent(run({ok: false, reason: 'STOPPED'})).severity).toBe('info');
    expect(describeEvent(run({ok: false, reason: 'dock_failed'})).severity).toBe('error');
    // listed on the day though it's no problem
    expect(noteworthy(run({ok: true, severity: 'info'}), undefined, true)).toBe(true);
  });

  it('charges only once DOCKED is newer than what leaves it unconfirmed', () => {
    expect(chargeConfirmed([])).toBeNull();
    expect(chargeConfirmed([ev(10, 'DOCKED'), ev(5, 'BOOTED')])).toBe(true);
    expect(chargeConfirmed([ev(5, 'DOCKED'), ev(10, 'BOOTED')])).toBe(false);
    expect(chargeConfirmed([ev(5, 'DOCKED'), ev(10, 'STATE', {state: 'IDLE'}), ev(20, 'CHARGING_LOST', {reason: 'NO_CHARGE_CURRENT'})])).toBe(false);
    expect(chargeConfirmed([ev(5, 'DOCKED'), ev(10, 'STATE', {state: 'UNDOCKING'})])).toBe(false);
    expect(chargeConfirmed([ev(5, 'DOCKED'), ev(10, 'STATE', {state: 'AREA_RECORDING'}), ev(20, 'STATE', {state: 'IDLE'})])).toBe(true);
    expect(chargeConfirmed([ev(5, 'DOCKING_FAILED', {reason: 'NO_CHARGE_CURRENT'}), ev(30, 'DOCKED')])).toBe(true);
    // seen off the contacts after it
    expect(chargeConfirmed([ev(5, 'DOCKED')], 8)).toBe(false);
    expect(chargeConfirmed([ev(5, 'DOCKED')], 3)).toBe(true);
    expect(chargeConfirmed([], 3)).toBe(false);
    // a small current first: slow, then charging once DOCKED comes, or not after the charge is lost
    expect(chargeConfirmed([ev(5, 'BOOTED'), ev(10, 'CHARGING_SLOW', {current: 0.2})])).toBe('slow');
    expect(chargeConfirmed([ev(10, 'CHARGING_SLOW', {current: 0.2}), ev(20, 'DOCKED')])).toBe(true);
    expect(chargeConfirmed([ev(10, 'CHARGING_SLOW', {current: 0.2}), ev(20, 'CHARGING_LOST', {reason: 'NO_CHARGE_CURRENT'})])).toBe(false);
    expect(chargeConfirmed([ev(10, 'CHARGING_SLOW', {current: 0.2})], 12)).toBe(false);
    // left: the newest event when it was seen off them, the DOCKED known then doesn't count, one after it does
    expect(chargeConfirmed([ev(5, 'DOCKED')], 5)).toBe(false);
    expect(chargeConfirmed([ev(5, 'DOCKED'), ev(9, 'DOCKED')], 5)).toBe(true);
    // none known then: any DOCKED after it
    expect(chargeConfirmed([], -Infinity)).toBe(false);
    expect(chargeConfirmed([ev(2, 'DOCKED')], -Infinity)).toBe(true);
  });
});

describe('since when the mower holds its state', () => {
  const idle = [ev(10, 'STATE', {state: 'MOWING'}), ev(20, 'DOCKED'), ev(30, 'STATE', {state: 'IDLE'})];
  it('is its newest state change, none when that is another state', () => {
    expect(heldSince(idle, 'IDLE', true)).toBe(30);
    expect(heldSince(idle, 'PAUSED', false)).toBeUndefined();
    expect(heldSince([], 'IDLE', true)).toBeUndefined();
  });

  it('is in the dock when it came there, put on the contacts by hand', () => {
    const byHand = [...idle, ev(40, 'BOOTED'), ev(50, 'DOCKED')];
    expect(heldSince(byHand, 'IDLE', true)).toBe(50);
    // taken off them again it's idle all along
    expect(heldSince(byHand, 'IDLE', false)).toBe(30);
  });
});

describe('events', () => {
  it('reads the reasons for heading home', () => {
    expect(homeReason(undefined)).toBeNull();
    expect(homeReason('Battery average voltage low: 24.2 V')).toBe('battery');
    expect(describeEvent({id: '1', t: 0, type: 'DOCKING', reason: 'Battery average voltage low: 24.24 V'}).text).toContain('24.2');
  });

  it('shows a trip home for the battery but not a pause in the summary', () => {
    expect(noteworthy({id: '1', t: 0, type: 'DOCKING', reason: 'Rain detected'})).toBe(true);
    expect(noteworthy({id: '2', t: 0, type: 'DOCKING', reason: 'Manual pause'})).toBe(false);
    expect(noteworthy({id: '3', t: 0, type: 'BLADES', enabled: true})).toBe(false);
  });

  it('knows a mow motor that does not start and a full charge', () => {
    expect(describeEvent({id: '1', t: 0, type: 'MOW_MOTOR_SPINUP_FAILED'}).severity).toBe('error');
    expect(describeEvent({id: '2', t: 0, type: 'FULLY_CHARGED', battery_voltage: 28.42}).text).toContain('28.4');
  });
});

describe('sent home in the middle of a path', () => {
  const run = (navAt: number, dockingAt: number) =>
    groupRuns(
      [
        ev(100, 'STATE', {state: 'UNDOCKING'}),
        ev(110, 'STATE', {state: 'MOWING'}),
        ev(navAt, 'NAVIGATION_ERROR'),
        ev(dockingAt, 'STATE', {state: 'DOCKING'}),
        ev(dockingAt, 'BLADES', {enabled: false}),
        ev(dockingAt + 60, 'DOCKED'),
      ],
      false,
    );

  it("doesn't count the navigation error OpenMower reports with it as a problem", () => {
    const [entry] = run(200, 200);
    expect(entry.kind).toBe('run');
    if (entry.kind !== 'run') return;
    expect(entry.run.problems).toBe(0);
    const nav = entry.run.events.find((e) => e.type === 'NAVIGATION_ERROR')!;
    expect(describeEvent(nav).severity).toBe('info');
    expect(noteworthy(nav)).toBe(false);
  });

  it('still counts a real one, the docking long after it', () => {
    const [entry] = run(200, 260);
    expect(entry.kind === 'run' && entry.run.problems).toBe(1);
  });

  it('keeps the raw line as OpenMower wrote it', () => {
    const [entry] = run(200, 200);
    const nav = entry.kind === 'run' ? entry.run.events.find((e) => e.type === 'NAVIGATION_ERROR')! : null;
    expect(rawLine(nav!)).not.toContain('sentHome');
  });
});

describe('emergency stop reasons', () => {
  it('reads the bits mower_logic sends', () => {
    expect(emergencyFlags(128)).toEqual(['HIGH_LEVEL']);
    // MOWER_RPM_TIMEOUT, as the spinup check sends it, with what the firmware adds
    expect(emergencyFlags('1153')).toEqual(['LATCH', 'HIGH_LEVEL', 'MOWER_RPM_TIMEOUT']);
    expect(emergencyFlags(0)).toEqual([]);
    expect(emergencyFlags(undefined)).toEqual([]);
  });

  it('puts them in words, the telling one where two say the same', () => {
    expect(emergencyText(['LATCH', 'COLLISION', 'COLLISION_MULTIPLE', 'LIFT_MULTIPLE'])).toBe('bumper (several at once), lifted (several sensors)');
    expect(emergencyText(['HIGH_LEVEL', 'MOWER_RPM_TIMEOUT'])).toBe("mow motor didn't reach its speed");
    expect(emergencyText(['LATCH'])).toBe('');
    expect(emergencyText(['SOMETHING_NEW'])).toBe('something new');
  });

  it('names them in the activity instead of a code', () => {
    expect(describeEvent(ev(1, 'EMERGENCY', {emergency: true, reason: '1024'})).text).toBe("Emergency stop: mow motor didn't reach its speed");
    expect(describeEvent(ev(1, 'EMERGENCY', {emergency: true, reason: '128'})).text).toBe("Emergency stop: triggered by the mower's software");
    expect(describeEvent(ev(1, 'EMERGENCY', {emergency: true, reason: '0'})).text).toBe('Emergency stop');
    // only what holds it, no reason of its own
    expect(describeEvent(ev(1, 'EMERGENCY', {emergency: true, reason: '1'})).text).toBe('Emergency stop (code 1)');
    expect(explain(ev(1, 'EMERGENCY', {emergency: true, reason: '1024'}))).toContain('mower_spinup_timeout');
    expect(explain(ev(1, 'MOW_MOTOR_SPINUP_FAILED'))).toContain('emergency stop');
    expect(explain(ev(1, 'MOW_MOTOR_SPINUP_FAILED'), undefined, undefined, true)).toMatch(/^The mow motor didn't reach its speed in time, so mowing paused/);
    expect(explain(ev(1, 'EMERGENCY', {emergency: true, reason: '128'}))).toContain('ROS log');
    const free = 'Free the mower and reset the emergency stop so it can drive again.';
    const stop = 'Reset the emergency stop so the mower can drive again.';
    // a bumper, the STOP button, both lifting with it (bit 1 only latches)
    expect(explain(ev(1, 'EMERGENCY', {emergency: true, reason: '33'}))).toBe(free);
    expect(explain(ev(1, 'EMERGENCY', {emergency: true, reason: '5'}))).toBe(stop);
    expect(explain(ev(1, 'EMERGENCY', {emergency: true, reason: '4'}))).toBe(stop);
    expect(explain(ev(1, 'EMERGENCY', {emergency: true, reason: '13'}))).toBe(free);
    // the board's own reasons each with their own help, the stop button's words only for what was set off at the mower
    const help = (reason: number) => explain(ev(1, 'EMERGENCY', {emergency: true, reason: String(reason + 1)}));
    expect(help(2)).toMatch(/^The board's inputs/);
    expect(help(64)).toMatch(/^The board heard nothing from the mower's software/);
    expect(help(256)).toMatch(/^A part of the board's firmware wasn't ready/);
    expect(help(2048)).toMatch(/^The mow motor turned outside its allowed speed/);
    expect(help(4096)).toMatch(/^The board's firmware doesn't fit/);
    expect(help(2 ** 2)).toBe(stop);
    for (const bit of [3, 4, 5, 9]) expect(help(2 ** bit)).toBe(free);
    expect(help(0)).toBeUndefined();
  });

  it("reads MowBite OS's own bits, all 32 of them, one without a name as BIT_<n>", () => {
    // as the YardForce's driver latches a wheel turning against the command
    expect(emergencyFlags(262145)).toEqual(['LATCH', 'WHEEL_RUNAWAY']);
    expect(emergencyFlags(2 ** 13 + 2 ** 14 + 2 ** 16 + 2 ** 17 + 2 ** 19 + 2 ** 20)).toEqual([
      'TILT',
      'FENCE',
      'IMU_TIMEOUT',
      'MOWER_NOT_STOPPED',
      'FOREIGN_HOST',
      'DRIVER_STALL',
    ]);
    expect(emergencyFlags(2 ** 15 + 1)).toEqual(['LATCH', 'STUCK']);
    expect(emergencyFlags(2 ** 25 + 1)).toEqual(['LATCH', 'BIT_25']);
    expect(emergencyFlags(2 ** 24 + 1)).toEqual(['LATCH', 'REMOTE_STOP']);
    expect(emergencyFlags(2 ** 31 + 32)).toEqual(['COLLISION', 'BIT_31']);
    expect(emergencyFlags(String(2 ** 32 - 1))).toHaveLength(32);
  });

  it('says a bit without a name next to the others, it never drops out', () => {
    expect(emergencyText(['LATCH', 'COLLISION', 'BIT_25'])).toBe('bumper, bit 25');
    expect(emergencyText(['LATCH', 'BIT_25'])).toBe('bit 25');
    expect(emergencyText(['LATCH', 'WHEEL_RUNAWAY'])).toBe('wheel turning against the command');
    // what MowBite OS's log line says for a bit it has no name for
    expect(emergencyText(['UNKNOWN'])).toBe('unknown reason');
    expect(describeEvent(ev(1, 'EMERGENCY', {emergency: true, reason: String(2 ** 25 + 32 + 1)})).text).toBe('Emergency stop: bumper, bit 25');
    expect(describeEvent(ev(1, 'EMERGENCY', {emergency: true, reason: '65536'})).text).toBe('Emergency stop: no data from the IMU');
  });

  it("helps with MowBite OS's own reasons, not with the stop button's words", () => {
    const stop = (reason: number, os = true) => explain(ev(1, 'EMERGENCY', {emergency: true, reason: String(reason)}), undefined, undefined, os);
    expect(stop(2 ** 18 + 1)).toMatch(/^A wheel turned against the drive command/);
    expect(stop(2 ** 16)).toMatch(/^The IMU's data stopped coming/);
    expect(stop(2 ** 13 + 1)).toMatch(/below its release angle\.$/);
    expect(stop(2 ** 19 + 1)).toMatch(/^Another computer or program is talking to the mower's board/);
    // a sentence or two each, the bits that came together
    expect(stop(2 ** 20 + 2 ** 17 + 1)).toBe(
      'The blade was turned off but kept turning faster than allowed. Let it run down, then check that the mow motor stops when told to. ' +
        'The hardware driver hung for too long, so the mower stopped to be safe. Once can be a load peak, if it happens again the log from that moment says more.',
    );
    // set from above on MowBite OS, the driver's own reasons have bits of their own there
    expect(stop(129)).toMatch(/^Software above the board triggered the emergency stop/);
    expect(stop(129, false)).toMatch(/^OpenMower stopped the mower itself/);
    expect(stop(2 ** 15 + 1)).toMatch(/^The wheels turned, but by the GPS/);
    expect(stop(2 ** 25 + 1)).toMatch(/^A reason MowBite doesn't know yet/);
    expect(stop(2 ** 24 + 1)).toMatch(/^A stop sent over the network set off the emergency stop/);
    expect(stop(2 ** 21 + 1)).toMatch(/The activity says what happened\.$/);
  });

  it('in german', () => {
    vi.stubGlobal('document', {documentElement: {lang: 'en'}});
    setLangChoice('de');
    try {
      expect(describeEvent(ev(1, 'EMERGENCY', {emergency: true, reason: String(2 ** 18 + 2 ** 25 + 1)})).text).toBe('Notaus: Rad dreht gegen den Befehl, Bit 25');
      expect(emergencyText(['LATCH', 'TILT', 'LIFT'])).toBe('zu stark geneigt, angehoben');
    } finally {
      setLangChoice('en');
      vi.unstubAllGlobals();
    }
  });
});

describe('a reset of the emergency stop MowBite OS turned down', () => {
  const refused = (extra: Partial<MowerEvent>) => ev(1, 'EMERGENCY_RESET_REFUSED', {resume: 'user', message: 'english text', ...extra});

  it('says why with its numbers, still tilted only a warning', () => {
    expect(describeEvent(refused({reason: 'STILL_TILTED', angle: 34.4, limit: 26, severity: 'warning'}), undefined, true)).toEqual({
      text: 'Emergency stop not reset: still tilted (34°, less than 26° needed)',
      severity: 'warning',
    });
    expect(describeEvent(refused({reason: 'STILL_TILTED'})).severity).toBe('warning');
    expect(describeEvent(refused({reason: 'TILT_UNKNOWN', seconds: 2.04, severity: 'error'}), undefined, true)).toEqual({
      text: 'Emergency stop not reset: tilt unknown, no data from the IMU for 2.0 s',
      severity: 'error',
    });
    expect(describeEvent(refused({reason: 'TILT_UNKNOWN'})).text).toBe('Emergency stop not reset: tilt unknown, no data from the IMU');
    expect(describeEvent(refused({reason: 'FOREIGN_HOST'})).text).toBe('Emergency stop not reset: another computer is talking to the board');
    expect(describeEvent(refused({reason: 'DRIVER_MISSING'})).text).toBe('Emergency stop not reset: the hardware driver is not running');
    expect(describeEvent(refused({reason: 'SAFETY_MISSING'})).text).toBe('Emergency stop not reset: the safety filter is not running');
    expect(describeEvent(refused({reason: 'NO_ANSWER'}))).toEqual({text: 'Emergency stop not reset: no answer in time', severity: 'error'});
    // one it doesn't know yet by the mower's words
    expect(describeEvent(refused({reason: 'SOMETHING_NEW'})).text).toBe('Emergency stop not reset: english text');
    expect(noteworthy(refused({reason: 'STILL_TILTED', severity: 'warning'}), undefined, true)).toBe(true);
  });

  it('says what to do and, where it is reset, in a few words', () => {
    expect(explain(refused({reason: 'STILL_TILTED', angle: 34, limit: 26}))).toBe('Stand it level, then reset it again.');
    expect(explain(refused({reason: 'TILT_UNKNOWN'}))).toMatch(/check the IMU/);
    expect(explain(refused({reason: 'FOREIGN_HOST'}))).toMatch(/^First disconnect the other computer or end the program that talks to the board/);
    expect(explain(refused({reason: 'NO_ANSWER'}))).toMatch(/^A part of MowBite OS didn't answer/);
    expect(explain(refused({reason: 'RESTART_HOLD_STAYS'}))).toMatch(/^The mower couldn't delete its saved lock/);
    // the setup holds it: assigning inputs or its safety check, no try again
    expect(explain(refused({reason: 'LEARNING'}))).toBe('The emergency stop stays on while the mower assigns its inputs. Finish or cancel the assignment in the setup.');
    expect(explain(refused({reason: 'SILENT'}))).toMatch(/^A safety check of the setup is running/);
    expect(explain(refused({reason: 'SOMETHING_NEW'}))).toMatch(/^MowBite OS didn't clear the emergency stop/);
    expect(explain(ev(1, 'EMERGENCY', {emergency: true, reason: String(2 ** 22)}))).toMatch(/^The mower is watching its inputs to assign them/);
    // the firmware's command on OpenMower only, MowBite OS's own texts don't name it
    const firmware = ev(1, 'EMERGENCY', {emergency: true, reason: String(2 ** 12)});
    expect(explain(firmware)).toMatch(/openmower update-firmware/);
    expect(explain(firmware, undefined, undefined, true)).toMatch(/^The board's firmware doesn't fit the mower's software/);
    expect(resetRefusedText(refused({reason: 'STILL_TILTED', angle: 34, limit: 26}))).toBe('Not reset: still tilted (34°, less than 26° needed)');
    expect(resetRefusedText(refused({reason: ''}))).toBe('Not reset');
  });

  it('names what still holds after a taken reset (api 10), a new reason since STOP with its own words', () => {
    const still = refused({reason: 'STILL_ACTIVE', bits: ['LIFT', 'STOP', 'UNKNOWN'], source: 'rpc', severity: 'warning'});
    expect(describeEvent(still, undefined, true)).toEqual({text: 'Emergency stop not reset: still active', severity: 'warning'});
    expect(describeEvent(refused({reason: 'LATCH_CHANGED'})).severity).toBe('warning');
    expect(explain(still)).toBe('Still active: lifted, stop button, a reason without a name. Clear that, let go of STOP, then reset it again.');
    expect(explain(refused({reason: 'STILL_ACTIVE', bits: ['LATCH']}))).toMatch(/^The mower accepted the reset, but the emergency stop stays on/);
    expect(explain(refused({reason: 'STILL_ACTIVE'}))).toMatch(/^The mower accepted the reset, but the emergency stop stays on/);
    expect(explain(refused({reason: 'LATCH_CHANGED', source: 'button'}))).toMatch(/^Another emergency stop reason came up after STOP was pressed/);
    for (const reason of ['STILL_ACTIVE', 'LATCH_CHANGED']) expect(explain(refused({reason}))).not.toMatch(/didn't answer/);
  });

  it('tells how to reset it with STOP at the mower', () => {
    expect(stopReleaseText({free_s: 2, hold_s: 3, max_hold_s: 10})).toBe(
      'Or reset the emergency stop on the mower: leave STOP alone for 2 s, then hold it for at least 3 s and let go before 10 s.',
    );
    expect(stopReleaseText({free_s: 1.5, hold_s: 3, max_hold_s: 10})).toMatch(/alone for 1.5 s/);
  });

  it('in german', () => {
    vi.stubGlobal('document', {documentElement: {lang: 'en'}});
    setLangChoice('de');
    try {
      expect(describeEvent(refused({reason: 'STILL_TILTED', angle: 34.4, limit: 26})).text).toBe('Notaus nicht zurückgesetzt: noch geneigt (34°, weniger als 26° nötig)');
      expect(describeEvent(refused({reason: 'TILT_UNKNOWN', seconds: 2.04})).text).toBe(
        'Notaus nicht zurückgesetzt: Neigung unbekannt, seit 2,0 s keine Daten von der IMU',
      );
      expect(resetRefusedText(refused({reason: 'FOREIGN_HOST'}))).toBe('Nicht zurückgesetzt: ein anderer Rechner spricht mit der Platine');
      expect(explain(refused({reason: 'STILL_TILTED'}))).toBe('Stell den Mäher gerade hin und setze den Notaus dann noch einmal zurück.');
      expect(explain(refused({reason: 'STILL_ACTIVE', bits: ['LIFT', 'UNKNOWN']}))).toBe(
        'Noch aktiv: angehoben, ein Grund ohne Namen. Behebe das, lass STOP los und setze den Notaus dann noch einmal zurück.',
      );
      expect(describeEvent(ev(1, 'EMERGENCY', {emergency: false, reason: '0', source: 'button'})).text).toBe('Notaus am Mäher zurückgesetzt');
    } finally {
      setLangChoice('en');
      vi.unstubAllGlobals();
    }
  });
});

describe('an emergency stop ended', () => {
  it('says when it was reset at the mower, by STOP (api 10)', () => {
    expect(describeEvent(ev(1, 'EMERGENCY', {emergency: false, reason: '0', source: 'button', severity: 'info'}), undefined, true)).toEqual({
      text: 'Emergency stop cleared on the mower',
      severity: 'info',
    });
    expect(describeEvent(ev(1, 'EMERGENCY', {emergency: false, reason: '0', source: 'rpc', client: 'app'} as Partial<MowerEvent>)).text).toBe('Emergency cleared');
    expect(describeEvent(ev(1, 'EMERGENCY', {emergency: false, reason: '0'})).text).toBe('Emergency cleared');
  });
});

describe('recording an area (MowBite OS)', () => {
  const refused = (action: string, reason: string) => ev(0, 'RECORDING_REFUSED', {action, reason, x: 1, y: 2});

  it('says which step was refused and why, as a warning', () => {
    expect(describeEvent(refused('stop_recording', 'Cannot close the ring: the line crosses itself'))).toEqual({
      text: 'Line not closed: the line crosses itself',
      severity: 'warning',
    });
    expect(describeEvent(refused('finish_mowing_area', 'Cannot close the ring: a ring needs at least 3 points, it has 2')).text).toBe(
      "Mowing area not saved: a line needs at least 3 points, it has 2",
    );
    expect(describeEvent(refused('point', 'Position accuracy 0.30 m, points need 0.10 m or better')).text).toBe(
      'No points recorded: position accurate to 0.30 m, points need 0.10 m or better',
    );
    expect(explain(refused('point', 'x'))).toMatch(/no points/);
    expect(explain(refused('record_dock', 'x'))).toMatch(/stays open/);
  });

  it('keeps a reason or step it does not know as it came', () => {
    expect(describeEvent(refused('start_area_recording', 'Map server not answering')).text).toBe("Recording mode didn't start: Map server not answering");
    expect(describeEvent(refused('something_new', '')).text).toBe('Recording step refused');
    expect(describeEvent(ev(0, 'RECORDING_REFUSED')).text).toBe('Recording step refused');
  });

  it('puts the reasons and numbers in german', () => {
    vi.stubGlobal('document', {documentElement: {lang: 'en'}});
    setLangChoice('de');
    try {
      expect(describeEvent(refused('stop_recording', 'Cannot close the ring: it encloses only 0.03 m², at least 0.05 needed')).text).toBe(
        'Linie nicht geschlossen: sie umschließt nur 0,03 m², mindestens 0,05 m² nötig',
      );
      expect(refusalReason('Position accuracy 0.30 m, the docking station needs 0.10 m or better')).toBe(
        'Position auf 0,30 m genau, das Dock braucht 0,10 m oder besser',
      );
      expect(refusalReason('Position accuracy nan m, points need 0.10 m or better')).toBe('Position auf ? m genau, Punkte brauchen 0,10 m oder besser');
      expect(refusalReason('Only 0.12 m from the first point, at least 0.30 m needed for the heading')).toBe(
        'nur 0,12 m vom ersten Punkt, für die Richtung sind mindestens 0,30 m nötig',
      );
      expect(refusalReason('The map does not fit the datum in use')).toBe('die Karte passt nicht zum verwendeten Bezugspunkt');
      expect(describeEvent(ev(0, 'AREA_RECORDED', {area_type: 'mow', area_m2: 123.4, obstacles: 2, points: 80})).text).toBe(
        'Mähfläche aufgenommen (123 m², 2 Hindernisse)',
      );
    } finally {
      setLangChoice('en');
      vi.unstubAllGlobals();
    }
  });

  it('tells what was recorded', () => {
    expect(describeEvent(ev(0, 'AREA_RECORDED', {area_type: 'nav', area_m2: 4.25, obstacles: 0})).text).toBe('Navigation area recorded (4.3 m²)');
    expect(describeEvent(ev(0, 'AREA_RECORDED', {area_type: 'mow', area_m2: 50, obstacles: 1})).text).toBe('Mowing area recorded (50 m², 1 obstacle)');
    expect(describeEvent(ev(0, 'AREA_RECORDED')).text).toBe('Mowing area recorded');
    expect(describeEvent(ev(0, 'DOCK_RECORDED', {dock_id: 'd1', heading: 1.2}))).toEqual({text: 'Dock recorded', severity: 'info'});
  });

  it('says when an area was recorded without the exact edge, and why', () => {
    const notDriven = ev(0, 'AREA_RECORDED', {area_m2: 50, obstacles: 0, driven: false, driven_reason: 'CLOSING'});
    expect(describeEvent(notDriven).text).toBe('Mowing area recorded (50 m²), without the exact edge: start not driven over');
    expect(explain(notDriven)).toContain('drive on past the start until the track crosses it');
    expect(describeEvent(ev(0, 'AREA_RECORDED', {driven: false, driven_reason: 'NEW'})).text).toBe('Mowing area recorded, without the exact edge');
    expect(explain(ev(0, 'AREA_RECORDED', {driven: true}))).toBeUndefined();
    const reversing = ev(0, 'RECORDING_REFUSED', {action: 'point', reason: 'REVERSING', severity: 'info', resume: 'auto'});
    expect(describeEvent(reversing, undefined, true).text).toBe(
      'No points recorded: reversing takes back the points ahead of it, drive forward to record',
    );
    expect(explain(reversing)).toContain('Drive forward to record.');
    const kept = ev(0, 'RECORDED_BODY_KEPT', {reason: 'SAVE_FAILED', code: 'STORAGE', severity: 'warning', resume: 'user'});
    expect(describeEvent(kept, undefined, true)).toEqual({text: "Dimensions not saved with the areas: saving failed: the map couldn't be written", severity: 'warning'});
  });

  it('leaves them out of runs, recording mode is no run', () => {
    const day = [ev(10, 'STATE', {state: 'AREA_RECORDING'}), refused('stop_recording', 'x'), ev(20, 'AREA_RECORDED', {area_m2: 10}), ev(30, 'STATE', {state: 'IDLE'})];
    expect(groupRuns(day, false).map((e) => e.kind)).toEqual(['event', 'event', 'event', 'event']);
    expect(noteworthy(refused('point', 'x'))).toBe(true);
  });

  it('reads an event as it comes live', () => {
    expect(parseEvent('{"id":"a","t":5,"type":"RECORDING_REFUSED","action":"collect_point","reason":"No position"}')).toMatchObject({
      id: 'a',
      t: 5,
      action: 'collect_point',
    });
    expect(parseEvent('not json')).toBeNull();
    expect(parseEvent('{"t":5}')).toBeNull();
    expect(parseEvent('null')).toBeNull();
  });

  it('passes over fields it does not know, a newer mower may send more', () => {
    const e = parseEvent('{"id":"b","t":6,"type":"STATE","state":"PAUSED","reason":"RAIN","severity":"info","resume":"user","task_index":2,"x_new":{"a":1}}')!;
    expect(describeEvent(e, undefined, true)).toEqual({text: 'Paused: rain', severity: 'info'});
    const unknown = parseEvent('{"id":"c","t":7,"type":"SOMETHING_NEW","reason":"RAIN","more":[1]}')!;
    expect(describeEvent(unknown, undefined, true).text).toBe('something new: rain');
  });
});

describe('runs on MowBite OS', () => {
  // it doesn't dock yet: mowing, then idle where it stands
  const day = [
    ev(100, 'STATE', {state: 'MOWING'}),
    ev(110, 'AREA', {area_name: 'Front'}),
    ev(120, 'BLADES', {enabled: true}),
    ev(700, 'BLADES', {enabled: false}),
    ev(710, 'STATE', {state: 'IDLE'}),
    ev(900, 'GPS', {available: false}),
  ];
  const runs = (events: MowerEvent[], os: boolean) => groupRuns(events, true, 2000, os).flatMap((e) => (e.kind === 'run' ? [e.run] : []));

  it('ends a run idle on the lawn, what comes after stays loose', () => {
    const entries = groupRuns(day, true, 2000, true);
    expect(entries.map((e) => e.kind)).toEqual(['run', 'event']);
    expect(runs(day, true)[0]).toMatchObject({start: 100, end: 710, bladeSeconds: 580, outcome: 'stopped', areas: ['Front']});
  });

  it('ends a run once docking or undocking is called off, the next start is a run of its own', () => {
    for (const away of ['UNDOCKING', 'DOCKING']) {
      const off = [
        ev(100, 'STATE', {state: 'UNDOCKING'}),
        ...(away === 'DOCKING' ? [ev(150, 'UNDOCKED'), ev(160, 'STATE', {state: 'MOWING'}), ev(300, 'STATE', {state: 'DOCKING'})] : []),
        ev(400, 'STATE', {state: 'IDLE'}),
        ev(500, 'STATE', {state: 'MOWING'}),
      ];
      const got = runs(off, true);
      expect(got.map((r) => [r.start, r.outcome])).toEqual([
        [100, 'stopped'],
        [500, 'running'],
      ]);
    }
  });

  it('says finished when the job was done', () => {
    const done = [...day.slice(0, 4), ev(705, 'JOB_COMPLETE'), day[4]];
    expect(runs(done, true)[0].outcome).toBe('done');
  });

  it('says nothing was mowed when every area was left out', () => {
    const late = ev(300, 'AREA_SKIPPED', {area_name: 'Front', reason: 'PLAN_TIMEOUT'});
    const out = [ev(100, 'STATE', {state: 'UNDOCKING'}), ev(110, 'STATE', {state: 'MOWING'}), ev(111, 'AREA', {area_name: 'Front'})];
    const home = [ev(400, 'JOB_COMPLETE'), ev(401, 'STATE', {state: 'DOCKING'}), ev(450, 'DOCKED')];
    expect(runs([...out, late, ...home], false).map((r) => [r.outcome, r.problems])).toEqual([['nothing', 1]]);
    // another area was mowed
    const other = [ev(310, 'BLADES', {enabled: true}), ev(390, 'BLADES', {enabled: false})];
    expect(runs([...out, late, ...other, ...home], false).map((r) => [r.outcome, r.problems])).toEqual([['done', 1]]);
    // a job over two runs, the area left out in the second one
    const first = [...out, ...other, ev(395, 'DOCKING', {reason: 'Battery low'}), ...home.slice(1)].map((e) => ({...e, job_id: 'a'}));
    const second = [...out, late, ...home].map((e) => ({...e, t: e.t + 1000, job_id: 'a'}));
    const both = runs([...first, ...second], false);
    expect(both.map((r) => [r.outcome, endedMow(r, both)])).toEqual([
      ['battery', false],
      ['nothing', true],
    ]);
    expect(endedMow(both[1], [both[1]])).toBe(false);
    // sent home while it planned: that's why it went
    const called = ev(300, 'AREA_SKIPPED', {area_name: 'Front', reason: 'PLAN_TIMEOUT', called_home: true});
    expect(runs([...out, called, ev(401, 'DOCKING', {reason: 'Battery low'}), ...home.slice(1)], false)[0].outcome).toBe('battery');
  });

  it('leaves the next start a run of its own', () => {
    expect(runs([...day, ev(1000, 'STATE', {state: 'MOWING'}), ev(1100, 'STATE', {state: 'IDLE'})], true).map((r) => [r.start, r.end])).toEqual([
      [100, 710],
      [1000, 1100],
    ]);
  });

  it('ends it the usual way once it docks', () => {
    const docking = [
      ev(100, 'STATE', {state: 'UNDOCKING'}),
      ev(110, 'STATE', {state: 'MOWING'}),
      ev(400, 'STATE', {state: 'IDLE'}),
      ev(500, 'STATE', {state: 'DOCKING'}),
      ev(600, 'DOCKED'),
    ];
    expect(runs(docking, true).map((r) => [r.start, r.end, r.outcome])).toEqual([[100, 600, 'returned']]);
  });

  it('keeps OpenMower as it was: idle in the middle goes on until docked', () => {
    expect(runs(day, false)).toHaveLength(1);
    expect(runs(day, false)[0]).toMatchObject({end: 900, outcome: 'running'});
  });
});

describe('the choice of the mower (MowBite OS)', () => {
  it('says that it waits for it, and which mower was chosen', () => {
    expect(describeEvent(ev(0, 'STATE', {state: 'SETUP', sub_state: 'PLATFORM'} as Partial<MowerEvent>), undefined, true).text).toBe('Waiting for the mower to be chosen');
    expect(describeEvent(ev(0, 'SETUP', {what: 'platform', platform: 'airseekers_tron', from: ''} as Partial<MowerEvent>), undefined, true).text).toBe(
      'Mower chosen: airseekers_tron',
    );
    expect(emergencyText(['BOARD_NOT_HEARD'])).toBe('board not answering');
  });
});

describe('MowBite OS back on an older backup of its data', () => {
  const at = Date.UTC(2026, 10, 20, 12) / 1000;
  const went = (extra: Partial<MowerEvent>) => ev(0, 'DATA_ROLLBACK', {severity: 'info', resume: 'auto', ...extra});

  it('says whether the map waits to be confirmed, and when it was', () => {
    const waits = went({what: 'restored', confirm: true, backup_of: at, severity: 'warning', resume: 'user'});
    expect(describeEvent(waits, undefined, true)).toEqual({text: 'Older backup restored, the map waits to be confirmed', severity: 'warning'});
    expect(explain(waits, undefined, undefined, true)).toBe(
      `MowBite OS reset its data to the backup from ${numericDayClock(at)}. The map is the one from back then, changes since the update are missing. Until it's confirmed, the mower won't mow by itself. Check the map and the areas, then confirm it on the dashboard.`,
    );
    const same = went({what: 'restored', confirm: false, backup_of: at});
    expect(describeEvent(same, undefined, true)).toEqual({text: 'Older backup restored', severity: 'info'});
    expect(explain(same, undefined, undefined, true)).toMatch(/Map and planner settings haven't changed since the update, the mower mows as usual\.$/);
    expect(describeEvent(went({what: 'confirmed'}), undefined, true).text).toBe('Map confirmed after the restore');
    expect(explain(went({what: 'confirmed'}), undefined, undefined, true)).toBeUndefined();
  });

  it('says so where a start is turned down for it', () => {
    const refused = ev(0, 'MOWING_REFUSED', {reason: 'DATA_ROLLBACK', backup_of: at, severity: 'warning', resume: 'user'});
    expect(explain(refused, undefined, undefined, true)).toMatch(/^MowBite OS reset its data to the backup from .* then confirm it on the dashboard\.$/);
    expect(explain(ev(0, 'MOWING_REFUSED', {reason: 'DATA_ROLLBACK'}), undefined, undefined, true)).toMatch(/^MowBite OS reset its data to an older backup\./);
  });
});

describe('reasons as fixed names (MowBite OS)', () => {
  const os = (type: string, extra: Partial<MowerEvent>) => ev(0, type, {severity: 'error', resume: 'user', message: 'english text', ...extra});

  it('says them in words with their numbers, the english text only for a name it does not know', () => {
    expect(describeEvent(os('MOWING_REFUSED', {reason: 'BATTERY_LOW', battery_voltage: 22.14, limit: 23}), undefined, true)).toEqual({
      text: 'Mowing not started: battery low (22.1 V, at least 23.0 V needed)',
      severity: 'error',
    });
    expect(describeEvent(os('MOWING_REFUSED', {reason: 'POSITION_ACCURACY', accuracy: 0.351, limit: 0.2})).text).toBe(
      'Mowing not started: position accurate to 0.35 m, 0.20 m or better needed',
    );
    expect(describeEvent(os('STATE', {state: 'PAUSED', reason: 'POSITION_ACCURACY', accuracy: 0.124, limit: 0.1})).text).toBe(
      'Paused: position accurate to 0.12 m, 0.10 m or better needed',
    );
    expect(describeEvent(os('STATE', {state: 'PAUSED', reason: 'POSITION_ACCURACY'})).text).toBe('Paused: position not accurate enough');
    expect(describeEvent(os('MOWING_REFUSED', {reason: 'NO_HEADING'})).text).toBe('Mowing not started: heading not known yet');
    expect(describeEvent(os('MOWING_REFUSED', {reason: 'DATA_ROLLBACK', backup_of: 1795000000})).text).toBe(
      "Mowing not started: the map of the restored backup isn't confirmed yet",
    );
    expect(describeEvent(os('DRIVE_REFUSED', {reason: 'NO_SAFETY_MEASUREMENT'})).text).toBe(
      'Drive not started: safety not yet verified on this platform, mowing and driving are blocked',
    );
    expect(describeEvent(os('MOWING_REFUSED', {reason: 'BUSY', state: 'MOWING'})).text).toBe('Mowing not started: busy: Mowing');
    expect(describeEvent(os('DRIVE_REFUSED', {reason: 'MAP_MISMATCH', datum_state: 'unbound'})).text).toBe(
      'Drive not started: the map has no reference point recorded',
    );
    expect(describeEvent(os('MOWING_REFUSED', {reason: 'SOMETHING_NEW'})).text).toBe('Mowing not started: english text');
    expect(describeEvent(ev(0, 'MOWING_REFUSED', {reason: 'SOMETHING_NEW'})).text).toBe('Mowing not started: something new');
    expect(reasonText(os('X', {reason: 'NO_POSITION'}))).toBe('no position');
    expect(reasonText(os('CALIBRATION_FAILED', {reason: 'TIMEOUT'}))).toBe('took too long');
    expect(reasonText(ev(0, 'DOCKING_FAILED', {reason: 'TIMEOUT'}))).toBe('not making progress, maybe stuck');
    // free text from before stays as it came
    expect(describeEvent(ev(0, 'MOWING_REFUSED', {reason: 'No position from the localization'})).text).toBe(
      'Mowing not started: No position from the localization',
    );
  });

  it('takes how bad it is from the event on MowBite OS only', () => {
    const paused = os('STATE', {state: 'PAUSED', reason: 'POSE_LOST', severity: 'warning', resume: 'auto'});
    expect(describeEvent(paused, 'MOWING', true)).toEqual({text: 'Paused: position lost', severity: 'warning'});
    expect(describeEvent(os('STATE', {state: 'PAUSED', reason: 'CROSS_TRACK'}), 'MOWING', true).severity).toBe('error');
    // without system.info saying so, or without the field, its own
    expect(describeEvent(os('STATE', {state: 'PAUSED', reason: 'CROSS_TRACK'}), 'MOWING').severity).toBe('warning');
    expect(describeEvent(ev(0, 'STATE', {state: 'PAUSED', reason: 'MANUAL'}), 'MOWING', true)).toEqual({text: 'Paused', severity: 'info'});
    expect(describeEvent(os('EMERGENCY', {emergency: false, reason: '0', severity: 'info'}), undefined, true).severity).toBe('info');
    expect(describeEvent(os('AREA_SKIPPED', {reason: 'MANUAL', severity: 'bogus'}), undefined, true).severity).toBe('info');
    expect(noteworthy(os('STATE', {state: 'PAUSED', reason: 'MANUAL', severity: 'info'}), 'MOWING', true)).toBe(false);
  });

  it('says whether it goes on by itself', () => {
    expect(explain(os('STATE', {state: 'PAUSED', reason: 'HEADING', resume: 'auto'}), 'MOWING', undefined, true)).toMatch(/by itself/);
    expect(explain(os('STATE', {state: 'PAUSED', reason: 'TIMEOUT', resume: 'user'}), 'MOWING', undefined, true)).toMatch(/until you continue/);
    expect(explain(os('STATE', {state: 'PAUSED', reason: 'MANUAL', resume: 'user'}), 'MOWING', undefined, true)).toBeUndefined();
    expect(explain(os('STATE', {state: 'PAUSED', reason: 'TIMEOUT', resume: 'user'}), 'MOWING')).toBeUndefined();
    // (too briefly for an emergency stop: nothing to reset, it says to look first)
    const lifted = os('STATE', {state: 'PAUSED', reason: 'LIFTED_BRIEFLY', resume: 'user'});
    expect(describeEvent(lifted, 'MOWING', true).text).toBe('Paused: lifted briefly while mowing');
    expect(explain(lifted, 'MOWING', undefined, true)).toBe('The blade is off, and the mower is waiting. Check why it was lifted. If everything is OK, tap "Continue".');
  });

  it('tells drives, jumps and the map', () => {
    expect(describeEvent(os('DRIVE', {phase: 'start', severity: 'info'})).text).toBe('Driving to a point');
    expect(describeEvent(os('DRIVE', {phase: 'end', arrived: true, reason: 'DONE', severity: 'info'}))).toEqual({text: 'Arrived', severity: 'info'});
    expect(describeEvent(os('DRIVE', {phase: 'end', arrived: true, reason: 'ALREADY_THERE'})).text).toBe('Already there');
    expect(describeEvent(os('DRIVE', {phase: 'end', arrived: false, reason: 'STOPPED'}))).toEqual({text: 'Drive ended: stopped', severity: 'info'});
    expect(describeEvent(os('DRIVE', {phase: 'end', arrived: false, reason: 'TRANSIT_FAILED'}), undefined, true)).toEqual({
      text: 'Drive ended: no way there could be planned',
      severity: 'error',
    });
    expect(describeEvent(os('POSITION_JUMP', {reason: 'GAP', distance: 0.4})).text).toBe('Position jumped 0.40 m: back on GPS after a gap');
    expect(describeEvent(os('MAP_DATUM', {state: 'mismatch', reason: 'MAP_MISMATCH'}))).toEqual({
      text: "No mowing: the map doesn't fit the reference point in use",
      severity: 'error',
    });
  });

  // fields MowerEvent doesn't name, read by the texts only
  const said = (type: string, extra: object) => describeEvent(os(type, extra as Partial<MowerEvent>), undefined, true).text;

  it("says what api 79 added: the planner's cause of a drive, the new events and reasons", () => {
    const transit = (cause?: string) => said('DRIVE', {phase: 'end', arrived: false, reason: 'TRANSIT_FAILED', ...(cause ? {cause} : {})});
    expect(transit('NO_WAY')).toBe('Drive ended: no way there on which the whole mower stays in the areas');
    expect(transit('START_OUTSIDE')).toBe('Drive ended: the mower stands outside the areas it may drive in');
    expect(transit('GOAL_OUTSIDE')).toBe('Drive ended: the goal is outside the areas it may drive in');
    expect(transit('SEARCH_LIMIT')).toBe('Drive ended: the search for a way reached its limit');
    expect(transit()).toBe('Drive ended: no way there could be planned');
    const transitHelp = (cause: string) => explain(os('DRIVE', {phase: 'end', arrived: false, reason: 'TRANSIT_FAILED', cause}), undefined, undefined, true);
    expect(transitHelp('START_OUTSIDE')).toBe('Drive the mower back into an area by remote control, then try again.');
    expect(transitHelp('INTERNAL')).toBeUndefined();

    expect(said('DOCK_OUTSIDE_AREAS', {reason: 'APPROACH_OUTSIDE'})).toBe(
      'No way to the dock: the point in front of the dock is outside the areas it may drive in',
    );
    expect(explain(os('DOCK_OUTSIDE_AREAS', {reason: 'STATION_OUTSIDE'}), undefined, undefined, true)).toBe(
      'Record a navigation area around the dock that touches the mowing area.',
    );
    for (const client of ['app.k3x9', 'mb_Qx7-a_9Lk2', 'ha', '']) expect(said('REMOTE_STOP', {client}), client).toBe('Emergency stop sent over the network');
    expect(said('OBSTACLE_BUMPED', {keep_out_x: 1, keep_out_y: 2, keep_out_r: 0.6})).toBe('Bumped into something, it drives around the spot from now on');
    expect(said('OBSTACLE_SIGHT', {ok: false, reason: 'COVERED', at_start: true})).toBe("Mowing started while obstacle detection can't see: the lens is covered or dirty");
    expect(said('REVERSING_WITHOUT_SIGHT', {reason: 'TOO_DARK', source: 'rear'})).toBe('Driving backward, obstacle detection off (too dark)');
    expect(said('REVERSING_WITHOUT_SIGHT', {reason: 'NEW', source: 'rear'})).toBe('Driving backward, obstacle detection off');
    expect(said('STUCK', {reason: 'WHEELS_SLIPPING', try: 1, tries: 2})).toBe('Stuck, backing out (1/2): wheels slipping');
    expect(said('DRIVE_ON_START', {seconds: 3})).toBe('Moving again in 3 s');
    expect(said('OBSTACLE_SIGHT', {ok: false, reason: 'NO_POSE'})).toBe("Obstacle detection can't see: the mower doesn't know its position or heading yet");
    expect(said('REVERSING_WITHOUT_SIGHT', {reason: 'NO_POSE', source: 'rear'})).toBe('Driving backward, obstacle detection off (heading not known yet)');
  });

  it('says how the mower got free where it had no room to set off, and when that did not help', () => {
    const freed = {reason: 'OUTSIDE', escape_result: 'freed', escape: 0.3, escape_try: 1, try: 1, tries: 1};
    expect(said('STUCK', {...freed, escape_way: 'left'})).toBe('No room to set off, moved forward left to get free');
    expect(said('STUCK', {...freed, escape: -0.2, escape_way: 'back'})).toBe('No room to set off, moved back to get free');
    expect(said('STUCK', {...freed, escape_way: 'sideways'})).toBe('No room to set off, moved to get free');
    expect(said('STATE', {state: 'PAUSED', reason: 'OUTSIDE', escape_result: 'failed', escape_try: 3})).toBe("Paused: no room to set off, couldn't get free");
    expect(said('STATE', {state: 'PAUSED', reason: 'OUTSIDE', escape_result: 'none'})).toBe('Paused: no room to set off, no way to get free');
    expect(said('STATE', {state: 'PAUSED', reason: 'OUTSIDE'})).toBe('Paused: no room to set off');
    const home = os('DOCKING_RETRY', {reason: 'approach_failed', cause: 'OUTSIDE', escape_result: 'failed', attempt: 1, attempts: 3} as Partial<MowerEvent>);
    expect(describeEvent(home, undefined, true).text).toContain("no room to set off, couldn't get free");
    expect(explain(home, undefined, undefined, true)).toBe(
      'At the start of the way to the dock the mower stood too close to an obstacle or the edge. It will try again on its own. Keep your distance.',
    );
    // (pushed only once it gave up)
    expect(explain(os('DOCKING_FAILED', {reason: 'approach_failed', cause: 'OUTSIDE', attempts: 3} as Partial<MowerEvent>), undefined, undefined, true)).toBe(
      'At the start of the way to the dock the mower stood too close to an obstacle or the edge. Push the mower a little way onto open lawn.',
    );
  });

  it('says which way a stuck mow path gets free, and why mowing paused when that did not help (api 114)', () => {
    const stuck = {reason: 'TIMEOUT', try: 1, tries: 3};
    expect(said('STUCK', {...stuck, escape_way: 'back'})).toBe('Stuck, backing out (1/3): not making progress, maybe stuck');
    expect(said('STUCK', {...stuck, escape_way: 'left'})).toBe('Stuck, moving forward left to get free (1/3): not making progress, maybe stuck');
    expect(said('STUCK', {...stuck, reason: 'WHEELS_SLIPPING', escape_way: 'right'})).toBe('Stuck, moving forward right to get free (1/3): wheels slipping');
    expect(said('STUCK', {...stuck, escape_way: 'ahead'})).toBe('Stuck, moving forward to get free (1/3): not making progress, maybe stuck');
    const paused = (fields: Record<string, unknown>) => said('STATE', {state: 'PAUSED', ...fields});
    expect(paused({reason: 'TIMEOUT', escape_result: 'none'})).toBe('Paused: not making progress, found no way out');
    expect(paused({reason: 'TIMEOUT', escape_result: 'failed', escape_way: 'back', back: 'TIMEOUT'})).toBe("Paused: not making progress, backing out didn't help");
    expect(paused({reason: 'WHEELS_SLIPPING', escape_result: 'failed', escape_way: 'left'})).toBe("Paused: wheels slipping, couldn't get free");
    expect(paused({reason: 'WHEELS_SLIPPING', escape_result: 'none'})).toBe('Paused: wheels slipping, found no way out');
    expect(paused({reason: 'TIMEOUT', backed_out: 2})).toBe('Paused: not making progress, maybe stuck');
  });

  it('says why mowing by hand or its blade was turned down, and why the blade went off', () => {
    expect(said('MANUAL_MOWING_REFUSED', {reason: 'ALREADY_THERE'})).toBe('Mowing by hand not started: it\'s already running');
    expect(said('MANUAL_MOWING_REFUSED', {reason: 'BUSY', state: 'MOWING'})).toBe('Mowing by hand not started: busy: Mowing');
    expect(said('MANUAL_MOWING_REFUSED', {reason: 'BLADE_HELD'})).toBe('Blade not turned on: the blade is on already, turn it off first, then on again here');
    expect(said('MANUAL_MOWING_REFUSED', {reason: 'BLADE_NOT_ALLOWED', cause: 'not_released'})).toBe("Blade not turned on: the blade wasn't released in the setup");
    expect(said('MANUAL_BLADE_OFF', {reason: 'BLADE_NOT_ALLOWED', cause: 'dock_contact'})).toBe(
      "Blade off, mowing by hand: it stands on the dock's contacts, drive it off first",
    );
    expect(said('MANUAL_BLADE_OFF', {reason: 'BLADE_NOT_ALLOWED'})).toBe("Blade off, mowing by hand: the blade isn't allowed now");
    expect(said('STATE', {state: 'PAUSED', reason: 'WHEELS_SLIPPING', backed_out: 2})).toBe('Paused: wheels slipping');
    expect(said('STATE', {state: 'IDLE', sub_state: 'ALIGNING'})).toBe('Driving straight ahead to find its heading');
    expect(said('STATE', {state: 'PAUSED', reason: 'NO_WAY_AROUND'})).toBe('Paused: no way past the obstacle it bumped into');

    expect(said('DRIVE_REFUSED', {reason: 'OBSTACLE', kind: 'ANIMAL'})).toBe('Drive not started: the camera still sees an animal in the way');
    expect(said('CALIBRATION_REFUSED', {reason: 'OBSTACLE', kind: 'OBJECT'})).toBe('Calibration not started: the camera still sees an obstacle in the way');
    expect(said('MOWING_REFUSED', {reason: 'BLADE_NOT_RELEASED'})).toBe("Mowing not started: the blade isn't released on this mower yet, finish the blade step of the setup");
    expect(said('SETUP_STEP', {state: 'failed', reason: 'DATUM'})).toBe(
      "Setup step failed: the position was exact, but the mower couldn't store the reference point of the garden",
    );

    expect(said('DRIVE_REFUSED', {reason: 'NO_HEADING', align: 'ROOM', needed: 1.84, room: 0.9})).toBe(
      'Drive not started: heading not known yet, too little room here to find it (1.8 m all around needed): drive the mower 1 to 2 m straight ahead by remote control',
    );
    expect(said('MOWING_REFUSED', {reason: 'NO_HEADING', align: 'FAILED', driven: 1.52})).toBe(
      "Mowing not started: heading not known yet, 1.5 m straight ahead didn't find it: drive the mower 1 to 2 m straight ahead by remote control",
    );
    expect(said('MOWING_REFUSED', {reason: 'NO_HEADING'})).toBe('Mowing not started: heading not known yet');
    expect(said('CALIBRATION_REFUSED', {reason: 'NO_ROOM', length: 6, free_length: 2.34, blocked_by: 'station', station_clearance: 0.5})).toBe(
      'Calibration not started: not enough room here, the drive needs 6.0 m and has 2.3 m, the dock is in the way: drive the mower away from it',
    );
  });

  it('refusals while recording as before, with the names', () => {
    const refused = (action: string, extra: Partial<MowerEvent>) => describeEvent(os('RECORDING_REFUSED', {action, ...extra})).text;
    expect(refused('finish_mowing_area', {reason: 'RING_FEW_POINTS', points: 2, limit: 3})).toBe(
      "Mowing area not saved: a line needs at least 3 points, it has 2",
    );
    expect(refused('stop_recording', {reason: 'RING_CROSSES_ITSELF'})).toBe('Line not closed: the line crosses itself');
    expect(refused('point', {reason: 'POSITION_ACCURACY', accuracy: null, limit: 0.1})).toBe(
      'No points recorded: position accurate to ? m, points need 0.10 m or better',
    );
    expect(refused('record_dock', {reason: 'DOCK_TOO_CLOSE', distance: 0.123, limit: 0.3})).toBe(
      'Dock not recorded: only 0.12 m from the first point, the direction needs at least 0.30 m',
    );
    expect(refused('finish_navigation_area', {reason: 'SAVE_FAILED', code: 'TOO_LARGE'})).toBe('Navigation area not saved: saving failed: the map got too large');
    expect(refused('finish_navigation_area', {reason: 'SAVE_FAILED', code: 'WHATEVER', message: 'disk on fire'})).toBe('Navigation area not saved: disk on fire');
  });

  it('tells sizes set and leftovers ready to mow (MowBite OS)', () => {
    const small = os('GEOMETRY_CHANGED', {reason: 'BELOW_DEFAULT', severity: 'warning', changed: ['robot_width', 'robot_front'], below_default: ['robot_width']});
    expect(describeEvent(small)).toEqual({
      text: "Dimensions changed: smaller than from the factory, the planner's body check works with the smaller outline",
      severity: 'warning',
    });
    expect(explain(small)).toBe('Set smaller than the factory values: Width.');
    expect(describeEvent(ev(0, 'GEOMETRY_CHANGED', {changed: ['mower_width'], below_default: [], severity: 'info'}), undefined, true)).toEqual({
      text: 'Dimensions changed',
      severity: 'info',
    });
    expect(explain(ev(0, 'GEOMETRY_CHANGED', {below_default: []}))).toBeUndefined();
    expect(describeEvent(ev(0, 'LEFTOVERS_ARMED', {area_m2: 3.4, job_id: 'j'})).text).toBe('Leftovers ready to mow (3 m²)');
  });

  it('says until when an update holds it (MowBite OS)', () => {
    const until = 1793754213;
    expect(describeEvent(os('MOWING_REFUSED', {reason: 'HOLD', until, severity: 'info'}), undefined, true)).toEqual({
      text: `Mowing not started: update running until ${clock(until)}`,
      severity: 'info',
    });
    expect(describeEvent(os('DRIVE_REFUSED', {reason: 'HOLD'})).text).toBe('Drive not started: update running');
    expect(describeEvent(os('RECORDING_REFUSED', {action: 'start_area_recording', reason: 'HOLD', until})).text).toBe(
      `Recording mode didn't start: update running until ${clock(until)}`,
    );
    expect(reasonText(os('X', {reason: 'HOLD', until: 0}))).toBe('update running');
  });

  it('says when the schedule starts that keeps an update waiting (MowBite OS)', () => {
    const at = 1793754213;
    expect(reasonSentence('SCHEDULED_START', 'UPDATE', {at})).toBe(`The schedule starts mowing at ${clock(at)}.`);
    expect(reasonSentence('SCHEDULED_START', 'UPDATE')).toBe('The schedule starts mowing soon.');
  });

  it('in german', () => {
    vi.stubGlobal('document', {documentElement: {lang: 'en'}});
    setLangChoice('de');
    try {
      expect(describeEvent(os('MOWING_REFUSED', {reason: 'BATTERY_LOW', battery_voltage: 22.14, limit: 23})).text).toBe(
        'Mähen nicht gestartet: Akku niedrig (22,1 V, mindestens 23,0 V nötig)',
      );
      expect(describeEvent(os('STATE', {state: 'PAUSED', reason: 'OUTSIDE'})).text).toBe('Pausiert: kein Platz zum Losfahren');
      expect(describeEvent(os('STATE', {state: 'PAUSED', reason: 'POSITION_ACCURACY', accuracy: 0.124, limit: 0.1})).text).toBe(
        'Pausiert: Position auf 0,12 m genau, nötig sind 0,10 m oder besser',
      );
      expect(describeEvent(os('DRIVE_REFUSED', {reason: 'NO_HEADING'})).text).toBe('Fahrt nicht gestartet: Ausrichtung noch unbekannt');
      expect(describeEvent(os('MOWING_REFUSED', {reason: 'NO_SAFETY_MEASUREMENT'})).text).toBe(
        'Mähen nicht gestartet: Sicherheit auf dieser Plattform noch nicht geprüft, Mähen und Fahren sind gesperrt',
      );
      expect(describeEvent(os('MOWING_REFUSED', {reason: 'SOMETHING_NEW'})).text).toBe('Mähen nicht gestartet: english text');
      expect(describeEvent(os('MOWING_REFUSED', {reason: 'HOLD', until: 1793754213})).text).toBe(
        `Mähen nicht gestartet: Update läuft bis ${clock(1793754213)}`,
      );
    } finally {
      setLangChoice('en');
      vi.unstubAllGlobals();
    }
  });
});

describe('MowBite OS started again without its own stop', () => {
  const restart = (reason: string, hold: boolean, extra: Partial<MowerEvent> = {}) =>
    ev(1, 'UNEXPECTED_RESTART', {reason, hold, state_before: hold ? 'MOWING' : 'IDLE', message: 'english text', ...extra});

  it('says the cause and whether it holds', () => {
    expect(describeEvent(restart('POWER_LOSS', true))).toEqual({text: 'Locked after an unexpected restart: interrupted while working', severity: 'error'});
    expect(describeEvent(restart('POWER_LOSS', false))).toEqual({text: 'Restarted unexpectedly: power cut or reset', severity: 'warning'});
    expect(describeEvent(restart('OS_CRASH', false, {severity: 'warning'}), undefined, true).text).toBe('Restarted unexpectedly: MowBite OS crashed');
    expect(describeEvent(restart('KERNEL_CRASH', true)).text).toBe('Locked after an unexpected restart: the kernel crashed');
    expect(emergencyText(emergencyFlags(2 ** 21 + 1))).toBe('unexpected restart');
  });

  it('says what to do, a cut while working held on purpose', () => {
    expect(explain(restart('POWER_LOSS', true))).toMatch(/That's on purpose, not a fault\. Look at the mower and around it, then reset the emergency stop\.$/);
    expect(explain(restart('POWER_LOSS', false))).toMatch(/The mower was idle, so nothing is locked and it continues by itself\.$/);
    expect(explain(restart('OS_CRASH', true))).toMatch(/It was working, so it doesn't drive or mow until the emergency stop is reset\./);
    expect(explain(restart('KERNEL_CRASH', true, {detail: 'Kernel panic - not syncing: RCU Stall'}))).toMatch(
      /The kernel said: "Kernel panic - not syncing: RCU Stall"\. It doesn't drive or mow until the emergency stop is reset, whatever it did before\./,
    );
    // the watch ended it for a part that hung
    const stalled = explain(restart('NODE_STALLED', true, {cause: 'OS_CRASH', stalled: {node: 'mowbite_logic', seconds: 12, limit: 10}}));
    expect(stalled).toMatch(/^A part of MowBite OS stopped responding, so MowBite OS was ended and started again\. The part that hung: mowbite_logic\./);
    expect(stalled).toMatch(/create a support package\.$/);
    // a hold from an earlier restart stays after a cut in idle
    expect(explain(restart('POWER_LOSS', true, {state_before: 'IDLE'}))).toMatch(/It still waits for the reset after an earlier restart\./);
  });

  it('in german', () => {
    vi.stubGlobal('document', {documentElement: {lang: 'en'}});
    setLangChoice('de');
    try {
      expect(describeEvent(restart('POWER_LOSS', true)).text).toBe('Gesperrt nach unerwartetem Neustart: Unterbrechung während der Arbeit');
      expect(explain(restart('POWER_LOSS', true))).toMatch(/sperrt den Mäher aus Sicherheitsgründen/);
    } finally {
      setLangChoice('en');
      vi.unstubAllGlobals();
    }
  });
});

describe("MowBite OS's schedule in the events", () => {
  const os = (type: string, extra: Partial<MowerEvent> = {}) => describeEvent(ev(0, type, {severity: 'info', ...extra}), undefined, true).text;

  it('announces and cancels its starts', () => {
    expect(os('SCHEDULE_START', {seconds: 10, until: 1_800_000_010})).toBe('Scheduled start in 10 s');
    expect(os('SCHEDULE_START_CANCELED', {source: 'emergency'})).toBe('Scheduled start canceled, emergency stop');
    expect(os('SCHEDULE_START_CANCELED', {source: 'rpc'})).toBe('Scheduled start canceled by hand');
    expect(os('SCHEDULE_START_CANCELED', {source: 'new'})).toBe('Scheduled start canceled');
  });

  it('says that it goes on by itself, and why not: a plan that starts instead told from one that was stopped', () => {
    expect(os('CONTINUE_START', {after: 'rain', seconds: 10, until: 1_800_000_010})).toBe('Continuing on its own in 10 s');
    const not = (source: string, resume = 'user') => os('CONTINUE_CANCELED', {source, resume});
    expect(not('end')).toBe("Won't continue on its own: not enough time left");
    expect(not('schedule', 'auto')).toBe("Won't continue on its own: a schedule is starting instead");
    expect(not('schedule')).toBe("Won't continue on its own: the schedule was stopped");
    expect(not('new')).toBe("Won't continue on its own");
  });

  it('says that it drives home with nobody at it, in the day too, and what to do then', () => {
    expect(os('HOME_START', {paused_reason: 'STUCK', minutes: 15, seconds: 30, until: 1_800_000_030})).toBe('Driving to the dock on its own in 30 s');
    expect(os('HOME_CANCELED', {source: 'obstacle', resume: 'user'})).toBe("Won't drive to the dock on its own: an obstacle is in the way");
    const home = ev(0, 'DOCKING', {reason: 'UNATTENDED', paused_reason: 'STUCK', minutes: 15, severity: 'info', resume: 'user'});
    expect(describeEvent(home, undefined, true).text).toBe('Going home on its own');
    expect(noteworthy(home, undefined, true)).toBe(true);
    expect(explain(home)).toMatch(/Check why it stopped, then start mowing again\.$/);
  });

  it("says why it ends a run, and what it does when it can't go home", () => {
    expect(os('DOCKING', {reason: 'SCHEDULE', detail: 'end'})).toBe("Heading home: the plan's end time has come");
    expect(explain(ev(1, 'DOCKING', {reason: 'SCHEDULE', detail: 'end', resume: 'auto', severity: 'info'}))).toBe(
      "The plan's time is up or its areas are paused. The next plan continues the mow.",
    );
    expect(os('AREA_SKIPPED', {reason: 'SCHEDULE', detail: 'pause'})).toBe("Area skipped: the plan's areas are paused");
    expect(os('AREA_SKIPPED')).toBe('Area skipped');
    const narrow = ev(1, 'AREA_SKIPPED', {reason: 'BODY_OUT', severity: 'warning', resume: 'auto'});
    expect(describeEvent(narrow, undefined, true)).toEqual({text: "Area skipped: on its plan the mower would stick out past the area's edges", severity: 'warning'});
    expect(os('AREA_SKIPPED', {reason: 'NO_PLAN'})).toBe("Area skipped: the planner can't make a plan for this area");
    const late = ev(1, 'AREA_SKIPPED', {reason: 'PLAN_TIMEOUT', severity: 'warning', message: 'The area was left out: no plan in 7 min'});
    expect(describeEvent(late)).toEqual({text: 'Area skipped: the planner took too long on this area', severity: 'warning'});
    expect(explain(late)).toBe('Check the shape of the area and the settings of the planner.');
    expect(describeEvent({...late, called_home: true}).text).toBe('Area skipped: the mower was sent home before the plan was ready');
    expect(explain({...late, called_home: true})).toBeUndefined();
    expect(explain(ev(1, 'AREA_SKIPPED', {reason: 'START_UNREACHABLE'}))).toBe('Check that a drivable area connects the mower with this area.');
    const rest = ev(1, 'AREA_SKIPPED', {reason: 'OBSTACLES_COVER_REST', left_out: 41.6, severity: 'warning', resume: 'auto'});
    expect(describeEvent(rest, undefined, true)).toEqual({
      text: 'Rest of the area left out: remembered obstacles cover the rest of the area, 42 m of lanes left out',
      severity: 'warning',
    });
    expect(os('AREA_SKIPPED', {reason: 'OBSTACLES_COVER_REST'})).toBe('Rest of the area left out: remembered obstacles cover the rest of the area');
    expect(explain(rest)).toBe('Take the obstacles away and mow the area again later.');
    const left = ev(1, 'PIECE_LEFT_OUT', {reason: 'POSITION_UNSTABLE', retry: true, left_out: 3, path: 1, first: 30, last: 60, severity: 'warning', resume: 'auto'});
    expect(describeEvent(left, undefined, true)).toEqual({text: 'Piece left out: position unreliable here', severity: 'warning'});
    expect(explain(left)).toBe(
      'The mower lost its position twice at this spot. It skips the piece and mows the rest of the area. As soon as the rest of the area is done, it comes back for it once. ' +
        'If it happens at the same spot often, check the reception there (e.g. by a house wall or under trees).',
    );
    const by = ev(1, 'PIECE_LEFT_OUT', {reason: 'MANUAL', retry: false, severity: 'info', resume: 'auto'});
    expect(describeEvent(by, undefined, true)).toEqual({text: 'Piece left out', severity: 'info'});
    expect(explain(by)).toBe('It stays unmowed in this job.');
    const noWay = ev(1, 'PIECE_LEFT_OUT', {reason: 'NO_WAY', retry: true, severity: 'warning', resume: 'auto'});
    expect(describeEvent(noWay, undefined, true)).toEqual({text: 'Piece left out: no way to this spot', severity: 'warning'});
    expect(explain(noWay)).toBe(
      'The mower found no way to the spot where it wanted to go on mowing. It skips the piece and mows the rest of the area. As soon as the rest of the area is done, it comes back for it once. ' +
        'If it happens at the same spot often, check whether something is in the way there or the area is very narrow.',
    );
    expect(describeEvent(ev(1, 'PIECE_MOWED'), undefined, true).text).toBe('Left-out piece mowed');
    expect(explain(ev(1, 'JOB_COMPLETE', {left_out_pieces: 1, left_out: 3.2}))).toBe('1 piece (3 m) stayed unmowed.');
    expect(explain(ev(1, 'JOB_RESET', {left_out_pieces: 2, left_out: 7.4}))).toBe('2 pieces (7 m) stayed unmowed.');
    expect(explain(ev(1, 'JOB_COMPLETE'))).toBeUndefined();
    const paused = ev(0, 'STATE', {state: 'PAUSED', reason: 'SCHEDULE', detail: 'end', severity: 'info', resume: 'user'});
    expect(describeEvent(paused, undefined, true)).toEqual({text: "Paused: the plan's end time has come", severity: 'info'});
    expect(explain(paused, 'MOWING', undefined, true)).toMatch(/next plan continues the mow/);
  });

  it('says what an update of MowBite OS changed, and that its notice was confirmed', () => {
    const went = (extra: Partial<MowerEvent>) => ev(0, 'SETTING_CHANGED', {severity: 'info', resume: 'auto', ...extra});
    const avoids = went({what: 'changed', reason: 'OBSTACLE_MODE_AVOID'});
    const {name, help, fix} = SETTING_CHANGES.OBSTACLE_MODE_AVOID;
    expect(describeEvent(avoids, undefined, true)).toEqual({text: name, severity: 'info'});
    expect(explain(avoids)).toBe(`${help} ${fix}`);
    const confirmed = went({what: 'confirmed', reason: 'OBSTACLE_MODE_AVOID'});
    expect([describeEvent(confirmed, undefined, true).text, explain(confirmed)]).toEqual(['Notice about the changed setting confirmed', undefined]);
    // a reason of a newer OS: never its code
    expect(describeEvent(went({what: 'changed', reason: 'BRAND_NEW'}), undefined, true).text).toBe('Setting changed by an update');
  });

  it('says why a scheduled start was turned down', () => {
    expect(reasonText(ev(0, 'MOWING_REFUSED', {reason: 'CLOCK_UNSAFE', clock_reason: 'clock_jump'}))).toBe("the mower's clock jumped");
    expect(reasonText(ev(0, 'MOWING_REFUSED', {reason: 'NOT_DOCKED'}))).toBe('not in the dock, a scheduled start only works from there');
  });
});

describe('no names of OpenMower on MowBite OS', () => {

  it("keeps them out of MowBite OS's own texts", () => {
    for (const table of [EMERGENCY_HELP, RESTART_CAUSE, NOT_DRIVEN_HELP, RESET_REFUSED_HELP, AFTER_CAMERA, CONTINUE_WHEN])
      for (const text of Object.values(table)) expect(text).not.toMatch(OM_WORDS);
  });

  it('explains a lost fix and a mow motor short of its speed in its own words', () => {
    const lost = ev(1, 'GPS', {available: false});
    expect(explain(lost, 'MOWING', 10, true)).toBe(
      'The RTK fix had been gone for longer than the mower allows, so it stopped with the blade off and waits until the fix is back.',
    );
    expect(explain(lost, 'MOWING', 10)).toMatch(/xbot_positioning.*mower_logic\/gps_timeout/);
    expect(explain(lost, 'MOWING')).toContain('mower_logic/gps_timeout');
    const spinup = ev(1, 'EMERGENCY', {emergency: true, reason: '1024'});
    expect(explain(spinup, undefined, undefined, true)).toMatch(/^The mow motor didn't reach its speed in time, so the mower triggered an emergency stop/);
    expect(explain(spinup, undefined, undefined, true)).not.toMatch(OM_WORDS);
    expect(explain(spinup)).toContain('mower_logic/mower_spinup_timeout');
    expect(explain(ev(1, 'EMERGENCY', {emergency: true, reason: '128'}), undefined, undefined, true)).not.toMatch(OM_WORDS);
  });

  it('names no source file there', () => {
    for (const e of [ev(1, 'EMERGENCY', {emergency: true, reason: '1024'}), ev(1, 'GPS', {available: false}), ev(1, 'DOCKING_FAILED', {reason: 'dock_failed'})]) {
      expect(eventSource(e, false)).toBeUndefined();
      expect(eventSource(e, true)?.url).toMatch(/open_mower_ros/);
    }
  });
});

describe("MowBite OS's login", () => {
  it('says who signed in or out by the name it was given', () => {
    const added = parseEvent('{"id":"e1","t":5,"type":"AUTH_DEVICE_ADDED","kind":"device","name":"iPad Küche"}')!;
    expect(describeEvent(added, undefined, true)).toEqual({text: 'Signed in: iPad Küche', severity: 'info'});
    const revoked = parseEvent('{"id":"e2","t":6,"type":"AUTH_DEVICE_REVOKED","kind":"ha","name":"Home Assistant"}')!;
    expect(describeEvent(revoked, undefined, true).text).toBe('Signed out: Home Assistant');
    expect(describeEvent(ev(7, 'AUTH_PASSWORD_SET'), undefined, true)).toEqual({text: 'New password for the login', severity: 'warning'});
  });
});

describe('SMS', () => {
  it('say what became of it, with their own words for a reason others have too', () => {
    const sms = (result: string, reason?: string) => describeEvent(ev(1, 'SMS', {result, ...(reason && {reason})} as Partial<MowerEvent>), undefined, true).text;
    expect(sms('sent')).toBe('SMS sent');
    expect(sms('failed', 'SMS_NO_NETWORK')).toBe("SMS not sent: the mower couldn't find a mobile network");
    expect(sms('held', 'SMS_COOLDOWN')).toBe('SMS held back: an SMS of this kind was sent to this number a short while ago');
    expect(sms('failed', 'BUSY')).toBe('SMS not sent: the modem was busy');
    expect(sms('failed', 'NO_FIREWALL')).toContain("SMS not sent: This mower's kernel doesn't have the protection");
  });
});

describe('the entries between mows', () => {
  it('open for an emergency stop and for what has an explanation', () => {
    expect(opens(ev(1, 'EMERGENCY', {emergency: true, reason: '0'}), true)).toBe(true);
    expect(opens(ev(1, 'UNEXPECTED_RESTART', {reason: 'KERNEL_CRASH', hold: true}), true)).toBe(true);
    expect(opens(ev(1, 'CHARGING_LOST', {reason: 'NO_DOCK_CONTACT', battery_percentage: 98}), true)).toBe(true);
    expect(opens(ev(1, 'REMOTE_ACCESS_EXPIRES'), true)).toBe(true);
    for (const type of ['BOOTED', 'SHUTDOWN', 'CELLULAR']) expect(opens(ev(1, type), true)).toBe(false);
  });
});
