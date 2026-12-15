import {demoWith, expect, SIM, test} from './app';

// the lights by state on a mower with MowBite OS: the demo is an OpenMower and has none until a test switches them on
test.describe('lights', () => {
  test.skip(SIM, 'the demo mower only');

  test('not on a mower without them', async ({page}) => {
    await page.goto('/settings/');
    await expect(page.locator('#update')).toBeVisible();
    await expect(page.locator('#lights')).toHaveCount(0);
  });

  test('each state in a list with its strip, changed, tried on the mower, saved by itself and back to the default', async ({page}) => {
    await demoWith(page, 'Lights');
    await page.goto('/settings/');
    const group = page.locator('#lights');
    await group.locator('summary').first().click();
    await expect(group.locator('[data-light]')).toHaveCount(9);
    await expect(group).toContainText('55 LEDs. Tap a state, change it, try it on the mower, then save.');
    await expect(group).toContainText('Blinking · 0.5 s · the same on every mower');

    const mowing = group.locator('[data-light="MOWING"]');
    const head = mowing.locator('button[aria-expanded]');
    await expect(head).toContainText('Steady');
    await head.click();
    await expect(head).toHaveAttribute('aria-expanded', 'true');
    await expect(mowing.getByRole('button', {name: 'Save', exact: true})).toHaveCount(0);
    await expect(mowing.getByRole('button', {name: 'Back to default'})).toHaveCount(0);
    await mowing.getByRole('group', {name: 'Effect'}).getByRole('button', {name: 'Blinking'}).click();
    await expect(head).toContainText('not saved');
    await expect(head).toContainText('Blinking · 1 s');
    await mowing.getByRole('button', {name: 'Add a color'}).click();
    await expect(mowing.locator('input[type=color]')).toHaveCount(2);
    await mowing.locator('input[type=color]').nth(1).fill('#ff00ff');
    await expect(mowing.locator('label[title="#ff00ff"]')).toHaveCount(1);

    // the period as typed, taken when the field is left
    const period = mowing.getByLabel('One cycle takes');
    await period.fill('3.5');
    await period.blur();
    await expect(period).toHaveValue('3.5');
    await expect(head).toContainText('Blinking · 3.5 s');

    await mowing.getByRole('button', {name: 'Show on the mower'}).click();
    await expect(mowing).toContainText('Shows on the mower for 5 s.');
    await mowing.getByRole('button', {name: 'Save', exact: true}).click();
    await expect(mowing).toContainText('Saved on the mower.');
    await expect(mowing.getByRole('button', {name: 'Save', exact: true})).toHaveCount(0);
    await expect(head).not.toContainText('not saved');

    // saved apart from the default, one tap puts it back
    await mowing.getByRole('button', {name: 'Back to default'}).click();
    await expect(mowing).toContainText('Back to the default.');
    await expect(head).toContainText('Steady');
    await expect(mowing.getByRole('button', {name: 'Back to default'})).toHaveCount(0);

    // one open at a time
    const paused = group.locator('[data-light="PAUSED"]');
    await paused.locator('button[aria-expanded]').click();
    await expect(head).toHaveAttribute('aria-expanded', 'false');
    await paused.getByRole('group', {name: 'Effect'}).getByRole('button', {name: 'Off'}).click();
    await paused.getByRole('button', {name: 'Save', exact: true}).click();
    await expect(paused.locator('button[aria-expanded]')).toContainText('Off');

    await group.getByRole('button', {name: 'All states back to default'}).click();
    await page.waitForTimeout(700);
    await group.getByRole('button', {name: 'Really reset all states?'}).click();
    await expect(group).toContainText('All states back to default. The quiet time stays as it is.');
    await expect(paused.locator('button[aria-expanded]')).toContainText('Steady');
  });

  test('a quiet time at set times or at night, dimmed or off, saved by itself and shown under the title', async ({page}) => {
    await demoWith(page, 'Lights');
    await page.goto('/settings/');
    const group = page.locator('#lights');
    const title = group.locator('summary').first();
    await expect(title).toContainText('Color and effect by state');
    await title.click();
    const quiet = group.locator('#lights-quiet');
    await expect(quiet).toBeVisible();
    await expect(quiet).toContainText('It shines around the clock as set for each state below.');
    await expect(quiet.getByRole('group', {name: 'Applies'})).toHaveCount(0);

    const when = quiet.getByRole('group', {name: 'When'});
    await expect(when.getByRole('button', {name: 'Never'})).toHaveAttribute('aria-pressed', 'true');
    await when.getByRole('button', {name: 'Set times'}).click();
    await expect(quiet.getByLabel('From', {exact: true})).toHaveValue('22:00');
    await expect(quiet).toContainText('Until 07:00 the next morning.');
    await quiet.getByLabel('To', {exact: true}).fill('22:00');
    await expect(quiet).toContainText('Start and end have to differ.');
    await expect(quiet.getByRole('button', {name: 'Save', exact: true})).toHaveCount(0);
    await expect(quiet.getByRole('button', {name: 'Discard'})).toBeVisible();

    // an hour before now to an hour after: quiet now
    const [from, to] = await page.evaluate(() => [-1, 1].map((h) => new Date(Date.now() + h * 3600e3).toTimeString().slice(0, 5)));
    await quiet.getByLabel('From', {exact: true}).fill(from);
    await quiet.getByLabel('To', {exact: true}).fill(to);
    const then = quiet.getByRole('group', {name: 'Light then'});
    await then.getByRole('button', {name: 'Off'}).click();
    await expect(quiet.getByLabel(/of the usual brightness/)).toHaveCount(0);
    await then.getByRole('button', {name: 'Dimmed'}).click();
    await expect(quiet.getByLabel('30 % of the usual brightness')).toHaveCount(1);
    await expect(quiet).toContainText('Standing means paused, ready or in the dock.');
    await quiet.getByRole('group', {name: 'Applies'}).getByRole('button', {name: 'Always'}).click();
    await expect(quiet).toContainText("It's harder to see in the dark then.");
    await expect(quiet).toContainText('The emergency stop and the notice before a scheduled start shine as usual');
    await quiet.getByRole('button', {name: 'Save', exact: true}).click();
    await expect(quiet).toContainText('Saved on the mower.');
    await expect(quiet.getByRole('button', {name: 'Save', exact: true})).toHaveCount(0);
    await expect(quiet.getByText(new RegExp(`^Now · until .*${to}$`))).toBeVisible();
    await expect(title).toContainText(new RegExp(`Quiet time now, until .*${to}`));

    // a preview shows past the quiet time
    const idle = group.locator('[data-light="IDLE"]');
    await idle.locator('button[aria-expanded]').click();
    await idle.getByRole('button', {name: 'Show on the mower'}).click();
    await expect(idle).toContainText('Shows on the mower for 5 s, without the quiet time.');

    // at night has no hours, never hides the rest
    await when.getByRole('button', {name: 'At night'}).click();
    await expect(quiet).toContainText('From sunset to sunrise, shifts with the seasons.');
    await expect(quiet.getByLabel('From', {exact: true})).toHaveCount(0);
    await when.getByRole('button', {name: 'Never'}).click();
    await expect(quiet.getByRole('group', {name: 'Applies'})).toHaveCount(0);
    await expect(then).toHaveCount(0);
    await quiet.getByRole('button', {name: 'Discard'}).click();
    await expect(when.getByRole('button', {name: 'Set times'})).toHaveAttribute('aria-pressed', 'true');

    // all states back to default leaves it as it is
    await group.getByRole('button', {name: 'All states back to default'}).click();
    await page.waitForTimeout(700);
    await group.getByRole('button', {name: 'Really reset all states?'}).click();
    await expect(group).toContainText('The quiet time stays as it is.');
    await expect(quiet.getByText(/^Now · until/)).toBeVisible();
  });

  test('the guide only on a mower with lights or sounds, with the steps it has', async ({page}) => {
    await page.goto('/settings/#guides');
    await expect(page.getByRole('link', {name: 'Dashboard and mowers'})).toBeVisible();
    await expect(page.locator('a[href="/guide/lights"], a[href="/guide/lights/"]')).toHaveCount(0);

    // (the same address again would only move to the anchor, a reload runs the init script)
    await demoWith(page, 'Sounds');
    await page.reload();
    await page.getByRole('link', {name: 'Sounds', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Sounds'})).toBeVisible();
    await expect(page.getByText('1/2')).toBeVisible();

    await demoWith(page, 'Lights');
    await page.goto('/settings/#guides');
    await page.getByRole('link', {name: 'Lights and sounds'}).click();
    await expect(page.getByRole('heading', {name: 'Lights by state'})).toBeVisible();
    await expect(page.getByText('1/5')).toBeVisible();

    // an OS from before the quiet time: no step for it
    await demoWith(page, 'NoQuiet');
    await page.reload();
    await expect(page.getByRole('heading', {name: 'Lights by state'})).toBeVisible();
    await expect(page.getByText('1/4')).toBeVisible();
  });
});
