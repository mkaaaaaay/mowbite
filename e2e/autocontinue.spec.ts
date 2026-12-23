import {demoDocked, demoFlag, demoWith, expect, SIM, test} from './app';

// MowBite OS goes on with an open job by itself after charging, rain or heat (auto_continue, robot_state.waiting)
test.describe('going on by itself', () => {
  test.skip(SIM, 'the demo mower only');

  test('the dashboard says what it waits for, in the dock', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoWaiting', 'rain');
    await page.goto('/');
    const line = page.locator('[data-waiting]');
    await expect(page.getByRole('heading', {level: 2, name: /^Mowing/})).toBeVisible();
    await expect(line).toHaveCount(0);
    await demoDocked(page);
    await expect(line).toContainText(/^Waiting until it's dry\. Then it will continue mowing on its own\./);
    await page.screenshot({path: test.info().outputPath('waiting.png')});
  });

  test('its switch and the rain it goes by, and that the setup comes first', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoScheduleOff', true);
    await page.goto('/settings/#auto');
    const group = page.locator('#auto');
    const own = group.getByRole('checkbox', {name: 'Continue mowing on its own'});
    const open = group.locator('[data-setup-open]');
    await expect(own).toBeChecked();
    await expect(open).toHaveText('Only takes effect once setup, including the docking test, is complete.');
    const rain = group.getByRole('combobox', {name: 'When the rain sensor is wet'});
    await expect(rain.locator('option')).toHaveText(['Keep mowing', 'Go home, continue once dry', 'Go home and stay there']);
    await expect(group.getByRole('textbox', {name: 'Wait after the rain'})).toBeVisible();
    await group.screenshot({path: test.info().outputPath('auto.png')});
    await own.click();
    await expect(own).not.toBeChecked();
    await expect(open).toHaveCount(0);
  });

  test('the notice after the update leads to it', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoSettingNotice', 'AUTO_CONTINUE_ON');
    await page.goto('/');
    const card = page.locator('[data-card="setting-notice"]');
    await expect(card).toContainText('Goes on mowing by itself now');
    await card.getByRole('link', {name: 'Settings'}).click();
    await expect(page.locator('#auto').getByRole('checkbox', {name: 'Continue mowing on its own'})).toBeVisible();
  });
});
