import {describe, expect, it} from 'vitest';
import {entriesIn, perBladeHour, reasonsOf, stopReasonText, type StopWeek} from './stops';

const week = (reasons: StopWeek['reasons'], blade_h = 2): StopWeek => ({
  week: '2026-W48',
  start: 0,
  stops: reasons.reduce((n, r) => n + r.count, 0),
  unexplained: 0,
  standstills: 0,
  blade_h,
  reasons,
});

describe('the stop book', () => {
  it('names the reason of the event behind a stop, an emergency by its bit', () => {
    expect(stopReasonText('DOCKING/RAIN')).toBe('rain');
    expect(stopReasonText('EMERGENCY/COLLISION')).toBe('emergency stop: bumper');
    expect(stopReasonText('EMERGENCY/BIT_30')).toBe('emergency stop: bit 30');
    expect(stopReasonText('UNKNOWN')).toBe('no event gave the reason');
    expect(stopReasonText('STANDSTILL')).toBe('stood still while working');
    expect(stopReasonText('MARK')).toBe('marked by you');
    expect(stopReasonText('UNDOCKING_FAILED')).toBe('leaving the dock failed');
  });

  it('adds up the reasons of all weeks, most first', () => {
    const a = week([{reason: 'DOCKING/RAIN', class: 'cause', count: 1}, {reason: 'UNKNOWN', class: 'symptom', count: 1}]);
    const b = week([{reason: 'UNKNOWN', class: 'symptom', count: 2}]);
    expect(reasonsOf([a, b])).toEqual([
      {reason: 'UNKNOWN', class: 'symptom', count: 3},
      {reason: 'DOCKING/RAIN', class: 'cause', count: 1},
    ]);
    expect(a.reasons[1].count).toBe(1);
  });

  it('counts stops per blade hour, none for a week without mowing', () => {
    expect(perBladeHour(week([{reason: 'UNKNOWN', class: 'symptom', count: 3}], 1.5))).toBe(2);
    expect(perBladeHour(week([{reason: 'UNKNOWN', class: 'symptom', count: 1}], 0))).toBeNull();
  });

  it('counts what deleting takes away: stops, standstills and marks without a stop', () => {
    const a = {...week([{reason: 'UNKNOWN', class: 'symptom', count: 2}]), standstills: 3};
    const b = {...week([{reason: 'DOCKING/RAIN', class: 'cause', count: 1}]), reasons: [{reason: 'MARK', class: 'symptom' as const, count: 4}]};
    expect(entriesIn([a, b])).toBe(2 + 3 + 1 + 4);
    expect(entriesIn([])).toBe(0);
  });
});
