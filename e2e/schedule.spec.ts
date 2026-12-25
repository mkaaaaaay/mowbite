import type {Locator, Page} from '@playwright/test';
import {demoWith, expect, SIM, tab, test} from './app';

// the card with the start times (the pause has an until of its own)
const plans = (page: Page) => page.locator('section').filter({has: page.getByRole('heading', {name: 'Start times'})});
// the start times in a line each, a tap opens one up
const rows = (page: Page) => plans(page).locator('details');
const row = (page: Page, i: number) => rows(page).nth(i).locator('summary');
// what the (i) beside something says, opened and closed again (without the mouse: its coming near opens it already)
async function tip(page: Page, by: Locator) {
  const i = by.getByRole('button', {name: 'More info'});
  await i.evaluate((b: HTMLElement) => b.click());
  const said = await page.getByRole('tooltip').innerText();
  await i.evaluate((b: HTMLElement) => b.click());
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  return said;
}

// the demo mower's schedule as another phone reads and changes it, and the mower out of its reach
type Demo = {mowbiteDemoFetch: (url: string, init?: RequestInit) => Promise<Response>; mowbiteDemoGone?: string};
const onMower = (page: Page) =>
  page.evaluate(async () => (await (await (window as unknown as Demo).mowbiteDemoFetch('/cgi-bin/schedule')).text()).trim().split('\n'));
const plansOnMower = async (page: Page) => (await onMower(page)).filter((l) => l.startsWith('plan '));
const otherPhone = (page: Page, lines: string[]) =>
  page.evaluate(async (body) => void (await (window as unknown as Demo).mowbiteDemoFetch('/cgi-bin/schedule', {method: 'POST', body})), lines.join('\n'));
// back in the app: the page asks the mower again
const lookAgain = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
const outOfReach = (page: Page, gone: boolean) =>
  page.evaluate((g) => void ((window as unknown as Demo).mowbiteDemoGone = g ? '/cgi-bin/schedule' : undefined), gone);

// the demo's start time (monday, wednesday and friday at 10:00) moved to 01:00, dark at the garden all year: the
// question about the dark comes and stays while a weekday and the end time are changed
async function ask(page: Page) {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/schedule/');
  await row(page, 0).click();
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
  expect(await tip(page, plans(page).locator('label', {hasText: 'Home at sunset'}).locator('..'))).toMatch(/\. Always, unless it may mow in the dark\.$/);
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
  expect(await tip(page, card)).toMatch(/it mows until done. Started during/);
  await on.check();
  await expect(time).toBeEnabled();
  await expect(time).toHaveValue('19:00');
  await time.fill('18:30');
  await time.press('Enter');
  await expect(time).toHaveValue('18:30');
  expect(await tip(page, card)).toMatch(/it goes home at that time/);
  // switched off, the schedule leaves it in place
  await page.getByRole('switch', {name: 'Mow by schedule'}).uncheck();
  await expect(time).toHaveValue('18:30');
});

test('a start time is a line that opens up, a new one is open right away', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/schedule/');
  await expect(row(page, 0)).toHaveText(/10:00.*Mon, Wed, Fri.*All areas/);
  const del = plans(page).getByRole('button', {name: 'Delete start time'});
  await expect(del).toHaveCount(0);
  await row(page, 0).click();
  await expect(del).toHaveCount(1);
  await plans(page).getByRole('button', {name: 'Add start time'}).click();
  await expect(del).toHaveCount(2);
  // changed, the line says so and it stays open
  const added = rows(page).nth(1);
  await added.getByRole('button', {name: 'Sat'}).click();
  await added.getByLabel('until', {exact: true}).fill('15:00');
  await added.getByLabel('until', {exact: true}).press('Enter');
  await added.getByRole('button', {name: 'Front lawn'}).click();
  await expect(row(page, 1)).toHaveText(/10:00.*until 15:00.*Mon, Wed, Fri, Sat.*Front lawn/);
  await expect(del).toHaveCount(2);
  await row(page, 0).click();
  await expect(del).toHaveCount(1);
  await expect(added.getByRole('button', {name: 'Delete start time'})).toBeVisible();
});

