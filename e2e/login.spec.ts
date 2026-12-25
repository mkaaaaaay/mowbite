import type {DemoLogin} from '@/lib/demo/auth';
import type {Page} from '@playwright/test';
import {demoDocked, demoEmergency, demoFlag, demoFlagNow, demoWith, expect, settings, SIM, tab, test} from './app';

// MowBite OS's login (FP56) on the demo mower with window.mowbiteDemoLogin (lib/demo/auth): 'set' starts with this password
const PASSWORD = 'demo password';

// offered while another device's window is open
const TAKE_BACK = 'If that wasn’t one of your devices, briefly press On/OK at the mower once now: that takes the confirmation back.';

// the demo mower's side of the login: a press of On/OK, an account taken back, the list filled, what it has now
async function mower<K extends keyof DemoLogin>(page: Page, what: K, ...args: Parameters<DemoLogin[K]>): Promise<ReturnType<DemoLogin[K]>> {
  await page.waitForFunction(() => !!(window as unknown as {mowbiteDemo?: {login?: object}}).mowbiteDemo?.login);
  return page.evaluate(
    ([w, a]) => (window as unknown as {mowbiteDemo: {login: Record<string, (...x: unknown[]) => unknown>}}).mowbiteDemo.login[w](...a),
    [what, args] as const,
  ) as Promise<ReturnType<DemoLogin[K]>>;
}
const layer = (page: Page) => page.locator('[data-login-layer]');
const sheet = (page: Page, name: string) => page.getByRole('dialog', {name});

async function signIn(page: Page, password = PASSWORD, name?: string) {
  const l = layer(page);
  await l.getByLabel('Password', {exact: true}).fill(password);
  if (name) await l.getByLabel('Name of this device').fill(name);
  await l.getByRole('button', {name: 'Sign in', exact: true}).click();
}
async function signedIn(page: Page, ...parts: Parameters<typeof demoWith> extends [Page, ...infer P] ? P : never) {
  await demoWith(page, 'Os', 'Login', ...parts);
  await demoFlag(page, 'mowbiteDemoLogin', 'set');
  await page.goto('/');
  await signIn(page);
  await expect(layer(page)).toHaveCount(0);
}
// the password asked for before a change, five minutes long
async function confirmWith(page: Page, purpose: string, password = PASSWORD) {
  const s = sheet(page, 'Confirm password');
  await expect(s).toContainText(purpose);
  await s.getByLabel('Password', {exact: true}).fill(password);
  await s.getByRole('button', {name: 'Confirm'}).click();
}

// the password's five minutes ended by hand
const lock = (page: Page) => page.getByRole('status').filter({hasText: 'Password confirmed'}).getByRole('button', {name: 'Lock'}).click();

