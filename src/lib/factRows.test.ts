import {describe, expect, it} from 'vitest';
import {factFit, joinEscs, wholeRows, type Fact} from './factRows';

const fact = (key: string, label: string, value: string, more: Partial<Fact> = {}): Fact => ({key, label, value, ...more});
const temps = [
  fact('om_mow_motor_temp', 'Mow motor', '46 °C'),
  fact('om_mow_esc_temp', 'Mow ESC', '43 °C'),
  fact('om_left_esc_temp', 'Left ESC', '41 °C'),
  fact('om_right_esc_temp', 'Right ESC', '82 °C', {warn: true}),
];

describe("the rows of the overview's values", () => {
  it('goes by how much text fits, not by the width alone', () => {
    const digit = 8.7375;
    // the card's inside on a phone 412 px wide, on one of 360 and one of 320
    expect(factFit(342, digit)).toBe('full');
    expect(factFit(290, digit)).toBe('tight');
    expect(factFit(250, digit)).toBe('narrow');
    // the same with the text 1.3 times as big
    expect(factFit(342, digit * 1.3)).toBe('tight');
    expect(factFit(290, digit * 1.3)).toBe('narrow');
    // two columns with everything from 340 px on
    expect([factFit(339, digit), factFit(340, digit)]).toEqual(['tight', 'full']);
  });

  it('fills every row', () => {
    const items = [fact('gps', 'GPS', '2.0 cm · RTK fix'), fact('speed', 'Speed', '0.41 m/s'), fact('progress', 'Progress', '38 % · 14 min left', {wide: true}), fact('wifi', 'Wi-Fi', '-58 dBm · strong')];
    expect(wholeRows(items, 'full')).toEqual([false, false, true, true]);
    expect(wholeRows(items.slice(1), 'full')).toEqual([true, true, true]);
    expect(wholeRows(items, 'narrow')).toEqual([true, true, true, true]);
  });

  it('gives a long one the whole row of a tight card', () => {
    const items = [fact('charging', 'Charge current', '0.00 A'), fact('battery', 'Battery', '27.9 V'), fact('rain', 'Rain', 'detected')];
    expect(wholeRows(items, 'full')).toEqual([false, false, true]);
    expect(wholeRows(items, 'tight')).toEqual([true, false, false]);
  });

  it('puts both drive controllers in one row, each with its own warning', () => {
    const rows = joinEscs(temps);
    expect(rows.map((r) => r.key)).toEqual(['om_mow_motor_temp', 'om_mow_esc_temp', 'escs']);
    expect(rows[2].warn).toBeUndefined();
    expect(rows[2].parts?.map((p) => [p.label, p.value, !!p.warn])).toEqual([
      ['left', '41 °C', false],
      ['right', '82 °C', true],
    ]);
    // one of them hidden or not there: as it is
    expect(joinEscs(temps.slice(0, 3))).toEqual(temps.slice(0, 3));
  });
});
