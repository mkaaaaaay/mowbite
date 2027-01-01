import path from 'node:path';
import {demoDocked, demoFlag, demoWith, expect, SIM, tab, test} from './app';

// the modem and its eSIM profiles through MowBite OS's host (the demo's with mowbiteDemoCellular)
test.describe('mobile data', () => {
  test.skip(SIM, 'the demo mower only');

  test('not on a mower without a modem', async ({page}) => {
    await demoWith(page, 'Host');
    await page.goto('/settings/#wifi');
    await expect(page.locator('#wifi')).toBeVisible();
    await expect(page.locator('#cellular')).toHaveCount(0);
  });

  test("a modem's fault is said with what it reports", async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', 'fault');
    await page.goto('/settings/#cellular');
    const card = page.locator('[data-cellular="fault"]');
    await expect(card).toContainText('The modem has a fault.');
    await expect(card).toContainText("the modem doesn't answer");
    await expect(card).toContainText('No signal measured.');
    // restarting it right there, not only under More
    await expect(card.locator('[data-cell-restart-fault]')).toBeVisible();
  });

  test('says why when the mower can not read the modem, instead of an empty group', async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', 'unread');
    await page.goto('/settings/#cellular');
    await expect(page.locator('#cellular').getByRole('alert')).toHaveText("the modem's state can't be read");
    await expect(page.locator('[data-cellular]')).toHaveCount(0);
  });

  test('says no profile is in use only once they are read, and not while online', async ({page}) => {
    const warning = 'None of your profiles is in use';
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', 'fresh');
    await page.goto('/settings/#cellular');
    await expect(page.locator('[data-cellular="data"]')).toBeVisible();
    await expect(page.locator('[data-esims="unread"]')).toContainText('Not read yet.');
    await expect(page.locator('[data-esims]')).not.toContainText(warning);
  });

  test("doesn't warn with the maker's profile in use, also while searching for a network", async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', 'maker');
    await page.goto('/settings/#cellular');
    await expect(page.locator('[data-cellular="searching"]')).toBeVisible();
    await expect(page.locator('[data-esims] [data-esim="0017"]')).toContainText('In use');
    await expect(page.locator('[data-esims]')).not.toContainText('None of your profiles is in use');
  });

  test('warns when none of the profiles is in use', async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', 'unused');
    await page.goto('/settings/#cellular');
    await expect(page.locator('[data-esims="2"]')).toContainText("None of your profiles is in use, so the mower can't go online over mobile data.");
  });

  test("says what a kernel without the protection needs, not the mower's own message", async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', 'kernel');
    await page.goto('/settings/#cellular');
    const card = page.locator('[data-cellular="off"]');
    await expect(card).toContainText("This mower's kernel doesn't have the protection needed for mobile data. Install the latest MowBite Kernel.");
    await expect(card).not.toContainText('no firewall');
  });

  test('its link to the notifications opens them', async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', true);
    await page.goto('/settings/#cellular');
    await page.getByRole('link', {name: 'Who gets an SMS is set under Notifications.'}).click();
    await expect(page.locator('details#notify')).toHaveAttribute('open', '');
    await expect(page.locator('details#notify')).toBeVisible();
  });

  test('numbers for SMS, one added and removed with a second tap', async ({page}) => {
    await demoWith(page, 'Os', 'Login', 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', true);
    await page.goto('/settings/#notify');
    await page.getByRole('button', {name: 'Later'}).click();
    await page.getByRole('tab', {name: 'App'}).click();
    const sms = page.locator('[data-sms]');
    await expect(sms.locator('[data-sms-number="+4915123456789"]')).toContainText('Anna · +4915123456789');
    await sms.locator('[data-sms-add]').click();
    const number = sms.getByLabel('Phone number with country code');
    await number.fill('0170 1234567');
    await expect(sms).toContainText('The number starts with + and the country code.');
    await expect(sms.locator('[data-sms-save]')).toBeDisabled();
    await number.fill('+49 170 1234567');
    await sms.getByLabel('Name', {exact: true}).fill('Ben');
    await sms.locator('[data-sms-save]').click();
    await expect(sms).toHaveAttribute('data-sms', '2');
    const added = sms.locator('[data-sms-number="+491701234567"]');
    await expect(added).toContainText('Ben · +491701234567');
    // changed in its own entry, the number stays
    await added.getByRole('button', {name: 'Change'}).click();
    // the number itself isn't a field then
    await expect(added.getByLabel('Phone number with country code')).toHaveCount(0);
    await added.getByLabel('Name', {exact: true}).fill('Benny');
    await added.locator('[data-sms-save]').click();
    await expect(added).toContainText('Benny · +491701234567');
    await expect(sms).toHaveAttribute('data-sms', '2');
    await added.getByRole('button', {name: 'Remove'}).click();
    await added.getByRole('button', {name: 'Tap again to remove'}).click({delay: 700});
    await expect(sms).toHaveAttribute('data-sms', '1');
  });

  test('the connection, its use and the limit of the month', async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', true);
    await page.goto('/settings/#cellular');
    const group = page.locator('#cellular');
    await expect(group).toContainText('Demo Mobile, no data yet');
    const card = page.locator('[data-cellular]');
    await expect(card).toContainText('On Demo Mobile, no data yet');
    await expect(card).toContainText('Signal fair (\u221297 dBm)');
    const month = new Intl.DateTimeFormat('en-GB', {month: 'long'}).format(new Date());
    await expect(card).toContainText(`4.5 MB of 500 MB used in ${month}`);
    await card.getByRole('button', {name: 'Always'}).click();
    await expect(card.getByRole('button', {name: 'Always'})).toHaveClass(/segmentOn/);
    await card.getByLabel('Data limit per month (MB)').fill('');
    await card.locator('[data-cell-limit]').click();
    await expect(card).toContainText(`4.5 MB used in ${month}`);
    // only at rest, the demo is out mowing
    await card.getByText('More', {exact: true}).click();
    await card.locator('[data-cell-restart]').click();
    await expect(card.getByRole('alert')).toHaveText('Only while the mower stands, does nothing and the blade is still.');
    await demoDocked(page);
    await card.locator('[data-cell-restart]').click();
    await expect(card.locator('[data-cell-job="running"]')).toHaveText('Restarting the modem…');
    await expect(card.locator('[data-cell-job]')).toHaveCount(0);
    await expect(card.getByRole('alert')).toHaveCount(0);
  });

  test('what may go over mobile data is switched on one by one, the limit of the month is told at 80 and 100 %', async ({page}) => {
    // a run from before midnight has no course today
    await page.clock.install({time: new Date().setHours(12, 0, 0, 0)});
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', true);
    await page.goto('/settings/#cellular');
    const card = page.locator('[data-cellular]');
    await expect(card).toContainText('Updates and the live view only if you allow it below.');
    for (const key of ['updates_cellular', 'live_cellular', 'roaming']) await expect(card.locator(`[data-cell-switch="${key}"]`)).not.toBeChecked();
    await card.locator('[data-cell-switch="live_cellular"]').check();
    await expect(card.locator('[data-cell-switch="live_cellular"]')).toBeChecked();
    await expect(card.locator('[data-cell-switch="roaming"]')).not.toBeChecked();
    // 4.5 MB used
    const limit = card.getByLabel('Data limit per month (MB)');
    // more than the host takes
    await limit.fill('10000001');
    await expect(card.locator('[data-cell-limit]')).toBeDisabled();
    await limit.fill('5');
    await card.locator('[data-cell-limit]').click();
    await expect(card).toContainText('4.5 MB of 5.0 MB used in');
    await limit.fill('4');
    await card.locator('[data-cell-limit]').click();
    await expect(card).toContainText('Data limit used up: until next month, or until you raise the limit, mobile data is blocked, correction data included (SMS still go out).');
    // in the day's activity: the 80 % in its course, the limit reached among the problems
    await tab(page, '/activity').click();
    await page.getByRole('button', {name: 'Timeline'}).click();
    await expect(page.getByText('80 % of the data limit used')).toBeVisible();
    await page.getByRole('button', {name: 'Problems'}).click();
    await expect(page.getByText('Data limit used up, mobile data blocked')).toBeVisible();
  });

  test('an eSIM added from a picture of its QR code, used, and the old one deleted with a second tap', async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', true);
    await page.goto('/settings/#cellular');
    const card = page.locator('[data-esims]');
    await expect(card.locator('[data-esim="4821"]')).toContainText('Demo Mobile · …4821');
    await expect(card.locator('[data-esim="4821"]')).toContainText('In use');
    await expect(card.locator('[data-esim="0017"]')).toContainText('Profile …0017');
    await expect(card.locator('[data-esim="0017"]')).toContainText("Can't be deleted");
    // the eSIM's own number only on asking
    const eid = card.locator('[data-esim-eid]');
    const number = eid.getByText('89049032000001000000123456789012');
    await expect(number).toBeHidden();
    await eid.getByText('EID', {exact: true}).click();
    await expect(number).toBeVisible();

    await card.locator('[data-esim-add]').click();
    const sheet = page.locator('[data-esim-sheet]');
    await expect(sheet).toContainText('An activation code works only once.');
    await expect(sheet.locator('[data-esim-download]')).toBeDisabled();
    await sheet.locator('[data-esim-picture]').setInputFiles(path.join(__dirname, 'fixtures', 'beep.mp3'));
    await expect(sheet.getByRole('alert')).toHaveText('No eSIM code found in this picture.');
    await sheet.locator('[data-esim-picture]').setInputFiles(path.join(__dirname, 'fixtures', 'esim-qr.png'));
    await expect(sheet.locator('[data-esim-server]')).toHaveText('Code from smdp.example.com');
    // a confirmation code the host wouldn't take isn't sent
    const confirmation = sheet.getByLabel('Confirmation code');
    await confirmation.fill('ab cd');
    await expect(sheet.locator('[data-esim-download]')).toBeDisabled();
    await confirmation.fill('');
    // the code itself never shows
    await expect(sheet).not.toContainText('DEMO-MATCHING-ID');
    await sheet.locator('[data-esim-download]').click();
    await expect(sheet).toHaveCount(0);
    await expect(card).toContainText('Profile downloaded. Use it to go online with it.');
    await expect(card).toHaveAttribute('data-esims', '3');
    await expect(card.locator('[data-esim-use-new]')).toBeVisible();
    // the line goes with reading again
    await card.getByRole('button', {name: 'Read again'}).click();
    await expect(card).not.toContainText('Profile downloaded.');
    await expect(card.locator('[data-esim-use-new]')).toHaveCount(0);
    await expect(card.getByRole('button', {name: 'Read again'})).toBeEnabled();

    await demoDocked(page);
    const added = card.locator('[data-esim]').nth(2);
    await added.click();
    await card.locator('[data-esim-open]').getByRole('button', {name: 'Use this profile'}).click();
    await expect(added).toContainText('In use');

    await card.locator('[data-esim="4821"]').click();
    await card.locator('[data-esim-open]').getByLabel('Name').fill('Old one');
    await card.getByRole('button', {name: 'Save name'}).click();
    await expect(card.locator('[data-esim="4821"]')).toContainText('Old one · …4821');
    await card.locator('[data-esim-delete]').click();
    await expect(card).toContainText("A deleted profile can't be brought back.");
    await expect(card.locator('[data-esim="4821"]')).toBeVisible();
    await card.locator('[data-esim-delete]').click({delay: 700});
    await expect(card.locator('[data-esim="4821"]')).toHaveCount(0);
  });

  test('a code typed in stays hidden until shown, a wrong one is said', async ({page}) => {
    await demoWith(page, 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', true);
    await page.goto('/settings/#cellular');
    await page.locator('[data-esim-add]').click();
    const sheet = page.locator('[data-esim-sheet]');
    await sheet.getByRole('button', {name: 'Enter the code'}).click();
    const code = sheet.locator('[data-esim-code]');
    await expect(code).toHaveAttribute('type', 'password');
    await code.fill('1$smdp.example.com$X');
    await expect(sheet.getByRole('alert')).toHaveText("That isn't an eSIM activation code. It starts with LPA:1$.");
    await code.fill('LPA:1$smdp.example.com$FAIL-1');
    await sheet.getByRole('button', {name: 'Show the code'}).click();
    await expect(code).toHaveAttribute('type', 'text');
    await sheet.locator('[data-esim-download]').click();
    await expect(page.locator('[data-esims] [data-cell-job="failed"]')).toContainText("The download didn't work.");
    await expect(page.locator('[data-esims] [data-cell-job="failed"]')).toContainText('The eSIM refused the step, or it failed. Try again');
  });
});
