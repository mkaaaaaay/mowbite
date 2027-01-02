import type {Page} from '@playwright/test';
import {demoAction, demoAhead, demoDocked, demoFlag, demoFlagNow, demoNoJob, demoState, demoWith, expect, model3d, settings, test, type DemoMower} from './app';

// the sizes and the updates done right in the steps of the setup, and the switch between the blade discs in the settings
const step = (page: Page, id: string) => page.locator(`[data-step="${id}"]`);
const TRON = 'airseekers_tron';
const ONLY_IDLE = 'The dimensions change only while the mower is idle';
const setting = (page: Page, key: string) => page.evaluate((k) => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.inspect().sizes[k], key);

test.describe('the sizes in their steps', () => {
  test('a Tron asks which disc is on, none picked before', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoPlatform', TRON);
    await demoWith(page, 'Os', 'Setup', 'Geometry', 'Discs', 'SizeSteps');
    await page.goto('/setup/?step=disc');
    await demoNoJob(page);
    const s = step(page, 'disc');
    await expect(s.getByRole('radio')).toHaveCount(2);
    await expect(s.getByRole('radio', {checked: true})).toHaveCount(0);
    const go = s.getByRole('button', {name: 'Continue'});
    await expect(go).toBeDisabled();
    await s.getByRole('radio', {name: 'Small 22 cm'}).click();
    await go.click();
    await expect(s).toHaveAttribute('data-state', 'ok');
    expect(await setting(page, 'mower_width')).toBe(0.22);
  });

  test('a Tron asks which wheels are on, none picked before', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoPlatform', TRON);
    await demoWith(page, 'Os', 'Setup', 'Geometry', 'WheelSets', 'SizeSteps');
    await page.goto('/setup/?step=wheel_set');
    await demoNoJob(page);
    const s = step(page, 'wheel_set');
    await expect(s.getByText('Which wheels are installed?')).toBeVisible();
    await expect(s.getByRole('radio')).toHaveText(['Old wheels', 'New wheels']);
    await expect(s.getByRole('radio', {checked: true})).toHaveCount(0);
    const go = s.getByRole('button', {name: 'Continue'});
    await expect(go).toBeDisabled();
    await expect(s.getByRole('button', {name: 'Later'})).toBeEnabled();
    await s.getByRole('radio', {name: 'New wheels'}).click();
    await go.click();
    await expect(s).toHaveAttribute('data-state', 'ok');
    // (a touch keeps the step open) the others can still be picked
    await s.getByRole('radio', {name: 'New wheels'}).click();
    await expect(s.getByRole('button', {name: 'Save'})).toHaveCount(0);
    await s.getByRole('radio', {name: 'Old wheels'}).click();
    await s.getByRole('button', {name: 'Save'}).click();
    await expect(s.getByRole('button', {name: 'Save'})).toHaveCount(0);
    await expect(s.getByRole('radio', {name: 'Old wheels'})).toBeChecked();
  });

  test('the antenna goes in with its side and in metres', async ({page}) => {
    await demoWith(page, 'Os', 'Setup', 'Geometry', 'SizeSteps');
    await page.goto('/setup/?step=antenna');
    const s = step(page, 'antenna');
    const go = s.getByRole('button', {name: 'Continue'});
    await expect(go).toBeEnabled();
    await s.getByRole('textbox').first().fill('12.5');
    // (a distance without its side isn't one)
    await expect(go).toBeDisabled();
    await s.getByRole('button', {name: 'behind'}).click();
    await s.getByRole('textbox').nth(1).fill('4');
    await s.getByRole('button', {name: 'left'}).click();
    await go.click();
    await expect(s).toHaveAttribute('data-state', 'ok');
    expect(await setting(page, 'antenna_x')).toBeCloseTo(-0.125);
    expect(await setting(page, 'antenna_y')).toBeCloseTo(0.04);
  });

  test('the dimensions are confirmed as they are', async ({page}) => {
    await demoWith(page, 'Os', 'Setup', 'Geometry', 'SizeSteps');
    await page.goto('/setup/?step=dimensions');
    const s = step(page, 'dimensions');
    await s.getByRole('button', {name: 'Dimensions are correct'}).click();
    await expect(s).toHaveAttribute('data-state', 'ok');
    // its tick is over the fields and in view
    const passed = s.getByText('Passed', {exact: true});
    await expect(passed).toBeInViewport({ratio: 1});
    // (a touch keeps the step open)
    await passed.click();
    expect((await passed.boundingBox())!.y).toBeLessThan((await s.locator('select').boundingBox())!.y);
  });
});

