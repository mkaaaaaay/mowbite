import type {Page} from '@playwright/test';
import {generate, parser, type Packet} from 'mqtt-packet';
import {mowerMac} from '../src/lib/auth/box';
import {toB64url} from '../src/lib/base64';
import {demoDocked, demoEmergency, demoFlag, demoFlagNow, demoHas, demoState, demoWith, expect, SIM, test} from './app';

// The way to the mower from away: the demo mower as if over its second address (window.mowbiteDemoAway), and a second address
// entered in the app's list
const HOME_ONLY = "This only works while you're connected to the mower at home.";
const emergency = async (page: Page) => (await demoHas<{emergency: number}>(page, 'robot_state/json')).emergency;
const away = (page: Page, how: true | 'look' | 'app' | 'refused' = true) => demoFlag(page, 'mowbiteDemoAway', how);
const banner = (page: Page) => page.locator('[data-away]');

test.describe('connected from away', () => {
  test.skip(SIM, 'the demo mower only');

  test('says so on every page, at home it does not', async ({page}) => {
    await page.goto('/');
    await expect(page.getByText('Mowing').first()).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await away(page);
    for (const path of ['/', '/map/', '/schedule/', '/settings/']) {
      await page.goto(path);
      await expect(banner(page)).toHaveText('Connected remotely. Some things only work at home.');
    }
  });

  test('the pages that drive by hand only say that they go at home', async ({page}) => {
    await demoWith(page, 'Os');
    await away(page);
    for (const path of ['/record/', '/hand/', '/calibration/']) {
      await page.goto(path);
      await expect(page.locator('main:visible [data-home-only]')).toHaveText(HOME_ONLY);
      await expect(page.locator('main:visible section button')).toHaveCount(0);
    }
  });

  test('OpenMower: a start and a pause go, the reset after a bumper asks first', async ({page}) => {
    await away(page);
    await page.goto('/');
    await page.getByRole('button', {name: 'Pause', exact: true}).click();
    await expect.poll(() => demoState(page)).toBe('PAUSED');
    await demoEmergency(page, ['COLLISION']);
    const reset = page.locator('main:visible').getByRole('button', {name: 'Reset emergency stop'});
    await expect(reset).toBeEnabled();
    await reset.click();
    const sheet = page.getByRole('alertdialog', {name: 'Reset emergency stop remotely?'});
    await expect(sheet).toContainText('After resetting the emergency stop, the mower may continue mowing on its own right away, with the blade running.');
    // held back for a moment, then calling it off sends nothing
    await expect(sheet.getByRole('button', {name: 'Reset emergency stop'})).toBeDisabled();
    await sheet.getByRole('button', {name: 'Cancel'}).click();
    await expect(sheet).toHaveCount(0);
    expect(await emergency(page)).toBe(1);
    await reset.click();
    await sheet.getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect.poll(() => emergency(page)).toBe(0);
  });

  test('OpenMower: not after STOP or a lift, and not without a reason', async ({page}) => {
    await away(page);
    await page.goto('/');
    const main = page.locator('main:visible');
    const reset = main.getByRole('button', {name: 'Reset emergency stop'});
    await expect(page.getByText('Mowing').first()).toBeVisible();
    await demoEmergency(page);
    await expect(main.getByText("The mower doesn't report why it stopped. You can only reset this emergency stop at home.")).toBeVisible();
    await expect(reset).toBeDisabled();
    await demoEmergency(page, ['LIFT']);
    await expect(main.getByText('STOP was pressed on the mower, or the mower was lifted. You can only reset this emergency stop at home.')).toBeVisible({timeout: 20_000});
    await expect(reset).toBeDisabled();
  });

  test('MowBite OS: the reset goes by what it says itself', async ({page}) => {
    await demoWith(page, 'Os');
    await away(page);
    await demoFlag(page, 'mowbiteDemoHomeOnly', 1);
    await page.goto('/');
    await expect(page.getByText('Mowing').first()).toBeVisible();
    await demoEmergency(page, ['COLLISION']);
    const main = page.locator('main:visible');
    const reset = main.getByRole('button', {name: 'Reset emergency stop'});
    await expect(main.locator('[data-home-only="hands"]')).toBeVisible();
    // as wide as the button over it
    const width = async (l: typeof reset) => (await l.boundingBox())!.width;
    expect(await width(main.locator('[data-home-only="hands"]'))).toBeGreaterThan((await width(reset)) - 2);
    await expect(reset).toBeDisabled();
    await demoFlagNow(page, 'mowbiteDemoHomeOnly', 0);
    await expect(reset).toBeEnabled();
    await reset.click();
    const sheet = page.getByRole('alertdialog', {name: 'Reset emergency stop remotely?'});
    await expect(sheet).toContainText("The mower won't continue mowing on its own afterwards.");
    await sheet.getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect.poll(() => emergency(page)).toBe(0);
  });

  test('an OpenMower not confirmed is only shown, its buttons are locked', async ({page}) => {
    await away(page, 'look');
    await page.goto('/');
    const main = page.locator('main:visible');
    await expect(main.locator('[data-home-only]')).toHaveText(HOME_ONLY);
    for (const name of ['Pause', 'Go home']) await expect(main.getByRole('button', {name, exact: true})).toBeDisabled();
    expect(await demoState(page)).toBe('MOWING');
  });

  test('on the map an area is drawn, recording one waits for home', async ({page}) => {
    await away(page);
    await page.goto('/map/');
    const main = page.locator('main:visible');
    await expect(main.getByText('Only at home: Record', {exact: true})).toBeVisible();
    await expect(main.getByRole('button', {name: 'Draw', exact: true})).toBeEnabled();
    await expect(main.getByRole('link', {name: 'Record', exact: true})).toHaveCount(0);
  });

  test('a stop without an answer says what to do from away', async ({page}) => {
    await demoWith(page, 'Os');
    await away(page);
    await demoFlag(page, 'mowbiteDemoStopSilent', true);
    await page.goto('/');
    await expect(page.locator('main:visible').getByText("STOP may be delayed or not arrive at all when you're away from home.")).toBeVisible();
    await page.getByRole('button', {name: 'STOP', exact: true}).click();
    await expect(page.getByText("Stop wasn't confirmed. The mower may still be moving. Tap STOP again, or ask someone near the mower to press STOP on it.")).toBeVisible();
  });

  test('SSH, the Wi-Fi and the login are shown but locked', async ({page}) => {
    await demoWith(page, 'Os', 'Host');
    await away(page);
    await page.goto('/settings/#wifi');
    const wifi = page.locator('#wifi');
    await expect(wifi.locator('[data-home-only]')).toHaveText(HOME_ONLY);
    for (const button of await wifi.locator('fieldset button').all()) await expect(button).toBeDisabled();
    expect(await wifi.locator('fieldset button').count()).toBeGreaterThan(0);
  });

  test('with the login on there is only the stop, and why', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await demoFlag(page, 'mowbiteDemoLogin', 'set');
    const layer = page.locator('[data-login-layer]');
    for (const [how, why] of [
      ['app', HOME_ONLY],
      ['refused', "This isn't your mower, or your access was removed. Sign in again at home."],
    ] as const) {
      await away(page, how);
      await page.goto('/');
      await expect(layer).toHaveAttribute('data-login-layer', 'away');
      await expect(layer).toContainText(why);
      await expect(layer.locator('input')).toHaveCount(0);
      await expect(page.getByRole('button', {name: 'STOP', exact: true})).toBeVisible();
    }
  });

  test('a page that came from there signs in', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await demoFlag(page, 'mowbiteDemoLogin', 'set');
    await away(page);
    await page.goto('/');
    await expect(page.locator('[data-login-layer="sign-in"]').getByLabel('Password', {exact: true})).toBeVisible();
  });
});

