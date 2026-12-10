import {demoAction, demoDocked, demoDrive, demoEmergency, demoHas, demoState, expect, recordStation, SIM, tab, test} from './app';
import type {Page} from '@playwright/test';

// from the start through the drive by hand until the result is worked out
async function calibrateByHand(page: Page) {
  await page.goto('/calibration/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start calibration'}).click();
  // what it checks itself, what's to tick
  const sheet = page.getByRole('dialog', {name: 'Ready to calibrate?'});
  await expect(sheet.getByText('Position accurate to a few centimeters')).toBeVisible();
  await expect(sheet.getByText('Check both points above, then it starts.')).toBeVisible();
  // the receiver's fix as the planner sees it (planner.calib.check)
  await expect(sheet.getByText('2.1 cm')).toBeVisible();
  await sheet.getByRole('checkbox', {name: /Room to drive/}).check();
  await expect(sheet.getByText('Check “You stay with it” too, then it starts.')).toBeVisible();
  await sheet.getByRole('checkbox', {name: /You stay with it/}).check();
  await sheet.getByRole('button', {name: "Let's go"}).click();
  // recording mode first: into position with the stick, then the recording started
  await expect(page.getByText('Drive the mower into position with the joystick')).toBeVisible();
  await page.getByRole('button', {name: 'Start calibration'}).click();

  // recording mode on, the planner recording: what's missing on the tiles
  await expect(page.getByText('Stand still 10 s', {exact: true})).toBeVisible();
  await expect(page.getByText('Turn left', {exact: true})).toBeVisible();
  expect((await demoHas<{current_state: string}>(page, 'robot_state/json')).current_state).toBe('AREA_RECORDING');
  await expect(page.getByText('Let go of the joystick')).toBeVisible();

  // stood, then runs of 6 m with a whole round on the spot between them, three each way
  const run: [number, number, number] = [0.5, 0, 12];
  const left: [number, number, number] = [0, 1, 6.6];
  const right: [number, number, number] = [0, -1, 6.6];
  await demoDrive(page, [[0, 0, 12], run, left, run, left, run, left]);
  // a turn counts once a straight piece follows it
  await expect(page.getByText('2 of 3')).toBeVisible({timeout: 30_000});
  await demoDrive(page, [run]);
  await expect(page.getByText('Turn around to the right')).toBeVisible({timeout: 30_000});
  await demoDrive(page, [right, run, right, run, right, run, [0, 0, 5]]);

  // worked out by itself once it's enough
  await expect(page.getByRole('heading', {name: 'Result', exact: true})).toBeVisible({timeout: 30_000});
}

test('calibrating by hand: driven, worked out, three values applied and set back', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await calibrateByHand(page);
  // the values against the ones set now, three of them changed
  await expect(page.getByText('Distance per wheel turn')).toBeVisible();
  await expect(page.getByText(/Unchanged: the difference is smaller than the measuring accuracy/).first()).toBeVisible();
  await expect(page.getByText('The IMU sits tilted: 0.3° to the side, 4.5° forward. Only a note, OpenMower has no setting for it.')).toBeVisible();
  // left and right on their own (the planner's info), the warning from 2 % apart
  await expect(page.getByText(/^Each wheel on its own: left 2007, right 2056 ticks\/m \(2\.4 % apart\)\.$/)).toBeVisible();
  await expect(page.getByText(/^Left and right: the right wheel is effectively 2\.4 % smaller/)).toBeVisible();
  // recording mode ended away from the station: asked once more
  await page.getByRole('button', {name: 'End recording mode'}).click();
  await expect(page.getByText("The mower isn't in the dock yet. After this, you can't drive it with the joystick any more.")).toBeVisible();
  await page.getByRole('button', {name: 'End it anyway'}).click();
  // (the demo mower drives home from there by itself, OpenMower stays idle where it is)
  await expect.poll(async () => (await demoHas<{current_state: string}>(page, 'robot_state/json')).current_state).not.toBe('AREA_RECORDING');

  await page.getByRole('button', {name: 'Apply 3 values'}).click();
  await expect(page.getByText('Applying 3 values')).toBeVisible();
  await expect(page.getByText('ll/services/diff_drive/ticks_per_m')).toBeVisible();
  // written by the updater in the dock: then they're in effect
  await expect(page.getByText(/Restarted, in effect since/)).toBeVisible({timeout: 20_000});
  await expect(page.getByText('3 values applied')).toBeVisible();

  // the last calibration on the page, set back to the copy before
  await page.getByRole('button', {name: 'Close'}).click();
  await expect(page.getByRole('heading', {name: 'Last calibration'})).toBeVisible();
  await page.getByRole('button', {name: 'Revert'}).click();
  await page.getByRole('button', {name: 'Yes, revert'}).click();
  await expect(page.getByText(/Reverted, OpenMower restarted at/)).toBeVisible({timeout: 20_000});
});

