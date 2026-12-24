import {demoAction, demoDocked, demoEmergency, demoFlag, demoWith, expect, SIM, tab, test} from './app';

// MowBite OS's host and what the mower keeps of its drives: the demo is an OpenMower and has neither until a test
// switches them on
test.describe('MowBite OS off and started again', () => {
  test.skip(SIM, 'the demo mower only');

  test('not on a mower without a host', async ({page}) => {
    await page.goto('/');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await expect(page.locator('[data-os]')).toHaveCount(0);
    await page.goto('/settings/#update');
    await expect(page.locator('#update')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Restart MowBite OS'})).toHaveCount(0);
  });

  test('off after crashes: told on the dashboard with the reason, started again with one tap', async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoHostOs', 'down');
    await page.goto('/');
    const box = page.locator('[data-os]');
    await expect(box).toHaveAttribute('data-os', 'down');
    await expect(box).toContainText("MowBite OS isn't running: it crashed 5 times and stays off.");
    await box.getByRole('button', {name: 'Restart MowBite OS'}).click();
    await expect(box).toHaveCount(0);
  });

  test('halted before its start: the reason in the settings too', async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoHostOs', 'halted');
    await page.goto('/settings/#update');
    const box = page.locator('#update [data-os]');
    await expect(box).toContainText("MowBite OS isn't running: another MowBite OS is using the mower's data right now.");
    await box.getByRole('button', {name: 'Restart MowBite OS'}).click();
    await expect(box).toHaveAttribute('data-os', 'running');
    await expect(box).toContainText('MowBite OS is restarting.');
  });

  test('while it runs: only idle without an emergency stop, after asking', async ({page}) => {
    await demoWith(page, 'Host');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await expect(group).toBeVisible();
    // the demo is out mowing
    const button = group.getByRole('button', {name: 'Restart MowBite OS'});
    await expect(button).toHaveCount(0);
    await demoDocked(page);
    await expect(button).toBeVisible();
    await demoEmergency(page);
    await expect(button).toHaveCount(0);
    await demoAction(page, 'mower_logic/reset_emergency');
    await expect(button).toBeVisible();

    await button.click();
    await page.waitForTimeout(700);
    await group.getByRole('button', {name: 'Sure? Restart MowBite OS'}).click();
    await expect(group).toContainText('MowBite OS is restarting.');
    await expect(group.locator('[data-os]')).toHaveAttribute('data-os', 'running');
  });
});

test.describe('data on the mower', () => {
  test.skip(SIM, 'the demo mower only');

  test('not on a mower that cannot delete it', async ({page}) => {
    await page.goto('/settings/#update');
    await expect(page.locator('#update')).toBeVisible();
    await expect(page.locator('#data')).toHaveCount(0);
  });

  test('all events deleted after asking, the activity forgets them too', async ({page}) => {
    await demoWith(page, 'Erase');
    await page.goto('/activity/');
    // the days before today, by their date
    const before = page.locator('main button').filter({hasText: /^\w{3} \d+ \w{3}$/});
    await expect(before).not.toHaveCount(0);

    await tab(page, '/settings').click();
    await page.locator('#data > summary').click();
    const data = page.locator('#data');
    await data.getByRole('button', {name: 'Delete all events'}).click();
    await page.waitForTimeout(700);
    await data.getByRole('button', {name: 'Sure? Delete all events'}).click();
    await expect(data.getByRole('status')).toHaveText(/^\d+ files deleted$/);

    // today comes back with what happens from now on, the days before stay gone
    await tab(page, '/activity').click();
    await expect(page.getByRole('heading', {level: 1, name: 'Activity'})).toBeVisible();
    await expect(before).toHaveCount(0);
  });

  test('all tracks deleted after asking, the one of the running job stays', async ({page}) => {
    await demoWith(page, 'Erase');
    await page.goto('/settings/#data');
    const data = page.locator('#data');
    const button = data.getByRole('button', {name: 'Delete all tracks'});
    await button.click();
    // one tap asks only
    await expect(data.getByRole('button', {name: 'Sure? Delete all tracks'})).toBeVisible();
    await expect(data.getByRole('status')).toHaveCount(0);
    await page.waitForTimeout(700);
    await data.getByRole('button', {name: 'Sure? Delete all tracks'}).click();
    await expect(data.getByRole('status')).toHaveText(/^[1-9]\d* files deleted$/);
    // nothing left but the job out mowing
    await button.click();
    await page.waitForTimeout(700);
    await data.getByRole('button', {name: 'Sure? Delete all tracks'}).click();
    await expect(data.getByRole('status')).toHaveText('0 files deleted');
  });
});

// api 97: the way back to OpenMower through the updater, only where MowBite OS offers it
test.describe('back to OpenMower', () => {
  test.skip(SIM, 'the demo mower only');

  test('switched back after asking, then how far it is', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoBack', 'ready');
    await page.goto('/settings/#update');
    const card = page.locator('#update [data-openmower-back]');
    await expect(card).toHaveAttribute('data-openmower-back', 'ready');
    await expect(card).toContainText('OpenMower got the map of MowBite OS.');
    await card.locator('[data-openmower-back-start]').click();
    await expect(card).toContainText("MowBite OS shuts down and OpenMower starts with the current map. Anything it doesn't support is left out.");
    // set apart from the rest of the question
    await expect(card.locator('p', {hasText: 'OpenMower uses its schedule from before the switch again'})).toHaveClass(/warn/);
    await card.getByRole('button', {name: 'Back to OpenMower', exact: true}).click();
    await expect(card).toHaveAttribute('data-openmower-back', 'running');
    await expect(card).toContainText('Going back to OpenMower: 40 %');
    await expect(card).toContainText('Starting OpenMower');
    await expect(card).toContainText("If it doesn't come back, open the updater's own page");
    await expect(card.getByRole('link', {name: "The updater's own page"})).toHaveAttribute('href', /:8083\/\?theme=/);
  });

  test('a stopped switch says why and is tried again', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoBack', 'failed');
    await page.goto('/settings/#update');
    const card = page.locator('#update [data-openmower-back]');
    await expect(card).toContainText("The mower wasn't idle in the dock. MowBite OS keeps running.");
    await expect(card.locator('[data-openmower-back-start]')).toHaveText('Try again');
  });

  test('none where the OS has no updater beside it', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/settings/#update');
    await expect(page.locator('#update')).toBeVisible();
    await expect(page.locator('[data-openmower-back]')).toHaveCount(0);
  });
});
