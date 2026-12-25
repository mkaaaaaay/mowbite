import {describe, expect, it, vi} from 'vitest';
import {setLangChoice} from './i18n';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {
  adoptSchedule,
  askSchedule,
  cachedSchedule,
  changedElsewhere,
  daySun,
  fromOs,
  inOtherZone,
  loadSchedule,
  loadScheduleLog,
  isNightTime,
  logTone,
  missedStart,
  nextStart,
  osSun,
  parseRunStop,
  parseSchedule,
  posixTz,
  refusedText,
  ScheduleRefused,
  readyText,
  runStopText,
  reachesDark,
  removePlan,
  restorePlan,
  withTimes,
  sameSchedule,
  scheduleSaver,
  toggleDay,
  tzUnreadable,
  SCHEDULE_LOG_TEXT,
  scheduleLogLine,
  scheduleNow,
  saveSchedule,
  serializeSchedule,
  startedBy,
  toOs,
  tzOffset,
  type Schedule,
} from './schedule';
import {callRpc, methodsUnknown, rpcMethods, RpcError} from './rpc';
import {sunTimes} from './sun';
import {clock} from './dates';
import {DOCKED_VOLTAGE} from './openmower';

vi.mock('./rpc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./rpc')>()),
  rpcMethods: vi.fn(async () => null),
  methodsUnknown: vi.fn(() => false),
  callRpc: vi.fn(),
}));

// the dates below are local times, so the same zone everywhere (github runs in UTC)
process.env.TZ = 'Europe/Berlin';

const plan = (days: number[], time: string, areas: string[] = []) => ({days, time, areas});
const schedule = (plans: Schedule['plans'], enabled = true): Schedule => ({
  enabled,
  minBattery: 50,
  skipRain: true,
  skipForecast: false,
  forecastHours: 2,
  skipCold: false,
  minTemp: 5,
  plans,
  tz: posixTz(),
});

describe('parse / serialize', () => {
  it('reads back what it writes', () => {
    const s = schedule([plan([1, 3, 5], '09:00'), plan([6], '14:30', ['a', 'b'])]);
    expect(parseSchedule(serializeSchedule(s))).toEqual(s);
  });

  it('writes the lines the scheduler script expects', () => {
    const text = serializeSchedule(schedule([plan([5, 1], '09:00', ['x'])]), {lat: 52.2512, lon: 10.5634});
    expect(text).toContain('enabled 1\n');
    expect(text).toContain('forecasthours 2\n');
    expect(text).toContain('pos 52.25 10.56\n');
    expect(text).toContain('plan 1,5 09:00 x\n');
    expect(text).toMatch(/^tz \S+$/m);
  });

  it("keeps the cold it doesn't start in", () => {
    const s = {...schedule([plan([1], '09:00')]), skipCold: true, minTemp: 8};
    const text = serializeSchedule(s);
    expect(text).toContain('skipcold 1\nmintemp 8\n');
    expect(parseSchedule(text)).toEqual(s);
    // a temperature not offered is the usual one
    expect(parseSchedule('skipcold 1\nmintemp 7\n').minTemp).toBe(5);
  });

  it('keeps end time and dark, with and without areas', () => {
    const s = schedule([{...plan([1], '09:00'), end: '19:00'}, {...plan([2], '21:00', ['a']), end: '23:30', dark: true}]);
    const text = serializeSchedule(s);
    expect(text).toContain('plan 1 09:00 end=19:00\n');
    expect(text).toContain('plan 2 21:00 a end=23:30 dark=1\n');
    expect(parseSchedule(text)).toEqual(s);
  });

  it('keeps sunset, fresh and a pause', () => {
    const s = {...schedule([{...plan([3], '10:00', ['a']), sunset: true, fresh: true}]), pause: {until: '2026-09-30', areas: ['a', 'b']}};
    const text = serializeSchedule(s);
    expect(text).toContain('plan 3 10:00 a sunset=1 fresh=1\n');
    const turned = schedule([{...plan([1], '09:00'), fresh: true, angle: 90}, {...plan([4], '09:00'), angle: -45}, {...plan([6], '09:00'), angle: 0}]);
    expect(serializeSchedule(turned)).toContain('plan 1 09:00 fresh=1 angle=90\nplan 4 09:00 angle=-45\nplan 6 09:00 angle=0\n');
    expect(parseSchedule(serializeSchedule(turned)).plans.map((p) => p.angle)).toEqual([90, -45, 0]);
    expect(parseSchedule('plan 1 09:00 angle=abc\n').plans[0]).toEqual({days: [1], time: '09:00', areas: [], more: ['angle=abc']});
    expect(text).toContain('pause 2026-09-30 a,b\n');
    expect(parseSchedule(text)).toEqual(s);
    expect(parseSchedule('pause 2026-09-30 all').pause).toEqual({until: '2026-09-30', areas: 'all'});
  });

  it("never takes a word with = for the areas, keeps words and lines it doesn't know", () => {
    const text = 'enabled 1\nplan 1,3 09:00 a,b turn=12.5 end=18:00\nplan 2 10:00 angle=12.5\nrobot nx60i\n';
    const s = parseSchedule(text);
    expect(s.plans[0]).toEqual({days: [1, 3], time: '09:00', areas: ['a', 'b'], end: '18:00', more: ['turn=12.5']});
    expect(s.plans[1].areas).toEqual([]);
    const back = serializeSchedule(s);
    expect(back).toContain('plan 1,3 09:00 a,b end=18:00 turn=12.5\n');
    expect(back).toContain('plan 2 10:00 angle=12.5\n');
    expect(back).toMatch(/\nrobot nx60i\n$/);
    // one the plan writes itself goes only once
    expect(serializeSchedule({...s, plans: [{...s.plans[1], angle: 20}]})).toContain('plan 2 10:00 angle=20\n');
  });

  it('drops start times without a day', () => {
    expect(serializeSchedule(schedule([plan([], '09:00')]))).not.toContain('plan');
  });

  it('falls back to defaults for missing lines', () => {
    const s = parseSchedule('plan 2 07:15');
    expect(s.enabled).toBe(false);
    expect(s.forecastHours).toBe(1);
    expect(s.plans).toEqual([plan([2], '07:15')]);
  });
});

