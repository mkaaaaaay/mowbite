import type {Page} from '@playwright/test';
import {expect, openMap, SIM, tab, test} from './app';

// the fields to choose from (components/SelectField): under a finger a sheet of the app, with a mouse the browser's own list
test.describe('a field to choose from', () => {
  test.skip(SIM, 'the demo mower only');
  const field = (page: Page) => page.getByRole('combobox', {name: 'Not when it rains or rain is forecast for'});
  const sheet = (page: Page) => page.getByRole('dialog', {name: 'No rain forecast for'});
  const restOfPlan = async (page: Page) => {
    await openMap(page);
    await page.getByRole('button', {name: 'Layers'}).first().click();
    return page.getByRole('combobox', {name: 'Rest of the plan'});
  };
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
    const rest = await restOfPlan(page);
    await rest.selectOption({index: 0});
    await rest.tap();
    const list = page.getByRole('dialog', {name: 'Rest of the plan'});
    await expect(list).toBeVisible();
    await page.setViewportSize({width: 412, height: 200});
    const end = await list.evaluate((e) => {
      e.scrollTop = e.scrollHeight;
      return e.scrollTop;
    });
    await expect(list.getByRole('radio').first()).not.toBeInViewport({ratio: 0.9});
    await page.waitForTimeout(3000);
    expect(await list.evaluate((e) => e.scrollTop)).toBe(end);
  });

  test("over the map's layers it leaves them open", async ({page, isMobile}) => {
    test.skip(!isMobile, 'a finger');
    const rest = await restOfPlan(page);
    const was = await rest.inputValue();
    await rest.tap();
    const other = page.getByRole('dialog', {name: 'Rest of the plan'}).getByRole('radio', {checked: false}).first();
    const label = await other.innerText();
    await other.tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rest).toBeVisible();
    await expect(rest).not.toHaveValue(was);
    await expect(rest.locator('option:checked')).toHaveText(label);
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
