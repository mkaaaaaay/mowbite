import type {Page} from '@playwright/test';
import {expect, openMap, SIM, tab, test} from './app';

// the fields to choose from (components/SelectField): under a finger a sheet of the app, with a mouse the browser's own list
test.describe('a field to choose from', () => {
  test.skip(SIM, 'the demo mower only');
  const field = (page: Page) => page.getByRole('combobox', {name: 'Not when it rains or rain is forecast for'});
  const sheet = (page: Page) => page.getByRole('dialog', {name: 'No rain forecast for'});
  const opensItself = (page: Page) => field(page).evaluate((e) => e.matches(':open'));

  test('opens a sheet under a finger, a row picks and closes it', async ({page, isMobile}) => {
    test.skip(!isMobile, 'a finger');
    await page.goto('/');
    await tab(page, '/schedule').click();
    await expect(field(page)).toHaveValue('1');
    await field(page).tap();
    const rows = sheet(page).getByRole('radio');
    await expect(rows).toHaveText(['the next hour', 'the next 2 hours', 'the next 3 hours']);
    await expect(rows.nth(0)).toBeChecked();
    expect(await opensItself(page)).toBe(false);
    await rows.nth(2).tap();
    await expect(sheet(page)).toHaveCount(0);
    await expect(field(page)).toHaveValue('3');

    // beside it: closed, nothing picked
    await field(page).tap();
    await expect(sheet(page).getByRole('radio', {name: 'the next 3 hours'})).toBeChecked();
    await page.touchscreen.tap(20, 20);
    await expect(sheet(page)).toHaveCount(0);
    await expect(field(page)).toHaveValue('3');
  });

  test('a long list stays where it was scrolled while the map follows the mower', async ({page, isMobile}) => {
    test.skip(!isMobile, 'a finger');
    await page.route(/gdi\.berlin\.de|geobasis-bb\.de/, (r) => r.fulfill({status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'}));
    await page.addInitScript(() => localStorage.setItem('mapImagery', 'be'));
    await openMap(page);
    await page.getByRole('combobox', {name: 'Aerial imagery'}).tap();
    const list = page.getByRole('dialog', {name: 'Aerial imagery'});
    await expect(list).toBeVisible();
    await page.setViewportSize({width: 412, height: 130});
    const end = await list.evaluate((e) => {
      e.scrollTop = e.scrollHeight;
      return e.scrollTop;
    });
    await expect(list.getByRole('radio').first()).not.toBeInViewport({ratio: 0.9});
    await page.waitForTimeout(3000);
    expect(await list.evaluate((e) => e.scrollTop)).toBe(end);
  });

  test("keeps the browser's list for a mouse", async ({page, isMobile}) => {
    test.skip(isMobile, 'a mouse');
    await page.goto('/');
    await tab(page, '/schedule').click();
    await field(page).click();
    expect(await opensItself(page)).toBe(true);
    await expect(sheet(page)).toHaveCount(0);
  });
});
