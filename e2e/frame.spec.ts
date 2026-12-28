import type {MowerMap} from '../src/hooks/useMowerMap';
import {demoDocked, demoHas, demoWith, expect, SIM, test} from './app';

test('areas not settled are asked one by one, the picked answer shows on the map before it is saved', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await demoWith(page, 'Os', 'Frame');
  await page.goto('/map/');
  await demoDocked(page);
  const map = () => demoHas<MowerMap>(page, 'map/json');
  const before = await map();
  const [first, second] = before.areas.filter((a) => a.frame_open).map((a) => a.id);
  const ask = page.locator('[data-frame-ask]:visible');
  await expect(ask).toHaveAttribute('data-frame-ask', first);
  await expect(ask).toContainText('How was this area created?');
  const save = ask.getByRole('button', {name: 'Save'});
  await expect(save).toBeDisabled();

  await ask.getByLabel('Recorded with MowBite OS').check();
  // nothing sent yet
  expect((await map()).areas[0].outline).toEqual(before.areas[0].outline);
  await save.click();
  await expect(ask).toHaveAttribute('data-frame-ask', second);
  const moved = (await map()).areas.find((a) => a.id === first)!;
  expect(moved.frame_open).toBeUndefined();
  expect(moved.outline[0].x - before.areas.find((a) => a.id === first)!.outline[0].x).toBeCloseTo(1.5);

  await ask.getByLabel('Drawn or from OpenMower').check();
  await ask.getByRole('button', {name: 'Save'}).click();

  // the dock last, with words of its own
  const dock = before.docking_stations[0];
  await expect(ask).toHaveAttribute('data-frame-ask', dock.id);
  await expect(ask).toContainText('How was the dock position set?');
  await ask.getByLabel('Recorded with MowBite OS').check();
  await ask.getByRole('button', {name: 'Save'}).click();
  await expect(ask).toHaveCount(0);
  expect((await map()).docking_stations[0].position.x - dock.position.x).toBeCloseTo(1.5);
  expect((await map()).areas.find((a) => a.id === second)!.outline).toEqual(before.areas.find((a) => a.id === second)!.outline);
});

test("an unsettled area isn't mixed with others, nor the map saved as GeoJSON", async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await demoWith(page, 'Os', 'Frame');
  await page.goto('/map/');
  await demoDocked(page);
  const ask = page.locator('[data-frame-ask]:visible');
  await page.locator('summary', {hasText: 'Backups'}).click();
  await expect(page.getByRole('button', {name: 'As GeoJSON'})).toBeDisabled();
  await expect(page.getByText("You can't save as GeoJSON until you've answered the question for all areas and the dock.")).toBeVisible();
  await ask.locator('a').click();
  for (const name of ['Split area', 'Merge', 'Subtract', 'Align']) await expect(page.getByRole('button', {name, exact: true})).toBeDisabled();
  await expect(page.getByRole('button', {name: 'Reduce points'})).toBeEnabled();
});
