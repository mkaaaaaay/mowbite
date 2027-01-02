import type {Page} from '@playwright/test';
import {demoAction, demoAhead, demoDocked, demoFlag, demoState, demoWith, expect, model3d, needsChip, test, WITH_CHIP} from './app';

// the 3D stage over the steps in the garden
test.use(WITH_CHIP);
const step = (page: Page, id: string) => page.locator(`[data-step="${id}"]`);
const goTo = async (page: Page, id: string) => {
  await page.locator('main[data-view]').dispatchEvent('pointerdown');
  await page.evaluate((to) => (window as unknown as {next: {router: {push: (to: string) => void}}}).next.router.push(`/setup/?step=${to}`), id);
  await expect(step(page, id)).toBeVisible();
};

// back from the drive of a step, green only once the mower is on the contacts again
async function goesHome(page: Page, id: string) {
  const stage = model3d(page);
  await expect(stage).not.toHaveAttribute('data-saved');
  await step(page, id).getByRole('button', {name: 'Go home'}).click();
  await expect.poll(() => demoState(page)).toBe('DOCKING');
  await expect(stage).not.toHaveAttribute('data-saved');
  await demoAhead(page, 1800);
  await expect(stage).toHaveAttribute('data-saved', 'true');
}

test('one stage from the dock to its test, green only with the tick of the step', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup', 'Trial', 'DockTest');
  await page.goto('/setup/?step=station');
  await needsChip(page);
  await demoDocked(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  await expect(stage).toHaveAttribute('data-scene', 'garden');
  await expect(stage).not.toHaveAttribute('data-saved');
  await stage.evaluate((el) => el.setAttribute('data-same', ''));
  await demoAction(page, 'mower_logic:idle/start_area_recording');
  await demoAction(page, 'mower_logic:area_recording/record_dock');
  await demoAction(page, 'mower_logic:area_recording/record_dock');
  await expect(stage).toHaveAttribute('data-saved', 'true');
  await demoAction(page, 'mower_logic:area_recording/exit_recording_mode');
  await goTo(page, 'dock_test');
  await expect(stage).toHaveAttribute('data-same', '');
  await expect(stage).not.toHaveAttribute('data-saved');
  await step(page, 'dock_test').getByRole('button', {name: 'Start mowing'}).click();
  await expect.poll(() => demoState(page)).toBe('UNDOCKING');
  await demoAhead(page, 60);
  await goesHome(page, 'dock_test');
});

test('the trial run has it too', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup', 'Trial', 'DockTest');
  await page.goto('/setup/?step=mow');
  await needsChip(page);
  await expect(model3d(page)).toHaveAttribute('data-scene', 'garden');
  // (the demo mower is out mowing when it opens)
  await goesHome(page, 'mow');
});

test('the updates run on it, green only once all of them are on', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoFlag(page, 'mowbiteDemoBase', 'base');
  await demoWith(page, 'Os', 'Host', 'Setup', 'Updates', 'UpdateStep');
  await page.goto('/setup/?step=updates');
  await needsChip(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  await expect(stage).toHaveAttribute('data-scene', 'updates');
  await step(page, 'updates').getByRole('button', {name: 'Install updates'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Install updates'}).click();
  await expect(step(page, 'updates').locator('[data-part="base"]')).toHaveAttribute('data-state', 'running', {timeout: 20000});
  await expect(stage).not.toHaveAttribute('data-saved');
  await expect(stage).toHaveAttribute('data-saved', 'true', {timeout: 20000});
});

test('the mower with the board and how it drives', async ({page}) => {
  await demoWith(page, 'Os', 'Setup', 'ProfileSteps');
  await page.goto('/setup/?step=model');
  await needsChip(page);
  const [model, stage] = [step(page, 'model'), model3d(page)];
  await model.getByLabel('YardForce NX80i').check();
  await expect(stage).toHaveAttribute('data-scene', 'platform');
  await model.getByLabel('Another mower').check();
  await expect(stage).toHaveAttribute('data-scene', 'body');
  await model.getByLabel('YardForce NX60i').check();
  await expect(stage).not.toHaveAttribute('data-saved');
  await model.getByRole('button', {name: 'Save'}).click();
  await expect(stage).toHaveAttribute('data-saved', 'true');
});

test('driving on the ground and the release have it before they start', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup');
  await page.goto('/setup/?step=ground');
  await needsChip(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  await expect(stage).toHaveAttribute('data-scene', 'ground');
  await goTo(page, 'summary');
  await expect(stage).toHaveAttribute('data-scene', 'release');
  await expect(stage).not.toHaveAttribute('data-saved');
});
