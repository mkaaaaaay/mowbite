import type {Page} from '@playwright/test';
import {HOTSPOT_API} from '../src/lib/openmower';
import {demoFlag, demoWith, expect, SIM, test} from './app';

// the Wi-Fi extender through MowBite OS's host (the demo's with mowbiteDemoHost), its settings in the box of the login
const PASSWORD = 'demo password';

// the login set and this device signed in, as the card works only with it; then the group, reached within the app since
// loading a page anew starts the demo mower over
async function opened(page: Page, hotspot?: string) {
  await demoWith(page, 'Host', 'Os', 'Login');
  await demoFlag(page, 'mowbiteDemoLogin', 'set');
  await demoFlag(page, 'mowbiteDemoOsApi', HOTSPOT_API);
  if (hotspot) await demoFlag(page, 'mowbiteDemoHotspot', hotspot);
  await page.goto('/');
  const layer = page.locator('[data-login-layer]');
  await layer.getByLabel('Password', {exact: true}).fill(PASSWORD);
  await layer.getByRole('button', {name: 'Sign in', exact: true}).click();
  await expect(layer).toHaveCount(0);
  await page.locator('nav a[href="/settings/"]:visible').first().click();
  const group = page.locator('details#hotspot');
  await group.locator('summary').first().click();
  await expect(group).toHaveAttribute('open', '');
  return group;
}
// the password asked for before a change
async function confirm(page: Page) {
  const sheet = page.getByRole('dialog', {name: 'Confirm password'});
  await sheet.getByLabel('Password', {exact: true}).fill(PASSWORD);
  await sheet.getByRole('button', {name: 'Confirm'}).click();
  await expect(sheet).toHaveCount(0);
}

test.describe('the Wi-Fi extender', () => {
  test.skip(SIM, 'the demo mower only');

  test('not on a mower that has none', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoHotspot', 'unsupported');
    await demoWith(page, 'Host');
    await page.goto('/settings/#hotspot');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await expect(page.locator('#hotspot')).toHaveCount(0);
  });

  test('turned on after the login password, then on with the devices, and off again', async ({page}) => {
    const group = await opened(page);
    await expect(group.locator('[data-hotspot]')).toHaveAttribute('data-hotspot', 'off');
    await expect(group.locator('[data-hotspot-router]')).toContainText('Parental controls');
    await group.getByRole('button', {name: 'Extender', exact: true}).click();
    await confirm(page);
    await expect(group.locator('[data-hotspot]')).toHaveAttribute('data-hotspot', 'on');
    await expect(group).toContainText('On · 2 devices');
    await group.getByRole('button', {name: 'Off', exact: true}).click();
    await expect(group.locator('[data-hotspot]')).toHaveAttribute('data-hotspot', 'off');
  });

  test('paused: the reason as a sentence', async ({page}) => {
    const group = await opened(page, 'held');
    await group.getByRole('button', {name: 'Extender', exact: true}).click();
    await confirm(page);
    await expect(group.locator('[data-hotspot]')).toHaveAttribute('data-hotspot', 'held');
    await expect(group).toContainText('Paused');
    await expect(group).toContainText('The mower is too warm. The Wi-Fi comes back once it has cooled down.');
  });

  test('not on an older MowBite OS', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoOsApi', HOTSPOT_API - 1);
    await demoWith(page, 'Host', 'Os');
    await page.goto('/settings/#hotspot');
    // the host's status is in once its Wi-Fi group is
    await expect(page.locator('details#wifi')).toHaveCount(1);
    await expect(page.locator('#hotspot')).toHaveCount(0);
  });

  test('a login not set: only the sentence', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoOsApi', HOTSPOT_API);
    await demoWith(page, 'Host', 'Os');
    await page.goto('/settings/#hotspot');
    const group = page.locator('details#hotspot');
    await expect(group).toContainText('The Wi-Fi extender only works with the login on. Turn it on in Settings › Mower › Login.');
    await expect(group.getByRole('button', {name: 'Extender', exact: true})).toHaveCount(0);
    await expect(group.getByRole('button', {name: 'Off', exact: true})).toHaveCount(0);
  });
});