test('what keeps a start time from mowing as planned shows with its line closed too', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.addInitScript(() => {
    const plan = {min: 90, runs: 1, at: Math.round(Date.now() / 1000)};
    localStorage.setItem('planDurations demo', JSON.stringify({'demo-front-lawn': plan, 'demo-back-lawn': plan}));
  });
  await page.goto('/schedule/');
  await row(page, 0).click();
  const until = plans(page).getByLabel('until', {exact: true});
  const closeAt = async (time: string) => {
    await until.fill(time);
    await until.press('Enter');
  };
  // the planner's time against the window: only one that's too short with the line closed
  const time = plans(page).getByText(/^about .* by the planner/);
  await closeAt('14:00');
  await expect(time).toHaveText(/fits the/);
  await row(page, 0).click();
  await expect(time).toBeHidden();
  await row(page, 0).click();
  await closeAt('11:00');
  await row(page, 0).click();
  await expect(until).toBeHidden();
  await expect(time).toHaveText(/longer than the/);
  await expect(time).toBeVisible();
  // the question about the dark, with its answers
  const start = plans(page).getByLabel('Start', {exact: true});
  await row(page, 0).click();
  await start.fill('01:00');
  await start.press('Enter');
  await row(page, 0).click();
  await expect(start).toBeHidden();
  await expect(plans(page).getByText(/Hedgehogs and other animals are out then/)).toBeVisible();
  await expect(plans(page).getByRole('button', {name: 'Mow anyway'})).toBeVisible();
  await plans(page).getByRole('button', {name: 'Cancel'}).click();
  await expect(row(page, 0)).toHaveText(/10:00/);
  // the areas it picks are gone
  await otherPhone(page, ['enabled 1', 'plan 2 09:00 long-gone', '']);
  await lookAgain(page);
  await expect(row(page, 0)).toHaveText(/09:00/);
  await expect(plans(page).getByText(/^None of the picked areas is mowed anymore/)).toBeVisible();
});

test('all seven days picked: every day', async ({page}) => {
  await page.goto('/schedule/');
  await row(page, 0).click();
  for (const day of ['Tue', 'Thu', 'Sat', 'Sun']) await rows(page).first().getByRole('button', {name: day, exact: true}).click();
  await expect(row(page, 0)).toHaveText(/10:00.*Every day.*All areas/);
});

test('the last day stays, the way to delete the start time said under the days', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/schedule/');
  await row(page, 0).click();
  for (const day of ['Mon', 'Wed', 'Fri']) await plans(page).getByRole('button', {name: day}).click();
  await expect(plans(page).getByText('A start time needs at least one day. To remove it, tap "Delete start time" below.')).toBeVisible();
  await expect(row(page, 0)).toHaveText(/Fri/);
  expect(await plansOnMower(page)).toEqual(['plan 5 10:00']);
});

