import type {Page} from '@playwright/test';
import {demoBack, demoDrop, demoEmergency, demoFlag, demoState, demoStopped, demoWith, expect, model3d, needsChip, NX, SIM, tab, test, WITH_CHIP} from './app';

// The window that offers the dashboard in 3D, once per mower

test.use(WITH_CHIP);

const news = (page: Page) => page.getByRole('dialog', {name: 'Your dashboard in 3D'});
const button = (page: Page, name: string) => news(page).getByRole('button', {name, exact: true});
// (the page has its own under it)
const stop = (page: Page) => page.locator('div:has(> [role="dialog"]) > [data-remote-stop]').getByRole('button', {name: 'STOP'});

async function open(page: Page, settings: object = {}) {
  await demoWith(page, 'ModelNews');
  await demoFlag(page, 'mowbiteDemoSettings', {mower: NX, icons: {mower: 'punisher'}, ...settings});
  await page.goto('/');
  await expect.poll(() => demoState(page)).toBe('MOWING');
}
// away and back on the dashboard, as long as the window would take to come
async function again(page: Page) {
  await tab(page, '/activity').click();
  await expect(page.getByRole('heading', {level: 1, name: 'Activity'})).toBeVisible();
  await tab(page, '/').click();
  await page.waitForTimeout(3000);
}
// (a tap within a second of its opening doesn't count)
const settled = (page: Page) => page.waitForTimeout(1200);

test.describe('the offer of the dashboard in 3D', () => {
  test.skip(SIM, 'the demo mower only');
  test.beforeEach(({page}) => needsChip(page));

  test('turns the model on, and is not there again once it is switched off', async ({page}) => {
    await open(page);
    await expect(news(page)).toBeVisible();
    await expect(news(page).locator('[data-model3d="ready"]')).toBeVisible();
    await settled(page);
    await button(page, 'Turn on now').click();
    await expect(news(page)).toHaveCount(0);
    await expect(model3d(page)).toHaveAttribute('data-model3d', 'ready');
    await again(page);
    await expect(news(page)).toHaveCount(0);
  });

  for (const [name, close] of [
    ['its button', (page: Page) => button(page, 'Not now').click()],
    ['Escape', (page: Page) => page.keyboard.press('Escape')],
    ['a tap beside it', (page: Page) => page.mouse.click(3, 3)],
  ] as const)
    test(`is answered with ${name} and doesn't come again`, async ({page}) => {
      await open(page);
      await expect(news(page)).toBeVisible();
      await settled(page);
      await close(page);
      await expect(news(page)).toHaveCount(0);
      await expect(model3d(page)).toHaveCount(0);
      await again(page);
      await expect(news(page)).toHaveCount(0);
    });

  for (const [name, settings] of [
    ['answered on another device', {modelNoted: true}],
    ['with the model on already', {dashboard: {model: true}}],
    ['for a mower without a model', {mower: {width: 0.9, front: 0.9, rear: 0.9}, icons: {}}],
  ] as const)
    test(`doesn't come ${name}`, async ({page}) => {
      await open(page, settings);
      await page.waitForTimeout(3500);
      await expect(news(page)).toHaveCount(0);
    });

  test('waits for the connection, and closes unanswered with an emergency stop', async ({page}) => {
    await open(page);
    await demoDrop(page);
    await page.waitForTimeout(3500);
    await expect(news(page)).toHaveCount(0);
    await demoBack(page);
    await expect(news(page)).toBeVisible();
    await demoEmergency(page, ['LIFT']);
    await expect(news(page)).toHaveCount(0);
    await again(page);
    await expect(news(page)).toHaveCount(0);
    await page.getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect(news(page)).toBeVisible();
  });

  for (const size of [{width: 412, height: 839}, {width: 360, height: 640}, {width: 844, height: 390}, {width: 1280, height: 800}])
    test(`has STOP clear of it and its buttons in reach, ${size.width}×${size.height}`, async ({page, isMobile}) => {
      test.skip(isMobile !== size.width < 1000, 'the other device');
      await page.setViewportSize(size);
      await demoWith(page, 'Os');
      await open(page);
      await expect(news(page)).toBeVisible();
      await expect(stop(page)).toBeVisible();
      const [sheet, s] = [(await news(page).boundingBox())!, (await stop(page).boundingBox())!];
      expect(sheet.x >= 0 && sheet.y >= 0 && sheet.x + sheet.width <= size.width && sheet.y + sheet.height <= size.height).toBe(true);
      expect(s.y >= sheet.y + sheet.height || s.x >= sheet.x + sheet.width).toBe(true);
      for (const name of ['Turn on now', 'Not now']) {
        await button(page, name).scrollIntoViewIfNeeded();
        await button(page, name).click({trial: true});
      }
      await stop(page).click();
      await expect.poll(() => demoStopped(page)).toBe(1);
      await expect(news(page)).toHaveCount(0);
    });
});