describe('nextStart', () => {
  // a monday, 08:00 local time
  const monday8 = new Date(2026, 8, 28, 8, 0);

  it('finds a start later the same day', () => {
    expect(nextStart(schedule([plan([1], '09:00')]), monday8)).toEqual(new Date(2026, 8, 28, 9, 0));
  });

  it('skips a time that has already passed to the next week', () => {
    expect(nextStart(schedule([plan([1], '07:00')]), monday8)).toEqual(new Date(2026, 9, 5, 7, 0));
  });

  it('takes the earliest of several plans', () => {
    const s = schedule([plan([3], '10:00'), plan([2], '17:00')]);
    expect(nextStart(s, monday8)).toEqual(new Date(2026, 8, 29, 17, 0));
  });

  it('plans confirmed night times too', () => {
    expect(nextStart(schedule([plan([1], '19:00')]), monday8)).toEqual(new Date(2026, 8, 28, 19, 0));
  });

  it('is nothing while switched off', () => {
    expect(nextStart(schedule([plan([1], '09:00')], false), monday8)).toBeNull();
  });

  it('moves a start in the hour skipped when summer time begins to its end', () => {
    const sunday1 = new Date(2026, 2, 29, 1, 0);
    expect(nextStart(schedule([plan([7], '02:30')]), sunday1)).toEqual(new Date(2026, 2, 29, 3, 0));
    expect(nextStart(schedule([plan([7], '02:00')]), sunday1)).toEqual(new Date(2026, 2, 29, 3, 0));
    // where the gap begins at midnight
    process.env.TZ = 'America/Santiago';
    try {
      expect(nextStart(schedule([plan([7], '00:30')]), new Date(2026, 8, 5, 23, 0))).toEqual(new Date(2026, 8, 6, 1, 0));
    } finally {
      process.env.TZ = 'Europe/Berlin';
    }
    expect(nextStart(schedule([plan([7], '03:30')]), sunday1)).toEqual(new Date(2026, 2, 29, 3, 30));
  });
});

describe('isNightTime', () => {
  it('blocks 18:00 up to 05:59', () => {
    expect(['18:00', '23:59', '00:00', '05:59'].map((t) => isNightTime(t))).toEqual([true, true, true, true]);
    expect(['06:00', '12:00', '17:59'].map((t) => isNightTime(t))).toEqual([false, false, false]);
  });
});

describe('posixTz', () => {
  it("describes the browser's zone with its daylight saving rule", () => {
    expect(posixTz()).toBe('<+0100>-1<+0200>-2,M3.5.0/2,M10.5.0/3');
  });

  it('leaves the rule out where there is no daylight saving', () => {
    process.env.TZ = 'Asia/Tokyo';
    try {
      expect(posixTz()).toBe('<+0900>-9');
    } finally {
      process.env.TZ = 'Europe/Berlin';
    }
  });
});

describe('tzOffset', () => {
  // (on the hour: posixTz reads the switches hour by hour, a switch at half past comes out half an hour late)
  it('reads the zones posixTz writes the way the browser counts them, all year', () => {
    try {
      for (const zone of ['Europe/Berlin', 'America/Los_Angeles', 'Australia/Sydney', 'Australia/Lord_Howe', 'Asia/Kolkata', 'America/St_Johns']) {
        process.env.TZ = zone;
        const tz = posixTz();
        const wrong: string[] = [];
        for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 3600e3) {
          if (tzOffset(tz, new Date(t)) !== -new Date(t).getTimezoneOffset()) wrong.push(new Date(t).toISOString());
        }
        expect(wrong, zone).toEqual([]);
      }
    } finally {
      process.env.TZ = 'Europe/Berlin';
    }
  });
  it("this device's for a zone it can't read", () => {
    expect(tzOffset('Europe/Berlin', new Date(Date.UTC(2026, 0, 15)))).toBe(60);
    expect(tzOffset(undefined, new Date(Date.UTC(2026, 6, 15)))).toBe(120);
  });
});

describe('a phone in another time zone than the schedule', () => {
  const berlin = '<+0100>-1<+0200>-2,M3.5.0/2,M10.5.0/3';
  const garden = {lat: 52.37, lon: 9.73};
  it("counts by the schedule's clock: its day, its time and its sun", () => {
    const sun = sunTimes(garden.lat, garden.lon, new Date(2026, 8, 28, 12));
    process.env.TZ = 'America/Los_Angeles';
    try {
      // monday 10:00 in Berlin, 01:00 in Los Angeles
      const from = new Date(Date.UTC(2026, 8, 28, 8, 0));
      const s = {...schedule([plan([1], '09:00'), plan([1], '11:00')]), tz: berlin};
      expect(nextStart(s, from)).toEqual(new Date(2026, 8, 28, 11, 0));
      expect(daySun(berlin, garden)(scheduleNow(berlin, from))).toEqual(sun);
    } finally {
      process.env.TZ = 'Europe/Berlin';
    }
  });
  it("the sun times of the day the schedule's zone switches to summer time, on a phone far east or west", () => {
    const day = () => new Date(2026, 2, 29);
    const sun = daySun(berlin, garden)(day());
    try {
      for (const zone of ['Pacific/Auckland', 'America/Los_Angeles']) {
        process.env.TZ = zone;
        expect(daySun(berlin, garden)(day()), zone).toEqual(sun);
      }
    } finally {
      process.env.TZ = 'Europe/Berlin';
    }
  });
});

describe('inOtherZone', () => {
  it('only when the schedule has a zone and it is not this one', () => {
    expect(inOtherZone(undefined)).toBe(false);
    expect(inOtherZone(posixTz())).toBe(false);
    expect(inOtherZone('<+0900>-9')).toBe(true);
  });
});

