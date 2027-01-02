import type {Page} from '@playwright/test';
import {cutOff, demoBack, demoDrop, demoFlag, demoFlagNow, demoDocked, demoWith, expect, noLoginNote, settings, SIM, tab, test} from './app';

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
    await expect(page.locator('#alarm-more > summary')).toContainText('5 min · 2 m · always');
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
    await expect(button(page, 'Lights')).toBeVisible();
    await expect(button(page, 'Siren')).toHaveCount(0);
    await button(page, 'Trigger alarm').click();
    await expect(button(page, 'With lights')).toBeVisible();
  });

  // api 156
  test('what happens in an alarm: its tiles, when each begins, for how long, the tone', async ({page}) => {
    await open(page);
    const during = page.locator('#alarm-during');
    await expect(during.locator('> summary')).toContainText('lights 10 min');
    await button(page, 'Siren').click();
    await expect(during.locator('> summary')).toContainText('siren 1 min · lights 10 min');
    await during.locator('> summary').click();
    const tone = during.getByRole('group', {name: 'Tone'});
    await tone.getByRole('button', {name: 'Horn'}).click();
    await expect(tone.getByRole('button', {name: 'Horn'})).toHaveAttribute('aria-pressed', 'true');
    await expect(during.getByRole('group', {name: 'Starts'})).toHaveCount(2);
    await button(page, 'In the dock').click();
    await expect(during.getByRole('group', {name: 'Starts'})).toHaveCount(0);
  });

  test('set off by hand after a question, cleared there with a second tap', async ({page}) => {
    await open(page);
    await button(page, 'Trigger alarm').click();
    await expect(alarm(page)).toContainText("This won't stop the mower if it's driving.");
    await button(page, 'Without siren and lights').click();
    await stands(page, 'taken');
    await expect(alarm(page)).toContainText('Alarm: triggered manually');
    await button(page, 'Clear the alarm').click();
    await page.waitForTimeout(700);
    await button(page, 'Tap again to clear the alarm').click();
    await stands(page, 'dock');
  });

  test('a code for the mower: seen only while it is made, as the mower takes it', async ({page}) => {
    await open(page);
    const code = page.locator('#alarm-code');
    await expect(code.locator('> summary')).toContainText('not set');
    await code.locator('> summary').click();
    await button(page, 'Set a code').click();
    for (let i = 0; i < 3; i++) await button(page, 'OK').click();
    await expect(button(page, 'OK')).toBeDisabled();
    await expect(button(page, 'Save code')).toBeDisabled();
    await button(page, 'Home').click();
    await button(page, 'Save code').click();
    await expect(code).toContainText('On the mower, press OK briefly, then enter the code.');
    await expect(button(page, 'Home')).toHaveCount(0);
    await button(page, 'Delete').click();
    await page.waitForTimeout(700);
    await button(page, 'Sure? Delete').click();
    await expect(button(page, 'Set a code')).toBeVisible();
  });

  // api 157
  test('photos: on after a word on who they show, each alarm with its own, deleted with a second tap', async ({page}) => {
    await demoWith(page, 'Cameras');
    await open(page);
    await button(page, 'Photos').click();
    await expect(alarm(page)).toContainText('The photos show whoever is there');
    await button(page, 'Turn on').click();
    await expect(button(page, 'Photos')).toHaveAttribute('aria-pressed', 'true');
    const photos = page.locator('#alarm-photos');
    await expect(photos.locator('> summary')).toContainText('32 photos');
    await photos.locator('> summary').click();
    const grid = photos.locator('button:has(img)');
    await expect(grid).toHaveCount(12);
    await photos.getByRole('button', {name: 'Show older'}).click();
    await expect(grid).toHaveCount(24);
    await grid.first().click();
    await expect(photos.locator('figure img')).toBeVisible();
    await photos.getByRole('button', {name: 'Delete these photos'}).click();
    await page.waitForTimeout(700);
    await photos.getByRole('button', {name: 'Sure? Delete'}).click();
    await expect(grid).toHaveCount(8);
    await button(page, 'Photos').click();
    await expect(photos).toBeVisible();
  });

  test('the newest photo is on the dashboard, a tap opens all of them', async ({page}) => {
    await demoWith(page, 'Os', 'Cameras');
    await demoFlag(page, 'mowbiteDemoAlarm', 'taken');
    // (the settings of the app were looked at last)
    await page.addInitScript(() => localStorage.setItem('settingsTab', 'app'));
    await page.goto('/');
    await page.locator('[data-alarm="taken"]').getByRole('link', {name: /Photo from \d\d:\d\d:\d\d/}).click();
    await expect(page.locator('#alarm-photos')).toHaveAttribute('open', '');
    await expect(page.locator('#alarm-photos')).toBeInViewport();
  });

  // api 158
  test('telegram: a bot, its token, the chat that opens the link; what is sent shows only then', async ({page}) => {
    // (the mower's own messages, notify.*, come with its login)
    await demoWith(page, 'Login');
    await noLoginNote(page);
    await open(page);
    const reports = page.locator('#alarm-reports');
    await expect(reports.locator('> summary')).toContainText('no phone registered yet');
    await reports.locator('> summary').click();
    await expect(reports).toContainText('Register in the MowBite app on your phone');
    await expect(reports.getByRole('switch')).toHaveCount(0);
    await button(page, 'Set up').click();
    const token = reports.getByLabel('Enter the token');
    await token.fill('wrong');
    await button(page, 'Next').click();
    await expect(reports.getByRole('alert')).toContainText("Bot not found: Telegram doesn't know this token.");
    await token.fill(`123456789:${'A'.repeat(35)}`);
    await button(page, 'Next').click();
    await expect(reports.getByRole('link', {name: 'Open Telegram'})).toHaveAttribute('href', /^https:\/\/t\.me\//);
    await demoFlagNow(page, 'mowbiteDemoTelegram', 'Alex');
    await expect(reports).toContainText('connected to “Alex”');
    await expect(reports.getByRole('switch', {name: 'Send location'})).toBeChecked();
    await button(page, 'Send a test').click();
    await expect(reports).toContainText('Test sent.');
    await button(page, 'Remove').click();
    await expect(button(page, 'Set up')).toBeVisible();
    await expect(reports.getByRole('switch')).toHaveCount(0);
  });

  test('with the login on and an older MowBite Host neither code nor telegram goes out', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoLogin', 'set');
    await demoFlag(page, 'mowbiteDemoOldHost', true);
    await demoWith(page, 'Os', 'Sounds');
    await page.goto('/');
    const layer = page.locator('[data-login-layer]');
    await layer.getByLabel('Password', {exact: true}).fill('demo password');
    await layer.getByRole('button', {name: 'Sign in', exact: true}).click();
    await expect(layer).toHaveCount(0);
    await settings(page, 'alarm');
    await page.locator('#alarm-code > summary').click();
    await expect(page.locator('#alarm-code')).toContainText('With a password set, this needs a MowBite Host update first.');
    await expect(button(page, 'Set a code')).toBeDisabled();
    await page.locator('#alarm-reports > summary').click();
    await expect(button(page, 'Set up')).toBeDisabled();
  });

  test('an older MowBite OS has the alarm as before', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoOsApi', 155);
    await open(page);
    await expect(alarm(page).getByRole('group', {name: 'During an alarm'})).toHaveCount(0);
    await expect(button(page, 'Trigger alarm')).toHaveCount(0);
    await expect(alarm(page).locator('#alarm-during, #alarm-reports, #alarm-code, #alarm-photos')).toHaveCount(0);
    await more(page);
    await expect(alarm(page).getByRole('group', {name: 'Siren on the mower'})).toBeVisible();
  });

  for (const lang of ['en-US', 'de-DE'])
    test.describe(lang, () => {
      test.use({locale: lang, viewport: {width: 320, height: 800}});
      test('nothing is cut off on a small phone', async ({page}) => {
        await demoWith(page, 'Os', 'Sounds');
        await page.goto('/settings/#alarm');
        await demoDocked(page);
        for (const part of ['during', 'reports', 'code']) await page.locator(`#alarm-${part} > summary`).click();
        await alarm(page).getByRole('button', {name: /^(Set up|Einrichten)$/}).click();
        await alarm(page).getByRole('button', {name: /^(Set a code|Code festlegen)$/}).click();
        await more(page);
        await alarm(page).getByRole('button', {name: /^(From … to …|Von … bis …)$/}).click();
        expect(await cutOff(alarm(page))).toEqual([]);
      });
    });
});

