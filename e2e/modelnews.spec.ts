import type {Page} from '@playwright/test';
import type {MowerMap} from '../src/hooks/useMowerMap';
import {demoBack, demoCall, demoDrop, demoEmergency, demoFlag, demoFlagNow, demoHas, demoState, demoStopped, demoWith, expect, model3d, needsChip, NX, SIM, tab, test, touchDrag, WITH_CHIP} from './app';

// The window that offers the dashboard in 3D and its realistic map, each once per mower

test.use(WITH_CHIP);

const news = (page: Page) => page.getByRole('dialog', {name: 'Your dashboard in 3D'});
const garden = (page: Page) => page.getByRole('dialog', {name: 'Your garden from above'});
const either = (page: Page) => page.getByRole('dialog', {name: /^Your (dashboard in 3D|garden from above)$/});
const button = (page: Page, name: string) => either(page).getByRole('button', {name, exact: true});
const dots = (page: Page) => either(page).locator('[aria-hidden] > span');
// (the page has its own under it)
const stop = (page: Page) => page.locator('div:has(> [role="dialog"]) > [data-remote-stop]').getByRole('button', {name: 'STOP'});

const ONLY_MODEL = {mapNoted: true};
const WITHOUT_MODEL = {mower: {width: 0.5, front: 0.5, rear: 0.2}, icons: {}};

