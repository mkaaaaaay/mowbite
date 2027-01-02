import {beforeAll, describe, expect, it} from 'vitest';
import {filmOf} from '@/components/firmwareFilm';
import type {FirmwareJob} from '../firmware';
import {MOWERS} from './mowers';
import {BLUE, GREEN} from './play';
import {playFirmware, type FirmwareShown} from './playFirmware';
import type {Shot, StageMower} from './stage';
import {loaded} from './testModels';
import {isGreen, played} from './testStage';

let tron: StageMower;
beforeAll(async () => {
  tron = {mower: MOWERS.tron, models: await loaded('tron')};
});

const shown = (step: FirmwareShown['step'], more: Partial<FirmwareShown> = {}): FirmwareShown => ({step, board: 'cutter', percent: null, asks: false, ...more});
// how much of a board is bright (0..1), null for none
const written = ({picture: {things}}: Shot, mesh: string) => {
  const one = things.find((t) => t.mesh === mesh && t.scan);
  const half = MOWERS.tron.board as unknown as Record<string, {size: number[]}>;
  return one ? one.scan!.to / half[mesh].size[0] + 0.5 : null;
};

describe('the film of the firmware', () => {
  it('has the board bright as far as it is written, the last it said while it says nothing', () => {
    const go = played(playFirmware(tron));
    expect(written(go(shown('write'), 2), 'cutter')).toBeCloseTo(0);
    const some = go(shown('write', {percent: 45}), 2);
    expect(written(some, 'cutter')).toBeCloseTo(0.45);
    expect(['drive', 'rtk', 'main'].map((n) => written(some, n))).toEqual([null, null, null]);
    expect(written(go(shown('write'), 2), 'cutter')).toBeCloseTo(0.45);
    // a second attempt begins further back
    expect(written(go(shown('write', {percent: 10}), 2), 'cutter')).toBeCloseTo(0.1);
  });
  it('writes on none where nobody knows which', () => {
    const shot = played(playFirmware(tron))(shown('write', {board: null, percent: 45}), 2);
    expect([shot.picture.things, shot.inks]).toEqual([[], []]);
  });
  it('points at STOP only while it is waited for', () => {
    const go = played(playFirmware(tron));
    expect(go(shown('stop'), 2).inks).toEqual([]);
    const asks = go(shown('stop', {asks: true}), 2);
    expect(asks.inks).toContain(BLUE);
    expect(asks.picture.mower!.glass).toBeUndefined();
    expect(go(shown('stop'), 2).inks).toEqual([]);
  });
  it('turns green once the test passed, not before', () => {
    const go = played(playFirmware(tron));
    for (const step of ['gate', 'write', 'restart', 'stop', 'check'] as const) {
      const shot = go(shown(step, {percent: 100, asks: step === 'stop'}), 2);
      expect([isGreen(shot), shot.inks.includes(GREEN)]).toEqual([false, false]);
    }
    const passed = go(shown('check'), 1, true);
    expect([isGreen(passed), passed.inks.includes(GREEN), passed.inks.includes(BLUE)]).toEqual([true, true, false]);
  });
  it('stands still with less motion', () => {
    const go = played(playFirmware(tron), true);
    for (const step of ['write', 'restart', 'stop', 'check'] as const) {
      const at = shown(step, {percent: 45, asks: step === 'stop'});
      const [a, b] = [go(at, 0.1), go(at, 2)];
      expect([b.view, b.picture]).toEqual([a.view, a.picture]);
    }
  });
});

describe('what the stage shows of a run', () => {
  const job = (more: Partial<FirmwareJob>): FirmwareJob => ({board: 'chassis', to: '2', phase: 'write', percent: 45, round: 1, reason: null, ends_at: null, ...more});
  it('follows what the mower says', () => {
    expect(filmOf(job({}), false, 'tron')).toMatchObject({kind: 'firmware', shown: {step: 'write', board: 'drive', percent: 45, asks: false}, saved: false});
    expect(filmOf(job({board: 'other'}), false, 'tron')).toMatchObject({shown: {step: 'write', board: null}});
    expect(filmOf(job({phase: 'stop_test'}), false, 'tron')).toMatchObject({shown: {step: 'stop', asks: true}});
    expect(filmOf(job({phase: 'stop_test', reason: 'EMERGENCY'}), false, 'tron')).toMatchObject({shown: {step: 'stop', asks: false}});
    expect(filmOf(job({phase: 'check', board: 'rtk', reason: 'NO_POSITION'}), false, 'tron')).toMatchObject({kind: 'fix', shown: {runs: true, accuracy: null}, saved: false});
    expect(filmOf(job({phase: 'stop_test'}), true, 'tron')).toMatchObject({kind: 'firmware', shown: {step: 'check', asks: false}, saved: true});
  });
});
