import type {Page} from '@playwright/test';
import {expect, SIM, test} from './app';

// the card with the start times (the pause has an until of its own)
const plans = (page: Page) => page.locator('section').filter({has: page.getByRole('heading', {name: 'Start times'})});

// the demo's start time (monday, wednesday and friday at 10:00) moved to 01:00, dark at the garden all year: the
// question about the dark comes and stays while a weekday and the end time are changed
async function ask(page: Page) {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/schedule/');
  const start = plans(page).getByLabel('Start', {exact: true});
  const cancel = page.getByRole('button', {name: 'Cancel'});
  await expect(start).toHaveValue('10:00');
  await start.fill('01:00');
  await start.press('Enter');
  await expect(cancel).toBeVisible();
  await plans(page).getByRole('button', {name: 'Tue'}).click();
  await expect(cancel).toBeVisible();
  await expect(start).toHaveValue('01:00');
  const until = plans(page).getByLabel('until', {exact: true});
  await until.fill('05:00');
  await until.press('Enter');
  await expect(cancel).toBeVisible();
  await expect(start).toHaveValue('01:00');
  return start;
}

test('the question about the dark stays through other changes, mow anyway saves both times', async ({page}) => {
  const start = await ask(page);
  await page.getByRole('button', {name: 'Mow anyway'}).click();
  await expect(page.getByText('Also mows at dusk and in the dark.')).toBeVisible();
  await expect(start).toHaveValue('01:00');
  await expect(plans(page).getByLabel('until', {exact: true})).toHaveValue('05:00');
});

test('the question about the dark cancelled takes both times back, the weekday stays', async ({page}) => {
  const start = await ask(page);
  await page.getByRole('button', {name: 'Cancel'}).click();
  await expect(start).toHaveValue('10:00');
  await expect(plans(page).getByLabel('until', {exact: true})).toHaveValue('');
  await expect(page.getByRole('button', {name: 'Mow anyway'})).toBeHidden();
  await expect(plans(page).getByRole('button', {name: 'Tue'})).toHaveClass(/on/);
});

test('without mowing in the dark home at sunset stays on, with it the plan chooses', async ({page}) => {
  const start = await ask(page);
  const sunset = plans(page).getByRole('checkbox', {name: /Home at sunset/});
  await expect(sunset).toBeChecked();
  await expect(sunset).toBeDisabled();
  await expect(plans(page).getByText(/\. Always, unless it may mow in the dark\.$/)).toBeVisible();
  await page.getByRole('button', {name: 'Mow anyway'}).click();
  await expect(start).toHaveValue('01:00');
  await expect(sunset).toBeEnabled();
  await expect(sunset).not.toBeChecked();
  await sunset.check();
  await expect(sunset).toBeChecked();
});

test('a time for starts by hand: off at first, switched on with 19:00 and changed', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/schedule/');
  const card = page.locator('section').filter({has: page.getByRole('heading', {name: 'Starts by hand'})});
  const on = card.getByRole('checkbox');
  const time = card.getByLabel('Home at', {exact: true}).and(page.locator('input[type=time]'));
  await expect(on).not.toBeChecked();
  await expect(time).toBeDisabled();
  await expect(card.getByText(/it mows until done. Started during/)).toBeVisible();
  await on.check();
  await expect(time).toBeEnabled();
  await expect(time).toHaveValue('19:00');
  await time.fill('18:30');
  await time.press('Enter');
  await expect(time).toHaveValue('18:30');
  await expect(card.getByText(/it goes home at that time/)).toBeVisible();
  // switched off, the schedule leaves it in place
  await page.getByRole('checkbox', {name: 'Mow by schedule'}).uncheck();
  await expect(time).toHaveValue('18:30');
});

test('a run says who started it, as far as the log knows', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  // the demo's run going on began 9 minutes ago, just after midnight that's yesterday
  await page.clock.install({time: new Date().setHours(12, 0, 0, 0)});
  await page.goto('/activity/');
  await expect(page.getByText('Started by hand')).toBeVisible();
});