test.describe("MowBite OS's login", () => {
  test.skip(SIM, 'the demo mower only');

  test('offered in the setup while it is off, until skipped', async ({page}) => {
    await demoWith(page, 'Os', 'Login', 'Setup');
    await page.goto('/setup/');
    const note = sheet(page, 'Login recommended');
    await note.getByRole('button', {name: 'Later'}).click();
    const line = page.locator('[data-own="login"]');
    await expect(line).toContainText('Turn on login?');
    await expect(line.getByRole('link')).toHaveAttribute('href', /\/settings\/?#login$/);
    await page.screenshot({path: test.info().outputPath('setup-login.png'), fullPage: true});
    await line.getByRole('button', {name: 'Skip'}).click();
    await expect(line).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('region', {name: 'Setup'})).toBeVisible();
    await expect(line).toHaveCount(0);
  });

  test('the note once, then turning the login on at the mower and signed in', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await page.goto('/');
    const note = sheet(page, 'Login recommended');
    await expect(note).toContainText('STOP always works, with or without a login.');
    await note.getByRole('button', {name: 'Later'}).click();
    await expect(note).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await page.waitForTimeout(500);
    await expect(note).toHaveCount(0);

    await demoDocked(page);
    await settings(page, 'login');
    await page.locator('#login').getByRole('button', {name: 'Turn on'}).click();
    const l = layer(page);
    await expect(l.getByRole('heading', {name: 'Turn the login on'})).toBeVisible();
    await expect(l).toContainText('Step 1 of 3');
    await l.getByRole('button', {name: 'Turn on'}).click();
    await expect(l.getByRole('heading', {name: 'Confirm at the mower'})).toBeVisible();
    await expect(l.getByRole('timer')).toHaveText(/^(2:00|1:5\d) left$/);
    expect(await mower(page, 'press')).toBe(true);
    await expect(l.getByRole('heading', {name: 'Set the password'})).toBeVisible();
    expect((await mower(page, 'inspect')).state).toBe('unset');
    await expect(l.getByRole('timer')).toHaveText(/^(10:00|9:5\d) left for the password$/);
    const set = l.getByRole('button', {name: 'Set the password'});
    await l.getByLabel('Password', {exact: true}).fill('too short');
    await l.getByLabel('Repeat the password').fill('too short');
    await expect(set).toBeDisabled();
    await l.getByLabel('Password', {exact: true}).fill('my new password');
    await l.getByLabel('Repeat the password').fill('my new password');
    await l.getByLabel('Name of this device').fill('Test phone');
    await set.click();
    await expect(l.getByRole('heading', {name: 'The login is on'})).toBeVisible();
    await expect(l).toContainText('This device is signed in as “Test phone” and stays signed in.');
    expect((await mower(page, 'inspect')).accounts).toEqual([expect.objectContaining({name: 'Test phone', kind: 'device'})]);
    // the new password isn't kept after it was set: Home Assistant asks for it
    await l.getByRole('button', {name: 'Create access for Home Assistant'}).click();
    await confirmWith(page, 'To create an access for Home Assistant.', 'my new password');
    await sheet(page, 'Create access for Home Assistant').getByRole('button', {name: 'Cancel'}).click();
    await l.getByRole('button', {name: 'To the dashboard'}).click();
    await expect(l).toHaveCount(0);
    await settings(page, 'login');
    const group = page.locator('[data-login="on"]');
    await expect(group).toContainText('Devices · 1 of 32');
    await expect(group).toContainText('Test phone');
    await expect(group).toContainText('This device');
  });

  test('turning on: the time to press runs out, and the mower must stand still', async ({page}) => {
    await page.clock.install();
    await demoWith(page, 'Os', 'Login');
    await page.goto('/');
    await sheet(page, 'Login recommended').getByRole('button', {name: 'Turn on'}).click();
    const l = layer(page);
    // out mowing when the demo opens
    await l.getByRole('button', {name: 'Turn on'}).click();
    await expect(l).toContainText('The mower is on the move');
    await l.getByRole('button', {name: 'Cancel'}).click();
    await demoDocked(page);
    await settings(page, 'login');
    await page.locator('#login').getByRole('button', {name: 'Turn on'}).click();
    await l.getByRole('button', {name: 'Turn on'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    // the answer first: a jump fires every timer due within it at its end, the app's own timeout before the answer
    await page.clock.runFor(1000);
    await page.clock.fastForward('02:05');
    await expect(l).toContainText('Time’s up');
    expect(await mower(page, 'press')).toBe(false);
    expect((await mower(page, 'inspect')).state).toBe('open');
  });

  // on without a password yet, docked: the first password over the whole screen
  async function firstPassword(page: Page) {
    await demoWith(page, 'Os', 'Login');
    await demoFlag(page, 'mowbiteDemoLogin', 'unset');
    await page.goto('/');
    await demoDocked(page);
    await expect(layer(page).getByRole('heading', {name: 'No password yet'})).toBeVisible();
    return layer(page);
  }
  async function typePassword(l: ReturnType<typeof layer>, password: string) {
    await l.getByLabel('Password', {exact: true}).fill(password);
    await l.getByLabel('Repeat the password').fill(password);
    await l.getByRole('button', {name: 'Set the password'}).click();
  }

  test('a latched emergency stop is at rest too: asked, pressed and the first password set', async ({page}) => {
    const l = await firstPassword(page);
    await demoEmergency(page, ['STOP']);
    await l.getByRole('button', {name: 'Next'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    expect(await mower(page, 'press')).toBe(true);
    await typePassword(l, 'my first password');
    await expect(l.getByRole('heading', {name: 'The login is on'})).toBeVisible();
    expect((await mower(page, 'inspect')).state).toBe('set');
  });

  test('another device asks at the same time: no press for it, then the first password all the same', async ({page}) => {
    const l = await firstPassword(page);
    await l.getByRole('button', {name: 'Next'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    expect(await mower(page, 'other', 'ask')).toBe('AUTH_REQUEST_CONFLICT');
    await expect(l).toContainText('Your request no longer applies');
    await expect(l).toContainText('Don’t press On/OK now, even if the mower still plays a sound.');
    await expect(l.getByRole('timer')).toHaveCount(0);
    expect(await mower(page, 'press')).toBe(false);
    await l.getByRole('button', {name: 'Try again'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    expect(await mower(page, 'press')).toBe(true);
    await typePassword(l, 'my first password');
    await expect(l.getByRole('heading', {name: 'The login is on'})).toBeVisible();
    expect((await mower(page, 'inspect')).state).toBe('set');
  });

  // api 92 says whether the mower plays its tones for a request: each step says the tone or that there is none
  for (const tone of [true, false])
    test(`the tone of a request said as the mower has it (${tone ? 'plays' : 'silent'})`, async ({page}) => {
      await demoFlag(page, 'mowbiteDemoLoginTone', tone);
      const l = await firstPassword(page);
      await expect(l).toContainText(tone ? 'Tap “Next”, the mower plays a short sound every 2 seconds.' : 'Tap “Next”. The mower gives no sound for this.');
      await l.getByRole('button', {name: 'Next'}).click();
      await expect(l).toContainText(
        tone
          ? 'The mower plays a short sound every 2 seconds now. Briefly press On/OK once.'
          : 'Briefly press On/OK once now. The mower gives no sound, so press only while this page asks for it.',
      );
      expect(await mower(page, 'other', 'ask')).toBe('AUTH_REQUEST_CONFLICT');
      await expect(l).toContainText(tone ? 'Don’t press On/OK now, even if the mower still plays its sound.' : 'Don’t press On/OK now. The mower no longer stood still');
    });

  // a second press closes the open window (a mower that says how a window ended): said as that, not as time run out
  test('pressed again at the mower: the confirmation is taken back, said so, the next try sets the password', async ({page}) => {
    const l = await firstPassword(page);
    await l.getByRole('button', {name: 'Next'}).click();
    await expect(l).toContainText('Briefly press On/OK once now, and only while this page asks for it.');
    expect(await mower(page, 'press')).toBe(true);
    const password = l.getByLabel('Password', {exact: true});
    await password.fill('my first password');
    expect(await mower(page, 'press')).toBe(false);
    await expect(l).toContainText('Taken back at the mower');
    await expect(l).toContainText('On/OK was pressed again, that takes the confirmation back. No password was set. Tap “Try again” and press On/OK only once.');
    await expect(l).not.toContainText('The time for the password is up');
    await expect(l.getByRole('button', {name: 'Set the password'})).toHaveCount(0);
    await expect(password).toHaveValue('my first password');
    expect((await mower(page, 'inspect')).state).toBe('unset');
    await l.getByRole('button', {name: 'Try again'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    expect(await mower(page, 'press')).toBe(true);
    await typePassword(l, 'my first password');
    await expect(l.getByRole('heading', {name: 'The login is on'})).toBeVisible();
    expect((await mower(page, 'inspect')).state).toBe('set');
    // the press that took it back is in the activity, though it is no problem (the day is read again every 30 s)
    await l.getByRole('button', {name: 'To the dashboard'}).click();
    await tab(page, '/activity').click();
    await expect(page.getByText('Login: canceled at the mower')).toBeVisible({timeout: 45000});
    await expect(page.getByText('Login: confirmation requested at the mower').first()).toBeVisible();
  });

  test("a press takes another device's confirmation back: offered while its window is open, then this one asks again", async ({page}) => {
    const l = await firstPassword(page);
    expect(await mower(page, 'other', 'ask')).toBeNull();
    expect(await mower(page, 'press')).toBe(true);
    await l.getByRole('button', {name: 'Next'}).click();
    await expect(l).toContainText('Confirmed for another device');
    await expect(l).toContainText(TAKE_BACK);
    expect(await mower(page, 'press')).toBe(false);
    await expect(l).not.toContainText(TAKE_BACK);
    // said without a tap: that window is over
    await expect(l).toContainText('Taken back at the mower');
    await expect(l).toContainText('On/OK was pressed again, that took the confirmation for the other device back. No password was set.');
    await expect(l).toContainText('Tap “Try again” and press only when this page tells you to.');
    await expect(l).not.toContainText('Confirmed for another device');
    expect(await mower(page, 'other', 'set')).toBe('AUTH_NO_WINDOW');
    expect((await mower(page, 'inspect')).state).toBe('unset');
    await l.getByRole('button', {name: 'Try again'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    expect(await mower(page, 'press')).toBe(true);
    await typePassword(l, 'my first password');
    await expect(l.getByRole('heading', {name: 'The login is on'})).toBeVisible();
  });

  test('the press counted for another device: said, and that it set the password', async ({page}) => {
    const l = await firstPassword(page);
    // the other one asked first: this device's request makes both void
    expect(await mower(page, 'other', 'ask')).toBeNull();
    await l.getByRole('button', {name: 'Next'}).click();
    await expect(l).toContainText('Another device asked too');
    await expect(l).toContainText('Your request no longer applies, nothing has changed.');
    expect(await mower(page, 'press')).toBe(false);
    // it asks again and gets the press
    expect(await mower(page, 'other', 'ask')).toBeNull();
    expect(await mower(page, 'press')).toBe(true);
    // said without a tap, and still after one
    await expect(l).toContainText('Confirmed for another device');
    await expect(l).not.toContainText('nothing has changed');
    await l.getByRole('button', {name: 'Try again'}).click();
    await expect(l).toContainText('Confirmed for another device');
    await expect(l).toContainText('A button press on the mower counted for another device.');
    await expect(l).toContainText(TAKE_BACK);
    await expect(l.getByLabel('Password', {exact: true})).toHaveCount(0);
    expect(await mower(page, 'other', 'set')).toBeNull();
    await expect(l.getByRole('heading', {name: 'Another device set a password'})).toBeVisible();
    await expect(l).toContainText('“Forgot the password?” on the sign-in page');
    await l.getByRole('button', {name: 'To the sign-in'}).click();
    await expect(l.getByRole('heading', {name: 'Sign in'})).toBeVisible();
    await signIn(page);
    await expect(l).toHaveCount(0);
  });

  test('a new password at the mower while another device got the press: said, and that it set one', async ({page}) => {
    await signedIn(page);
    await demoDocked(page);
    await settings(page, 'login');
    expect(await mower(page, 'other', 'ask')).toBeNull();
    expect(await mower(page, 'press')).toBe(true);
    await page.locator('[data-login="on"]').getByRole('button', {name: 'Forgot the password?'}).click();
    const l = layer(page);
    await l.getByRole('button', {name: 'Next'}).click();
    await expect(l).toContainText('Confirmed for another device');
    // the state stays set over a new password: how the window ended tells it
    expect(await mower(page, 'other', 'set')).toBeNull();
    await expect(l.getByRole('heading', {name: 'Another device set a password'})).toBeVisible();
    await expect(l).not.toContainText('Confirmed for another device');
  });

  test('turning on, pressed again before the password: the login is on without one, said so', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await page.goto('/');
    await sheet(page, 'Login recommended').getByRole('button', {name: 'Later'}).click();
    await demoDocked(page);
    await settings(page, 'login');
    await page.locator('#login').getByRole('button', {name: 'Turn on'}).click();
    const l = layer(page);
    await l.getByRole('button', {name: 'Turn on'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    expect(await mower(page, 'press')).toBe(true);
    await expect(l.getByRole('heading', {name: 'Set the password'})).toBeVisible();
    expect(await mower(page, 'press')).toBe(false);
    await expect(l).toContainText('Taken back at the mower');
    await expect(l).toContainText('On/OK was pressed again, that takes the confirmation back. The login is on, but there’s no password yet. Tap “Try again” and press On/OK only once.');
    await expect(l).not.toContainText('No password was set');
    expect((await mower(page, 'inspect')).state).toBe('unset');
  });

  test('turning on turned down because MowBite OS needs an update: said, nothing to try again', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await demoFlag(page, 'mowbiteDemoLoginFails', 'newer');
    await page.goto('/');
    await sheet(page, 'Login recommended').getByRole('button', {name: 'Later'}).click();
    await demoDocked(page);
    await settings(page, 'login');
    await page.locator('#login').getByRole('button', {name: 'Turn on'}).click();
    const l = layer(page);
    await l.getByRole('button', {name: 'Turn on'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    expect(await mower(page, 'press')).toBe(true);
    await expect(l).toContainText('Didn’t work');
    await expect(l).toContainText('The mower carries on as before, without a login.');
    await expect(l).toContainText('MowBite OS needs an update first. Update it in Settings › Software and data › Updates, then turn the login on.');
    await expect(l).not.toContainText('Details:');
    await expect(l).not.toContainText('create a support package');
    await expect(l.getByRole('button', {name: 'Try again'})).toHaveCount(0);
    expect((await mower(page, 'inspect')).state).toBe('open');
    await l.getByRole('button', {name: 'Cancel'}).click();
    await expect(l).toHaveCount(0);
  });

  test('a broker that lets everyone read along gets no password, whatever the mower says', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoLoginBroker', 'open');
    const l = await firstPassword(page);
    await l.getByRole('button', {name: 'Next'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    expect(await mower(page, 'press')).toBe(true);
    await typePassword(l, 'my first password');
    await expect(l).toContainText('Password not sent');
    await expect(l).toContainText('so it wasn’t sent.');
    await expect(l.getByRole('heading', {name: 'Set the password'})).toBeVisible();
    expect(await mower(page, 'inspect')).toMatchObject({state: 'unset', accounts: []});
    // again: into the same window, not turned away like another device
    await l.getByRole('button', {name: 'Try again'}).click();
    await expect(l.getByLabel('Password', {exact: true})).toBeVisible();
    await expect(l).not.toContainText('Confirmed for another device');
    await typePassword(l, 'my first password');
    await expect(l).toContainText('Password not sent');
    expect(await mower(page, 'inspect')).toMatchObject({state: 'unset', accounts: []});
  });

  test('signing in: a wrong password, then the right one, with STOP there all along', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await demoFlag(page, 'mowbiteDemoLogin', 'set');
    await page.goto('/');
    const l = layer(page);
    await expect(l.getByRole('heading', {name: 'Sign in'})).toBeVisible();
    await expect(l).toContainText('STOP works without signing in too.');
    // out mowing when the demo opens: STOP above the layer and reachable
    const stop = page.getByRole('button', {name: 'STOP', exact: true});
    await expect(stop).toBeVisible();
    await stop.click({trial: true});
    await signIn(page, 'not the password');
    await expect(l.getByRole('alert')).toHaveText('The password isn’t right.');
    await signIn(page, PASSWORD, 'Test phone');
    await expect(l).toHaveCount(0);
    expect((await mower(page, 'inspect')).accounts.map((a) => a.name)).toEqual(['Test phone']);
  });

  test('STOP above every sheet of the login while the mower is out', async ({page}) => {
    // in the sheet's layer, beside it; a trial click fails while something else would take the tap
    const stopOn = (s: ReturnType<typeof sheet>) => s.locator('xpath=..').getByRole('button', {name: 'STOP', exact: true}).click({trial: true});
    await demoWith(page, 'Os', 'Login');
    await page.goto('/');
    const note = sheet(page, 'Login recommended');
    await stopOn(note);
    await note.getByRole('button', {name: 'Later'}).click();
    await demoFlag(page, 'mowbiteDemoLogin', 'set');
    await page.goto('/');
    await signIn(page);
    await expect(layer(page)).toHaveCount(0);
    await settings(page, 'login');
    const group = page.locator('[data-login="on"]');
    await group.getByRole('button', {name: 'Change password'}).click();
    await stopOn(sheet(page, 'Confirm password'));
    await confirmWith(page, 'To change the password.');
    await stopOn(sheet(page, 'Change password'));
    await sheet(page, 'Change password').getByRole('button', {name: 'Cancel'}).click();
    // confirmed for five minutes: straight to the sheet
    await group.getByRole('button', {name: 'Create access for Home Assistant'}).click();
    const ha = sheet(page, 'Access for Home Assistant');
    await stopOn(ha);
    await ha.getByRole('button', {name: 'Create'}).click();
    await expect(ha).toContainText('Only visible now');
    await stopOn(ha);
  });

  test('five wrong tries hold the next ones back', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await demoFlag(page, 'mowbiteDemoLogin', 'set');
    await page.goto('/');
    const l = layer(page);
    for (let i = 0; i < 5; i++) {
      await signIn(page, `wrong password ${i}`);
      await expect(l.getByRole('alert')).toHaveText('The password isn’t right.');
    }
    await expect(l.getByRole('status')).toContainText('Too many tries');
    await expect(l.getByRole('button', {name: /^Sign in \(in [01]:\d\d\)$/})).toBeDisabled();
  });

  test('with 32 devices signed in one takes the place of the one not seen longest', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await demoFlag(page, 'mowbiteDemoLogin', 'set');
    await page.goto('/');
    await mower(page, 'fill', 32);
    await signIn(page, PASSWORD, 'New phone');
    const l = layer(page);
    await expect(l.getByRole('heading', {name: 'Replace a device'})).toBeVisible();
    const list = l.getByRole('radiogroup', {name: 'Replace a device'});
    await expect(list.getByRole('radio')).toHaveCount(32);
    await expect(list.getByRole('radio').first()).toContainText('Phone 32');
    await expect(list.getByRole('radio').first()).toHaveAttribute('aria-checked', 'true');
    await l.getByRole('button', {name: 'Replace “Phone 32” and sign in'}).click();
    await expect(l).toHaveCount(0);
    const names = (await mower(page, 'inspect')).accounts.map((a) => a.name);
    expect(names).toHaveLength(32);
    expect(names).toContain('New phone');
    expect(names).not.toContain('Phone 32');
  });

  test('a device the mower has not seen since its restart is never the one suggested', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await demoFlag(page, 'mowbiteDemoLogin', 'set');
    await page.goto('/');
    await mower(page, 'fill', 32, 2);
    await signIn(page, PASSWORD, 'New phone');
    const l = layer(page);
    const radios = l.getByRole('radiogroup', {name: 'Replace a device'}).getByRole('radio');
    await expect(radios).toHaveCount(32);
    await expect(radios.first()).toContainText('Phone 32');
    await expect(radios.first()).toHaveAttribute('aria-checked', 'true');
    for (const i of [30, 31]) await expect(radios.nth(i)).toContainText('not seen since the restart');
    await expect(radios.nth(29)).not.toContainText('not seen since the restart');
    await expect(l.getByText("The mower restarted. Devices it hasn't seen since then are at the bottom. They may still be in use.")).toBeVisible();
  });

  test('right after a restart of the mower nothing is suggested, the device to replace has to be picked', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await demoFlag(page, 'mowbiteDemoLogin', 'set');
    await page.goto('/');
    await mower(page, 'fill', 32, 32);
    await signIn(page, PASSWORD, 'New phone');
    const l = layer(page);
    const list = l.getByRole('radiogroup', {name: 'Replace a device'});
    await expect(list.getByRole('radio')).toHaveCount(32);
    await expect(list.locator('[aria-checked="true"]')).toHaveCount(0);
    await expect(l.getByText("The mower restarted. Devices it hasn't seen since then are at the bottom. They may still be in use.")).toBeVisible();
    await expect(l.getByRole('button', {name: 'Replace a device'})).toBeDisabled();
    await list.getByRole('radio').filter({hasText: 'Phone 7'}).click();
    await l.getByRole('button', {name: 'Replace “Phone 7” and sign in'}).click();
    await expect(l).toHaveCount(0);
    const names = (await mower(page, 'inspect')).accounts.map((a) => a.name);
    expect(names).toContain('New phone');
    expect(names).not.toContain('Phone 7');
  });

  test('signed out on another device: it says so and asks to sign in again', async ({page}) => {
    await signedIn(page);
    const name = (await mower(page, 'inspect')).accounts[0].name;
    await mower(page, 'revoke', name);
    const l = layer(page);
    await expect(l.getByRole('alert')).toContainText('This device was signed out');
    await signIn(page);
    await expect(l).toHaveCount(0);
  });

  test('the password before SSH, then not for five minutes, until locked', async ({page}) => {
    await signedIn(page, 'Host');
    await settings(page, 'ssh');
    const card = page.locator('[data-ssh]');
    await expect(card).toContainText('Turning SSH on and setting the root password needs the login password. The root password goes to the mower encrypted');
    await card.getByRole('switch', {name: 'Sign in as root over SSH'}).click();
    await card.getByLabel('New password', {exact: true}).fill('long enough');
    await card.getByLabel('New password again').fill('long enough');
    await card.getByRole('button', {name: 'Turn on'}).click();
    await confirmWith(page, 'To change SSH. After that the app won’t ask again for 5 minutes.', 'not the password');
    await expect(sheet(page, 'Confirm password').getByRole('alert')).toHaveText('The password isn’t right.');
    await confirmWith(page, 'To change SSH.');
    await expect(card).toHaveAttribute('data-ssh', 'on');
    const bar = page.getByRole('status').filter({hasText: 'Password confirmed'});
    await expect(bar).toContainText('5 min left');
    // the next change goes without asking
    await card.getByRole('switch', {name: 'Sign in as root over SSH'}).click();
    await expect(card).toHaveAttribute('data-ssh', 'off');
    await expect(sheet(page, 'Confirm password')).toHaveCount(0);
    await bar.getByRole('button', {name: 'Lock'}).click();
    await expect(bar).toHaveCount(0);
    await card.getByRole('switch', {name: 'Sign in as root over SSH'}).click();
    await expect(sheet(page, 'Confirm password')).toBeVisible();
    await sheet(page, 'Confirm password').getByRole('button', {name: 'Cancel'}).click();
    await expect(card).toHaveAttribute('data-ssh', 'off');
  });

  test('SMS numbers are held back until the password, a change goes in the box', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoCellular', true);
    await signedIn(page, 'Host');
    await settings(page, 'notify');
    const sms = page.locator('[data-sms]');
    await expect(sms).toContainText('Numbers set up: 1');
    await expect(sms).toContainText('You need the password to see or change them.');
    await expect(sms).not.toContainText('+4915123456789');
    await sms.getByRole('button', {name: 'Show or change'}).click();
    await confirmWith(page, 'To change the SMS numbers.');
    const row = sms.locator('[data-sms-number="+4915123456789"]');
    await row.getByRole('button', {name: 'Remove'}).click();
    await row.getByRole('button', {name: 'Tap again to remove'}).click({delay: 700});
    await expect(sms).toHaveAttribute('data-sms', '0');
    // locked: held back again
    await lock(page);
    await expect(sms).toContainText('Numbers set up: 0');
  });

  test('push messages hold the topic back until the password', async ({page}) => {
    await signedIn(page);
    await settings(page, 'notify');
    const group = page.locator('#notify');
    await expect(group).toContainText('The login is on. To see the topic and phones or to change something, the app asks for the password once.');
    await expect(group).toContainText('Topic · set');
    const topic = group.locator('[data-topic]');
    await expect(topic).toHaveCount(0);
    await group.getByRole('button', {name: 'Show/Change'}).click();
    await confirmWith(page, 'To see the topic.');
    await expect(topic).toHaveText('mowbite-demo-k3v8q2');
    const advanced = page.locator('#notify-more');
    await advanced.locator('> summary').click();
    await expect(advanced.getByLabel('Topic', {exact: true})).toHaveValue('mowbite-demo-k3v8q2');
    // locked: held back again, its server and token too
    await lock(page);
    await expect(group).toContainText('Topic · set');
    await expect(topic).toHaveCount(0);
    for (const field of ['Topic', 'ntfy server', 'Access token (optional)']) await expect(advanced.getByLabel(field, {exact: true})).toHaveCount(0);
    await expect(advanced.getByLabel('Name in the messages')).toBeVisible();
  });

  test('push messages switched on: the topic held back stays, a new one comes only after the password', async ({page}) => {
    await signedIn(page);
    await settings(page, 'notify');
    const group = page.locator('#notify');
    const power = group.getByRole('switch', {name: 'Send push messages'});
    const topic = group.locator('[data-topic]');
    await expect(power).toBeChecked();
    await power.click();
    await confirmWith(page, 'To change push messages.');
    await expect(power).not.toBeChecked();
    await lock(page);
    await power.click();
    await confirmWith(page, 'To change push messages.');
    await expect(topic).toHaveText('mowbite-demo-k3v8q2');
    // without one: nowhere to send to, off
    await page.locator('#notify-more > summary').click();
    const field = page.locator('#notify-more').getByLabel('Topic', {exact: true});
    await field.fill('');
    await field.press('Enter');
    await expect(group).toContainText('Saved. No topic, no messages.');
    await expect(power).not.toBeChecked();
    await lock(page);
    await power.click();
    await sheet(page, 'Confirm password').getByRole('button', {name: 'Cancel'}).click();
    await expect(group.getByRole('alert')).toHaveText('Canceled');
    await expect(power).not.toBeChecked();
    await power.click();
    await confirmWith(page, 'To change push messages.');
    await expect(topic).toHaveText(/^mowbite-[a-z0-9]{18}$/);
    await expect(power).toBeChecked();
  });

  test('a name for the push messages typed as the page or its fold goes: nobody asks for the password then', async ({page}) => {
    await signedIn(page);
    const name = page.locator('#notify-more').getByLabel('Name in the messages');
    const line = page.locator('#notify-more > summary');
    const open = async () => {
      await settings(page, 'notify');
      await expect(line).toBeVisible();
      if (!(await name.isVisible())) await line.click();
    };
    const notAsked = async () => {
      await page.waitForTimeout(500);
      await expect(sheet(page, 'Confirm password')).toHaveCount(0);
    };
    await open();
    const before = await name.inputValue();
    await name.fill('Bob');
    await line.click();
    await expect(line).toContainText('The password is needed again for this.');
    await notAsked();
    await line.click();
    await expect(name).toHaveValue('Bob');
    await name.fill('Eve');
    await tab(page, '/schedule').click();
    await notAsked();
    await open();
    await expect(name).toHaveValue(before);
    await name.fill('Bob');
    await page.evaluate(() => window.history.go(-2));
    await expect(line).toHaveCount(0);
    await notAsked();
    await open();
    await expect(name).toHaveValue(before);
    // confirmed already, it is saved
    await page.locator('#notify').getByRole('button', {name: 'Show/Change'}).first().click();
    await confirmWith(page, 'To see the topic.');
    await expect(sheet(page, 'Confirm password')).toHaveCount(0);
    // back before a slow mower answered: the page waits for what was saved
    await page.evaluate(() => {
      const was = window.setTimeout;
      window.setTimeout = ((f: () => void, ms = 0) => was(f, ms + 700)) as typeof window.setTimeout;
    });
    await name.fill('Bob');
    await page.evaluate(() => window.history.go(-2));
    await expect(line).toHaveCount(0);
    await open();
    await expect(name).toHaveValue('Bob');
  });

  test('a new password at the mower, Home Assistant signed out with it after the password once more', async ({page}) => {
    await signedIn(page);
    await demoDocked(page);
    await settings(page, 'login');
    const group = page.locator('[data-login="on"]');
    await group.getByRole('button', {name: 'Create access for Home Assistant'}).click();
    await confirmWith(page, 'To create an access for Home Assistant.');
    await sheet(page, 'Create access for Home Assistant').getByRole('button', {name: 'Create'}).click();
    await sheet(page, 'Access for Home Assistant').getByRole('button', {name: 'Done'}).click();
    await lock(page);
    await group.getByRole('button', {name: 'Forgot the password?'}).click();
    const l = layer(page);
    await l.getByRole('button', {name: 'Next'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    expect(await mower(page, 'press')).toBe(true);
    await l.getByLabel('Password', {exact: true}).fill('my new password');
    await l.getByLabel('Repeat the password').fill('my new password');
    await l.getByRole('button', {name: 'Set the new password'}).click();
    await expect(l).toContainText('Home Assistant is still signed in. Keep it that way?');
    const user = (await mower(page, 'inspect')).accounts.find((a) => a.kind === 'ha')!.user;
    expect(user).toMatch(/^ha-[a-z0-9]{10}$/);
    await expect(l).toContainText(`Home Assistant${user} · `);
    await l.getByRole('group', {name: 'Home Assistant'}).getByRole('button', {name: 'Sign out'}).click();
    await l.getByRole('button', {name: 'Done'}).click();
    await confirmWith(page, 'To sign out “Home Assistant”.', 'my new password');
    await expect(l).toHaveCount(0);
    expect((await mower(page, 'inspect')).accounts.map((a) => a.kind)).toEqual(['device']);
  });

  test('a new password at the mower, the accesses for Home Assistant not listed: said, with where to look', async ({page}) => {
    await signedIn(page);
    await demoDocked(page);
    await settings(page, 'login');
    await page.locator('[data-login="on"]').getByRole('button', {name: 'Forgot the password?'}).click();
    const l = layer(page);
    await l.getByRole('button', {name: 'Next'}).click();
    await expect(l.getByRole('timer')).toHaveText(/ left$/);
    expect(await mower(page, 'press')).toBe(true);
    await l.getByLabel('Password', {exact: true}).fill('my new password');
    await l.getByLabel('Repeat the password').fill('my new password');
    await demoFlagNow(page, 'mowbiteDemoLoginFails', 'devices');
    await l.getByRole('button', {name: 'Set the new password'}).click();
    await expect(l).toContainText('The new password is in effect');
    await expect(l).toContainText('Home Assistant couldn’t be checked. Open Settings › Mower › Login and sign out any access you don’t know.');
  });

  test('an access for Home Assistant, shown once', async ({page}) => {
    await signedIn(page);
    await settings(page, 'login');
    const group = page.locator('[data-login="on"]');
    await group.getByRole('button', {name: 'Create access for Home Assistant'}).click();
    await confirmWith(page, 'To create an access for Home Assistant.');
    const ha = sheet(page, 'Access for Home Assistant');
    await ha.getByRole('button', {name: 'Create'}).click();
    await expect(ha).toContainText('Only visible now');
    await expect(ha.locator('[data-ha-user]')).toHaveText(/^ha-[a-z0-9]{10}$/);
    const user = await ha.locator('[data-ha-user]').innerText();
    await ha.getByRole('button', {name: 'Done'}).click();
    await expect(ha).toHaveCount(0);
    // the list names the access by the user Home Assistant has
    await expect(group).toContainText(`Home Assistant${user} · `);
    expect((await mower(page, 'inspect')).accounts.map((a) => a.kind)).toEqual(['device', 'ha']);
  });

  test('turning the login off with the password, at rest', async ({page}) => {
    await signedIn(page);
    await demoDocked(page);
    await settings(page, 'login');
    await page.locator('[data-login="on"]').getByRole('button', {name: 'Turn the login off'}).click();
    const l = layer(page);
    await l.getByRole('button', {name: 'Turn the login off'}).click();
    const s = sheet(page, 'Confirm password');
    await expect(s).toContainText('To turn the login off.');
    await expect(s).not.toContainText('5 minutes');
    await confirmWith(page, 'To turn the login off.');
    await expect(l.getByRole('heading', {name: 'The login is off'})).toBeVisible();
    expect(await mower(page, 'inspect')).toMatchObject({state: 'open', accounts: []});
    await l.getByRole('button', {name: 'To the settings'}).click();
    await expect(page.locator('#login').getByRole('button', {name: 'Turn on'})).toBeVisible();
  });

  test('the guide has the login only on a mower that has it', async ({page}) => {
    const titles = async () => {
      await page.goto('/guide/app/');
      const seen: string[] = [];
      for (let i = 0; i < 30; i++) {
        seen.push((await page.getByRole('heading', {level: 1}).textContent())?.trim() ?? '');
        if (await page.getByRole('button', {name: 'To the dashboard'}).isVisible()) break;
        await page.getByRole('button', {name: 'Next'}).last().click();
      }
      return seen;
    };
    expect(await titles()).not.toContain('Login');
    await demoWith(page, 'Os', 'Login');
    await page.goto('/');
    await sheet(page, 'Login recommended').getByRole('button', {name: 'Later'}).click();
    expect(await titles()).toContain('Login');
  });
});
