import type {Page} from '@playwright/test';
import type {DemoPart} from '@/lib/demo/flags';
import {demoAction, demoDrop, demoEmergency, demoFlag, demoFlagNow, demoNoJob, demoPlatform, expect, settings, SIM, tab, test} from './app';

const mower = (page: Page, path = '/settings/#update', ...parts: DemoPart[]) => demoPlatform(page, 'airseekers_tron', path, ...parts);
const box = (page: Page) => page.locator('[data-os]:visible');
const button = (page: Page, name: string) => box(page).getByRole('button', {name, exact: true});
const pick = (page: Page, name: string) => box(page).locator('label').filter({hasText: name}).click();
const waiting = (page: Page, stage?: string) => page.locator(stage ? `[data-system-restart="${stage}"]:visible` : '[data-system-restart]:visible');

test.describe('the whole mower restarted', () => {
  test.skip(SIM, 'the demo mower only');

  test('one button asks what: MowBite OS only stays as it was', async ({page}) => {
    await mower(page);
    await expect(button(page, 'Restart MowBite OS')).toHaveCount(0);
    await button(page, 'Restart').click();
    await expect(box(page).getByRole('radio', {name: /MowBite OS only/})).toBeChecked();
    await expect(box(page)).not.toContainText("Afterward, the mower won't continue mowing");
    await button(page, 'Restart MowBite OS').click();
    await expect(box(page)).toContainText('MowBite OS is restarting.');
    await expect(waiting(page)).toHaveCount(0);
  });

  test('the whole mower: gone for a while, also on the dashboard, then back', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoReboot', 'gone');
    await mower(page);
    await button(page, 'Restart').click();
    await pick(page, 'Whole mower');
    // a mow was begun
    await expect(box(page)).toContainText("Afterward, the mower won't continue mowing until you start it or a plan begins.");
    await button(page, 'Restart mower').click();
    await expect(waiting(page, 'soon')).toContainText('The mower is restarting.');
    await expect(waiting(page, 'soon')).toContainText(/Back in about \d+ s\. Until then the app has no connection\./);
    await expect(box(page)).toHaveCount(0);
    await tab(page, '/').click();
    await expect(waiting(page, 'soon')).toContainText('The mower is restarting.');
    await settings(page, 'update');
    await expect(waiting(page, 'soon')).toBeVisible();
    await demoFlagNow(page, 'mowbiteDemoReboot', null);
    await expect(waiting(page)).toHaveCount(0);
    await expect(box(page)).toContainText('The mower has restarted.');
    await expect(button(page, 'Restart')).toBeEnabled();
    // until the page is left
    await tab(page, '/').click();
    await expect(page.getByText('The mower has restarted.')).toHaveCount(0);
    await settings(page, 'update');
    await expect(button(page, 'Restart')).toBeEnabled();
    await expect(box(page)).not.toContainText('The mower has restarted.');
  });

  test('longer than usual: any moment, wait until, then the battery', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoReboot', 'gone');
    await mower(page);
    await page.clock.install();
    await button(page, 'Restart').click();
    await pick(page, 'Whole mower');
    await button(page, 'Restart mower').click();
    await page.clock.fastForward(2000);
    await expect(waiting(page, 'soon')).toBeVisible();
    await page.clock.fastForward(62_000);
    await expect(waiting(page, 'late')).toContainText('It should be back any moment.');
    await page.clock.fastForward(120_000);
    await expect(waiting(page, 'wait')).toContainText(/This is taking longer than usual\. Please wait until around \d\d:\d\d\./);
    await page.clock.fastForward(900_000);
    await expect(waiting(page, 'battery')).toContainText("The mower hasn't come back.");
  });

  test('an update that waits: only the whole mower, it is canceled for it', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoUpdateGate', 'JOB_OPEN');
    await mower(page, '/settings/#update', 'Updates');
    await page.locator('#update [data-part="os"]').getByRole('button', {name: 'Update', exact: true}).click();
    await button(page, 'Restart mower').click();
    await expect(box(page).getByRole('radio')).toHaveCount(0);
    await expect(box(page)).toContainText('The mower will be back in about 1\u00a0minute.');
    await expect(box(page)).toContainText('This cancels the waiting update.');
    await button(page, 'Restart mower').click();
    await expect(waiting(page)).toBeVisible();
    await expect(box(page)).toContainText('The mower has restarted.');
    await expect(page.locator('[data-update]')).toHaveCount(0);
  });

  test('locked while the mower holds an emergency stop', async ({page}) => {
    await mower(page);
    await expect(button(page, 'Restart')).toBeEnabled();
    await demoEmergency(page);
    await expect(button(page, 'Restart')).toBeDisabled();
    await expect(box(page)).toContainText('Only while the mower is idle, with no emergency stop active.');
    await demoAction(page, 'mower_logic/reset_emergency');
    await expect(button(page, 'Restart')).toBeEnabled();
  });

  test('MowBite OS off, also on the dashboard: it starts at once, the mower after asking, off after it too', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoHostOs', 'down');
    await demoFlag(page, 'mowbiteDemoReboot', 'off');
    await mower(page, '/');
    await expect(button(page, 'Restart MowBite OS')).toBeVisible();
    await button(page, 'Restart mower').click();
    await expect(box(page)).toContainText('Restarts everything, including the base system.');
    await box(page).getByRole('button', {name: 'Restart mower'}).click();
    await expect(waiting(page)).toBeVisible();
    await expect(waiting(page)).toHaveCount(0);
    await expect(box(page)).toContainText('MowBite OS is stopped.');
    // started by hand it's no restart of the mower
    await button(page, 'Restart MowBite OS').click();
    await expect(box(page)).toHaveCount(0);
    await expect(waiting(page)).toHaveCount(0);
  });

  test('turned down, then failed: why under the question, and when until the next try', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoReboot', {reason: 'BUSY', state: 'BASE_TRIAL'});
    await mower(page);
    await demoNoJob(page);
    await button(page, 'Restart').click();
    await pick(page, 'Whole mower');
    await expect(box(page)).not.toContainText("Afterward, the mower won't continue mowing");
    await button(page, 'Restart mower').click();
    await expect(box(page).getByRole('alert')).toHaveText("Not restarted: the mower is still testing a new system. Wait until it's done.");
    await demoFlagNow(page, 'mowbiteDemoReboot', 'fails');
    await button(page, 'Restart mower').click();
    const failed = box(page).getByRole('alert');
    await expect(failed).toHaveText(/^The mower did not restart at \d\d:\d\d( [AP]M)?\. Try again\.$/);
    await expect(waiting(page)).toHaveCount(0);
    await demoFlagNow(page, 'mowbiteDemoReboot', null);
    await button(page, 'Restart').click();
    await expect(failed).toBeVisible();
    await pick(page, 'Whole mower');
    await button(page, 'Restart mower').click();
    await expect(failed).toHaveCount(0);
    await expect(box(page)).toContainText('The mower has restarted.');
  });

  test('nothing happened: said once its time is over', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoReboot', 'same');
    await mower(page);
    await page.clock.install();
    await button(page, 'Restart').click();
    await pick(page, 'Whole mower');
    await button(page, 'Restart mower').click();
    await expect(waiting(page, 'soon')).toBeVisible();
    await page.clock.fastForward(100_000);
    await expect(waiting(page, 'late')).toBeVisible();
    await page.clock.fastForward(81_000);
    await expect(box(page).getByRole('alert')).toContainText('The mower did not restart at');
    await expect(waiting(page)).toHaveCount(0);
    // still so without the connection
    await demoDrop(page);
    await expect(waiting(page)).toHaveCount(0);
  });

  test('back while the map is open: over on every page', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoReboot', 'gone');
    await mower(page);
    await button(page, 'Restart').click();
    await pick(page, 'Whole mower');
    await button(page, 'Restart mower').click();
    await expect(waiting(page, 'soon')).toBeVisible();
    await tab(page, '/map').click();
    await expect(waiting(page)).toHaveCount(0);
    await demoFlagNow(page, 'mowbiteDemoReboot', null);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('mowerRestart') ?? localStorage.getItem('mowerRestart demo'))).toContain('"end":"back"');
    await demoDrop(page);
    await tab(page, '/').click();
    await expect(waiting(page)).toHaveCount(0);
  });
});
