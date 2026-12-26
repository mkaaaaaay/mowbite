import {demoFlagNow, demoState, demoWith, expect, fingers, middle, test} from './app';

test.describe('a hold in front of an obstacle', () => {
  const HELD = 'Stopped at an obstacle';
  const GOES_ON = 'It will automatically resume mowing with the blade running once the path stays clear or it finds a way around.';

  test('keeps pause as the button, and only a pause turns it into continue', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/');
    await expect(page.getByRole('button', {name: 'Pause'})).toBeVisible();
    await demoFlagNow(page, 'mowbiteDemoAtObstacle', true);
    await expect(page.getByRole('heading', {name: HELD})).toBeVisible();
    await expect(page.getByText(GOES_ON)).toBeVisible();
    await expect(page.getByRole('button', {name: 'Continue'})).toHaveCount(0);
    await page.getByRole('button', {name: 'Pause'}).click();
    await expect(page.getByRole('heading', {name: 'Paused'})).toBeVisible();
    await expect(page.getByText(GOES_ON)).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Continue'})).toBeVisible();
    // the obstacle gone, it stays paused
    await demoFlagNow(page, 'mowbiteDemoAtObstacle', false);
    await page.waitForTimeout(1500);
    expect(await demoState(page)).toBe('PAUSED');
  });

  test('mows on by itself without a pause', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/');
    await demoFlagNow(page, 'mowbiteDemoAtObstacle', true);
    await expect(page.getByRole('heading', {name: HELD})).toBeVisible();
    await demoFlagNow(page, 'mowbiteDemoAtObstacle', false);
    await expect(page.getByRole('heading', {name: HELD})).toHaveCount(0);
    expect(await demoState(page)).toBe('MOWING');
  });
});

test('an announced drive is called off by a second finger too', async ({page}) => {
  await demoWith(page, 'Os');
  await page.goto('/');
  await demoFlagNow(page, 'mowbiteDemoAnnounced', {by: 'schedule', command: 'mowing.start', seconds_left: 10});
  const cancel = page.locator('[data-announced]').getByRole('button', {name: 'Cancel'});
  await cancel.scrollIntoViewIfNeeded();
  const touch = await fingers(page);
  await touch.down(1, {x: 5, y: 300});
  await touch.down(2, await middle(cancel));
  await expect(cancel).toHaveCount(0);
  await touch.up(2);
  await touch.up(1);
});