// the antenna 3 cm further back than entered: the docking station lies off by that, recorded again with the record
// page's guide
test('the docking station recorded again after the antenna moved: on the record page, measured in and out, saved', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await calibrateByHand(page);
  await page.getByRole('button', {name: 'End recording mode'}).click();
  await page.getByRole('button', {name: 'End it anyway'}).click();
  await page.getByRole('button', {name: 'Apply 3 values'}).click();
  // with the values before the station would lie off again: only once they're in effect
  const again = page.getByRole('button', {name: 'Record it now'});
  await expect(page.getByText(/The antenna sits 3 cm differently than assumed/)).toBeVisible();
  await expect(again).toBeDisabled();
  await expect(page.getByText('Possible once the new values are in effect.')).toBeVisible();
  await expect(page.getByText('3 values applied')).toBeVisible({timeout: 20_000});
  // (the demo mower drives home by itself from where the calibration ended)
  await page.evaluate(() => (window as unknown as {mowbiteDemo: {ahead(s: number): void}}).mowbiteDemo.ahead(600));
  await expect(again).toBeEnabled({timeout: 20_000});
  await again.click();
  // the record page, the address without ?station once it's taken: recording mode only with the station's button there
  await expect(page).toHaveURL(/\/record\/?$/);
  const station = page.getByRole('button', {name: 'Record the dock again'});
  await expect(station).toBeVisible();
  expect(await demoState(page)).not.toBe('AREA_RECORDING');
  await station.click();
  await recordStation(page, 'In the same place as before.');
});

// on a phone held upright the two pads held sideways are recommended, a tap turns it there
test('driving for the calibration recommends sideways on a phone held upright', async ({page, isMobile}) => {
  test.skip(SIM || !isMobile, 'the demo mower on a phone');
  await page.goto('/calibration/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start calibration'}).click();
  const sheet = page.getByRole('dialog', {name: 'Ready to calibrate?'});
  await sheet.getByRole('checkbox', {name: /Room to drive/}).check();
  await sheet.getByRole('checkbox', {name: /You stay with it/}).check();
  await sheet.getByRole('button', {name: "Let's go"}).click();
  const hint = page.getByRole('button', {name: 'Landscape recommended'});
  await expect(hint).toBeVisible();
  await hint.click();
  await expect(page.getByRole('button', {name: 'Portrait'})).toBeVisible();
  await expect(hint).toBeHidden();
});

// a drive by hand runs in recording mode: the dashboard leads back to it, it doesn't offer to leave recording mode
test('while driving for the calibration the dashboard leads back to it', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/calibration/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start calibration'}).click();
  const sheet = page.getByRole('dialog', {name: 'Ready to calibrate?'});
  await expect(sheet.getByText('Check both points above, then it starts.')).toBeVisible();
  await sheet.getByRole('checkbox', {name: /Room to drive/}).check();
  await sheet.getByRole('checkbox', {name: /You stay with it/}).check();
  await sheet.getByRole('button', {name: "Let's go"}).click();
  await page.getByRole('button', {name: 'Start calibration'}).click();
  await expect(page.getByText('Stand still 10 s', {exact: true})).toBeVisible();
  await tab(page, '/').click();
  await expect(page.getByRole('link', {name: 'Back to calibration'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Leave recording mode'})).toBeHidden();
  await page.getByRole('link', {name: 'Back to calibration'}).click();
  await expect(page).toHaveURL(/\/calibration\/?$/);
  await expect(page.getByText('Stand still 10 s', {exact: true})).toBeVisible();
});

// one on the next mow isn't driven by hand: recording mode started meanwhile is the record page's, not the calibration's
test('a calibration on the next finished mow leaves recording mode to the record page', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/calibration/');
  await demoDocked(page);
  await page.getByText('On the next mow').click();
  await page.getByRole('button', {name: 'Start calibration'}).click();
  await page.getByRole('dialog', {name: 'Ready to calibrate?'}).getByRole('button', {name: "Let's go"}).click();
  await expect(page.getByText("The mower measures while it mows. You don't need to do anything.")).toBeVisible();
  await demoAction(page, 'mower_logic:idle/start_area_recording');
  await tab(page, '/').click();
  const back = page.getByRole('link', {name: 'Back to recording'});
  await expect(back).toBeVisible();
  await expect(page.getByRole('button', {name: 'Leave recording mode'})).toBeVisible();
  await back.click();
  await expect(page.locator('button:visible', {hasText: 'Record outline'}).first()).toBeVisible();
  await expect(page).toHaveURL(/\/record\/?$/);
});

// its start is held back like the dashboard's: in an emergency stop and for a moment after it's reset
test('a calibration on the next finished mow starts mowing only without an emergency stop', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/calibration/');
  await demoDocked(page);
  await page.getByText('On the next mow').click();
  await page.getByRole('button', {name: 'Start calibration'}).click();
  await page.getByRole('dialog', {name: 'Ready to calibrate?'}).getByRole('button', {name: "Let's go"}).click();
  const start = page.getByRole('button', {name: 'Start mowing'});
  await expect(start).toBeEnabled();
  await demoEmergency(page);
  await expect(start).toBeDisabled();
  await demoAction(page, 'mower_logic/reset_emergency');
  await expect(start).toBeDisabled();
  await expect(start).toBeEnabled();
});

test('the guide for calibrating opens from the settings', async ({page}) => {
  await page.goto('/settings/#guides');
  await page.getByRole('link', {name: 'Calibrating'}).click();
  await expect(page.getByRole('heading', {name: 'Turning on the spot'})).toBeVisible();
  await page.getByRole('link', {name: 'To the calibration'}).click();
  await expect(page.getByRole('heading', {name: 'Calibration', exact: true})).toBeVisible();
});
