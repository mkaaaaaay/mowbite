import {demoAction, demoAhead, demoCall, demoDocked, demoEmergency, demoFlagNow, demoParams, demoState, demoWith, expect, openMap, SIM, tab, test} from './app';
import type {Page} from '@playwright/test';

// the demo mower with MowBite OS's docking test, idle off its station: sent home and stopped on the way
async function inFront(page: Page) {
  await demoWith(page, 'DockTest');
  await page.goto('/');
  await page.waitForFunction(() => 'mowbiteDemo' in window);
  await demoAction(page, 'mower_logic:mowing/abort_mowing');
  await page.getByRole('button', {name: 'Stop docking'}).click();
  await expect.poll(() => demoState(page)).toBe('IDLE');
  // the test is started in the settings, the dashboard only says how it went
  await expect(page.getByRole('button', {name: 'Test docking by camera'})).toHaveCount(0);
}

// the test's group in the settings, opened
async function testGroup(page: Page) {
  await tab(page, '/settings').click();
  const group = page.locator('#docktest');
  await expect(group).toBeVisible();
  if ((await group.getAttribute('open')) === null) await group.locator('> summary').click();
  return group.locator('section');
}

// driven on second by second until the overview says so
const until = (page: Page, text: string) =>
  expect(async () => {
    await demoAhead(page, 1);
    await expect(page.getByText(text, {exact: true})).toBeVisible({timeout: 300});
  }).toPass({timeout: 30_000});

test('undocking stopped in automatic mode: the mower stays, said once it is idle', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/');
  await demoDocked(page);
  await demoCall(page, 'params.set', {params: {'/mower_logic/automatic_mode': 2}});
  await demoAction(page, 'mower_logic:idle/start_mowing');
  await page.getByRole('button', {name: 'Stop undocking'}).click();
  await expect(page.getByText('Stopped. The mower stays where it is until started again.')).toBeVisible();
  expect(await demoState(page)).toBe('IDLE');
  expect((await demoParams(page))['/mower_logic/manual_pause_mowing']).toBe(true);
});

test('a docking test with several dockings in a row says how each run ended', async ({page}) => {
  await inFront(page);
  const group = await testGroup(page);
  await group.getByRole('button', {name: 'Test docking by camera'}).click();
  // one docking unless more are picked, the warning is for all of them
  await expect(page.getByText('docks by the dock camera alone, without map or GPS. Stay at the STOP button.')).toBeVisible();
  await page.getByLabel('Dockings in a row').selectOption('3');
  await expect(page.getByText('docks 3 times in a row')).toBeVisible();
  await expect(page.getByText('Stay at the STOP button until the last one is done.')).toBeVisible();
  await page.screenshot({path: test.info().outputPath('dock-test-ask.png')});
  await page.getByRole('button', {name: 'Start the test'}).click();
  // back on the dashboard, with its camera and the way to stop the docking
  await expect(page.getByRole('button', {name: 'Stop docking'})).toBeVisible();
  await expect.poll(() => demoState(page)).toBe('DOCKING');
  await until(page, 'Run 1 of 3: docked');
  // it goes on by itself
  expect(await demoState(page)).toBe('DOCKING');
  await until(page, 'Run 3 of 3: docked');
  await expect.poll(() => demoState(page)).toBe('IDLE');
  await page.screenshot({path: test.info().outputPath('dock-test-done.png')});
  // in the station there is nothing to test
  const docked = await testGroup(page);
  await expect(docked.getByRole('button', {name: 'Test docking by camera'})).toBeDisabled();
  await expect(docked.getByText('Only while the mower waits on the lawn.')).toBeVisible();
  await tab(page, '/activity').click();
  for (const run of [1, 2, 3]) await expect(page.getByText(`Run ${run} of 3: docked`)).toBeVisible();
  await page.screenshot({path: test.info().outputPath('dock-test-activity.png'), fullPage: true});
});

test('the first docking that fails ends the docking test, with the reason', async ({page}) => {
  // the demo's run going on began 9 minutes ago, just after midnight that's yesterday
  await page.clock.install({time: new Date().setHours(12, 0, 0, 0)});
  await inFront(page);
  await demoFlagNow(page, 'mowbiteDemoDockTestFails', 1);
  await (await testGroup(page)).getByRole('button', {name: 'Test docking by camera'}).click();
  await page.getByLabel('Dockings in a row').selectOption('4');
  await page.getByRole('button', {name: 'Start the test'}).click();
  await until(page, 'Run 1 of 4: no contact with the charger');
  await expect.poll(() => demoState(page)).toBe('IDLE');
  // in front of the station again: the test is offered once more
  await expect((await testGroup(page)).getByRole('button', {name: 'Test docking by camera'})).toBeEnabled();
  await tab(page, '/activity').click();
  await page.getByText('Run 1 of 4: no contact with the charger').click();
  await expect(page.getByText('The test ended here, the runs after it were not driven.')).toBeVisible();
});