describe('isNightTime with sun times', () => {
  it('follows sunset and sunrise', () => {
    const sun = {rise: '05:00', set: '21:40'};
    expect(['21:40', '23:00', '04:59'].map((t) => isNightTime(t, sun))).toEqual([true, true, true]);
    expect(['05:00', '18:30', '21:39'].map((t) => isNightTime(t, sun))).toEqual([false, false, false]);
  });
  it('falls back to the fixed hours without them', () => {
    expect(isNightTime('18:30', null)).toBe(true);
  });
  it('with a sunset after midnight only between it and sunrise', () => {
    const sun = {rise: '02:55', set: '00:04'};
    expect(['00:04', '01:00', '02:54'].map((t) => isNightTime(t, sun))).toEqual([true, true, true]);
    expect(['00:03', '02:55', '10:00', '23:59'].map((t) => isNightTime(t, sun))).toEqual([false, false, false, false]);
  });
});

// the cases of the stop times in test/run.sh: the 21st of June at 52.37 9.73, without a position, and in Reykjavik
describe('withTimes', () => {
  const june = {rise: '05:00', set: '21:30'};
  const plan = {days: [1], time: '22:00', areas: [], dark: true};

  it('keeps the yes to the dark while the times reach into it, takes it away once they stay in the day', () => {
    expect(withTimes(plan, {time: '23:00', end: undefined}, june).dark).toBe(true);
    const day = withTimes(plan, {time: '10:00', end: '12:00'}, june);
    expect(day).toEqual({days: [1], time: '10:00', end: '12:00', areas: []});
    expect('dark' in day).toBe(false);
  });

  it('leaves a plan without it as it is', () => {
    expect(withTimes({...plan, dark: undefined}, {time: '23:00'}, june)).toEqual({days: [1], time: '23:00', areas: []});
  });
});

describe('reachesDark', () => {
  const june = {rise: '04:59', set: '21:47'};
  const reaches = (time: string, end?: string, sun: {rise: string; set: string} | null = june) => reachesDark({time, end}, sun);
  it('with a sunset between the start and an end the next morning', () => {
    expect(reaches('20:00', '07:00')).toBe(true);
    expect(reaches('17:00', '08:00')).toBe(true);
  });
  it('with the end in the dark, or the start before sunrise', () => {
    expect(reaches('17:00', '23:00')).toBe(true);
    expect(reaches('04:00', '08:00')).toBe(true);
  });
  it('not by day, nor without an end after a start by day', () => {
    expect(reaches('10:00', '14:00')).toBe(false);
    expect(reaches('10:00')).toBe(false);
  });
  it('without a position from 6 pm', () => {
    expect(reaches('17:00', '08:00', null)).toBe(true);
    expect(reaches('10:00', '14:00', null)).toBe(false);
  });
  it('with a sunset after midnight', () => {
    expect(reaches('10:00', '03:00', {rise: '02:55', set: '00:04'})).toBe(true);
    expect(reaches('01:00', '03:00', {rise: '02:55', set: '00:04'})).toBe(true);
    expect(reaches('03:00', '23:00', {rise: '02:55', set: '00:04'})).toBe(false);
  });
});

describe('nextStart and the dark', () => {
  const monday8 = new Date(2026, 8, 28, 8, 0);
  const sun = {rise: '07:00', set: '19:00'};
  it('leaves out a start in the dark the scheduler would skip', () => {
    const s = schedule([plan([1], '20:00'), plan([2], '10:00')]);
    expect(nextStart(s, monday8, sun)).toEqual(new Date(2026, 8, 29, 10, 0));
  });
  it('keeps it when it may mow in the dark', () => {
    const s = schedule([{...plan([1], '20:00'), dark: true}]);
    expect(nextStart(s, monday8, sun)).toEqual(new Date(2026, 8, 28, 20, 0));
  });
});

describe('nextStart and a pause', () => {
  const monday8 = new Date(2026, 8, 28, 8, 0);
  it('skips the paused days', () => {
    const s = {...schedule([plan([1, 2, 3], '10:00')]), pause: {until: '2026-09-29', areas: 'all' as const}};
    expect(nextStart(s, monday8)).toEqual(new Date(2026, 8, 30, 10, 0));
  });
  it('looks past a pause longer than a week', () => {
    const s = {...schedule([plan([1, 2, 3, 4, 5, 6, 7], '10:00')]), pause: {until: '2026-10-10', areas: 'all' as const}};
    expect(nextStart(s, monday8)).toEqual(new Date(2026, 9, 11, 10, 0));
    const some = {...schedule([plan([1], '10:00', ['a'])]), pause: {until: '2026-10-20', areas: ['a']}};
    expect(nextStart(some, monday8, undefined, ['a', 'b'])).toEqual(new Date(2026, 9, 26, 10, 0));
  });
  it('still starts when only some areas are paused', () => {
    const s = {...schedule([plan([1], '10:00')]), pause: {until: '2026-09-29', areas: ['a']}};
    expect(nextStart(s, monday8)).toEqual(new Date(2026, 8, 28, 10, 0));
  });
  it('leaves out a start whose areas are all paused, like the scheduler', () => {
    const s = {...schedule([plan([1, 2], '10:00', ['a'])]), pause: {until: '2026-09-28', areas: ['a']}};
    expect(nextStart(s, monday8, undefined, ['a', 'b'])).toEqual(new Date(2026, 8, 29, 10, 0));
    // without the areas it can't tell
    expect(nextStart(s, monday8)).toEqual(new Date(2026, 8, 28, 10, 0));
  });
  it("still looks ahead with a pause whose date isn't one", () => {
    const s = {...schedule([plan([1], '10:00')]), pause: {until: 'later', areas: ['a']}};
    expect(nextStart(s, monday8)).toEqual(new Date(2026, 8, 28, 10, 0));
  });
  it('leaves out a start that picks only areas not mowed any more', () => {
    expect(nextStart(schedule([plan([1], '10:00', ['gone'])]), monday8, undefined, ['a', 'b'])).toBeNull();
  });
});