test.describe('without a graphics chip', () => {
  test('the antenna has its drawing', async ({page}) => {
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) => unknown;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return kind.startsWith('webgl') ? null : get.call(this, kind, ...rest);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await demoWith(page, 'Os', 'Setup', 'Geometry', 'SizeSteps');
    await page.goto('/setup/?step=antenna');
    await expect(step(page, 'antenna').locator('svg').filter({hasText: 'front'})).toBeVisible();
    await expect(model3d(page)).toHaveCount(0);
  });
});

test.describe('the disc in the settings', () => {
  test.beforeEach(async ({page}) => {
    await demoFlag(page, 'mowbiteDemoPlatform', TRON);
    await demoWith(page, 'Os', 'Geometry', 'Discs');
  });

  test('is switched after its question', async ({page}) => {
    await page.goto('/');
    await demoNoJob(page);
    await settings(page, 'mower');
    const disc = page.locator('[data-disc]');
    await expect(disc).toHaveAttribute('data-disc', 'large');
    await disc.getByRole('button', {name: 'Small 22 cm'}).click();
    await expect(disc).toContainText('Is the small disc installed?');
    expect(await setting(page, 'mower_width')).toBe(0.281);
    await disc.getByRole('button', {name: 'Switch'}).click();
    await expect(disc).toHaveAttribute('data-disc', 'small');
    expect(await setting(page, 'mower_width')).toBe(0.22);
  });

  test('stays while a mow is open', async ({page}) => {
    await page.goto('/');
    await demoDocked(page);
    await demoAction(page, 'mower_logic:idle/start_mowing');
    await demoAhead(page, 120);
    await demoAction(page, 'mower_logic:mowing/abort_mowing');
    await expect.poll(() => demoState(page)).not.toBe('MOWING');
    await demoAhead(page, 1800);
    await expect.poll(() => demoState(page)).toBe('IDLE');
    await settings(page, 'mower');
    const disc = page.locator('[data-disc]');
    await expect(disc).toContainText('An interrupted mow is still open.');
    await expect(disc.getByRole('button', {name: 'Small 22 cm'})).toBeDisabled();
  });
});

test.describe('the wheels in the settings', () => {
  const wheels = (page: Page) => page.locator('[data-wheels]');
  test.beforeEach(async ({page}) => {
    await demoFlag(page, 'mowbiteDemoPlatform', TRON);
  });

  test('count at once, none picked before', async ({page}) => {
    await demoWith(page, 'Os', 'Geometry', 'Discs', 'WheelSets');
    await page.goto('/');
    await demoNoJob(page);
    await settings(page, 'mower');
    const [old, now] = [wheels(page).getByRole('button', {name: 'Old wheels'}), wheels(page).getByRole('button', {name: 'New wheels'})];
    await expect(wheels(page)).toHaveAttribute('data-wheels', 'none');
    await expect(wheels(page).locator('[aria-pressed="true"]')).toHaveCount(0);
    await now.click();
    await expect(now).toHaveAttribute('aria-pressed', 'true');
    await old.click();
    await expect(wheels(page)).toHaveAttribute('data-wheels', 'old');
    await expect(now).toHaveAttribute('aria-pressed', 'false');
  });

  test('stay as they are when the mower refuses', async ({page}) => {
    await demoWith(page, 'Os', 'Geometry', 'Discs', 'WheelSets');
    await page.goto('/');
    await demoNoJob(page);
    await settings(page, 'mower');
    await demoFlagNow(page, 'mowbiteDemoGeometryRefused', 'BUSY');
    await wheels(page).getByRole('button', {name: 'New wheels'}).click();
    await expect(page.getByText(ONLY_IDLE)).toBeVisible();
    await expect(wheels(page)).toHaveAttribute('data-wheels', 'none');
  });

  test('change only while the mower is idle, said once for the disc too', async ({page}) => {
    await demoWith(page, 'Os', 'Geometry', 'Discs', 'WheelSets');
    await page.goto('/');
    await demoDocked(page);
    await demoAction(page, 'mower_logic:idle/start_mowing');
    await expect.poll(() => demoState(page)).toBe('MOWING');
    await settings(page, 'mower');
    await expect(wheels(page).getByRole('button', {name: 'New wheels'})).toBeDisabled();
    await expect(page.locator('[data-disc]').getByRole('button', {name: 'Small 22 cm'})).toBeDisabled();
    await expect(wheels(page)).toContainText(ONLY_IDLE);
    await expect(page.locator('[data-disc]')).not.toContainText(ONLY_IDLE);
  });

  test('are there only on a mower sold with more than one set', async ({page}) => {
    await demoWith(page, 'Os', 'Geometry', 'Discs');
    await page.goto('/');
    await settings(page, 'mower');
    await expect(page.locator('[data-disc]')).toBeVisible();
    await expect(wheels(page)).toHaveCount(0);
  });
});

