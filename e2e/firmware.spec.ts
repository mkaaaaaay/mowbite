import type {Page} from '@playwright/test';
import {demoDocked, demoEmergency, demoFlag, demoFlagNow, demoStopped, demoWith, expect, HOME_ONLY, SIM, tab, test} from './app';

// The firmware of a Tron's boards among the updates (lib/firmware): asked, written, tested at the mower, and a mower held
// until that's done
const PATH = '/settings/#update';
const NOT_YET = "The mower won't drive again until the new firmware has been tested.";

async function open(page: Page, flag: true | string, path = PATH) {
  await demoWith(page, 'Os', 'Updates');
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoFlag(page, 'mowbiteDemoBoardFirmware', flag);
  await page.goto(path);
}
const card = (page: Page) => page.locator('#update [data-part="firmware"]');
const run = (page: Page) => page.locator('[data-update="firmware"]');
const lock = (page: Page) => page.locator('[data-firmware-lock]');
const step = (page: Page, key: string) => run(page).locator(`[data-step="${key}"]`);
const button = (page: Page, name: string) => page.locator('#update').getByRole('button', {name, exact: true});
const stay = (page: Page, phase: string | null) => demoFlagNow(page, 'mowbiteDemoBoardFirmwareStay', phase);
// from the card through its question
async function write(page: Page) {
  await card(page).getByRole('button', {name: 'Update', exact: true}).click();
  await card(page).getByRole('button', {name: 'Update', exact: true}).click();
}