describe('the time zone', () => {
  it("keeps the one it was saved in, a phone elsewhere doesn't change it", () => {
    const s = parseSchedule('enabled 1\ntz <+08>-8\nplan 1 10:00\n');
    expect(s.tz).toBe('<+08>-8');
    expect(serializeSchedule(s)).toContain('tz <+08>-8\n');
    expect(serializeSchedule({...s, tz: undefined})).toContain(`tz ${posixTz()}\n`);
  });
});

describe('missedStart', () => {
  const now = 1_790_890_000;
  it('the last try when it was left out', () => {
    const log = [
      {t: now - 600, what: 'skip_forecast'},
      {t: now - 3600, what: 'started', detail: '100'},
    ];
    expect(missedStart(log, now)?.what).toBe('skip_forecast');
  });
  it('nothing when the last one started', () => {
    const log = [
      {t: now - 600, what: 'started'},
      {t: now - 3600, what: 'skip_rain'},
      {t: now - 300, what: 'skipped_area'},
    ];
    expect(missedStart(log, now)).toBeNull();
  });
  it('nothing after 12 hours, for a pause or when it was out already', () => {
    expect(missedStart([{t: now - 13 * 3600, what: 'skip_battery'}], now)).toBeNull();
    expect(missedStart([{t: now - 60, what: 'skip_paused'}], now)).toBeNull();
    expect(missedStart([{t: now - 60, what: 'skip_busy', detail: 'MOWING'}], now)).toBeNull();
  });
  it('a start the mower ignored counts', () => {
    expect(missedStart([{t: now - 60, what: 'start_failed'}], now)?.what).toBe('start_failed');
  });
  it('a start MowBite OS turned down counts, unless it was out already', () => {
    expect(missedStart([{t: now - 60, what: 'start_refused', detail: 'RAIN'}], now)?.what).toBe('start_refused');
    expect(missedStart([{t: now - 60, what: 'start_refused', detail: 'BUSY', more: 'MOWING'}], now)).toBeNull();
  });
});

describe('scheduleLogLine', () => {
  it('puts the detail in, a number with its decimals the way the language writes it', () => {
    expect(scheduleLogLine({t: 0, what: 'skip_cold', detail: '4.2'})).toBe('Not started, too cold (4.2 °C)');
    expect(scheduleLogLine({t: 0, what: 'waiting_battery', detail: '45'})).toBe('Waiting for the battery (45 %)');
    // MowBite OS: why it turned the start down, with the value it's about
    expect(scheduleLogLine({t: 0, what: 'start_refused', detail: 'BATTERY_LOW', more: '22.4'})).toBe(
      'Not started, the mower turned it down: battery low (22.4 V)',
    );
    expect(scheduleLogLine({t: 0, what: 'start_refused', detail: 'POSITION_ACCURACY', more: '0.351'})).toBe(
      'Not started, the mower turned it down: position accurate to 0.35 m',
    );
    expect(scheduleLogLine({t: 0, what: 'start_refused', detail: 'ON_DOCK'})).toBe(
      'Not started, the mower turned it down: on the docking station, drive it off by remote control first',
    );
    expect(scheduleLogLine({t: 0, what: 'start_refused', detail: 'BUSY', more: 'driving'})).toBe('Not started, the mower turned it down: busy: driving');
    expect(scheduleLogLine({t: 0, what: 'start_refused', detail: 'SOMETHING_NEW'})).toBe('Not started, the mower turned it down: something new');
    expect(scheduleLogLine({t: 0, what: 'start_refused'})).toBe('Not started, the mower turned it down');
    // tr() follows the language set, that marks the page with it
    vi.stubGlobal('document', {documentElement: {lang: 'en'}});
    setLangChoice('de');
    try {
      expect(scheduleLogLine({t: 0, what: 'skip_cold', detail: '-0.5'})).toBe('Nicht gestartet, zu kalt (-0,5 °C)');
      expect(scheduleLogLine({t: 0, what: 'waiting_battery', detail: '45'})).toBe('Wartet auf den Akku (45 %)');
      expect(scheduleLogLine({t: 0, what: 'start_refused', detail: 'BATTERY_LOW', more: '22.4'})).toBe(
        'Nicht gestartet, der Mäher hat abgelehnt: Akku niedrig (22,4 V)',
      );
    } finally {
      setLangChoice('en');
      vi.unstubAllGlobals();
    }
  });
});

describe('the leftovers in the log', () => {
  it('says why they weren\'t mowed, with the value behind the reason', () => {
    expect(scheduleLogLine({t: 0, what: 'leftovers_skip', detail: 'battery', more: '62'})).toBe('Leftovers not mowed, battery only at 62 % after six hours');
    expect(scheduleLogLine({t: 0, what: 'leftovers_skip', detail: 'cold', more: '3.5'})).toBe('Leftovers not mowed, too cold (3.5 °C)');
    expect(scheduleLogLine({t: 0, what: 'leftovers_skip', detail: 'end'})).toBe("Leftovers not mowed, the end time had been reached");
    expect(scheduleLogLine({t: 0, what: 'leftovers_skip', detail: 'off'})).toBe('Leftovers not mowed, turned off in the meantime');
    expect(scheduleLogLine({t: 0, what: 'leftovers_skip', detail: 'MOWING'})).toBe("Leftovers not mowed, the mower wasn't ready");
    expect(scheduleLogLine({t: 0, what: 'leftovers_waiting_battery', detail: '40'})).toBe('Leftovers: waiting for the battery (40 %)');
    expect(scheduleLogLine({t: 0, what: 'leftovers_skip', detail: 'hold'})).toBe('Leftovers not mowed, an update was running');
  });
});

describe("the updater's hold in the log", () => {
  it('waits while it holds, a start it held for two hours is one that went wrong', () => {
    expect(scheduleLogLine({t: 0, what: 'waiting_hold'})).toBe('Waiting, an update is running');
    expect(logTone({what: 'waiting_hold'})).toBeNull();
    expect(logTone({what: 'skip_hold'})).toBe('bad');
    expect(missedStart([{t: 1_790_890_000 - 60, what: 'skip_hold'}], 1_790_890_000)?.what).toBe('skip_hold');
  });
});

