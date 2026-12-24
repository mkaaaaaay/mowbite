import {demoDocked, demoFlag, demoWith, expect, SIM, test} from './app';

// a setting an update of MowBite OS took to its new default (system.info setting_notices), said once on the dashboard
test.describe('a setting changed by an update', () => {
  test.skip(SIM, 'the demo mower only');

  test('is said with the way to its settings until it is confirmed, no start waits for it', async ({page}) => {
    await demoWith(page, 'Os', 'Obstacles');
    await demoFlag(page, 'mowbiteDemoSettingNotice', 'OBSTACLE_MODE_AVOID');
    await page.goto('/');
    await demoDocked(page);
    const card = page.locator('[data-card="setting-notice"]');
    await expect(card).toContainText('Drives around obstacles now');
    await expect(card).toContainText('It stops for people and animals until the way is clear.');
    await expect(page.getByRole('button', {name: 'Start', exact: true})).toBeEnabled();
    await card.getByRole('link', {name: 'Settings'}).click();
    await expect(page.locator('#obstacles').getByText('Obstacles the sensors see')).toBeVisible();
    await page.goBack();
    await card.getByRole('button', {name: 'Got it'}).click();
    await expect(card).toHaveCount(0);
  });

  test('of a newer MowBite OS says only that, never its code', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoSettingNotice', 'BRAND_NEW');
    await page.goto('/');
    await demoDocked(page);
    const card = page.locator('[data-card="setting-notice"]');
    await expect(card).toContainText('Setting changed by an update');
    await expect(card).not.toContainText(/brand/i);
  });
});
