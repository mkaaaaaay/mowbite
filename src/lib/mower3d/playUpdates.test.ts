import {expect, test} from 'vitest';
import {MOWERS} from './mowers';
import {playUpdates, type UpdatesShown} from './playUpdates';
import {loaded} from './testModels';
import {isGreen, played} from './testStage';

const shown = (parts: UpdatesShown['parts'], more: Partial<UpdatesShown> = {}): UpdatesShown => ({parts, runs: true, restarts: false, docked: true, ...more});
const os = {id: 'os', share: 0.5, done: false};
const base = {id: 'base', share: 0, done: false};
const filled = ({picture}: {picture: {things: {mesh: string; share?: number; tint?: readonly number[]}[]}}) => picture.things.filter((t) => t.mesh === 'halo');

test('a piece for each part, as full as the mower says and green only once it has the part', async () => {
  const play = played(playUpdates({mower: MOWERS.tron, models: await loaded('tron')}));
  const going = play(shown([os, base]), 3);
  expect(going.picture.things.filter((t) => t.mesh === 'piece')).toHaveLength(3);
  const [one] = filled(going);
  expect(one.share).toBeCloseTo(0.25, 1);
  expect(one.tint![2]).toBeGreaterThan(one.tint![1]);
  const next = play(shown([{...os, done: true}, {...base, share: 0.1}]), 3);
  const [first, second] = filled(next);
  expect(first.tint![1]).toBeGreaterThan(first.tint![2]);
  expect(second.tint![2]).toBeGreaterThan(second.tint![1]);
  expect(isGreen(next)).toBe(false);
});

test('a piece never goes back, and one that failed stays blue', async () => {
  const play = played(playUpdates({mower: MOWERS.tron, models: await loaded('tron')}));
  const far = filled(play(shown([{...os, share: 0.7}]), 3))[0].share!;
  const after = filled(play(shown([{...os, share: 0}], {runs: false}), 3))[0];
  expect(after.share).toBeCloseTo(far, 3);
  expect(after.tint![2]).toBeGreaterThan(after.tint![1]);
});

test('glass and two arcs only while it restarts, the station only on the contacts', async () => {
  const play = played(playUpdates({mower: MOWERS.tron, models: await loaded('tron')}));
  const before = play(shown([os], {docked: false}), 3);
  expect(before.inks).toHaveLength(0);
  expect(before.picture.mower?.glass).toBeUndefined();
  expect(before.picture.things.some((t) => t.mesh === 'station')).toBe(false);
  const now = play(shown([os], {restarts: true}), 3);
  expect(now.inks.length).toBeGreaterThan(0);
  expect(now.picture.mower?.glass).toBeDefined();
  expect(now.picture.things.some((t) => t.mesh === 'station')).toBe(true);
});
