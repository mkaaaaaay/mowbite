import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {BLADE_AWAY_MS} from './blade';
import {BladeKeep, KEEP_EVERY_MS, keepId} from './bladeKeep';

const T = 1_000_000;
const ID = 'aaaaaaaa-0001';
// switched on at T, confirmed right after
function on(): BladeKeep {
  const k = new BladeKeep();
  k.start(ID, T);
  k.told('on');
  return k;
}

describe('the page that switched the blade on says it is there', () => {
  it('goes on as long as the blade is on and the page current', () => {
    const k = on();
    for (let s = 1; s <= 100; s++) expect(k.due(T + s * KEEP_EVERY_MS, true)).toBe(ID);
  });

  it('says nothing before a start', () => {
    expect(new BladeKeep().due(T, true)).toBeNull();
  });

  it('pauses while it is not current, for 6 s at most, then never again for that id', () => {
    const k = on();
    k.due(T + 1000, true);
    for (let s = 2; s <= 6; s++) expect(k.due(T + s * 1000, false)).toBeNull();
    expect(k.due(T + 1000 + BLADE_AWAY_MS, true)).toBe(ID);
    for (let s = 8; s <= 14; s++) k.due(T + s * 1000, false);
    expect(k.due(T + 14_000, true)).toBeNull();
    expect(k.due(T + 15_000, true)).toBeNull();
    expect(k.running).toBe(false);
  });

  it('a page that stood still that long is over too, and one whose clock was set back', () => {
    expect(on().due(T + BLADE_AWAY_MS + 1, true)).toBeNull();
    expect(on().due(T - 5000, true)).toBeNull();
  });

  it('ends with the off the mower tells, not with a list that says nothing', () => {
    const k = on();
    k.told(null);
    expect(k.due(T + 1000, true)).toBe(ID);
    k.told('off');
    expect(k.due(T + 2000, true)).toBeNull();
    k.told('on');
    expect(k.due(T + 3000, true)).toBeNull();
  });

  it('an off from before the start does not end it, a start not confirmed for 5 s does', () => {
    const k = new BladeKeep();
    k.start(ID, T);
    k.told('off');
    for (let s = 1; s <= 5; s++) expect(k.due(T + s * 1000, true)).toBe(ID);
    expect(k.due(T + 6000, true)).toBeNull();
    k.told('on');
    expect(k.due(T + 7000, true)).toBeNull();
  });

  it('ends when stopped, a new start has its own id', () => {
    const k = on();
    k.stop();
    expect(k.due(T + 1000, true)).toBeNull();
    k.start('bbbbbbbb-0002', T + 2000);
    expect(k.due(T + 3000, true)).toBe('bbbbbbbb-0002');
  });
});

describe('what the container takes', () => {
  it('ids it knows as such, each its own', () => {
    const ids = Array.from({length: 50}, keepId);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9-]{8,36}$/);
    expect(new Set(ids).size).toBe(50);
  });

  it('waits as long as the app', () => {
    const awk = readFileSync('docker/bladewatch.awk', 'utf8');
    expect(awk).toContain(`if (!(WAIT > 0 && WAIT < ${BLADE_AWAY_MS / 1000})) WAIT = ${BLADE_AWAY_MS / 1000}`);
  });
});
