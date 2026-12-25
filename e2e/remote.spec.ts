import type {Page} from '@playwright/test';
import {DEMO_MOWER_ID} from '../src/lib/demo/flags';
import {demoFlag, demoWith, expect, SIM, test, type DemoMower} from './app';

// The way from away in the mower's settings (host.remote_*) with the demo's host. What the app keeps of it is in away.spec.ts
const PAGE = 'https://login.tailscale.com/a/demo';
const DAY = 86400;
const inDays = (days: number) => Math.floor(Date.now() / 1000 + days * DAY + 3600);

// opened: the pages the app gave the browser
type Opened = {opened: unknown[][]};
const opened = (page: Page) => page.evaluate(() => (window as unknown as Opened).opened);
const goes = (page: Page, to: Parameters<NonNullable<DemoMower['remote']>>[0]) =>
  page.evaluate((r) => (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo.remote!(r), to);
const parts = (page: Page) => {
  const group = page.locator('#remote');
  const card = group.locator('[data-remote]');
  return {
    group,
    card,
    says: group.locator('summary small'),
    toggle: card.getByRole('switch', {name: 'Remote access'}),
    button: (name: string) => card.getByRole('button', {name, exact: true}),
    ask: page.getByRole('alertdialog'),
  };
};

async function open(page: Page, remote: unknown = true, api = 127) {
  await demoWith(page, 'Os', 'Host');
  await demoFlag(page, 'mowbiteDemoOsApi', api);
  await demoFlag(page, 'mowbiteDemoRemote', remote);
  await page.addInitScript(() => {
    const at = window as unknown as Opened;
    at.opened = [];
    window.open = (...a) => (at.opened.push(a), null);
  });
  await page.goto('/settings/#remote');
  return parts(page);
}

test.describe('the way from away', () => {
  test.skip(SIM, 'the demo mower only');

  test('not on a mower without it, nor before it gets in with the login on', async ({page}) => {
    const {group} = await open(page, true, 126);
    await expect(page.locator('#ssh')).toBeVisible();
    await expect(group).toHaveCount(0);
    await demoFlag(page, 'mowbiteDemoOsApi', 127);
    await demoFlag(page, 'mowbiteDemoRemote', false);
    await page.reload();
    await expect(page.locator('#ssh')).toBeVisible();
    await expect(group).toHaveCount(0);
  });

  test('is found by what it needs', async ({page}) => {
    await open(page);
    await page.getByRole('searchbox', {name: 'Search settings'}).fill('tailscale');
    await expect(page.getByRole('list', {name: 'Search settings'}).getByRole('button').first()).toContainText('Remote access');
  });

  test('switched on it asks for the page, signed in it shows where the mower is, off and on again without a sign-in', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoRemoteMs', 1500);
    const {card, says, toggle, button, ask} = await open(page);
    await expect(card).toHaveAttribute('data-remote', 'off');
    await expect(says).toHaveText('Off');
    await expect(card).toContainText('You need a Tailscale account and the Tailscale app on your phone.');
    await expect(card.locator('[data-login-off]')).toHaveCount(0);
    await toggle.click();
    await expect(card).toHaveAttribute('data-remote', 'asking');
    await expect(says).toHaveText('Turning on…');
    await expect(card.getByRole('status')).toHaveText('The mower is getting the sign-in page. This can take up to 30 seconds.');
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeDisabled();

    await expect(card).toHaveAttribute('data-remote', 'sign-in');
    await expect(says).toHaveText('Not signed in');
    await expect(card).toContainText("Don't share this page.");
    // the page is nowhere to copy
    expect(await page.content()).not.toContain('login.tailscale.com');
    expect(await page.evaluate(() => JSON.stringify({...localStorage, ...sessionStorage}))).not.toContain('login.tailscale.com');
    expect(await opened(page)).toEqual([]);
    await button('Open sign-in page').click();
    expect(await opened(page)).toEqual([[PAGE, '_blank', 'noopener,noreferrer']]);
    await expect(card).toHaveAttribute('data-remote', 'waiting');
    await expect(card).toContainText("Don't share this page.");
    await button('Open page again').click();
    expect(await opened(page)).toHaveLength(2);

    await goes(page, {state: 'on', expires: inDays(180)});
    await expect(card).toHaveAttribute('data-remote', 'on');
    await expect(says).toHaveText('Connected');
    await expect(card.locator('dd')).toHaveText(['100.101.102.103', 'mowbite.tail1234.ts.net', /^\d\d\/\d\d\/\d{4}$/]);
    await expect(button('Renew sign-in')).toHaveCount(0);
    // (only the app keeps the address)
    await expect(card).not.toContainText('The app has saved this address.');

    await toggle.click();
    await expect(card).toHaveAttribute('data-remote', 'off');
    await expect(ask).toHaveCount(0);
    await toggle.click();
    await expect(card).toHaveAttribute('data-remote', 'on');
  });

  test('called off before the first sign-in it goes off again', async ({page}) => {
    const {card, toggle, button} = await open(page);
    await toggle.click();
    await expect(card).toHaveAttribute('data-remote', 'sign-in');
    await button('Cancel').click();
    await expect(card).toHaveAttribute('data-remote', 'off');
    await expect(toggle).not.toBeChecked();
  });

  test('signing out asks first', async ({page}) => {
    const {card, toggle, button, ask} = await open(page, {state: 'on'});
    await button('Sign the mower out of Tailscale').click();
    await expect(ask).toHaveAccessibleName('Sign the mower out of Tailscale?');
    await expect(ask).toContainText('This turns off remote access.');
    await expect(ask).not.toContainText("You're connected remotely right now.");
    await ask.getByRole('button', {name: 'Cancel'}).click();
    await expect(ask).toHaveCount(0);
    await expect(card).toHaveAttribute('data-remote', 'on');
    await button('Sign the mower out of Tailscale').click();
    await ask.getByRole('button', {name: 'Sign out'}).click();
    await expect(card).toHaveAttribute('data-remote', 'off');
    await toggle.click();
    await expect(card).toHaveAttribute('data-remote', 'sign-in');
  });

  test('a sign-in that ends soon is renewed, called off the one before stays', async ({page}) => {
    const soon = {state: 'on', expires: inDays(9)} as const;
    const {card, says, toggle, button} = await open(page, soon);
    await expect(says).toHaveText('Expires in 9 days');
    await expect(card).toContainText(/The sign-in expires in 9 days, on \d\d\/\d\d\/\d{4}\. After that, you can only reach the mower at home\./);
    await button('Renew sign-in').click();
    await expect(card).toHaveAttribute('data-remote', 'sign-in');
    await button('Cancel').click();
    // the mower waits a while longer: asked for and called off once more it stays on too
    await expect(card).toHaveAttribute('data-remote', 'renewing');
    await button('Renew sign-in').click();
    await expect(card).toHaveAttribute('data-remote', 'sign-in');
    await expect(says).toHaveText('Not renewed yet');
    await button('Cancel').click();
    await expect(card).toHaveAttribute('data-remote', 'renewing');
    await expect(card).toContainText('The mower will go back to its previous sign-in within 10 minutes.');
    await expect(card).toContainText('100.101.102.103');
    await expect(button('Sign the mower out of Tailscale')).toHaveCount(0);
    await expect(toggle).toBeChecked();
    // then it's back with the sign-in from before
    await goes(page, soon);
    await expect(says).toHaveText('Expires in 9 days');
    await button('Renew sign-in').click();
    await button('Open sign-in page').click();
    await expect(card).toHaveAttribute('data-remote', 'waiting');
    await goes(page, {state: 'on', expires: inDays(180)});
    await expect(says).toHaveText('Connected');
    await expect(button('Renew sign-in')).toHaveCount(0);
    // from 30 days on it can be renewed without a warning
    await goes(page, {state: 'on', expires: inDays(20)});
    await expect(button('Renew sign-in')).toBeVisible();
    await expect(says).toHaveText('Connected');
  });

  test('from away switching it off asks, and signing out says it too', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoAway', true);
    const {card, toggle, button, ask} = await open(page, {state: 'on'});
    await toggle.click();
    await expect(ask).toHaveAccessibleName('Turn off remote access?');
    await expect(ask).toContainText("You're connected remotely right now. After this, you can only reach the mower at home.");
    await ask.getByRole('button', {name: 'Cancel'}).click();
    await expect(toggle).toBeChecked();
    await button('Sign the mower out of Tailscale').click();
    await expect(ask).toContainText("You're connected remotely right now.");
    await ask.getByRole('button', {name: 'Cancel'}).click();
    await toggle.click();
    await ask.getByRole('button', {name: 'Turn off'}).click();
    await expect(card).toHaveAttribute('data-remote', 'off');
  });

  test('says what is missing and what to do', async ({page}) => {
    const {card, says, toggle, button} = await open(page, {state: 'needs_login'});
    // no page here: asked for on a different device, or gone
    await expect(card).toContainText("The Tailscale sign-in is missing or has expired. Sign the mower in again to reach it when you're away.");
    await button('Sign in again').click();
    await expect(card).toHaveAttribute('data-remote', 'sign-in');
    await goes(page, {state: 'needs_approval'});
    await expect(says).toHaveText('Approval needed');
    await expect(card.getByRole('link', {name: 'Open device list'})).toHaveAttribute('href', 'https://login.tailscale.com/admin/machines');
    await goes(page, {state: 'on'});
    await goes(page, {state: 'connecting'});
    await expect(says).toHaveText('No connection');
    await expect(card).toContainText("The mower can't reach Tailscale right now and will keep trying.");
    await expect(card.locator('dd').first()).toHaveText('100.101.102.103');
    await goes(page, {state: 'held', reason: 'FAILED'});
    await expect(says).toHaveText('Not running');
    await expect(card).toContainText("Remote access won't start");
    await expect(toggle).toBeChecked();
    await goes(page, {state: 'off', available: false, reason: 'NO_TUN'});
    await expect(says).toHaveText('Not available');
    await expect(card).toContainText('Remote access not available');
    await expect(toggle).toHaveCount(0);
  });

  test('without a page it says why', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoRemoteFails', true);
    const {card, toggle, button} = await open(page);
    await toggle.click();
    await expect(card.getByRole('alert')).toHaveText("The mower didn't get a sign-in page. Check its Wi-Fi and try again.");
    await expect(button('Sign in again')).toBeEnabled();
    await expect(toggle).toBeEnabled();
    // signed in it needs none, the card says that it goes on trying
    await goes(page, {state: 'on'});
    await toggle.click();
    await toggle.click();
    await expect(card).toHaveAttribute('data-remote', 'connecting');
    await expect(toggle).toBeEnabled();
    await expect(card.getByRole('alert')).toHaveCount(0);
  });

  test('with the login off it says so first and leads there', async ({page}) => {
    await demoWith(page, 'Login');
    // (the note about the login, said once)
    await page.addInitScript((id) => localStorage.setItem(`mowbite.loginNote.${id}`, 'true'), DEMO_MOWER_ID);
    const {card} = await open(page);
    const note = card.locator('[data-login-off]');
    await expect(note).toContainText('Login is off, so any device in your Tailscale network can control the mower. Turn on login first.');
    await note.getByRole('link', {name: 'Go to login'}).click();
    await expect(page.locator('#login')).toHaveAttribute('open', '');
  });
});
