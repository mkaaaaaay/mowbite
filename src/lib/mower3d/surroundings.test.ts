import {describe, expect, it} from 'vitest';
import {easedLight, passing, STUDIO, surroundings, weatherLook, withRain} from './surroundings';

const CODES = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99];
const noon = {elevation: 50, azimuth: 180};

describe('the light and the weather', () => {
  it('is a number for every weather code at every height of the sun', () => {
    for (const code of CODES)
      for (const elevation of [-90, -14, -7, -2, 0, 3, 11, 32, 62, 90]) {
        const s = surroundings({elevation, azimuth: 123}, weatherLook(code));
        expect(Object.values(s).flat().every((x) => Number.isFinite(x) && x > -2)).toBe(true);
        expect(Math.hypot(...s.sun)).toBeCloseTo(1, 5);
      }
  });

  it('rains, snows and thunders by the code', () => {
    expect(weatherLook(63)).toMatchObject({rain: 0.75, snow: 0, clouds: 1});
    expect(weatherLook(73)).toMatchObject({rain: 0, snow: 0.75});
    expect(weatherLook(95).thunder).toBe(true);
    expect(weatherLook(0)).toEqual({clouds: 0, rain: 0, snow: 0, fog: 0, thunder: false});
  });

  it('rains with the rain sensor in dry weather, and no harder in the rain', () => {
    expect(withRain(weatherLook(0))).toMatchObject({rain: 0.4, clouds: 0.85});
    expect(withRain(weatherLook(65)).rain).toBe(1);
  });

  it('has a sun with a shadow by day, none at night or behind clouds', () => {
    expect(surroundings(noon).shadow).toBeGreaterThan(0.8);
    expect(surroundings({elevation: -10, azimuth: 0}).shadow).toBe(0);
    expect(surroundings({elevation: -10, azimuth: 0}).night).toBe(1);
    expect(surroundings(noon, weatherLook(3)).shadow).toBe(0);
  });

  it('puts the sun where it is and blows the wind away from where it comes', () => {
    const [x, y] = surroundings({elevation: 0, azimuth: 90}).sun;
    expect(x).toBeGreaterThan(0.9);
    expect(y).toBeCloseTo(0);
    // from the west to the east
    expect(surroundings(noon, undefined, 10, 270).windTo).toBe(0);
  });

  it('goes over to another light bit by bit, and clouds and a flash pass by', () => {
    const to = surroundings(noon);
    const there = easedLight(STUDIO, to, 1);
    expect(there).toMatchObject({shadow: to.shadow, exposure: to.exposure, windTo: to.windTo});
    there.sun.forEach((x, i) => expect(x).toBeCloseTo(to.sun[i]));
    expect(easedLight(STUDIO, to, 0.5).exposure).toBeCloseTo((STUDIO.exposure + to.exposure) / 2);
    expect(passing(to, weatherLook(0), 3)).toBe(to);
    expect(passing(to, weatherLook(2), 4).shadow).toBeLessThan(to.shadow);
    expect(passing(to, weatherLook(95), 12.05).sky[0]).toBeGreaterThan(to.sky[0] + 0.3);
  });
});