test.describe('the firmware of the boards', () => {
  test.skip(SIM, 'the demo mower only');

  test('no card on a mower without it', async ({page}) => {
    await demoWith(page, 'Os', 'Updates');
    await page.goto(PATH);
    await expect(page.locator('#update [data-part="os"]')).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });

  test('each board with what runs, an update counted, asked about and called off while it waits', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoUpdateGate', 'NOT_CHARGING');
    await open(page, true);
    await expect(page.locator('#update')).toContainText('2 updates available');
    await expect(card(page).locator('[data-board]')).toHaveText(['Drive board1.4.2', 'Blade board2.0.7 → 2.1.0', 'GPS board5.1.0']);
    await expect(card(page)).toContainText('Update available');
    await card(page).getByRole('button', {name: 'Update', exact: true}).click();
    await expect(card(page).getByRole('heading')).toHaveText('Blade board: install firmware 2.1.0?');
    await expect(card(page)).toContainText('afterwards you press STOP on the mower once');
    // the demo has a MowBite OS to go back to
    await expect(card(page)).toContainText('This may delete the previous version of MowBite OS.');
    await card(page).getByRole('button', {name: 'Cancel'}).click();
    await expect(card(page).getByRole('heading')).toHaveCount(0);
    await expect(run(page)).toHaveCount(0);

    await write(page);
    await expect(run(page).getByRole('heading')).toHaveText('Blade board is being updated');
    await expect(step(page, 'gate')).toContainText("The mower isn't charging.");
    // the other parts wait for it
    await expect(page.locator('#update [data-part="os"] button')).toHaveCount(0);
    await expect(card(page).getByRole('button')).toHaveCount(0);
    await run(page).getByRole('button', {name: 'Cancel'}).click();
    await expect(card(page)).toContainText('update of Blade board canceled.');
    await expect(lock(page)).toHaveCount(0);
  });

  test('written without a way out, then the reset, STOP at the mower and the check', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoBoardFirmwareStay', 'write');
    await open(page, true);
    await demoDocked(page);
    await write(page);
    await expect(step(page, 'write')).toContainText('45 % · attempt 2');
    await expect(run(page)).toContainText("Don't do anything now, don't turn the mower off.");
    await expect(run(page).getByRole('button')).toHaveCount(0);

    await demoEmergency(page, ['LIFT']);
    await stay(page, null);
    await expect(step(page, 'stop')).toContainText('Reset the emergency stop first.');
    await expect(step(page, 'stop')).toContainText(/[23]:\d\d left/);
    await expect(run(page).locator('[data-press-stop]')).toHaveCount(0);
    await run(page).getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect.poll(() => demoStopped(page)).toBe(0);
    await expect(run(page).locator('[data-press-stop]')).toContainText('Press STOP on the mower now, then release it.');
    await expect(run(page)).toContainText(NOT_YET);

    await stay(page, 'check');
    await demoEmergency(page, ['STOP']);
    await expect(step(page, 'stop')).toHaveText('STOP tested');
    await expect(step(page, 'check')).toContainText('The emergency stop stays on until you reset it.');
    await run(page).getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect(run(page).getByRole('button')).toHaveCount(0);
    await stay(page, null);
    await expect(card(page)).toContainText('Blade board updated.');
    await expect(card(page).locator('[data-board="cutter"]')).toHaveText('Blade board2.1.0');
    await expect(card(page)).toContainText('Up to date');
    await expect(lock(page)).toHaveCount(0);
  });

  test('MowBite OS off for the writing is nothing to restart', async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoHostOs', 'stopped');
    await demoFlag(page, 'mowbiteDemoBoardFirmwareStay', 'write');
    await open(page, true);
    // off without a reason it does say so
    await expect(page.locator('#update [data-os]')).toContainText('MowBite OS is stopped.');
    await write(page);
    await expect(step(page, 'write')).toContainText('45 %');
    await expect(page.locator('#update [data-os]')).toHaveCount(0);
    await tab(page, '/').click();
    await expect(page.locator('[data-firmware-held]:visible')).toContainText('Blade board is being updated');
    await expect(page.locator('[data-os]:visible')).toHaveCount(0);
  });

  test("the app's own STOP doesn't count as the button on the mower", async ({page}) => {
    await open(page, 'STOP_TEST');
    await demoDocked(page);
    await button(page, 'Start the test again').click();
    await expect(run(page).locator('[data-press-stop]')).toContainText('not STOP in the app');
    await demoEmergency(page, ['REMOTE_STOP']);
    await expect(step(page, 'stop')).toContainText('Reset the emergency stop first.');
    await run(page).getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect(run(page).locator('[data-press-stop]')).toBeVisible();
    await demoEmergency(page, ['STOP']);
    await expect(card(page)).toContainText('Blade board updated.');
  });

  test('the GPS board: positions outdoors instead of STOP', async ({page}) => {
    await open(page, 'gps');
    await card(page).getByRole('button', {name: 'Update', exact: true}).click();
    await expect(card(page)).toContainText('carry the mower outdoors for this');
    await expect(card(page)).not.toContainText('press STOP');
    await card(page).getByRole('button', {name: 'Update', exact: true}).click();
    await expect(step(page, 'positions')).toContainText('Carry the mower outdoors.');
    await expect(step(page, 'positions')).toContainText(/(10|9):\d\d left/);
    await expect(step(page, 'stop')).toHaveCount(0);
    await demoFlagNow(page, 'mowbiteDemoBoardFirmwareOutdoors', true);
    await expect(card(page)).toContainText('GPS board updated.');
  });

  test('a silent board and a file that is not there', async ({page}) => {
    await open(page, 'missing');
    await expect(card(page).locator('[data-board="cutter"]')).toHaveText('Blade boardnot responding');
    await expect(card(page)).toContainText("This board isn't reporting its firmware, so there's no update for it.");
    await expect(card(page)).toContainText("There's newer firmware, but it isn't on the mower yet.");
    await expect(card(page)).not.toContainText('Up to date');
    await expect(card(page).getByRole('button')).toHaveCount(0);
  });

  test('how the last one ended', async ({page}) => {
    await open(page, 'refused');
    await expect(page.locator('#update')).toContainText('Blade board: update not installed');
    await expect(page.locator('#update')).toContainText('Everything stays as it is.');
    // still there to install
    await expect(card(page).getByRole('button', {name: 'Update', exact: true})).toBeVisible();
    await demoFlag(page, 'mowbiteDemoBoardFirmware', 'failed');
    await page.reload();
    await expect(page.locator('#update')).toContainText('Blade board: update failed');
    await expect(page.locator('#update')).toContainText('The new firmware is missing on the mower');
    await demoFlag(page, 'mowbiteDemoBoardFirmware', 'aborted');
    await page.reload();
    await expect(card(page)).toContainText('update of Blade board canceled.');
  });

  test('held after a write that failed: only writing it again, after its question', async ({page}) => {
    await open(page, 'WRITE_FAILED');
    await expect(lock(page)).toContainText('The mower stays stopped.');
    await expect(lock(page)).toContainText("Blade board: The firmware wasn't written properly");
    await expect(button(page, 'Start the test again')).toHaveCount(0);
    // said once, and no update to count
    await expect(page.locator('#update')).not.toContainText('update failed');
    await expect(page.locator('#update')).toContainText('1 update available');
    await button(page, 'Write the firmware again').click();
    await expect(page.locator('#update').getByRole('heading', {name: 'Blade board: write firmware 2.1.0 again?'})).toBeVisible();
    await expect(page.locator('#update')).toContainText("It can't drive, so carry it there.");
    await button(page, 'Write the firmware again').click();
    await expect(run(page).getByRole('heading')).toHaveText('Blade board is being updated');
  });

  test('held without knowing the board, without a reason, and without a file', async ({page}) => {
    await open(page, 'unclear');
    await expect(lock(page)).toContainText("The mower doesn't know which board didn't finish.");
    await expect(card(page)).toHaveCount(0);
    await expect(lock(page).getByRole('button')).toHaveText(['Write', 'Write', 'Write']);
    await lock(page).getByRole('button').first().click();
    await expect(page.locator('#update').getByRole('heading', {name: 'Drive board: write firmware 1.4.2 again?'})).toBeVisible();

    await demoFlag(page, 'mowbiteDemoBoardFirmware', 'lost');
    await page.reload();
    await expect(lock(page).getByRole('button')).toHaveText(['Start the test again', 'Write the firmware again']);
    await expect(lock(page)).toContainText("The new firmware isn't fully tested yet");

    await demoFlag(page, 'mowbiteDemoBoardFirmware', 'nofile');
    await page.reload();
    await expect(lock(page)).toContainText('Blade board: The new firmware is missing on the mower');
    await expect(lock(page).getByRole('button')).toHaveCount(0);

    // only listened to, then both tests
    await demoFlag(page, 'mowbiteDemoBoardFirmware', 'unknown');
    await demoFlag(page, 'mowbiteDemoBoardFirmwareStay', 'connect');
    await page.reload();
    await button(page, 'Start the test again').click();
    await expect(run(page).getByRole('heading')).toHaveText('Testing the firmware');
    await expect(run(page).locator('[data-step]')).toHaveText(['Restart MowBite OS', '2Test STOP on the mower', '3Check GPS positions', '4Check connection to the boards']);
    await expect(run(page)).toContainText(NOT_YET);
    await expect(run(page)).not.toContainText('has to be written again');
  });

  test('the overview while it is held: why, the way there, and nothing that sets it off', async ({page}) => {
    await open(page, 'STOP_TEST', '/');
    await demoDocked(page);
    const held = page.locator('[data-firmware-held]:visible');
    await expect(held).toContainText('The mower stays stopped.');
    await expect(held).toContainText('Finish the test under Updates.');
    await expect(page.getByRole('button', {name: 'Start', exact: true})).toBeDisabled();
    await expect(page.getByRole('button', {name: 'Mow by hand'})).toBeDisabled();
    // the banner says it, no second line under the button
    await expect(page.locator('[data-no-start]')).toHaveCount(0);
    await held.getByRole('link', {name: 'To the updates'}).click();
    await button(page, 'Start the test again').click();
    await expect(run(page).locator('[data-press-stop]')).toBeVisible();
    await tab(page, '/').click();
    await expect(held).toContainText('Press STOP on the mower now, then release it.');
    await demoEmergency(page, ['STOP']);
    await expect(held).toHaveCount(0);
    await page.getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect(page.getByRole('button', {name: 'Start', exact: true})).toBeEnabled();
    await expect(page.getByRole('link', {name: 'Mow by hand'})).toBeVisible();
  });

  test('from away: shown, nothing to start', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoAway', true);
    await open(page, true);
    await expect(card(page).locator('[data-home-only]')).toHaveText(HOME_ONLY);
    await expect(card(page).getByRole('button')).toHaveCount(0);
    await demoFlag(page, 'mowbiteDemoBoardFirmware', 'STOP_TEST');
    await page.reload();
    await expect(lock(page).locator('[data-home-only]')).toHaveText(HOME_ONLY);
    await expect(lock(page).getByRole('button')).toHaveCount(0);
  });
});