test.describe('a drive announced', () => {
  test.skip(SIM, 'the demo mower only');
  test('counts down in place of the buttons, and is called off with the call for it', async ({page}) => {
    await demoWith(page, 'Os');
    await away(page);
    await page.goto('/');
    await demoDocked(page);
    const main = page.locator('main:visible');
    await expect(main.getByRole('button', {name: 'Start', exact: true})).toBeVisible();
    await demoFlagNow(page, 'mowbiteDemoAnnounced', {by: 'remote', command: 'mowing.start', seconds_left: 9});
    const box = page.locator('[data-announced]');
    await expect(box).toContainText(/Mowing starts in \d s/);
    await expect(box).toContainText('The mower is giving a light and sound warning.');
    await expect(main.getByRole('button', {name: 'Start', exact: true})).toHaveCount(0);
    await expect(main.getByRole('button', {name: 'Discard the interrupted mow'})).toHaveCount(0);
    await box.getByRole('button', {name: 'Cancel'}).click();
    await expect(box).toHaveCount(0);
    // (the start stands under the finger then, held back for a moment)
    await expect(main.getByRole('button', {name: 'Start', exact: true})).toBeDisabled();
    await expect(main.getByRole('button', {name: 'Start', exact: true})).toBeEnabled();
    expect(await emergency(page)).toBe(0);
  });
});