describe('a failed undocking in the log', () => {
  it('says why, that it starts again and how that went', () => {
    expect(scheduleLogLine({t: 0, what: 'undock_failed', detail: 'path_failed', more: '3', at: '17:40'})).toBe(
      "Undocking failed (couldn't follow the path), starts again in 3 minutes",
    );
    expect(scheduleLogLine({t: 0, what: 'undock_failed', detail: 'unknown', more: '3'})).toBe('Undocking failed, starts again in 3 minutes');
    expect(scheduleLogLine({t: 0, what: 'start_retry', detail: '2', more: '3'})).toBe('Started again (attempt 2 of 3)');
    expect(scheduleLogLine({t: 0, what: 'start_failed', detail: 'undock', more: 'no_gps', at: '17:40'})).toBe(
      'Not started, undocking failed again (no GPS fix)',
    );
    // the leftovers' start isn't tried again
    expect(scheduleLogLine({t: 0, what: 'start_failed', detail: 'undock', more: 'path_failed'})).toBe(
      "Not started, undocking failed (couldn't follow the path)",
    );
    expect(scheduleLogLine({t: 0, what: 'retry_skip', detail: 'emergency'})).toBe('Not started again, emergency stop was active');
    expect(scheduleLogLine({t: 0, what: 'retry_skip', detail: 'undocked'})).toBe('Not started again, the mower was no longer in the dock');
    expect(scheduleLogLine({t: 0, what: 'start_failed'})).toBe("The mower didn't react to the start, still idle a minute later");
  });
  it('marks it, not when it was started meanwhile, the schedule switched off or the mower busy', () => {
    expect(logTone({what: 'undock_failed'})).toBe('bad');
    expect(logTone({what: 'start_retry'})).toBe('good');
    expect(logTone({what: 'retry_skip', detail: 'end'})).toBe('bad');
    expect(logTone({what: 'retry_skip', detail: 'undocked'})).toBe('bad');
    expect(logTone({what: 'retry_skip', detail: 'started'})).toBeNull();
    expect(logTone({what: 'retry_skip', detail: 'busy'})).toBeNull();
  });
  it('on the dashboard while it waits and after the last try, not once it started again', () => {
    const now = 1_790_890_000;
    const failed = {t: now - 600, what: 'undock_failed', detail: 'path_failed', at: '17:40'};
    expect(missedStart([failed], now)?.what).toBe('undock_failed');
    expect(missedStart([failed, {t: now - 400, what: 'start_retry', detail: '2'}], now)).toBeNull();
    expect(missedStart([failed, {t: now - 400, what: 'retry_skip', detail: 'started'}], now)).toBeNull();
    expect(missedStart([failed, {t: now - 400, what: 'retry_skip', detail: 'busy'}], now)).toBeNull();
    expect(missedStart([failed, {t: now - 400, what: 'retry_skip', detail: 'undocked'}], now)?.what).toBe('retry_skip');
    expect(missedStart([failed, {t: now - 400, what: 'retry_skip', detail: 'emergency'}], now)?.what).toBe('retry_skip');
  });
});

describe('starts by hand', () => {
  it('in the log, with the time it goes home at', () => {
    expect(scheduleLogLine({t: 0, what: 'started_by_hand', detail: '19:00'})).toBe('Started by hand, goes home at 19:00');
    expect(scheduleLogLine({t: 0, what: 'started_by_hand'})).toBe('Started by hand');
    expect(scheduleLogLine({t: 0, what: 'stopped_hand'})).toBe('Sent home, end time for starts by hand reached');
    expect(logTone({what: 'started_by_hand'})).toBeNull();
  });
  it('a failed start of the schedule seen to by one', () => {
    const now = 1_790_890_000;
    const failed = {t: now - 600, what: 'start_failed', detail: 'undock', more: 'path_failed', at: '17:40'};
    expect(missedStart([failed], now)?.what).toBe('start_failed');
    expect(missedStart([failed, {t: now - 60, what: 'started_by_hand'}], now)).toBeNull();
  });
  it('their time saved and read, none without it', () => {
    const s = {...schedule([]), handStop: '19:00'};
    expect(serializeSchedule(s)).toContain('\nhandstop 19:00\n');
    expect(parseSchedule(serializeSchedule(s)).handStop).toBe('19:00');
    expect(serializeSchedule(schedule([]))).not.toContain('handstop');
    expect(parseSchedule('handstop 9:00').handStop).toBeUndefined();
  });
});

describe('who started a run', () => {
  const log = [
    {t: 1000, what: 'started', detail: '90', at: '17:40'},
    {t: 1190, what: 'start_retry', detail: '2', at: '17:40'},
    {t: 5000, what: 'started_by_hand', detail: '19:00'},
    {t: 9000, what: 'leftovers_started', detail: '3.2'},
  ];
  it('the line logged right before it left, or right after for one by hand', () => {
    expect(startedBy(1003, log)).toBe('Started by the schedule');
    expect(startedBy(1192, log)).toBe('Started again by the schedule, undocking had failed');
    expect(startedBy(4998, log)).toBe('Started by hand');
    expect(startedBy(9010, log)).toBe('Started by MowBite for the leftovers');
  });
  it('nothing without one that fits: carried on after charging, the button, a log too old', () => {
    expect(startedBy(3000, log)).toBeNull();
    expect(startedBy(900, log)).toBeNull();
    expect(startedBy(1003, [])).toBeNull();
  });
});

describe('when the run going on goes home', () => {
  it('read from the container, an older one answers with the schedule', () => {
    expect(parseRunStop('1790900000 hand\n')).toEqual({at: 1790900000, why: 'hand'});
    expect(parseRunStop('1790900000 dark')).toEqual({at: 1790900000, why: 'dark'});
    expect(parseRunStop('')).toBeNull();
    expect(parseRunStop('enabled 1\nminbattery 80\n')).toBeNull();
  });
  it('on the dashboard, at sunset said as such', () => {
    const at = 1_790_900_000;
    expect(runStopText({at, why: 'end'})).toBe(`goes home at ${clock(at)}`);
    expect(runStopText({at, why: 'hand'})).toBe(`goes home at ${clock(at)}`);
    expect(runStopText({at, why: 'dark'})).toBe(`goes home at sunset, ${clock(at)}`);
  });
});