test('a mower idle off its station is sent home after a question and stopped on the way', async ({page}) => {
  await inFront(page);
  const home = page.getByRole('button', {name: 'Go home'});
  await home.click();
  await expect(page.getByText('The mower drives to the dock by itself, the blade stays off.')).toBeVisible();
  await page.screenshot({path: test.info().outputPath('home-ask.png')});
  await page.getByRole('button', {name: 'Cancel'}).click();
  expect(await demoState(page)).toBe('IDLE');
  await home.click();
  await page.getByRole('button', {name: 'Drive home'}).click();
  await expect.poll(() => demoState(page)).toBe('DOCKING');
  await expect(home).toHaveCount(0);
  await page.getByRole('button', {name: 'Stop docking'}).click();
  await expect.poll(() => demoState(page)).toBe('IDLE');
  // turned down: why, in the mower's words
  await demoFlagNow(page, 'mowbiteDemoHomeRefuse', 'NO_DOCK');
  await home.click();
  await page.getByRole('button', {name: 'Drive home'}).click();
  await expect(page.getByText('Not heading home: no dock on the map')).toBeVisible();
  expect(await demoState(page)).toBe('IDLE');
  // home all the way
  await demoFlagNow(page, 'mowbiteDemoHomeRefuse', undefined);
  await home.click();
  await page.getByRole('button', {name: 'Drive home'}).click();
  await expect.poll(() => demoState(page)).toBe('DOCKING');
  await demoAhead(page, 600);
  await expect.poll(() => demoState(page)).toBe('IDLE');
  await expect(home).toHaveCount(0);
});

test('home from idle is not offered with the emergency stop', async ({page}) => {
  await inFront(page);
  const home = page.getByRole('button', {name: 'Go home'});
  await expect(home).toBeVisible();
  await demoEmergency(page, ['STOP']);
  await expect(page.getByRole('button', {name: 'Reset emergency stop'})).toBeVisible();
  await expect(home).toHaveCount(0);
});

// the station from above (robot.geometry's dock_footprint) under the docking point, only from a mower that gives one
test('the map draws the docking station where MowBite OS knows its footprint', async ({page}) => {
  await openMap(page);
  await expect(page.locator('polygon[data-dock-footprint]')).toHaveCount(0);
  await demoWith(page, 'Geometry');
  await openMap(page);
  const station = page.locator('polygon[data-dock-footprint]:visible').first();
  await expect(station).toBeVisible();
  const box = (await station.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThan(4);
  await page.screenshot({path: test.info().outputPath('dock-footprint.png')});
});

// api 96: what docking by the position learned at the station, under the docking settings, forgotten after asking
test.describe('docking learns the station', () => {
  test.skip(SIM, 'the demo mower only');

  test('shown with its switch and the last dockings, forgotten with a second tap', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/settings/#docking');
    const group = page.locator('#docking');
    await expect(group.getByRole('checkbox', {name: 'Learn from dockings'})).toBeChecked();
    const card = group.locator('[data-dock-learned]');
    await expect(card).toContainText('In the dock it stands, compared with the recorded dock: 3 cm deeper in the dock, 1 cm further right, turned 1° counterclockwise, seen from above');
    await expect(card).toContainText('First contact: 5 cm deeper in the dock than recorded');
    await card.getByText('Last docking attempts').click();
    await expect(card).toContainText('tried again');
    await expect(card).toContainText('lined up again once');
    const forget = card.locator('[data-dock-forget]');
    await forget.click();
    await expect(card).toContainText('The list of docking attempts stays.');
    await card.getByRole('button', {name: 'Cancel'}).click();
    await expect(card).not.toContainText('The list of docking attempts stays.');
    await forget.click();
    // the question stays until answered
    await page.waitForTimeout(4500);
    await expect(card).toContainText('The list of docking attempts stays.');
    await forget.click();
    await expect(card).toContainText('Nothing learned yet. It needs at least 3 dockings with RTK fix.');
    await expect(card).not.toContainText('forgets it too');
  });

  test('not on OpenMower', async ({page}) => {
    await page.goto('/settings/#docking');
    await expect(page.locator('#docking')).toBeVisible();
    await expect(page.locator('[data-dock-learned]')).toHaveCount(0);
    await expect(page.getByRole('checkbox', {name: 'Learn from dockings'})).toHaveCount(0);
  });
});