// Stands in for the brokers in the test's network: what each has kept, by host and port, and what it answers to a call
// ('rpc system.info'). any other address answers nothing
async function brokers(page: Page, at: Record<string, Record<string, unknown>>) {
  await page.context().routeWebSocket(/.*/, (ws) => {
    const kept = at[new URL(ws.url()).host];
    if (!kept) return;
    const p = parser();
    const send = (packet: Packet) => ws.send(generate(packet));
    p.on('packet', (packet: Packet) => {
      if (packet.cmd === 'connect') send({cmd: 'connack', returnCode: 0, sessionPresent: false} as Packet);
      if (packet.cmd === 'publish' && packet.topic === 'rpc/request') {
        const {id, method} = JSON.parse(packet.payload.toString());
        const result = kept[`rpc ${method}`];
        if (result) send({cmd: 'publish', topic: 'rpc/response', payload: JSON.stringify({jsonrpc: '2.0', id, result}), qos: 0, retain: false, dup: false} as Packet);
      }
      if (packet.cmd !== 'subscribe') return;
      send({cmd: 'suback', messageId: packet.messageId, granted: packet.subscriptions.map(() => 0)} as Packet);
      for (const {topic} of packet.subscriptions)
        if (kept[topic]) send({cmd: 'publish', topic, payload: JSON.stringify(kept[topic]), qos: 0, retain: true, dup: false} as Packet);
    });
    ws.onMessage((m) => void p.parse(typeof m === 'string' ? Buffer.from(m) : m));
  });
}
// MowBite OS's port for away with its login on: without an account only the status and the question whether it knows the key of
// the account, with it the rest. returns who connected, null without an account
async function loginBroker(page: Page, host: string, {user, key}: {user: string; key: string}, kept: Record<string, unknown>) {
  const connected: (string | null)[] = [];
  await page.context().routeWebSocket(/.*/, (ws) => {
    if (new URL(ws.url()).host !== host) return void ws.close();
    let as: string | null = null;
    const p = parser();
    const send = (topic: string, said: unknown, retain = false) => ws.send(generate({cmd: 'publish', topic, payload: JSON.stringify(said), qos: 0, retain, dup: false} as Packet));
    p.on('packet', (packet: Packet) => {
      if (packet.cmd === 'connect') {
        as = packet.username ?? null;
        connected.push(as);
        ws.send(generate({cmd: 'connack', returnCode: as === null || (as === user && String(packet.password) === key) ? 0 : 5, sessionPresent: false} as Packet));
      }
      if (packet.cmd === 'subscribe') {
        ws.send(generate({cmd: 'suback', messageId: packet.messageId, granted: packet.subscriptions.map(() => 0)} as Packet));
        for (const {topic} of packet.subscriptions) if (kept[topic] && (as || topic === 'mowbite/auth/status')) send(topic, kept[topic], true);
      }
      if (packet.cmd === 'publish' && packet.topic === 'mowbite/remote/auth/request') {
        const {id, client, method, params} = JSON.parse(packet.payload.toString());
        const salt = new Uint8Array(12).fill(7);
        if (method === 'auth.mower_proof') send(`mowbite/auth/response/${client}`, {jsonrpc: '2.0', id, result: {salt: toB64url(salt), rounds: 1, proof: mowerMac(key, salt, 'm1', params.user, params.nonce)}});
      }
    });
    ws.onMessage((m) => void p.parse(typeof m === 'string' ? Buffer.from(m) : m));
  });
  return connected;
}
const state = {battery_percentage: 0.84, gps_percentage: 1, current_state: 'IDLE', emergency: 0, is_charging: 1, rain_detected: 0, pose: {x: 0, y: 0, heading: 0, pos_accuracy: 0.02}};
const areas = [1, 2, 3].map((id) => ({id: String(id), properties: {type: 'mow'}, outline: []}));

