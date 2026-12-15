import {demoFlag, demoFlagNow, demoWith, expect, SIM, test} from './app';

// MowBite OS's own updates in the settings: the demo is an OpenMower and has none until a test switches them on
test.describe('updates of MowBite OS', () => {
  test.skip(SIM, 'the demo mower only');

  test('not on a mower without them', async ({page}) => {
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await expect(group.locator('summary').first()).toContainText('MowBite Updater');
    // the updater's parts, none of MowBite OS
    await expect(group.locator('[data-part="mowbite"]')).toBeVisible();
    await expect(group.locator('[data-part="os"]')).toHaveCount(0);
    // the app's own version and update in the other tab
    await page.getByRole('tab', {name: 'App'}).click();
    await expect(page.locator('#updates')).toBeVisible();
  });

  test('MowBite OS without updates of its own here: said with how it is updated, the app has no card of its own', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoUpdatePath', 'compose');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await expect(group.locator('summary').first()).toContainText('MowBite OS');
    await expect(group.locator('summary').first()).not.toContainText('MowBite Updater');
    const note = group.locator('[data-os-by-hand]');
    await expect(note).toContainText('MowBite OS can’t be updated from the app here yet.');
    await expect(note).toContainText('On this mower MowBite OS is updated by hand, as a whole image.');
    // the page is the mower's app there too
    await page.getByRole('tab', {name: 'App'}).click();
    await expect(page.locator('#notify')).toBeVisible();
    await expect(page.locator('#updates')).toHaveCount(0);
  });

  // api 93: on MowBite OS the OS counts the mower, one switch for it and none in the updater's card
  test('the count of MowBite OS: on from the start, off once tapped, the updater has no switch then', async ({page}) => {
    await demoWith(page, 'Os', 'Count');
    await demoFlag(page, 'mowbiteDemoUpdatePath', 'compose');
    await page.goto('/settings/#update');
    const count = page.locator('#update [data-count]');
    const box = count.getByRole('checkbox', {name: 'Count this mower'});
    await expect(box).toBeChecked();
    await expect(count).toContainText('but no IP address.');
    await expect(page.locator('#update [data-part="updater"]')).toBeVisible();
    await expect(page.locator('#update').getByRole('checkbox', {name: 'Count this mower'})).toHaveCount(1);
    await box.uncheck();
    await expect(box).not.toBeChecked();
    await expect(count).not.toContainText('Not saved');
  });

  test('MowBite OS that says no way or bundles: the same note with that', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/settings/#update');
    const note = page.locator('#update [data-os-by-hand]');
    await expect(note).toContainText('On this mower MowBite OS is updated by hand.');
    await demoFlag(page, 'mowbiteDemoUpdatePath', 'native');
    await page.reload();
    await expect(note).toContainText('On this mower MowBite OS is updated by hand, with a bundle.');
  });

  test('each part with what runs, an update waiting for the mower, cancelled, then installed', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateGate', 'BUSY');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await expect(group.locator('summary').first()).toContainText('MowBite OS');
    await expect(group.locator('[data-part]')).toHaveCount(4);
    await expect(group).toContainText('1 update available');
    const os = group.locator('[data-part="os"]');
    await expect(os).toContainText('Update available');
    await expect(group.locator('[data-part="planner"]')).toContainText('Up to date');

    await group.getByLabel('Update automatically at night').check();
    await expect(group.getByLabel('From')).toHaveValue('02:00');
    await expect(group).toContainText('Next in line: MowBite OS.');

    await os.getByRole('button', {name: 'Update', exact: true}).click();
    const run = group.locator('[data-update="os"]');
    await expect(run).toContainText('MowBite OS is being updated');
    await expect(run.locator('[data-step="verifying"]')).toContainText('Source and signature are correct.');
    await expect(run.locator('[data-step="waiting_gate"]')).toContainText('The mower is working right now.');
    await expect(run.locator('[data-step="waiting_gate"]')).toContainText('The update waits 30 minutes at most.');
    // the others only show what runs meanwhile
    await expect(group.locator('[data-part]')).toHaveCount(3);
    await expect(group.getByRole('button', {name: 'Details and the previous version'})).toHaveCount(0);
    await run.getByRole('button', {name: 'Cancel'}).click();
    await expect(group).toContainText('update of MowBite OS canceled.');

    await demoFlagNow(page, 'mowbiteDemoUpdateGate', null);
    await os.getByRole('button', {name: 'Update', exact: true}).click();
    await expect(os).toContainText('Just updated');
    await expect(group).toContainText('MowBite OS updated.');
    await expect(group).toContainText('Everything is up to date');
    // the page is the mower's app there, its updates are that part's
    await page.getByRole('tab', {name: 'App'}).click();
    await expect(page.locator('#notify')).toBeVisible();
    await expect(page.locator('#updates')).toHaveCount(0);
  });

  test('an update waiting for a start of the schedule says when it is', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateGate', 'SCHEDULED_START');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await group.locator('[data-part="os"]').getByRole('button', {name: 'Update', exact: true}).click();
    const gate = group.locator('[data-update="os"] [data-step="waiting_gate"]');
    await expect(gate).toContainText(/The schedule starts mowing at \d\d:\d\d\./);
    await expect(gate).toContainText('The update waits 30 minutes at most.');
  });

  test('updates from the net: stable only or previews too, how the last look went', async ({page}) => {
    await demoWith(page, 'Updates');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    const net = group.locator('[data-net]');
    await expect(net).toContainText('Checked online for updates.');
    await expect(group.locator('[data-part="os"]')).toContainText('from the net');
    await expect(group.locator('[data-part="planner"]')).not.toContainText('from the net');

    await demoFlagNow(page, 'mowbiteDemoUpdateNet', 'unreachable');
    const channel = net.getByRole('combobox', {name: 'Channel'});
    await channel.selectOption('preview');
    await expect(net).toContainText("Couldn't reach the release list online.");
    await expect(channel).toHaveValue('preview');
    // gone while an update runs, like the automatic one
    await group.locator('[data-part="os"]').getByRole('button', {name: 'Update', exact: true}).click();
    await expect(net).toHaveCount(0);
  });

  test('the planner back to the version before, without waiting for an open mowing job', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateGate', 'JOB_OPEN');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    const planner = group.locator('[data-part="planner"]');
    await planner.getByRole('button', {name: 'Details and the previous version'}).click();
    await planner.getByRole('button', {name: 'Back to the previous version'}).click();
    await expect(planner).toContainText('Back to MowBite Planner 1.3.2?');
    await planner.getByRole('button', {name: 'Back to 1.3.2'}).click();
    const run = group.locator('[data-update="planner"]');
    await expect(run).toContainText('MowBite Planner is going back');
    await expect(run).toContainText('A mow is still open.');
    await run.getByRole('button', {name: "Don't wait for the mow"}).click();
    await expect(planner).toContainText('Rolled back');
    await expect(planner).toContainText("Rolled back by hand, it isn't installed again by itself. A newer one is.");
    await expect(group).toContainText('MowBite Planner went back to the previous version.');
  });

  test('an update the mower took back is held back, and asked about before it is tried again', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateFails', true);
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    const os = group.locator('[data-part="os"]');
    await os.getByRole('button', {name: 'Update', exact: true}).click();
    await expect(group).toContainText('MowBite OS: update rolled back');
    await expect(os).toContainText('Rolled back');
    await expect(os).toContainText("This version is no longer installed automatically, a newer one is.");
    // held back, it isn't counted as an update. why is in the box above, not on the part again
    await expect(group).toContainText('1 update held back');
    await expect(os).not.toContainText('the mower went back');
    await os.getByRole('button', {name: 'Install anyway'}).click();
    await expect(os.getByRole('heading')).toContainText('anyway?');
    await os.getByRole('button', {name: 'Cancel'}).click();
    await expect(os.getByRole('button', {name: 'Install anyway'})).toBeVisible();
  });
});