// the android app around the page: its plugin for the messages (PushPlugin.java) as far as the alarm uses it, what was
// called in window.pushCalls
async function inApp(page: Page, report: object | null) {
  await page.addInitScript((kept) => {
    const calls: string[] = [];
    let key = false;
    const status = {distributors: [{id: 'io.heckel.ntfy', name: 'ntfy'}], distributor: null, endpoint: null as string | null, failed: null, permission: 'granted'};
    const plugin: Record<string, () => unknown> = {
      status: () => status,
      register: () => void (status.endpoint = 'https://ntfy.sh/upPhone?up=1'),
      newAlarmKey: () => ({id: 'k1', key: btoa('k'.repeat(32))}),
      alarmKeyTaken: () => void (key = true),
      hasAlarmKey: () => ({any: key}),
      alarmReport: () => ({report: kept}),
      alarmOver: () => undefined,
    };
    const fixed = (value: unknown) => ({get: () => value, set: () => {}});
    const native = Object.defineProperties(
      {
        PluginHeaders: [
          {
            name: 'MowbitePush',
            methods: [...Object.keys(plugin).map((name) => ({name, rtype: 'promise'})), ...['addListener', 'removeListener'].map((name) => ({name, rtype: 'callback'}))],
          },
        ],
      },
      {
        nativeCallback: fixed(async () => '1'),
        isNativePlatform: fixed(() => true),
        nativePromise: fixed(async (_: string, method: string) => {
          calls.push(method);
          return plugin[method]?.();
        }),
      },
    );
    Object.defineProperty(window, 'Capacitor', {get: () => native, set: () => {}});
    Object.assign(window, {androidBridge: {}, pushCalls: calls});
  }, report);
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as {pushCalls: string[]}).pushCalls);