test.describe('the updates in their step', () => {
  test.beforeEach(async ({page}) => {
    await demoFlag(page, 'mowbiteDemoPlatform', TRON);
    await demoFlag(page, 'mowbiteDemoBase', 'base');
    await demoFlag(page, 'mowbiteDemoKernel', 'kernel');
    await demoFlag(page, 'mowbiteDemoKernelFirst', '5.10.160');
    await demoWith(page, 'Os', 'Setup', 'Host', 'Updates', 'UpdateStep');
  });
  const state = (page: Page, part: string) => step(page, 'updates').locator(`[data-part="${part}"]`);

  test('all install one after the other from one button, then it ticks itself', async ({page}) => {
    await page.goto('/setup/?step=updates');
    const s = step(page, 'updates');
    await expect(state(page, 'kernel')).toContainText("Still the manufacturer's kernel");
    await expect(s).toContainText('These need the MowBite Kernel:');
    await s.getByRole('button', {name: 'Install updates'}).click();
    const ask = page.getByRole('dialog', {name: 'Install updates'});
    await expect(ask).toContainText("This removes the manufacturer's kernel as a fallback.");
    await ask.getByRole('button', {name: 'Install updates'}).click();
    await expect(state(page, 'os')).toHaveAttribute('data-state', 'running');
    await expect(s.getByRole('button', {name: 'Later'})).toHaveCount(0);
    await expect(state(page, 'base')).toHaveAttribute('data-state', 'running', {timeout: 20000});
    await expect(state(page, 'kernel')).toHaveAttribute('data-state', 'running', {timeout: 20000});
    await expect(s).toHaveAttribute('data-state', 'ok', {timeout: 20000});
  });

  test('says why it waits and can be called off', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoUpdateGate', 'NOT_CHARGING');
    await page.goto('/setup/?step=updates');
    const s = step(page, 'updates');
    await s.getByRole('button', {name: 'Install updates'}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'Install updates'}).click();
    await expect(s).toContainText('Check that the charging station has power');
    await s.getByRole('button', {name: 'Cancel'}).click();
    await expect(s.getByRole('button', {name: 'Install updates'})).toBeVisible();
    await expect(state(page, 'kernel')).toHaveAttribute('data-state', 'failed');
    await demoFlagNow(page, 'mowbiteDemoUpdateGate', undefined);
  });

  test('a kernel the mower does not take says why and holds up nothing', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoUpdateRefused', {kernel: 'KERNEL_NOT_APPROVED'});
    await page.goto('/setup/?step=updates');
    const s = step(page, 'updates');
    await s.getByRole('button', {name: 'Install updates'}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'Install updates'}).click();
    await expect(state(page, 'kernel').locator('[data-reason="KERNEL_NOT_APPROVED"]')).toBeVisible({timeout: 30000});
    await expect(s).toHaveAttribute('data-state', 'ok');
  });

  test('later skips it without another question', async ({page}) => {
    await page.goto('/setup/?step=updates');
    await step(page, 'updates').getByRole('button', {name: 'Later'}).click();
    await expect(step(page, 'updates')).toHaveAttribute('data-state', 'skipped');
  });
});