test.describe('a start time deleted', () => {
  test.beforeEach(() => test.skip(SIM, 'the demo mower only'));
  const ALL = ['plan 1,3,5 10:00', 'plan 6 11:00 demo-front-lawn end=15:00 sunset=1 fresh=1 angle=45', 'plan 2 09:30'];
  const said = (page: Page) => page.getByText('Start time deleted', {exact: true});
  const undo = (page: Page) => page.getByRole('button', {name: /^Undo/});
  const failed = (page: Page) => page.getByText(/^The schedule couldn't be saved on the mower/);

  // three start times, the page's clock standing still (the seconds left with it)
  async function open(page: Page) {
    await page.clock.install();
    await page.goto('/schedule/');
    await expect(rows(page)).toHaveCount(1);
    await otherPhone(page, ['enabled 1', 'minbattery 80', ...ALL, '']);
    await lookAgain(page);
    await expect(rows(page)).toHaveCount(3);
    await page.clock.pauseAt(Date.now() + 60_000);
  }
  async function remove(page: Page, i: number) {
    await row(page, i).click();
    await rows(page).nth(i).getByRole('button', {name: 'Delete start time'}).click();
  }

  test('comes back as it was within four seconds, then it is gone', async ({page}) => {
    await open(page);
    await remove(page, 1);
    await expect(said(page)).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
    expect(await plansOnMower(page)).toEqual([ALL[0], ALL[2]]);
    await expect(undo(page)).toHaveText('Undo (4 s)');
    await page.clock.runFor(1000);
    await expect(undo(page)).toHaveText('Undo (3 s)');
    await undo(page).click();
    await expect(said(page)).toHaveCount(0);
    await expect(row(page, 1)).toHaveText(/11:00.*until 15:00.*Sat.*Front lawn/);
    expect(await plansOnMower(page)).toEqual(ALL);

    await remove(page, 1);
    await expect(undo(page)).toHaveText('Undo (4 s)');
    for (let i = 0; i < 4; i++) await page.clock.runFor(1000);
    await expect(said(page)).toHaveCount(0);
    expect(await plansOnMower(page)).toEqual([ALL[0], ALL[2]]);
  });

  test('comes back into the schedule another phone changed meanwhile', async ({page}) => {
    await open(page);
    await remove(page, 1);
    await expect(said(page)).toBeVisible();
    await otherPhone(page, ['enabled 0', 'minbattery 35', 'plan 1,3 08:15', ALL[2], 'plan 7 13:00', '']);
    await undo(page).click();
    await expect(rows(page)).toHaveCount(4);
    await expect(page.getByRole('switch', {name: 'Mow by schedule'})).not.toBeChecked();
    expect(await plansOnMower(page)).toEqual(['plan 1,3 08:15', ALL[1], ALL[2], 'plan 7 13:00']);
    expect(await onMower(page)).toEqual(expect.arrayContaining(['enabled 0', 'minbattery 35']));
  });

  test('a second one takes the offer over, changes made here in between stay', async ({page}) => {
    await open(page);
    await remove(page, 0);
    await expect(undo(page)).toHaveText('Undo (4 s)');
    await page.clock.runFor(1000);
    await expect(undo(page)).toHaveText('Undo (3 s)');
    await remove(page, 0);
    await expect(undo(page)).toHaveText('Undo (4 s)');
    await row(page, 0).click();
    await plans(page).getByRole('button', {name: 'Sun'}).click();
    await undo(page).click();
    await expect(rows(page)).toHaveCount(2);
    expect(await plansOnMower(page)).toEqual([ALL[1], 'plan 2,7 09:30']);
  });

  test('stays deleted when the page is left', async ({page}) => {
    await open(page);
    await remove(page, 2);
    await expect(said(page)).toBeVisible();
    await tab(page, '/settings').click();
    await expect(page.getByRole('heading', {level: 1, name: 'Settings'})).toBeVisible();
    await expect(said(page)).toHaveCount(0);
    await tab(page, '/schedule').click();
    await expect(rows(page)).toHaveCount(2);
    await expect(said(page)).toHaveCount(0);
    expect(await plansOnMower(page)).toEqual(ALL.slice(0, 2));
  });

  test('without the mower nothing is deleted, and putting it back is offered again', async ({page}) => {
    await open(page);
    await outOfReach(page, true);
    await remove(page, 1);
    await expect(failed(page)).toBeVisible();
    await expect(rows(page)).toHaveCount(3);
    await expect(said(page)).toHaveCount(0);
    await outOfReach(page, false);
    await remove(page, 1);
    await expect(undo(page)).toHaveText('Undo (4 s)');
    await expect(failed(page)).toHaveCount(0);
    await page.clock.runFor(1000);
    await outOfReach(page, true);
    await undo(page).click();
    await expect(failed(page)).toBeVisible();
    await expect(undo(page)).toHaveText('Undo (4 s)');
    await expect(rows(page)).toHaveCount(2);
    await outOfReach(page, false);
    await undo(page).click();
    await expect(rows(page)).toHaveCount(3);
    await expect(failed(page)).toHaveCount(0);
    expect(await plansOnMower(page)).toEqual(ALL);
  });

  test('its offer leaves the stop button and the tabs free', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/schedule/');
    await remove(page, 0);
    const bar = (await said(page).locator('..').boundingBox())!;
    const stop = (await page.getByRole('button', {name: 'STOP', exact: true}).boundingBox())!;
    const nav = (await tab(page, '/schedule').boundingBox())!;
    const apart = (a: typeof bar, b: typeof bar) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
    expect(apart(bar, stop)).toBe(true);
    expect(apart(bar, nav)).toBe(true);
    expect(bar.y + bar.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  });
});

test('mow by schedule is a switch a finger hits, only the switch and its name turn it', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/schedule/');
  const on = page.getByRole('switch', {name: 'Mow by schedule'});
  await expect(on).toBeChecked();
  const room = (await on.locator('..').boundingBox())!;
  expect(room.height).toBeGreaterThanOrEqual(44);
  expect(room.width).toBeGreaterThanOrEqual(44);
  await page.getByText(/^Next start: /).click();
  await expect(on).toBeChecked();
  await page.mouse.click(room.x + room.width / 2, room.y + 2);
  await expect(on).not.toBeChecked();
  await page.getByText('Mow by schedule', {exact: true}).click();
  await expect(on).toBeChecked();
});

test('a run says who started it, as far as the log knows', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  // the demo's run going on began 9 minutes ago, just after midnight that's yesterday
  await page.clock.install({time: new Date().setHours(12, 0, 0, 0)});
  await page.goto('/activity/');
  await expect(page.getByText('Started by hand')).toBeVisible();
});
