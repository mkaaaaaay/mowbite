import type {Page} from '@playwright/test';
import {cutOff, demoFlag, demoFlagNow, demoDocked, demoWith, expect, settings, SIM, tab, test} from './app';

// the settings of the theft alarm (alarm.settings, api 151)
const alarm = (page: Page) => page.locator('details#alarm');
const button = (page: Page, name: string) => alarm(page).getByRole('button', {name, exact: true});
// (it looks every 15 s)
const stands = (page: Page, how: string) => expect(alarm(page).locator('fieldset')).toHaveAttribute('data-alarm-stands', how, {timeout: 20_000});
async function open(page: Page, set?: object) {
  await demoWith(page, 'Os', 'Sounds');
  if (set) await demoFlag(page, 'mowbiteDemoAlarmSettings', set);
  await page.goto('/settings/#alarm');
  await demoDocked(page);
  await expect(alarm(page).getByRole('switch', {name: 'Alarm'})).toBeVisible();
}
const more = (page: Page) => page.locator('#alarm-more > summary').click();

test.describe('alarm settings', () => {
  test.skip(SIM, 'the demo mower only');

  test('off shows nothing else, on again it is armed', async ({page}) => {
    await open(page);
    await stands(page, 'dock');
    await expect(alarm(page)).toContainText('Armed in the dock');
    await alarm(page).getByRole('switch', {name: 'Alarm'}).click();
    await stands(page, 'off');
    await expect(alarm(page).getByRole('button')).toHaveCount(0);
    await alarm(page).getByRole('switch', {name: 'Alarm'}).click();
    await stands(page, 'dock');
  });

  test('the tiles pick where, what belongs to one goes with it', async ({page}) => {
    await open(page);
    await expect(page.locator('#alarm-more > summary')).toContainText('5 min · 2 m · always · no siren');
    await button(page, 'In the garden').click();
    await expect(button(page, 'In the garden')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#alarm-more > summary')).not.toContainText('5 min');
    await button(page, 'In the dock').click();
    await stands(page, 'none');
    await expect(alarm(page)).toContainText('Not armed right now');
    await more(page);
    await expect(alarm(page).getByRole('group', {name: 'Report'})).toHaveCount(0);
    await expect(alarm(page).getByRole('group', {name: 'Armed after'})).toHaveCount(0);
    await expect(alarm(page).getByRole('group', {name: 'Distance outside the areas'})).toBeVisible();
  });

  test('carrying it: off for a while, said on the dashboard too, back on at once', async ({page}) => {
    await open(page);
    await alarm(page).getByRole('button', {name: "I'm carrying it myself 1 h off"}).click();
    await stands(page, 'paused');
    await expect(alarm(page)).toContainText(/Off until .*\d\d:\d\d/);
    await tab(page, '/').click();
    await expect(page.locator('[data-alarm="paused"]:visible')).toContainText(/Alarm off until .*\d\d:\d\d/);
    await settings(page, 'alarm');
    await button(page, 'Turn back on').click();
    await stands(page, 'dock');
    await tab(page, '/').click();
    await expect(page.locator('[data-alarm="paused"]:visible')).toHaveCount(0);
  });

  test('a value set elsewhere has its place, one turned down goes back with why', async ({page}) => {
    await open(page, {distance: 3});
    await more(page);
    const distance = alarm(page).getByRole('group', {name: 'Distance outside the areas'});
    await expect(distance.getByRole('button')).toHaveText(['1 m', '2 m', '3 m', '5 m', '10 m', '30 m']);
    await expect(distance.getByRole('button', {name: '3 m', exact: true})).toHaveAttribute('aria-pressed', 'true');
    await demoFlagNow(page, 'mowbiteDemoAlarmHeld', true);
    await distance.getByRole('button', {name: '10 m'}).click();
    await expect(alarm(page).getByRole('alert')).toContainText(/^Update running until/);
    await expect(distance.getByRole('button', {name: '3 m', exact: true})).toHaveAttribute('aria-pressed', 'true');
    await demoFlagNow(page, 'mowbiteDemoAlarmHeld', false);
    await distance.getByRole('button', {name: '10 m'}).click();
    await expect(distance.getByRole('button', {name: '10 m'})).toHaveAttribute('aria-pressed', 'true');
    await expect(alarm(page).getByRole('alert')).toHaveCount(0);
  });

  test('says whether messages about it come, right after they were switched on', async ({page}) => {
    await open(page);
    await more(page);
    const comes = alarm(page).getByText("You'll get a notification if the alarm is changed, paused, or turned off.");
    await expect(alarm(page).getByText('Alarm notifications are off.')).toBeVisible();
    await expect(comes).toHaveCount(0);
    await alarm(page).getByRole('link', {name: 'Alarm notifications are off.'}).click();
    await page.locator('#notify').getByRole('switch', {name: 'Send push messages'}).check();
    await settings(page, 'alarm');
    await expect(comes).toBeVisible();
    await expect(alarm(page).getByText('Alarm notifications are off.')).toHaveCount(0);
  });

  test('hours over midnight, the same twice is not sent', async ({page}) => {
    await open(page);
    await more(page);
    await button(page, 'From … to …').click();
    await expect(alarm(page)).toContainText('Until 07:00 the next morning.');
    await alarm(page).getByLabel('From').fill('07:00');
    await expect(alarm(page)).toContainText('Start and end have to differ.');
    await alarm(page).getByLabel('From').fill('21:30');
    await alarm(page).getByLabel('From').blur();
    await more(page);
    await expect(page.locator('#alarm-more')).toContainText('21:30 to 07:00');
  });

  test('without a speaker there is no siren', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoSpeaker', 'absent');
    await open(page);
    await more(page);
    await expect(alarm(page).getByRole('group', {name: 'Hours'})).toBeVisible();
    await expect(alarm(page).getByRole('group', {name: 'Siren on the mower'})).toHaveCount(0);
  });

  for (const lang of ['en-US', 'de-DE'])
    test.describe(lang, () => {
      test.use({locale: lang, viewport: {width: 340, height: 800}});
      test('nothing is cut off on a small phone', async ({page}) => {
        await demoWith(page, 'Os', 'Sounds');
        await page.goto('/settings/#alarm');
        await demoDocked(page);
        await more(page);
        await alarm(page).getByRole('button', {name: /^(From … to …|Von … bis …)$/}).click();
        expect(await cutOff(alarm(page))).toEqual([]);
      });
    });
});