async function open(page: Page, settings: object = {}, on = true) {
  if (on) await demoWith(page, 'ModelNews');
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
// (a tap within a second of its opening or of another page doesn't count)
const settled = (page: Page) => page.waitForTimeout(1200);

test.describe('the offer of what is new on the dashboard', () => {
  test.skip(SIM, 'the demo mower only');
  test.beforeEach(({page}) => needsChip(page));

  test('turns the model on, and is not there again once it is switched off', async ({page}) => {
    await open(page, ONLY_MODEL);
    await expect(news(page)).toBeVisible();
    await expect(news(page).locator('[data-model3d="ready"]')).toBeVisible();
    await expect(dots(page)).toHaveCount(0);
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
      await open(page, ONLY_MODEL);
      await expect(news(page)).toBeVisible();
      await settled(page);
      await close(page);
      await expect(news(page)).toHaveCount(0);
      await expect(model3d(page)).toHaveCount(0);
      await again(page);
      await expect(news(page)).toHaveCount(0);
    });

  for (const [name, settings] of [
    ['answered on another device', {modelNoted: true, mapNoted: true}],
    ['with both on already', {dashboard: {model: true, realMap: true}}],
    ['for a mower without a model once the map is answered', {...WITHOUT_MODEL, mapNoted: true}],
  ] as const)
    test(`doesn't come ${name}`, async ({page}) => {
      await open(page, settings);
      await page.waitForTimeout(3500);
      await expect(either(page)).toHaveCount(0);
    });

  for (const [name, settings] of [
    ['with the model answered', {modelNoted: true}],
    ['with the model on', {dashboard: {model: true}}],
    ['for a mower without a model', WITHOUT_MODEL],
  ] as const)
    test(`is only the realistic map ${name}`, async ({page}) => {
      await open(page, settings);
      await expect(garden(page)).toBeVisible();
      await expect(dots(page)).toHaveCount(0);
      await expect(garden(page).locator('[data-news-garden="ready"]')).toBeVisible();
      await settled(page);
      await button(page, 'Turn on now').click();
      await expect(either(page)).toHaveCount(0);
      await expect(page.locator('[data-real-ground] canvas').first()).toBeAttached();
      await again(page);
      await expect(either(page)).toHaveCount(0);
    });

  test('is only the model with the realistic map on already', async ({page}) => {
    await open(page, {dashboard: {realMap: true}});
    await expect(news(page)).toBeVisible();
    await expect(dots(page)).toHaveCount(0);
  });

  for (const first of ['Turn on now', 'Not now'])
    for (const second of ['Turn on now', 'Not now'])
      for (const back of [false, true])
        test(`answers each page on its own: ${first}, then ${second}${back ? ', the map first' : ''}`, async ({page}) => {
          await open(page);
          await expect(news(page)).toBeVisible();
          await expect(dots(page)).toHaveCount(2);
          if (back) await page.keyboard.press('ArrowRight');
          const [one, other] = back ? [garden, news] : [news, garden];
          await expect(one(page)).toBeVisible();
          await settled(page);
          await button(page, first).click();
          await expect(other(page)).toBeVisible();
          await expect(page.getByRole('heading', {name: back ? 'Your dashboard in 3D' : 'Your garden from above'})).toBeFocused();
          await expect(dots(page)).toHaveCount(2);
          // not back to the one answered
          await page.keyboard.press(back ? 'ArrowRight' : 'ArrowLeft');
          await dots(page).nth(back ? 1 : 0).click();
          await expect(other(page)).toBeVisible();
          await settled(page);
          await button(page, second).click();
          await expect(either(page)).toHaveCount(0);
          const [model, map] = (back ? [second, first] : [first, second]).map((b) => b === 'Turn on now');
          await expect(model3d(page)).toHaveCount(model ? 1 : 0);
          await expect(page.locator('[data-real-ground]:visible')).toHaveCount(map ? 1 : 0);
          // (the map's own tab waits hidden, nothing is drawn in it)
          await expect(page.locator('[data-map-editor] [data-real-ground] canvas')).toHaveCount(0);
          await again(page);
          await expect(either(page)).toHaveCount(0);
        });

  test('turns its pages without an answer, by the keys, the dots and a finger', async ({page, isMobile}) => {
    await open(page);
    await expect(news(page)).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(news(page)).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(garden(page)).toBeVisible();
    // the focus goes along
    await expect(page.getByRole('heading', {name: 'Your garden from above'})).toBeFocused();
    await dots(page).first().click();
    await expect(news(page)).toBeVisible();
    await dots(page).last().click();
    await expect(garden(page)).toBeVisible();
    if (isMobile) {
      const box = (await garden(page).boundingBox())!;
      const [left, right, y] = [box.x + 60, box.x + box.width - 60, box.y + box.height / 2];
      await touchDrag(page, {x: left, y}, {x: right, y}, {hold: 0});
      await expect(news(page)).toBeVisible();
      await touchDrag(page, {x: right, y}, {x: left, y}, {hold: 0});
      await expect(garden(page)).toBeVisible();
    }
    // the picture stood ready meanwhile, one page as high as the other
    await expect(garden(page).locator('[data-news-garden="ready"]')).toBeVisible();
    const high = (await garden(page).boundingBox())!.height;
    await page.keyboard.press('ArrowLeft');
    await expect(news(page)).toBeVisible();
    expect((await news(page).boundingBox())!.height).toBe(high);
    await page.keyboard.press('ArrowRight');
    await settled(page);
    await page.keyboard.press('Escape');
    await expect(either(page)).toHaveCount(0);
    await again(page);
    await expect(either(page)).toHaveCount(0);
  });

  test("shows a mower without a model only by an icon of its own", async ({page}) => {
    const mark = garden(page).locator('[data-news-garden="ready"] svg [class$="_mower"]');
    await open(page, WITHOUT_MODEL);
    await expect(garden(page).locator('[data-news-garden="ready"]')).toBeVisible();
    await expect(mark).toHaveCount(0);
    await open(page, {...WITHOUT_MODEL, icons: {mower: 'robot'}});
    await expect(mark.first()).toBeAttached();
  });

  test("lets the dashboard's model stand still behind it", async ({page}) => {
    await page.addInitScript(() => {
      const clear = WebGL2RenderingContext.prototype.clear;
      const drawn = Object.assign(window, {behind: {pictures: 0}}).behind;
      WebGL2RenderingContext.prototype.clear = function (what) {
        const {canvas} = this;
        if (canvas instanceof HTMLCanvasElement && canvas.isConnected && !canvas.closest('[role="dialog"]')) drawn.pictures++;
        clear.call(this, what);
      };
    });
    const pictures = () => page.evaluate(() => (window as unknown as {behind: {pictures: number}}).behind.pictures);
    await open(page, {dashboard: {model: true}});
    await expect(garden(page)).toBeVisible();
    await expect.poll(pictures).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    const before = await pictures();
    await settled(page);
    expect(await pictures()).toBe(before);
    await button(page, 'Not now').click();
    await expect(either(page)).toHaveCount(0);
    await expect.poll(pictures).toBeGreaterThan(before);
  });

  test('changes the dashboard once it is closed', async ({page}) => {
    await open(page);
    await expect(news(page)).toBeVisible();
    await settled(page);
    await button(page, 'Turn on now').click();
    await expect(garden(page)).toBeVisible();
    await settled(page);
    const model = page.locator('main [data-model3d]');
    await expect(model).toHaveCount(0);
    await button(page, 'Turn on now').click();
    await expect(either(page)).toHaveCount(0);
    await expect(model).toBeVisible();
    await expect(page.locator('main [data-real-ground] canvas').first()).toBeAttached();
  });

  test('takes a double tap as the answer to one page', async ({page}) => {
    await open(page);
    await expect(news(page)).toBeVisible();
    await settled(page);
    // (made right after the first one, but handled only once the lock is over, as on a busy device)
    await button(page, 'Not now').evaluate(async (first: HTMLElement) => {
      const sheet = first.closest('[role="dialog"]')!;
      const title = sheet.getAttribute('aria-label');
      first.click();
      const tap = new MouseEvent('click', {bubbles: true, cancelable: true});
      const key = new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true});
      while (sheet.getAttribute('aria-label') === title) await new Promise(requestAnimationFrame);
      await new Promise((r) => setTimeout(r, 1200));
      [...sheet.querySelectorAll<HTMLElement>('button[data-flat]')].find((b) => !b.closest('[inert]'))!.dispatchEvent(tap);
      sheet.dispatchEvent(key);
    });
    await expect(garden(page)).toBeVisible();
    await settled(page);
    await expect(garden(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(either(page)).toHaveCount(0);
  });

  test('offers the realistic map once there is a lawn', async ({page}) => {
    await open(page, {modelNoted: true}, false);
    const map = await demoHas<MowerMap>(page, 'map/json');
    await demoCall(page, 'map.replace', {...map, areas: map.areas.filter((a) => a.properties.type !== 'mow')});
    await expect.poll(async () => (await demoHas<MowerMap>(page, 'map/json')).areas.some((a) => a.properties.type === 'mow')).toBe(false);
    await demoFlagNow(page, 'mowbiteDemoModelNews', true);
    await page.waitForTimeout(4000);
    await expect(either(page)).toHaveCount(0);
    await demoCall(page, 'map.replace', map);
    await expect(garden(page)).toBeVisible();
  });

  test('holds two contexts at most, and none once the pictures are gone', async ({page}) => {
    await page.addInitScript(() => {
      const made = HTMLCanvasElement.prototype.getContext;
      const on = new Set<WebGL2RenderingContext>();
      const seen = Object.assign(window, {contexts: {most: 0, now: () => [...on].filter((gl) => !gl.isContextLost()).length}}).contexts;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) {
        const gl = (made as (...a: unknown[]) => unknown).call(this, kind, ...more);
        if (kind === 'webgl2' && gl) on.add(gl as WebGL2RenderingContext);
        seen.most = Math.max(seen.most, seen.now());
        return gl;
      } as typeof made;
    });
    const contexts = () => page.evaluate(() => {
      const {most, now} = (window as unknown as {contexts: {most: number; now: () => number}}).contexts;
      return [most, now()];
    });
    await open(page);
    await expect(news(page)).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(garden(page).locator('[data-news-garden="ready"] image[data-above]')).toBeVisible();
    // (the model's, the map's is free again)
    expect(await contexts()).toEqual([2, 1]);
    await settled(page);
    await page.keyboard.press('Escape');
    await expect(either(page)).toHaveCount(0);
    await expect.poll(async () => (await contexts())[1]).toBe(0);
  });

  test('is only the model where the device can\'t draw the map, which stays unanswered', async ({page}) => {
    await page.addInitScript(() => {
      const made = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, set?: {antialias?: boolean}) {
        return kind === 'webgl2' && set?.antialias === false ? null : (made as (...a: unknown[]) => unknown).call(this, kind, set);
      } as typeof made;
    });
    await open(page);
    await expect(news(page)).toBeVisible();
    await expect(dots(page)).toHaveCount(0);
    await settled(page);
    await button(page, 'Not now').click();
    await expect(either(page)).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify({...localStorage}))).not.toContain('mapNoted');
  });

  test('waits for the connection, and closes unanswered with an emergency stop', async ({page}) => {
    await open(page);
    await demoDrop(page);
    await page.waitForTimeout(3500);
    await expect(news(page)).toHaveCount(0);
    await demoBack(page);
    await expect(news(page)).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(garden(page)).toBeVisible();
    await demoEmergency(page, ['LIFT']);
    await expect(either(page)).toHaveCount(0);
    await again(page);
    await expect(either(page)).toHaveCount(0);
    await page.getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect(news(page)).toBeVisible();
  });

  test('closes unanswered when the connection is lost', async ({page}) => {
    await open(page);
    await expect(news(page)).toBeVisible();
    await demoDrop(page);
    await expect(either(page)).toHaveCount(0);
    await demoBack(page);
    await again(page);
    await expect(news(page)).toBeVisible();
    await expect(dots(page)).toHaveCount(2);
  });

  for (const [name, shown] of [['the model', news], ['the realistic map', garden]] as const)
    for (const size of [{width: 412, height: 839}, {width: 360, height: 640}, {width: 844, height: 390}, {width: 1280, height: 800}])
      test(`has STOP clear of ${name} and its buttons in reach, ${size.width}×${size.height}`, async ({page, isMobile}) => {
        test.skip(isMobile !== size.width < 1000, 'the other device');
        await page.setViewportSize(size);
        await demoWith(page, 'Os');
        await open(page);
        await expect(news(page)).toBeVisible();
        if (shown === garden) await page.keyboard.press('ArrowRight');
        await expect(shown(page)).toBeVisible();
        await settled(page);
        await expect(stop(page)).toBeVisible();
        const [sheet, s] = [(await shown(page).boundingBox())!, (await stop(page).boundingBox())!];
        expect(sheet.x >= 0 && sheet.y >= 0 && sheet.x + sheet.width <= size.width && sheet.y + sheet.height <= size.height).toBe(true);
        expect(s.y >= sheet.y + sheet.height || s.x >= sheet.x + sheet.width).toBe(true);
        for (const name of ['Turn on now', 'Not now']) {
          await button(page, name).scrollIntoViewIfNeeded();
          await button(page, name).click({trial: true});
        }
        await stop(page).click();
        await expect.poll(() => demoStopped(page)).toBe(1);
        await expect(either(page)).toHaveCount(0);
      });
});