test.describe('the address for away in the app', () => {
  test.skip(SIM, 'the demo mower only');
  // (the containers that aren't there)
  test.afterEach(({errors}) => void (errors.length = 0));
  const inApp = (page: Page) =>
    page.addInitScript(() => {
      // (capacitor's own part for browsers puts its answer over this one, it doesn't take)
      const native = Object.defineProperty({}, 'isNativePlatform', {get: () => () => true, set: () => {}});
      Object.defineProperty(window, 'Capacitor', {get: () => native, set: () => {}});
      // (the note about the login, said once)
      localStorage.setItem('mowbite.loginNote.m1', 'true');
      localStorage.setItem('mower', 'a');
      if (!localStorage.getItem('appMowers')) localStorage.setItem('appMowers', JSON.stringify([{id: 'a', name: 'Garden', host: '192.168.2.170'}]));
    });
  const open = async (page: Page, at: Parameters<typeof brokers>[1]) => {
    await brokers(page, at);
    await inApp(page);
    await page.goto('/settings/#mowers');
    await page.getByRole('button', {name: 'Add address for remote access'}).click();
  };
  const kept = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('appMowers')!)[0].away ?? null);
  const enter = async (page: Page, address: string) => {
    await page.getByLabel('Address for remote access').fill(address);
    await page.getByRole('button', {name: 'Test and save'}).click();
  };

  test('the guide has a step for it, only in the app', async ({page}) => {
    const step = page.getByRole('heading', {name: 'Connecting remotely'});
    const last = page.getByRole('heading', {name: 'Support package'});
    const walk = async () => {
      await page.goto('/guide/app/');
      let seen = false;
      for (let n = 0; n < 30 && !(await last.isVisible()); n++) {
        seen ||= await step.isVisible();
        await page.getByRole('button', {name: 'Next'}).last().click();
      }
      await expect(last).toBeVisible();
      return seen;
    };
    expect(await walk()).toBe(false);
    await brokers(page, {});
    await inApp(page);
    expect(await walk()).toBe(true);
  });

  // a MowBite OS that is signed in at Tailscale
  const ADDRESS = '100.101.102.103';
  const signedIn = (address = ADDRESS) => ({
    'mowbite/auth/status': {schema: 1, mower_id: 'm1', state: 'open'},
    'mowbite/host/status': {schema: 1, online: true, methods: ['host.remote_get', 'host.remote_set', 'host.remote_login', 'host.remote_forget']},
    'mowbite/host/remote': {available: true, enabled: true, state: 'on', reason: null, name: 'mowbite.tail1234.ts.net', address, expires: null, port: 9002},
    'rpc rpc.methods': ['rpc.methods', 'system.info'],
    'rpc system.info': {name: 'mowbite-os', version: '1.7.0', platform: 'demo', api: 127},
    'rpc host.remote_forget': {available: true, enabled: false, state: 'off', reason: null, name: null, address: null, expires: null, port: 9002},
  });

  test('MowBite OS at Tailscale: the app enters its address itself, taken out it stays out', async ({page}) => {
    await brokers(page, {'192.168.2.170:9001': signedIn()});
    await inApp(page);
    await page.goto('/settings/#remote');
    const card = page.locator('[data-remote="on"]');
    await expect(card).toContainText("The app has saved this address. When you're away, Tailscale must be active on this device.");
    await expect(card).toContainText('no end date');
    expect(await kept(page)).toEqual({host: ADDRESS, wsPort: 9002, mowerId: 'm1', auto: true});
    await page.goto('/settings/#mowers');
    await expect(page.getByText(`Remote: ${ADDRESS}`)).toBeVisible();
    await page.getByRole('button', {name: 'Change', exact: true}).click();
    await page.getByRole('button', {name: 'Remove', exact: true}).click();
    await expect(page.getByRole('button', {name: 'Add address for remote access'})).toBeVisible();
    await page.goto('/settings/#remote');
    await expect(card).toContainText(ADDRESS);
    await expect(card).not.toContainText('The app has saved this address.');
    expect(await kept(page)).toBeNull();
  });

  test('MowBite OS at Tailscale: one entered by hand stays, signed out the one of the app goes', async ({page}) => {
    await brokers(page, {'192.168.2.170:9001': signedIn()});
    await inApp(page);
    const away = {host: '10.8.0.5', wsPort: 9002, mowerId: 'm1'};
    await page.addInitScript(
      (a) => void (sessionStorage.getItem('byHand') ?? (sessionStorage.setItem('byHand', '1'), localStorage.setItem('appMowers', JSON.stringify([{id: 'a', name: 'Garden', host: '192.168.2.170', away: a}])))),
      away,
    );
    await page.goto('/settings/#remote');
    const card = page.locator('[data-remote]');
    await expect(card).toContainText(ADDRESS);
    await expect(card).not.toContainText('The app has saved this address.');
    expect(await kept(page)).toEqual(away);
    await page.evaluate(() => localStorage.setItem('appMowers', JSON.stringify([{id: 'a', name: 'Garden', host: '192.168.2.170'}])));
    await page.reload();
    await expect(card).toContainText('The app has saved this address.');
    await card.getByRole('button', {name: 'Sign the mower out of Tailscale'}).click();
    await page.getByRole('alertdialog').getByRole('button', {name: 'Sign out'}).click();
    await expect(card).toHaveAttribute('data-remote', 'off');
    expect(await kept(page)).toBeNull();
  });

  test('the guide names the way of the mower where it has one', async ({page}) => {
    await brokers(page, {'192.168.2.170:9001': signedIn()});
    await inApp(page);
    await page.goto('/guide/app/');
    const step = page.getByText('turn on remote access and sign the mower in to Tailscale');
    for (let n = 0; n < 30 && !(await step.isVisible()); n++) await page.getByRole('button', {name: 'Next'}).last().click();
    await expect(step).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Connecting remotely'})).toBeVisible();
  });

  test('OpenMower: the owner compares what it says, before that it is only shown', async ({page}) => {
    await open(page, {'10.8.0.5:9001': {'robot_state/json': state, 'map/json': {areas}}});
    await enter(page, '8.8.8.8');
    await expect(page.getByText('This is a public address. Enter the address from your VPN.')).toBeVisible();
    await enter(page, '10.8.0.5');
    const sheet = page.getByRole('alertdialog', {name: 'Is this your mower "Garden"?'});
    await expect(sheet.locator('[data-says]')).toHaveText(/^Charging in the dock, battery 84\s%, 3 areas$/);
    expect(await kept(page)).toEqual({host: '10.8.0.5', wsPort: 9001});
    await sheet.getByRole('button', {name: 'Yes, this is my mower'}).click();
    await expect(page.getByText('Remote: 10.8.0.5')).toBeVisible();
    expect(await kept(page)).toEqual({host: '10.8.0.5', wsPort: 9001, mine: true});
  });

  test('MowBite OS with its login on: this device gets in once the mower showed that it knows its key', async ({page}) => {
    const account = {user: 'd-abcde12345', key: 'the key of this device'};
    const at = {host: '100.101.102.103', wsPort: 9002, mowerId: 'm1'};
    const inWith = async (key: string) => {
      await inApp(page);
      await page.addInitScript(
        ([away, access]) => {
          localStorage.setItem('appMowers', JSON.stringify([{id: 'a', name: 'Garden', host: '192.168.2.170', away}]));
          localStorage.setItem('mowbite.auth.ws://192.168.2.170:9001|', JSON.stringify({last: 'm1', list: [access]}));
        },
        [at, {mower_id: 'm1', device_id: 'abcde12345', user: account.user, key}] as const,
      );
      await page.goto('/');
    };
    const layer = page.locator('[data-login-layer]');
    const connected = await loginBroker(page, '100.101.102.103:9002', account, {'mowbite/auth/status': {schema: 1, mower_id: 'm1', state: 'set'}, 'robot_state/json': state});
    await inWith('another key');
    await expect(layer).toContainText("This isn't your mower, or your access was removed. Sign in again at home.", {timeout: 20_000});
    expect(connected).toEqual([null]);
    connected.length = 0;
    await inWith(account.key);
    await expect(page.getByText(/84\s%/).first()).toBeVisible({timeout: 20_000});
    await expect(layer).toHaveCount(0);
    await expect(banner(page)).toBeVisible();
    expect(connected).toEqual([null, account.user]);
  });

  test('MowBite OS: known by its id, a different one and nobody are turned down', async ({page}) => {
    const auth = (mower_id: string) => ({'mowbite/auth/status': {schema: 1, mower_id, state: 'open'}});
    await open(page, {'192.168.2.170:9001': auth('m1'), 'mine.tail1.ts.net:9002': auth('m1'), 'other.tail1.ts.net:9002': auth('m2')});
    await enter(page, 'other.tail1.ts.net');
    await expect(page.getByText('A different mower is responding at this address.')).toBeVisible();
    await enter(page, '100.64.0.9');
    await expect(page.getByText('No mower is responding at this address. Is the VPN active on this device?')).toBeVisible({timeout: 20_000});
    expect(await kept(page)).toBeNull();
    await enter(page, 'mine.tail1.ts.net');
    await expect(page.getByText('Remote: mine.tail1.ts.net')).toBeVisible();
    expect(await kept(page)).toEqual({host: 'mine.tail1.ts.net', wsPort: 9002, mowerId: 'm1'});
    // emptied it goes again, the button for the mower itself is away meanwhile
    await page.getByRole('button', {name: 'Change', exact: true}).click();
    await enter(page, '');
    await expect(page.getByRole('button', {name: 'Add address for remote access'})).toBeVisible();
    await page.getByRole('button', {name: 'Add address for remote access'}).click();
    await enter(page, 'mine.tail1.ts.net');
    await expect(page.getByText('Remote: mine.tail1.ts.net')).toBeVisible();
    await page.getByRole('button', {name: 'Change', exact: true}).click();
    await expect(page.getByRole('button', {name: 'Remove', exact: true})).toHaveCount(1);
    await page.getByRole('button', {name: 'Remove', exact: true}).click();
    await expect(page.locator('#mowers strong', {hasText: 'Garden'})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Add address for remote access'})).toBeVisible();
    expect(await kept(page)).toBeNull();
  });
});
