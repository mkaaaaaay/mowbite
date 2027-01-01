import type {Page} from '@playwright/test';
import {demoEmergency, demoFlag, demoNoJob, demoWith, expect, model3d, needsChip, test, WITH_CHIP} from './app';

// the 3D stage over the steps of the sizes
test.use(WITH_CHIP);
const step = (page: Page, id: string) => page.locator(`[data-step="${id}"]`);

test('the disc has it over its question, green once saved', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup', 'Geometry', 'Discs', 'SizeSteps');
  await page.goto('/setup/?step=disc');
  await needsChip(page);
  await demoNoJob(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  await expect(stage).toHaveAttribute('data-scene', 'disc');
  const s = step(page, 'disc');
  const [over, title] = [await stage.boundingBox(), await s.getByRole('heading', {name: 'Blade disc'}).boundingBox()];
  if ((page.viewportSize()?.width ?? 0) < 900) expect(over!.y + over!.height).toBeLessThanOrEqual(title!.y);
  await s.getByRole('radio', {name: 'Small 22 cm'}).click();
  await expect(stage).not.toHaveAttribute('data-saved');
  await s.getByRole('button', {name: 'Continue'}).click();
  await expect(stage).toHaveAttribute('data-saved', 'true');
});

test('stays in view with the field typed in over the keyboard', async ({page}) => {
  test.skip((page.viewportSize()?.width ?? 0) > 900, 'a phone has a keyboard over the page');
  await demoWith(page, 'Os', 'Setup', 'Geometry', 'SizeSteps');
  await page.goto('/setup/?step=dimensions');
  await needsChip(page);
  const s = step(page, 'dimensions');
  await s.locator('select').selectOption({index: 0});
  await expect(model3d(page)).toHaveAttribute('data-model3d', 'ready');
  const last = s.locator('input[inputmode="decimal"]').last();
  await last.focus();
  const {width, height} = page.viewportSize()!;
  await page.setViewportSize({width, height: Math.round(height * 0.6)});
  await expect(page.locator('[data-typing]')).toHaveCount(1);
  await expect(model3d(page)).toBeInViewport({ratio: 0.99});
  await expect(last).toBeInViewport({ratio: 0.99});
  await page.setViewportSize({width, height});
  await expect(page.locator('[data-typing]')).toHaveCount(0);
});

test('stays while the steps on it change, and has each in the color of its state', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoFlag(page, 'mowbiteDemoSetupFail', 'fix');
  await demoWith(page, 'Os', 'Setup');
  await page.goto('/setup/?step=correction');
  await needsChip(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  const height = async () => (await stage.boundingBox())!.height;
  const [canvas, high] = [await stage.locator('canvas').first().elementHandle(), await height()];
  const same = () => stage.locator('canvas').first().evaluate((el, was) => el === was, canvas);
  const s = step(page, 'correction');
  await s.getByRole('radio', {name: /NTRIP/}).check();
  await expect(stage).not.toHaveAttribute('data-saved');
  await s.getByRole('button', {name: 'Save'}).click();
  await expect(stage).toHaveAttribute('data-saved', 'true');
  const goTo = (id: string) => page.evaluate((to) => (window as unknown as {next: {router: {push: (to: string) => void}}}).next.router.push(`/setup/?step=${to}`), id);

  await goTo('fix');
  const fix = step(page, 'fix');
  await expect(stage).toHaveAttribute('data-scene', 'fix');
  await expect(stage).not.toHaveAttribute('data-saved');
  await fix.getByRole('button', {name: 'Start'}).click();
  await expect(fix).toHaveAttribute('data-state', 'failed');
  await expect(stage).not.toHaveAttribute('data-saved');
  await fix.getByRole('button', {name: 'Repeat'}).click();
  await expect(stage).toHaveAttribute('data-saved', 'true');

  await goTo('board');
  await expect(stage).toHaveAttribute('data-scene', 'board');
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  expect(await same()).toBe(true);
  expect(await height()).toBeCloseTo(high, 0);
});

test('is in view again once the access to the corrections is saved under it', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoFlag(page, 'mowbiteDemoNtripList', 'none');
  await demoWith(page, 'Os', 'Setup', 'Ntrip');
  await page.goto('/setup/?step=ntrip');
  await needsChip(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  const s = step(page, 'ntrip');
  await s.getByRole('button', {name: 'Change'}).click();
  const save = s.getByRole('button', {name: 'Save'});
  await save.evaluate((el) => el.scrollIntoView({block: 'start'}));
  await expect(stage).not.toBeInViewport({ratio: 0.99});
  await save.click();
  await expect(stage).toHaveAttribute('data-saved', 'true');
  await expect(stage).toBeInViewport({ratio: 0.99});
});

test('an emergency stop takes its place until it is reset', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup');
  await page.goto('/setup/?step=board');
  await needsChip(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  await demoEmergency(page, ['STOP']);
  const s = step(page, 'board');
  await expect(s.getByRole('alert')).toContainText('The emergency stop is still on.');
  await expect(stage).toHaveCount(0);
  await s.getByRole('button', {name: 'Reset emergency stop'}).click();
  await expect(s.getByRole('alert')).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
});

test('without a graphics chip a step has its drawing', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup');
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) {
      return /webgl/.test(kind) ? null : (get as (...a: unknown[]) => unknown).call(this, kind, ...more);
    } as typeof get;
  });
  await page.goto('/setup/?step=board');
  await expect(step(page, 'board').locator('[data-symbol="board"]')).toBeVisible();
  await expect(model3d(page)).toHaveCount(0);
  await page.goto('/setup/?step=platform');
  await expect(step(page, 'platform').locator('[data-platform="yardforce_nx60i"] [data-picture="nx100"]')).toBeVisible();
});
