import type {Page} from '@playwright/test';
import {demoAction, demoDocked, demoDrop, demoEmergency, demoState, expect, SIM, tab, test} from './app';

const badge = (page: Page) => page.locator('main [data-status]:visible');

// what the mower does, next to the title of every page but the overview and the guide
test.describe("the mower's state on every page", () => {
  test.skip(SIM, 'the demo mower only');

  test('stands by the title and leads to the overview', async ({page}) => {
    await page.goto('/');
    await expect.poll(() => demoState(page)).toBe('MOWING');
    await expect(badge(page)).toHaveCount(0);
    for (const path of ['/map', '/sensors', '/schedule', '/activity', '/settings']) {
      await tab(page, path).click();
      await expect(badge(page)).toHaveText('Mowing');
      await badge(page).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(badge(page)).toHaveCount(0);
    }
    await page.goto('/guide/');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await expect(badge(page)).toHaveCount(0);
  });

  test('has the colour the overview has for the state', async ({page}) => {
    await page.goto('/');
    const card = page.locator('section[class*="tone-"]:visible');
    const same = async () => {
      await tab(page, '/').click();
      const colour = await card.evaluate((e) => getComputedStyle(e).borderTopColor);
      await tab(page, '/schedule').click();
      await expect(badge(page)).toHaveCSS('background-color', colour);
      return colour;
    };
    await expect.poll(() => demoState(page)).toBe('MOWING');
    const mowing = await same();
    await demoAction(page, 'mower_logic:mowing/pause');
    await expect(badge(page)).toHaveText('Paused');
    const paused = await same();
    await demoAction(page, 'mower_logic:mowing/abort_mowing');
    await expect(badge(page)).toHaveText('Heading home');
    expect(await same()).toBe(mowing);
    await demoDocked(page);
    await expect(badge(page)).toHaveText(/dock/);
    const docked = await same();
    await demoEmergency(page, ['LIFT']);
    await expect(badge(page)).toHaveText('Emergency');
    expect(new Set([mowing, paused, docked, await same()]).size).toBe(4);
  });

  test('is cut short beside a long title, the title is whole', async ({page}) => {
    await page.setViewportSize({width: 360, height: 740});
    await page.goto('/settings/');
    await expect(badge(page)).toHaveText('Mowing');
    await demoAction(page, 'mower_logic:mowing/abort_mowing');
    await expect(badge(page)).toHaveText('Heading home');
    const h1 = page.getByRole('heading', {level: 1, name: 'Settings'});
    const cut = await h1.evaluate((e) => e.scrollWidth > e.clientWidth);
    expect(cut).toBe(false);
    const [title, chip] = [(await h1.boundingBox())!, (await badge(page).boundingBox())!];
    expect(chip.x).toBeGreaterThan(title.x + title.width);
    expect(chip.x + chip.width).toBeLessThanOrEqual(360 - 16);
  });

  test("an emergency stop turns the overview's tab red, on the overview too", async ({page}) => {
    await page.goto('/schedule/');
    // (on a wide screen the logo leads there too)
    const overview = page.locator('nav a[href="/"]:visible').last();
    await expect(badge(page)).toHaveText('Mowing');
    await expect(overview).toHaveAccessibleName('Dashboard');
    await expect(overview.locator('circle[class*="alarmDot"]')).toHaveCount(0);
    await demoEmergency(page, ['LIFT']);
    // the reason only on the sensors page
    await expect(badge(page)).toHaveText('Emergency');
    await expect(overview).toHaveAccessibleName('Dashboard, Emergency stop');
    await expect(overview.locator('circle[class*="alarmDot"]')).toBeVisible();
    await tab(page, '/sensors').click();
    await expect(badge(page)).toHaveText(/^Emergency: ./);
    await overview.click();
    await expect(overview).toHaveAccessibleName('Dashboard, Emergency stop');
  });

  test('is greyed out once the connection is gone', async ({page}) => {
    await page.goto('/schedule/');
    await expect(badge(page)).toHaveText('Mowing');
    await demoDrop(page);
    await expect(badge(page)).toHaveCSS('opacity', '0.45');
    await expect(badge(page)).toHaveAccessibleName(/^Mowing \(Connection lost, last data at .+\), To the dashboard$/);
  });

  test('no tap out of a drive: gone upright on the phone while recording, only said on a wide screen', async ({page, isMobile}) => {
    await page.goto('/record/');
    await demoDocked(page);
    await expect(badge(page)).toHaveAttribute('href', '/');
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    await expect.poll(() => demoState(page)).toBe('AREA_RECORDING');
    await expect(page.getByRole('button', {name: 'Record outline'})).toBeVisible();
    if (isMobile) return expect(badge(page)).toHaveCount(0);
    await expect(badge(page)).toHaveText('Recording an area');
    await badge(page).click();
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/record\/?$/);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(await demoState(page)).toBe('AREA_RECORDING');
  });
});

// no mower there: each page says so with the way to its address, before that that it's connecting
test.describe('without a connection', () => {
  test.skip(SIM, 'the demo mower only');
  test.skip(({isMobile}) => !isMobile, 'the same on both');
  test.beforeEach(async ({page}) => {
    await page.routeWebSocket(/.*/, () => {});
    await page.addInitScript(() => localStorage.removeItem('mower'));
  });
  // (the mower's files that aren't there)
  test.afterEach(({errors}) => void (errors.length = 0));

  const card = (page: Page) => page.locator('[data-card="unreachable"]:visible');
  const connecting = (page: Page) => expect(page.locator('main:visible').getByText('connecting…')).toBeVisible();
  const unreachable = async (page: Page) => {
    await expect(card(page)).toHaveCount(1, {timeout: 20_000});
    await expect(card(page)).toContainText("Can't reach the mower. Is it turned on and on the same network?");
    await expect(card(page).getByRole('link')).toHaveAttribute('href', /\/settings\/?#mowers$/);
    await expect(page.locator('main:visible').getByText(/^(connecting|waiting for|Waiting for|No event history)/)).toHaveCount(0);
    await expect(badge(page)).toHaveCount(0);
  };

  test("the tabs say the mower can't be reached, with the way to its address", async ({page}) => {
    await page.goto('/');
    await connecting(page);
    await unreachable(page);
    for (const path of ['/map', '/sensors', '/schedule', '/activity']) {
      await tab(page, path).click();
      await expect(page).toHaveURL(new RegExp(`${path}/?$`));
      await unreachable(page);
    }
    await card(page).getByRole('link').click();
    await expect(page).toHaveURL(/\/settings\/?#mowers$/);
  });

  for (const path of ['/record/', '/calibration/', '/hand/', '/setup/', '/expert/'])
    test(`${path} says it too`, async ({page}) => {
      await page.goto(path);
      await connecting(page);
      await unreachable(page);
    });
});

test('the temperatures: a row each, a tap opens the scale and the history', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.goto('/sensors/');
  const card = page.locator('[data-card="temperatures"]');
  await expect(card.locator('summary')).toHaveCount(4);
  const motor = card.locator('[data-temp="om_mow_motor_temp"]');
  await expect(motor.locator('summary')).toHaveText(/^Mow motor\d+\.\d.°C$/);
  await expect(motor.getByText('30°')).toBeHidden();
  await motor.locator('summary').click();
  await expect(motor.getByText('30°')).toBeVisible();
  await expect(motor.getByText(/^\d+\.\d–\d+\.\d °C$/)).toBeVisible();
  await expect(card.getByText('30°').filter({visible: true})).toHaveCount(1);
  await motor.locator('summary').click();
  await expect(motor.getByText('30°')).toBeHidden();
});
