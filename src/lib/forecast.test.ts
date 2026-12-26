import {afterEach, describe, expect, it, vi} from 'vitest';
import {readWeather, type Weather} from '@/hooks/useWeather';
import {clock} from './dates';
import {amount, chance, dayHours, dayName, hourName, nextHours, outlook, wetText, whole} from './forecast';

process.env.TZ = 'Europe/Berlin';

const H = 3600;
// midnight in Berlin, a Friday
const start = 1798153200;
// 7 days, asked at an hour of the first, all dry but these hours: hour -> its values
const read = (hour: number, current: object = {}, wet: Record<number, object> = {}) => {
  const time = Array.from({length: 168}, (_, i) => start + i * H);
  const column = (name: string, dry: number) => time.map((_, i) => (wet[i] as Record<string, number>)?.[name] ?? dry);
  return readWeather(
    {
      current: {temperature_2m: 5, weather_code: 3, is_day: 1, precipitation: 0, ...current},
      hourly: {time, weather_code: column('weather_code', 3), precipitation: column('precipitation', 0), snowfall: column('snowfall', 0)},
      daily: {time: Array.from({length: 7}, (_, i) => start + i * 24 * H), temperature_2m_max: [8], temperature_2m_min: [2]},
    },
    start + hour * H,
  );
};
const rain = {precipitation: 1};
const snow = {precipitation: 1, snowfall: 0.7, weather_code: 73};
const at = (hour: number) => clock(start + hour * H);

describe('the line at the top', () => {
  it('says rain or snow, now, soon or from when within 6 hours', () => {
    const text = (w: Partial<Weather>) => wetText({at: start, raining: false, snowing: false, ...w} as Weather);
    const next = (hours: number, snow: boolean) => ({next: {at: start + hours * H, snow, soon: hours < 0.5}});
    expect([text({raining: true}), text({snowing: true})]).toEqual(['Raining', 'Snowing']);
    expect([text(next(0.3, false)), text(next(0.3, true))]).toEqual(['Rain soon', 'Snow soon']);
    expect([text(next(3, false)), text(next(3, true))]).toEqual([`Rain from around ${at(3)}`, `Snow from around ${at(3)}`]);
    expect([text({}), text(next(7, false))]).toEqual([null, null]);
  });
});

describe('how long the weather stays', () => {
  const both = (w: Weather) => [wetText(w), outlook(w)];

  it('names the time the line at the top does', () => {
    expect(both(read(12.4, {}, {15: rain}))).toEqual([`Rain from around ${at(15)}`, `Dry until around ${at(15)}`]);
    expect(both(read(12.4, {}, {15: snow}))).toEqual([`Snow from around ${at(15)}`, `Dry until around ${at(15)}`]);
    expect(both(read(12.4, {precipitation: 1}, {12: rain, 13: rain}))).toEqual(['Raining', `Rain until around ${at(14)}`]);
    expect(both(read(12.4, {weather_code: 73}, {12: snow}))).toEqual(['Snowing', `Snow until around ${at(13)}`]);
  });

  it('names the day from tomorrow on', () => {
    expect(outlook(read(12, {}, {[24 + 15]: rain}))).toBe(`Dry until tomorrow around ${at(15)}`);
    expect(outlook(read(12, {}, {[2 * 24 + 16]: rain}))).toBe(`Dry until Sunday around ${at(16)}`);
    expect(outlook(read(12))).toBe('Dry for the next 7 days');
  });

  it('says the same as the top where there is no time ahead', () => {
    // the hour going on is wet already
    expect(both(read(12.4, {}, {12: rain}))).toEqual(['Rain soon', 'Rain soon']);
    const always = Object.fromEntries(Array.from({length: 168}, (_, i) => [i, rain]));
    expect(both(read(12.4, {precipitation: 1}, always))).toEqual(['Raining', 'Raining']);
  });
});

describe('the hours shown', () => {
  it('are the one going on as it is now and the 23 after it', () => {
    const w = read(12.4, {temperature_2m: 11, weather_code: 61});
    const hours = nextHours(w);
    expect(hours.map((h) => (h.at - start) / H)).toEqual(Array.from({length: 24}, (_, i) => 12 + i));
    expect(hours[0]).toMatchObject({temp: 11, code: 61});
    expect(hours[1]).toMatchObject({temp: 0, code: 3});
    // a new day by its name
    expect(hours.flatMap((_, i) => (hourName(w.days, hours, i).day ? [[i, hourName(w.days, hours, i).text]] : []))).toEqual([[12, 'Sat']]);
    expect(hourName(w.days, hours, 1)).toEqual({text: '13', day: false});
  });

  it('are those of a day from its midnight to the next', () => {
    const w = read(12.4);
    for (let i = 0; i < 7; i++) expect(dayHours(w, i).map((h) => (h.at - start) / H - i * 24)).toEqual(Array.from({length: 24}, (_, n) => n));
    // a short one, the clocks go forward
    const short = {...w, days: w.days.map((d, i) => (i > 2 ? {...d, at: d.at - H} : d))};
    expect([1, 2, 3].map((i) => dayHours(short, i).length)).toEqual([24, 23, 24]);
    expect(hourName(w.days, dayHours(w, 1), 0)).toEqual({text: '00', day: false});
  });

  describe('on a phone in another time zone', () => {
    afterEach(() => {
      process.env.TZ = 'Europe/Berlin';
      vi.resetModules();
    });

    it.each([
      ['America/Los_Angeles', '15'],
      ['Asia/Kolkata', '04:30'],
      ['Asia/Tokyo', '08'],
    ])('%s: the days of the garden, the hours by its own clock', async (zone, midnight) => {
      process.env.TZ = zone;
      vi.resetModules();
      const there = await import('./forecast');
      const w = read(12);
      expect(w.days.map((_, i) => there.dayName(w.days, i, true))).toEqual(['Today', 'Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']);
      expect(there.hourName(w.days, there.dayHours(w, 1), 0)).toEqual({text: midnight, day: false});
      expect(there.hourName(w.days, there.nextHours(w), 12)).toEqual({text: 'Sat', day: true});
    });
  });
});

it('leaves out next to no rain, gives snow in cm', () => {
  expect([19, 20, 95].map((percent) => chance({percent}))).toEqual(['', '20\u2009%', '95\u2009%']);
  expect(amount({code: 61, mm: 0.05, snow: 0})).toBe('');
  expect(amount({code: 61, mm: 1.4, snow: 0})).toBe('1.4\u2009mm');
  expect(amount({code: 95, mm: 11, snow: 0})).toBe('11\u2009mm');
  expect(amount({code: 73, mm: 0.7, snow: 0.49})).toBe('0.5\u2009cm');
  expect(amount({code: 73, mm: 0.7, snow: 0})).toBe('');
});

it('has no minus zero', () => {
  expect([-0.4, 0.4, -0.6, 10.5].map(whole)).toEqual(['0', '0', '-1', '11']);
});

it('names today and the weekdays, short by a day in a list', () => {
  const {days} = read(12);
  expect([dayName(days, 0), dayName(days, 1), dayName(days, 1, true)]).toEqual(['Today', 'Sat', 'Saturday']);
});