describe('the words the scheduler logs', () => {
  const SH = readFileSync(join(__dirname, '../../docker/scheduler.sh'), 'utf8');
  // what weather_skip says: forecast, cold
  const weatherWords = () => {
    const body = SH.slice(SH.indexOf('weather_skip() {'), SH.indexOf('\n}\n', SH.indexOf('weather_skip() {')));
    return [...body.matchAll(/echo "?([a-z_]+)/g)].map((m) => m[1]);
  };
  it('each has a text', () => {
    const sh = SH.split('\n')
      .filter((l) => !l.trim().startsWith('#'))
      .join('\n');
    const words = new Set([...sh.matchAll(/\bs?log "?([a-z_]+)\b/g)].map((m) => m[1]));
    // stopped_$why: end, dark, hand
    for (const why of ['end', 'dark', 'hand']) words.add(`stopped_${why}`);
    words.delete('stopped_');
    // skip_$weather: forecast, cold
    for (const w of weatherWords()) words.add(`skip_${w}`);
    words.delete('skip_');
    // with their own texts by the detail
    const own = ['leftovers_skip', 'retry_skip', 'started_by_hand'];
    const missing = [...words].filter((w) => !SCHEDULE_LOG_TEXT[w] && !own.includes(w));
    expect(missing).toEqual([]);
    expect(words.size).toBeGreaterThan(30);
  });
  it('each reason not to start again too', () => {
    const body = SH.slice(SH.indexOf('no_retry() {'), SH.indexOf('\n}\n', SH.indexOf('no_retry() {')));
    const why = [...body.matchAll(/echo "?([a-z_]+)[ ";]/g)].map((m) => m[1]);
    expect(why).toContain('clock');
    expect(why).toContain('battery');
    // the weather's words, and the start that couldn't be stored
    for (const w of [...why, ...weatherWords(), 'storage'])
      expect(scheduleLogLine({t: 0, what: 'retry_skip', detail: w, more: '5'}), w).not.toBe('Not started again');
  });
  it('each reason not to mow the leftovers too', () => {
    const body = SH.slice(SH.indexOf('leftovers_after() {'), SH.indexOf('\n}\n', SH.indexOf('leftovers_after() {')));
    const why = [...body.matchAll(/log leftovers_skip ([a-z_]+)/g)].map((m) => m[1]);
    expect(why).toContain('undocked');
    for (const w of [...why, ...weatherWords()])
      expect(scheduleLogLine({t: 0, what: 'leftovers_skip', detail: w, more: '5'}), w).not.toBe("Leftovers not mowed, the mower wasn't ready");
  });
  it('says when the weather didn\'t come', () => {
    for (const w of weatherWords()) expect(scheduleLogLine({t: 0, what: 'weather_unknown', detail: w})).not.toBe('No weather came, started without it');
  });
  it('takes the mower for docked at the voltage the app does', () => {
    const sh = readFileSync(join(__dirname, '../../docker/openmower.sh'), 'utf8');
    expect(Number(/^DOCKED_VOLTAGE=(\S+)$/m.exec(sh)?.[1])).toBe(DOCKED_VOLTAGE);
  });
});

describe("MowBite OS's own schedule", () => {
  const answer = (version: number) => ({
    schema: 1,
    version,
    available: true,
    reason: null,
    clock_ok: false,
    clock_reason: 'clock_jump',
    next_start: null,
    schedule: {
      enabled: 1,
      min_battery: 60,
      skip_rain: 1,
      skip_forecast: 0,
      forecast_hours: 2,
      skip_cold: 1,
      min_temp: 8,
      tz: 'CET-1CEST,M3.5.0,M10.5.0/3',
      plans: [
        {days: [1, 3], time: '09:00', areas: ['a'], end: '12:00', dark: 0, sunset: 1, fresh: 0, angle_offset_deg: 90},
        {days: [6], time: '14:00', dark: 1, sunset: 0, fresh: 1},
      ],
      pause: {until: '2026-11-20', areas: 'all' as const},
    },
    sun: {rise: Date.UTC(2026, 10, 13, 6, 30) / 1000, set: Date.UTC(2026, 10, 13, 15, 40) / 1000},
  });

  it('reads it in the app\'s fields and writes it back the same', () => {
    const s = fromOs(answer(3));
    expect(s.plans).toEqual([
      {days: [1, 3], time: '09:00', areas: ['a'], end: '12:00', sunset: true, angle: 90},
      {days: [6], time: '14:00', areas: [], dark: true, fresh: true},
    ]);
    expect(s).toMatchObject({enabled: true, minBattery: 60, skipRain: true, skipForecast: false, skipCold: true, minTemp: 8});
    expect(s.os).toEqual({available: true, reason: null, clockReason: 'clock_jump', sun: answer(3).sun});
    // not while the map of an older backup waits to be confirmed (api 58)
    expect(fromOs({...answer(3), available: false, reason: 'data_rollback'}).os).toMatchObject({available: false, reason: 'data_rollback'});
    const back = toOs(s);
    expect(back).toEqual({...answer(3).schedule, plans: [answer(3).schedule.plans[0], {...answer(3).schedule.plans[1], areas: []}]});
    // its sun by the schedule's clock
    expect(osSun(s)).toEqual({rise: '07:30', set: '16:40'});
  });

  it('asks the OS once it offers schedule.get and names the version it read when it saves', async () => {
    vi.mocked(rpcMethods).mockResolvedValue(new Set(['schedule.get', 'schedule.set', 'schedule.log']));
    const call = vi.mocked(callRpc);
    call.mockImplementation(async (method: string) =>
      method === 'schedule.log'
        ? {entries: [{t: 1, what: 'skip_clock', detail: 'never_synced', more: null, at: '09:00'}, {t: 2, what: 'started', detail: 85, more: null, at: null}]}
        : answer(method === 'schedule.set' ? 8 : 7),
    );
    try {
      const s = await loadSchedule(true);
      adoptSchedule(s);
      expect(s?.os?.clockReason).toBe('clock_jump');
      await saveSchedule({...s!, enabled: false});
      expect(call).toHaveBeenLastCalledWith('schedule.set', {schedule: expect.objectContaining({enabled: 0}), version: 7});
      // newest first, numbers as words
      expect(await loadScheduleLog()).toEqual([
        {t: 2, what: 'started', detail: '85'},
        {t: 1, what: 'skip_clock', detail: 'never_synced', at: '09:00'},
      ]);
      expect(changedElsewhere(new RpcError('schedule.set', -32001, 'version'))).toBe(true);
    } finally {
      vi.mocked(rpcMethods).mockResolvedValue(null);
      call.mockReset();
    }
  });

  it("doesn't fall back to the container's CGI while rpc.methods has not answered", async () => {
    vi.mocked(methodsUnknown).mockReturnValue(true);
    const fetchMock = vi.fn(async () => new Response('', {status: 404}));
    vi.stubGlobal('fetch', fetchMock);
    try {
      expect(await loadSchedule(true)).not.toBeNull();
      expect(await loadScheduleLog()).toEqual(expect.any(Array));
      await expect(saveSchedule(schedule([plan([1], '09:00')]))).rejects.toThrow();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.mocked(methodsUnknown).mockReturnValue(false);
      vi.unstubAllGlobals();
    }
  });

  it("names the version of the stand the page shows, not of an answer it didn't take", async () => {
    vi.mocked(rpcMethods).mockResolvedValue(new Set(['schedule.get', 'schedule.set', 'schedule.log']));
    const call = vi.mocked(callRpc);
    let version = 1;
    call.mockImplementation(async (method: string) => answer(method === 'schedule.set' ? 3 : version));
    try {
      const shown = await loadSchedule(true);
      adoptSchedule(shown);
      // another phone saved meanwhile, the page asks again but drops the answer (a change was made here)
      version = 2;
      await loadSchedule(true);
      await saveSchedule({...shown!, enabled: false});
      expect(call).toHaveBeenLastCalledWith('schedule.set', {schedule: expect.objectContaining({enabled: 0}), version: 1});
    } finally {
      vi.mocked(rpcMethods).mockResolvedValue(null);
      call.mockReset();
    }
  });

  it("says which line the container didn't take and keeps what it has", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad pause\n', {status: 400, headers: {'content-type': 'text/plain'}})));
    try {
      const e = await saveSchedule(schedule([plan([1], '09:00')])).catch((x) => x);
      expect(e).toBeInstanceOf(ScheduleRefused);
      expect(refusedText(e)).toBe("The mower didn't accept the schedule, it can't read a pause in it. Nothing was changed, this is the schedule on the mower.");
      expect(refusedText(new ScheduleRefused('no tz'))).toMatch(/time zone was missing/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names the version of the container\'s schedule it read, and a save on another one is turned down', async () => {
    const posts: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          posts.push(url);
          return new Response('changed', {status: 409});
        }
        return new Response('enabled 1\n', {headers: {'content-type': 'text/plain', 'x-schedule-version': '1234'}});
      }),
    );
    try {
      const s = await loadSchedule(true);
      adoptSchedule(s);
      const e = await saveSchedule(s!).catch((x) => x);
      expect(posts[0]).toMatch(/\?v=1234$/);
      expect(changedElsewhere(e)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the version with a schedule loaded before, for a page that starts from it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) =>
        init?.method === 'POST' ? new Response('changed', {status: 409}) : new Response('enabled 1\n', {headers: {'content-type': 'text/plain', 'x-schedule-version': '3333'}}),
      ),
    );
    try {
      await loadSchedule(true);
      adoptSchedule(cachedSchedule());
      await saveSchedule(cachedSchedule()!).catch(() => {});
      expect(vi.mocked(fetch)).toHaveBeenLastCalledWith(expect.stringMatching(/\?v=3333$/), expect.anything());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("names the version of the container's schedule the page shows, not of an answer it dropped", async () => {
    const posts: string[] = [];
    let version = '1111';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          posts.push(url);
          return new Response('changed', {status: 409});
        }
        return new Response('enabled 1\n', {headers: {'content-type': 'text/plain', 'x-schedule-version': version}});
      }),
    );
    try {
      const shown = await loadSchedule(true);
      adoptSchedule(shown);
      version = '2222';
      await loadSchedule(true);
      await saveSchedule(shown!).catch(() => {});
      expect(posts[0]).toMatch(/\?v=1111$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('says the words of its log', () => {
    expect(scheduleLogLine({t: 0, what: 'skip_clock', detail: 'gnss_mismatch'})).toBe("Not started: the mower's clock doesn't match the GPS time");
    expect(scheduleLogLine({t: 0, what: 'start_refused', detail: 'CLOCK_UNSAFE', more: 'never_synced'})).toBe(
      "Not started, the mower turned it down: the mower's clock was never set",
    );
    expect(scheduleLogLine({t: 0, what: 'start_failed', detail: 'UNDOCKING_FAILED'})).toBe('Not started: Leaving the dock failed');
    expect(scheduleLogLine({t: 0, what: 'start_failed', detail: 'timeout'})).toBe("Not started, the mower didn't get going");
    expect(scheduleLogLine({t: 0, what: 'start_canceled', detail: 'undocked'})).toBe('Scheduled start canceled, the mower left the dock');
    expect(scheduleLogLine({t: 0, what: 'weather_unknown', detail: 'cold'})).toBe('No temperature came, started without it');
    expect(logTone({what: 'start_canceled', detail: 'rpc'})).toBeNull();
    expect(logTone({what: 'start_canceled', detail: 'emergency'})).toBe('bad');
    expect(logTone({what: 'skip_not_docked'})).toBe('bad');
  });

  it('leaves a start canceled by hand alone', () => {
    const now = 1_800_000_000;
    expect(missedStart([{t: now - 60, what: 'start_canceled', detail: 'rpc'}], now)).toBeNull();
    expect(missedStart([{t: now - 60, what: 'start_canceled', detail: 'emergency'}], now)?.what).toBe('start_canceled');
  });

  it('says whether the next start would go', () => {
    expect(readyText({ok: true, reason: null})).toBe('Ready to start right now');
    expect(readyText({ok: false, reason: 'skip_not_docked'})).toBe('Not ready to start right now: not in the dock');
    expect(readyText({ok: false, reason: 'skip_something_new'})).toBe('Not ready to start right now: skip something new');
  });
});

describe('a time zone in other words', () => {
  it('reads one with names in letters, the switches at 2:00 when it says no time', () => {
    process.env.TZ = 'Asia/Tokyo';
    try {
      for (const tz of ['CET-1CEST,M3.5.0,M10.5.0/3', 'CET-1CEST-2,M3.5.0/2,M10.5.0/3']) {
        expect(tzOffset(tz, new Date(Date.UTC(2026, 0, 15))), tz).toBe(60);
        expect(tzOffset(tz, new Date(Date.UTC(2026, 6, 15))), tz).toBe(120);
        // the last sunday of march, 02:00 by the clock is 01:00 UTC
        expect(tzOffset(tz, new Date(Date.UTC(2026, 2, 29, 0, 59))), tz).toBe(60);
        expect(tzOffset(tz, new Date(Date.UTC(2026, 2, 29, 1, 0))), tz).toBe(120);
        expect(tzUnreadable(tz)).toBe(false);
      }
      expect(tzOffset('EST5', new Date(Date.UTC(2026, 6, 15)))).toBe(-300);
    } finally {
      process.env.TZ = 'Europe/Berlin';
    }
  });

  it("is marked when it can't be read, not when there's none", () => {
    expect(tzUnreadable('Europe/Berlin')).toBe(true);
    expect(tzUnreadable(posixTz())).toBe(false);
    expect(tzUnreadable(undefined)).toBe(false);
  });
});

describe('the days of a start time', () => {
  it('go on and off, the last one stays', () => {
    expect(toggleDay([1, 3], 5)).toEqual([1, 3, 5]);
    expect(toggleDay([1, 3], 3)).toEqual([1]);
    expect(toggleDay([3], 3)).toBeNull();
  });
});

describe('saving from the schedule page', () => {
  const os = new Set(['schedule.get', 'schedule.set']);
  const answer = (s: Schedule) => ({version: 1, available: true, clock_ok: true, clock_reason: null, schedule: toOs(s), sun: null});

  it('is done once the last change is through', async () => {
    vi.mocked(rpcMethods).mockResolvedValue(os);
    const call = vi.mocked(callRpc);
    call.mockResolvedValue(answer(schedule([])));
    const done = vi.fn();
    const save = scheduleSaver(done);
    try {
      const first = save(schedule([plan([1], '09:00')]));
      const last = save(schedule([plan([2], '09:00')]));
      await Promise.all([first, last]);
      expect(done).toHaveBeenCalledTimes(1);
    } finally {
      vi.mocked(rpcMethods).mockResolvedValue(null);
      call.mockReset();
    }
  });

  it('is done after a failed one too, which still fails', async () => {
    vi.mocked(rpcMethods).mockResolvedValue(os);
    const call = vi.mocked(callRpc);
    call.mockRejectedValue(new Error('gone'));
    const done = vi.fn();
    try {
      await expect(scheduleSaver(done)(schedule([]))).rejects.toThrow('gone');
      expect(done).toHaveBeenCalledTimes(1);
    } finally {
      vi.mocked(rpcMethods).mockResolvedValue(null);
      call.mockReset();
    }
  });

  it('keeps what it shows when the mower has the same', () => {
    const shown = schedule([plan([5, 1], '09:00')]);
    const mower = parseSchedule(serializeSchedule(shown, {lat: 52.25, lon: 10.56}));
    expect(sameSchedule(shown, mower)).toBe(true);
    expect(sameSchedule(shown, {...mower, minBattery: 60})).toBe(false);
    expect(sameSchedule(shown, {...mower, more: ['robot nx60i']})).toBe(false);
  });
});

describe('a start time deleted and put back', () => {
  const [a, b, c] = [plan([1], '09:00'), {...plan([2, 4], '10:00', ['x']), end: '12:00', fresh: true, angle: 45, more: ['speed=2']}, plan([5], '11:00')];
  const before = schedule([a, b, c]);
  const {schedule: rest, removed} = removePlan(before, 1);

  it('comes back as it was, where it was', () => {
    expect(rest.plans).toEqual([a, c]);
    expect(restorePlan(rest, removed)).toEqual(before);
  });

  it('leaves what another phone changed meanwhile', () => {
    const now = {...rest, enabled: false, minBattery: 20, pause: {until: '2026-12-31', areas: 'all' as const}, plans: [{...a, time: '08:00'}]};
    expect(restorePlan(now, removed)).toEqual({...now, plans: [{...a, time: '08:00'}, b]});
  });

  it("isn't put in twice, one of two alike comes back all the same", () => {
    const there = parseSchedule(serializeSchedule(before));
    expect(restorePlan(there, removed)).toBe(there);
    const twins = removePlan(schedule([a, {...a}]), 0);
    expect(restorePlan(twins.schedule, twins.removed).plans).toEqual([a, a]);
    expect(restorePlan(schedule([a, a]), twins.removed).plans).toHaveLength(2);
  });

  it('asks the mower, without an answer it fails instead of giving the last one', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('enabled 1\n', {headers: {'content-type': 'text/plain'}})));
    try {
      expect((await askSchedule())?.enabled).toBe(true);
      vi.mocked(fetch).mockResolvedValue(new Response('', {status: 502}));
      await expect(askSchedule()).rejects.toThrow('502');
      vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'));
      await expect(askSchedule()).rejects.toThrow('Failed to fetch');
      expect((await loadSchedule(true))?.enabled).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
