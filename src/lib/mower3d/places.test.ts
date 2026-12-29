import {describe, expect, it} from 'vitest';
import {MOWERS} from './mowers';
import {aroundModel, labelSpots, outlineOf, placeOf} from './places';

const fact = (key: string, warn?: boolean) => ({key, label: key, value: key, warn});
const TEMPS = ['om_mow_motor_temp', 'om_left_esc_temp', 'om_right_esc_temp', 'battery_temp'];
const keys = (list: {key: string}[]) => list.map((f) => f.key);

describe('the values round the model', () => {
  it('has the temperatures next to their parts, the rest in rows under it', () => {
    const a = aroundModel(['gps', 'speed', 'rpm', 'progress', 'battery', 'wifi'].map((k) => fact(k)), TEMPS.map((k) => fact(k)));
    expect(keys(a.left)).toEqual(['om_right_esc_temp', 'om_mow_motor_temp']);
    expect(keys(a.right)).toEqual(['battery_temp', 'om_left_esc_temp']);
    expect([a.gps?.key, a.speed?.key, a.rpm?.key]).toEqual(['gps', 'speed', 'rpm']);
    expect(keys(a.facts)).toEqual(['progress', 'battery', 'wifi']);
    expect(a.temps).toEqual([]);
  });

  it('keeps the corners for its parts when there are more temperatures', () => {
    const a = aroundModel([], ['sys_cpu_temp', ...TEMPS].map((k) => fact(k)));
    expect(keys(a.temps)).toEqual(['sys_cpu_temp']);
  });

  it('has the temperature of an NX\'s mow ESC beside it, in the corner that is free without one of the battery', () => {
    const a = aroundModel([fact('battery'), fact('wifi')], ['om_mow_motor_temp', 'om_mow_esc_temp', 'om_left_esc_temp', 'om_right_esc_temp'].map((k) => fact(k)));
    expect(keys(a.right)).toEqual(['om_mow_esc_temp', 'om_left_esc_temp']);
    expect(placeOf(MOWERS.nx, 'om_mow_esc_temp')).toEqual([0.1, 0, 0.2]);
    expect(placeOf(MOWERS.tron, 'om_mow_esc_temp')).toBeUndefined();
  });

  it('has every place on or in the mower itself', () => {
    for (const mower of Object.values(MOWERS)) {
      const box = outlineOf(mower);
      const [ahead, side] = [0, 1].map((k) => box.map((p) => p[k]));
      for (const [x, y, z] of [...Object.values(mower.place), ...Object.values(mower.sensorAt ?? {})]) {
        expect(x).toBeGreaterThan(Math.min(...ahead));
        expect(x).toBeLessThan(Math.max(...ahead));
        expect(Math.abs(y)).toBeLessThanOrEqual(Math.max(...side));
        expect(z).toBeLessThan(mower.height + 0.05);
      }
    }
  });

  it('gives a warning a place before a value without one', () => {
    const a = aroundModel([fact('battery'), fact('wifi', true)], TEMPS.map((k) => fact(k)));
    expect(keys([...a.left, ...a.right])).toContain('wifi');
    expect(keys(a.temps)).toEqual(['battery_temp']);
    expect(keys(a.facts)).toEqual(['battery']);
  });

  it('moves the others up when the temperatures are off', () => {
    const a = aroundModel([fact('battery'), fact('wifi')], [fact('om_left_esc_temp')]);
    expect(keys(a.left)).toEqual(['battery', 'wifi']);
    expect(keys(a.right)).toEqual(['om_left_esc_temp']);
    expect(a.facts).toEqual([]);
  });

  it('never loses one, whatever warns', () => {
    const all = ['battery', 'wifi', 'progress', 'charging', 'rain'];
    for (let bits = 0; bits < 2 ** (all.length + TEMPS.length); bits++) {
      const f = all.map((k, i) => fact(k, !!(bits & (1 << i))));
      const t = [...TEMPS, 'sys_cpu_temp'].map((k, i) => fact(k, !!(bits & (1 << (all.length + i)))));
      const a = aroundModel(f, t);
      expect(keys([...a.left, ...a.right, ...a.facts, ...a.temps]).sort()).toEqual(keys([...f, ...t]).sort());
    }
  });
});

describe('the labels of the 3D view', () => {
  const label = (x: number, y: number) => ({at: [x, y] as [number, number], width: 100, height: 40});
  it('stand at the edges, the higher part above', () => {
    const spots = labelSpots([label(300, 300), label(100, 400), label(120, 200), label(280, 250)], 400, 600, 260);
    expect(spots.map(([x]) => x)).toEqual([288, 12, 12, 288]);
    expect(spots[2][1]).toBeLessThan(spots[1][1]);
    expect(spots[3][1]).toBeLessThan(spots[0][1]);
  });
  it('a single one stands over its part, inside the picture and above the mower', () => {
    expect(labelSpots([label(200, 300)], 400, 600, 260)).toEqual([[150, 180]]);
    expect(labelSpots([label(395, 50)], 400, 600, 260)).toEqual([[288, 104]]);
    expect(labelSpots([label(600, 400)], 1200, 700, 210)).toEqual([[550, 156]]);
  });
});
