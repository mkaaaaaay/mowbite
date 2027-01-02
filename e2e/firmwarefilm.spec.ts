import type {Page} from '@playwright/test';
import {demoDocked, demoEmergency, demoFlag, demoFlagNow, demoWith, expect, needsChip, test, WITH_CHIP} from './app';
import {button, card, lock, NOT_YET, open, run, stay, step, write} from './firmware';

// the film over the steps of the firmware on its way
test.use(WITH_CHIP);
const film = (page: Page) => run(page).locator('[data-model3d]');
// told apart from one that began anew
const mark = (page: Page) => film(page).evaluate((el) => el.setAttribute('data-marked', ''));
const marked = (page: Page) => expect(film(page)).toHaveAttribute('data-marked', '');

test('stays from the gate to the check, green for a moment once it passed', async ({page}) => {
  await page.setViewportSize({width: page.viewportSize()!.width, height: 844});
  await demoWith(page, 'Host');
  await demoFlag(page, 'mowbiteDemoHostOs', 'stopped');
  await demoFlag(page, 'mowbiteDemoBoardFirmwareStay', 'gate');
  await open(page, true);
  await needsChip(page);
  await demoDocked(page);
  await write(page);
  await expect(film(page)).toHaveAttribute('data-model3d', 'ready');
  await expect(film(page)).toHaveAttribute('aria-hidden', 'true');
  await mark(page);
  await stay(page, 'write');
  await expect(step(page, 'write')).toContainText('45 %');
  await stay(page, null);
  await expect(run(page).locator('[data-press-stop]')).toBeVisible();
  await marked(page);
  await stay(page, 'check');
  await demoEmergency(page, ['STOP']);
  await expect(step(page, 'check')).toContainText('without errors for a minute');
  await expect(film(page)).not.toHaveAttribute('data-saved');
  await stay(page, null);
  await expect(film(page)).toHaveAttribute('data-saved', 'true');
  await marked(page);
  await expect(run(page)).not.toContainText(NOT_YET);
  await expect(run(page)).toHaveCount(0);
  await expect(card(page)).toContainText('Blade board updated.');
});

test('the sky while the GPS board waits for positions', async ({page}) => {
  await page.setViewportSize({width: page.viewportSize()!.width, height: 844});
  await open(page, 'gps');
  await needsChip(page);
  await write(page);
  await expect(step(page, 'positions')).toContainText('Carry the mower outdoors.');
  await expect(film(page)).toHaveAttribute('data-scene', 'fix');
  await demoFlagNow(page, 'mowbiteDemoBoardFirmwareOutdoors', true);
  await expect(film(page)).toHaveAttribute('data-saved', 'true');
  await expect(film(page)).toHaveAttribute('data-scene', 'firmware');
  await expect(card(page)).toContainText('GPS board updated.');
});

test('one that failed is gone at once, never green', async ({page}) => {
  await page.setViewportSize({width: page.viewportSize()!.width, height: 844});
  await demoFlag(page, 'mowbiteDemoBoardFirmwareFails', 'WRITE_FAILED');
  await demoFlag(page, 'mowbiteDemoBoardFirmwareStay', 'write');
  await open(page, true);
  await needsChip(page);
  await write(page);
  await expect(film(page)).toHaveAttribute('data-model3d', 'ready');
  await page.evaluate(() => {
    const seen = window as unknown as {green?: boolean};
    new MutationObserver(() => (seen.green ||= !!document.querySelector('[data-update="firmware"] [data-saved]'))).observe(document.body, {subtree: true, childList: true, attributes: true});
  });
  await stay(page, null);
  await expect(lock(page)).toBeVisible();
  await expect(run(page)).toHaveCount(0);
  expect(await page.evaluate(() => !!(window as unknown as {green?: boolean}).green)).toBe(false);
});

test('none on a low screen: what to press is in view', async ({page}) => {
  await page.setViewportSize({width: 320, height: 640});
  await open(page, 'STOP_TEST');
  await needsChip(page);
  await demoDocked(page);
  await button(page, 'Start the test again').click();
  await expect(run(page).locator('[data-press-stop]')).toBeVisible();
  await expect(film(page)).toHaveCount(0);
});
