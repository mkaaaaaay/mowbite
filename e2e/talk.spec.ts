import type {Page} from '@playwright/test';
import {demoDocked, demoFlagNow, demoWith, expect, SIM, tab, test} from './app';
import type {DemoPart} from '../src/lib/demo/flags';

// the button to talk through the mower in the live view: only in the app and only where the mower names talk.start
// among the methods of this device's own branch. the demo has no media server, window.mowbiteDemoTalking tells whether
// its stand-in for the connection is open. the microphone is chrome's fake one
test.use({permissions: ['microphone'], launchOptions: {args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']}});

test.describe('talking through the mower', () => {
  test.skip(SIM, 'the demo mower only');

  const TALK = /^Tap to (talk|stop)$/;
  const talking = (page: Page) => page.evaluate(() => !!(window as {mowbiteDemoTalking?: boolean}).mowbiteDemoTalking);

  // the live view on the dashboard, docked so the camera shows one
  async function live(page: Page, {app = true, explained = true, parts = ['Talk']}: {app?: boolean; explained?: boolean; parts?: DemoPart[]} = {}) {
    await demoWith(page, 'Cameras', ...parts);
    if (explained) await page.addInitScript(() => localStorage.setItem('mowbite-talk-explained', 'true'));
    await page.goto('/');
    // (the reminder to turn the login on comes first where it's off)
    if (parts.includes('Login')) await page.getByRole('dialog', {name: 'Login recommended'}).getByRole('button', {name: 'Later'}).click();
    await tab(page, '/settings').click();
    await page.getByRole('tab', {name: 'App'}).click();
    await page.locator('#look summary').click();
    await page.getByRole('checkbox', {name: 'Camera picture'}).check();
    // the page takes itself for the app from here on, before it the app's plugins would be asked for
    if (app) await page.evaluate(() => ((window as unknown as {Capacitor: unknown}).Capacitor = {isNativePlatform: () => true}));
    await tab(page, '/').click();
    await demoDocked(page);
    return page.locator('[data-camera]');
  }

  test('only in the app and only with talk.start', async ({page}) => {
    const camera = await live(page);
    await expect(camera.locator('img')).toBeVisible();
    await expect(camera.getByRole('button', {name: TALK})).toBeVisible();
  });

  test('not in a browser', async ({page}) => {
    const camera = await live(page, {app: false});
    await expect(camera.locator('img')).toBeVisible();
    await expect(camera.getByRole('button', {name: TALK})).toHaveCount(0);
  });

  test('not where the mower does not name it', async ({page}) => {
    const camera = await live(page, {parts: []});
    await expect(camera.locator('img')).toBeVisible();
    await expect(camera.getByRole('button', {name: TALK})).toHaveCount(0);
  });

  test('a tap starts it, another tap stops it', async ({page}) => {
    const camera = await live(page);
    const button = camera.getByRole('button', {name: TALK});
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(camera.getByText(/^You're talking · \d+:\d\d$/)).toBeVisible();
    expect(await talking(page)).toBe(true);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(camera.getByText('Ended')).toBeVisible();
    expect(await talking(page)).toBe(false);
  });

  test('at the top right with the other buttons, kept there while talking when a tap puts them away', async ({page}) => {
    const camera = await live(page);
    const button = camera.getByRole('button', {name: TALK});
    const whole = camera.getByRole('button', {name: 'Full screen'});
    const [b, w] = [await button.boundingBox(), await whole.boundingBox()];
    expect(Math.abs(b!.y - w!.y)).toBeLessThan(2);
    expect(b!.x).toBeLessThan(w!.x);
    await button.click();
    await expect.poll(() => talking(page)).toBe(true);
    await camera.getByRole('button', {name: 'Hide the buttons'}).click();
    await expect(button).toBeVisible();
    await button.click();
    await expect.poll(() => talking(page)).toBe(false);
    await expect(button).toBeHidden();
  });

  test('says why the app asks for the microphone before the first one', async ({page}) => {
    const camera = await live(page, {explained: false});
    const button = camera.getByRole('button', {name: TALK});
    await button.click();
    await expect(camera.getByText(/^MowBite needs the microphone/)).toBeVisible();
    expect(await talking(page)).toBe(false);
    await camera.getByRole('button', {name: 'Continue'}).click();
    await expect(camera.getByText(/^MowBite needs the microphone/)).toHaveCount(0);
    await button.click();
    await expect.poll(() => talking(page)).toBe(true);
    await button.click();
    await expect.poll(() => talking(page)).toBe(false);
  });

  test('says in a sentence why the mower turned it down', async ({page}) => {
    const camera = await live(page);
    await demoFlagNow(page, 'mowbiteDemoTalk', 'BUSY');
    const button = camera.getByRole('button', {name: TALK});
    await button.click();
    await expect(camera.getByText('Someone else is talking through the mower right now.')).toBeVisible();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(await talking(page)).toBe(false);
  });

  test('with the login off the button is locked, a tap says why and leads to the login', async ({page}) => {
    const camera = await live(page, {parts: ['Talk', 'Login']});
    const why = camera.getByRole('link', {name: /^Talking through the mower needs the login/});
    await expect(why).toHaveCount(0);
    await camera.getByRole('button', {name: /^Talking through the mower needs the login/}).click();
    await expect(why).toHaveAttribute('href', /\/settings\/?#login$/);
    await expect(camera.getByRole('button', {name: TALK})).toHaveCount(0);
  });
});