test.describe('the alarm in the app', () => {
  test.skip(SIM, 'the demo mower only');

  test('this phone registers with a key of its own, then what it gets can be set', async ({page}) => {
    await inApp(page, null);
    await demoWith(page, 'Login');
    await noLoginNote(page);
    await open(page);
    const reports = page.locator('#alarm-reports');
    await reports.locator('> summary').click();
    await expect(reports).toContainText('This phone');
    await button(page, 'Register').click();
    await expect(reports).toContainText('registered');
    await expect(button(page, 'Register')).toHaveCount(0);
    await expect(reports.getByRole('switch', {name: 'Send location'})).toBeChecked();
    expect(await calls(page)).toEqual(expect.arrayContaining(['newAlarmKey', 'alarmKeyTaken']));
  });

  test('out of reach the last report shows, without clearing; back and quiet it is over', async ({page}) => {
    const t = Math.floor(Date.now() / 1000) - 240;
    await inApp(page, {alarm: t, state: 'taken', position: {lat: 52.47452, lon: 13.40512, accuracy: 12.6, t: t + 60}, picture: null});
    await demoWith(page, 'Os');
    await page.goto('/');
    await expect(page.locator('main section').first()).toContainText('Mow motor');
    await expect(page.locator('[data-alarm]')).toHaveCount(0);
    await expect.poll(() => calls(page)).toContain('alarmOver');
    await demoDrop(page);
    const card = page.locator('[data-alarm="taken"]');
    await expect(card).toContainText('Alarm report');
    await expect(card).not.toContainText('no longer in its place');
    await expect(card).toContainText(/Position accurate to 13 m, as of \d\d:\d\d/);
    await expect(card.getByRole('link', {name: 'Google Maps'})).toBeVisible();
    await expect(card.locator('[data-alarm-clear]')).toHaveCount(0);
    await demoBack(page);
    await expect(page.locator('[data-alarm]')).toHaveCount(0);
  });
});
