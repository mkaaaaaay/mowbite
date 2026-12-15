import {bladeOn, demoBlade, demoDocked, demoFlag, demoFlagNow, demoWith, expect, test} from './app';
import type {Page} from '@playwright/test';

const ALSO = 'Recording mode is also for mowing by hand';

// the page's start card, then recording mode with its first step there
async function recordingMode(page: Page) {
  await page.goto('/record/');
  await demoDocked(page);
  const start = page.getByRole('button', {name: 'Start recording mode'});
  await expect(start).toBeEnabled();
  return async () => {
    await start.click();
    await expect(page.locator('button:visible', {hasText: 'Record outline'})).toBeVisible();
  };
}

// MowBite OS on a Tron runs the blade only while it mows by itself: recording mode there is for driving and recording
test('recording mode on a Tron has no blade buttons and no word of mowing by hand', async ({page}) => {
  await demoWith(page, 'Os');
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  const start = await recordingMode(page);
  await expect(page.getByText(ALSO)).toHaveCount(0);
  await start();
  await expect(page.getByRole('button', {name: 'Blade on'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Blade off'})).toHaveCount(0);
  await expect(page.getByText('The blade is turning')).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Blade running · Show the hint'})).toHaveCount(0);
});

// every other mower keeps mowing by hand in recording mode as it was
for (const [name, platform] of [
  ['OpenMower', null],
  ['MowBite OS on another mower', 'nx60i'],
  ['MowBite OS on a mower it does not name', undefined],
] as const)
  test(`recording mode keeps its blade buttons on ${name}`, async ({page}) => {
    if (platform !== null) await demoWith(page, 'Os');
    if (platform) await demoFlag(page, 'mowbiteDemoPlatform', platform);
    const start = await recordingMode(page);
    await expect(page.getByText(ALSO)).toBeVisible();
    await start();
    await expect(page.locator('button:visible', {hasText: 'Blade off'})).toBeEnabled();
    await bladeOn(page);
    await expect(page.getByRole('button', {name: 'Blade running · Show the hint'})).toBeVisible();
  });

test('putting the page away right after blade on switches it off, also before the mower says it turns', async ({page}) => {
  const start = await recordingMode(page);
  await start();
  await demoFlagNow(page, 'mowbiteDemoBladeUnsaid', true);
  await bladeOn(page);
  await expect.poll(() => demoBlade(page)).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', {value: true, configurable: true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => demoBlade(page)).toBe(false);
});
