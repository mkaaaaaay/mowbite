import {type Page} from '@playwright/test';
import {demoFlag, expect, lawnPoint, needsChip, NX, openLayers, openMap, SIM, tab, test, visibleAreas, WITH_CHIP} from './app';

test.use(WITH_CHIP);

// to the other tab, once the page there is the one shown (the editor stays in the dom, hidden)
const switchTo = async (page: Page, path: '/' | '/map') => {
  await tab(page, path).click();
  await expect(page.locator('[data-map-editor]:visible')).toHaveCount(path === '/' ? 0 : 1);
};

test.describe('the realistic map', () => {
  test.skip(SIM, 'the demo mower only');

  test('is off at first, one switch for the dashboard and the map tab', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoSettings', {dashboard: {map: 'always'}});
    await page.goto('/');
    const garden = page.locator('svg[data-garden]:visible');
    await openLayers(page);
    const real = page.getByRole('checkbox', {name: 'Realistic map'});
    await expect(real).not.toBeChecked();
    await expect(page.locator('[data-map-layers]:visible').getByRole('link', {name: 'Decorate'})).toHaveCount(0);
    await expect(garden).toHaveCount(0);
    await real.check();
    await expect(garden.first()).toBeVisible();

    // the map tab has it too, without the link to itself
    await switchTo(page, '/map');
    await expect(visibleAreas(page).first()).toBeVisible();
    await expect(garden.first()).toBeVisible();
    await openLayers(page);
    await expect(real).toBeChecked();
    await expect(page.locator('[data-map-layers]:visible').getByRole('link', {name: 'Decorate'})).toHaveCount(0);
    await real.uncheck();
    await expect(garden).toHaveCount(0);
    await switchTo(page, '/');
    await openLayers(page);
    await expect(real).not.toBeChecked();
    await expect(garden).toHaveCount(0);
  });

  test('leads right into decorating, in the garden style', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoSettings', {dashboard: {realMap: true}});
    await page.goto('/');
    await openLayers(page);
    await page.locator('[data-map-layers]:visible').getByRole('link', {name: 'Decorate'}).click();
    await expect(page).toHaveURL(/\/map/);
    await expect(page.locator('svg[data-garden]:visible').first()).toBeVisible();
    await page.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(page.getByRole('button', {name: 'Cancel', exact: true})).toHaveCount(0);
  });

  const tiles = '[data-real-ground] canvas';
  test('draws the ground in tiles, only the ones round what is looked at', async ({page}) => {
    await needsChip(page);
    await demoFlag(page, 'mowbiteDemoSettings', {dashboard: {realMap: true, map: 'always'}});
    await page.goto('/');
    await expect(page.locator(tiles).first()).toBeVisible();
    const middle = () =>
      page.locator(tiles).evaluateAll((all) => all.some((c) => {
        const map = c.closest('section')!.getBoundingClientRect();
        const r = c.getBoundingClientRect();
        const [x, y] = [map.left + map.width / 2, map.top + map.height / 2];
        const at = (c as HTMLCanvasElement).getContext('2d')!.getImageData(256, 256, 1, 1).data;
        return r.left <= x && r.right >= x && r.top <= y && r.bottom >= y && at[3] === 255;
      }));
    await expect.poll(middle).toBe(true);
    for (let i = 0; i < 3; i++) await page.getByRole('button', {name: 'Zoom in'}).filter({visible: true}).click();
    await expect.poll(middle).toBe(true);
    expect(await page.locator(tiles).count()).toBeLessThan(50);
    // off again nothing of it is left
    await openLayers(page);
    await page.getByRole('checkbox', {name: 'Realistic map'}).uncheck();
    await expect(page.locator(tiles)).toHaveCount(0);
  });

  test('stays the garden style where the device can\'t draw it', async ({page}) => {
    await page.addInitScript(() => {
      const made = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) {
        return kind === 'webgl2' ? null : (made as (...a: unknown[]) => unknown).call(this, kind, ...more);
      } as typeof made;
    });
    await demoFlag(page, 'mowbiteDemoSettings', {dashboard: {realMap: true, map: 'always'}});
    await page.goto('/');
    await expect(page.locator('svg[data-garden]:visible').first()).toBeVisible();
    await expect(page.locator('[data-real-ground]')).toHaveCount(0);
    await expect(page.locator('svg[data-garden] polygon[data-area][style*="url("]').first()).toBeVisible();
    // the map tab too, without the outlines
    await switchTo(page, '/map');
    await expect(page.locator('svg[data-garden] polygon[data-area]:visible').first()).toBeVisible();
    await expect(page.locator('[data-real-ground]')).toHaveCount(0);
    await expect(page.locator('[data-edge]')).toHaveCount(0);
  });

  test('outlines the areas on the map tab, the picked one stands out', async ({page}) => {
    await needsChip(page);
    await demoFlag(page, 'mowbiteDemoSettings', {dashboard: {realMap: true, map: 'always'}});
    await page.goto('/');
    await expect(page.locator(tiles).first()).toBeVisible();
    const edges = page.locator('[data-edge]:visible');
    // the dashboard's map has none
    await expect(edges).toHaveCount(0);

    await switchTo(page, '/map');
    await expect(page.locator(`${tiles}:visible`).first()).toBeVisible();
    const areas = await visibleAreas(page).count();
    await expect(edges).toHaveCount(areas);
    const crowns = page.locator('[data-real-crowns]:visible');
    await expect(crowns).toHaveCSS('opacity', '1');
    const at = await lawnPoint(page);
    await page.mouse.click(at.x, at.y);
    await expect(page.getByRole('button', {name: 'All areas'})).toBeVisible();
    // its outline and points are the editor's, the ground round it steps back
    await expect(edges).toHaveCount(areas - 1);
    await expect(page.locator('[class*="edgeVeilPicked"]:visible')).toHaveCount(1);
    await expect(crowns).toHaveCSS('opacity', '0.3');

    // not active: hatched, its outline dashed, also once another one isn't picked any more
    await page.getByRole('checkbox', {name: /^active/}).first().click();
    await page.getByRole('button', {name: 'All areas'}).click();
    await expect(edges).toHaveCount(areas);
    await expect(page.locator('[data-edge]:visible [class*="edgeOff"]')).toHaveCount(1);
    await expect(page.locator('path[fill^="url("][fill$="off)"]:visible')).toHaveCount(1);
  });

  test('is edited on like the other styles, a point dragged and let go', async ({page}) => {
    await needsChip(page);
    await demoFlag(page, 'mowbiteDemoSettings', {dashboard: {realMap: true}});
    await openMap(page);
    await expect(page.locator(`${tiles}:visible`).first()).toBeVisible();
    const at = await lawnPoint(page);
    await page.mouse.click(at.x, at.y);
    const points = page.locator('circle[class*="_vertex"]:visible');
    await expect(points.first()).toBeVisible();
    // one at the top, clear of what lies over the map's lower part
    const boxes = await points.evaluateAll((all) => all.map((c) => c.getBoundingClientRect()).map((r) => ({x: r.x + r.width / 2, y: r.y + r.height / 2})));
    const from = boxes.sort((a, b) => a.y - b.y || a.x - b.x)[0];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 25, from.y - 10, {steps: 5});
    await page.mouse.up();
    await expect(page.getByRole('button', {name: 'Save map'})).toBeVisible();
    await expect(page.locator(`${tiles}:visible`).first()).toBeVisible();
  });

  test('is tried again on the map tab after its drawing was lost', async ({page}) => {
    await needsChip(page);
    await demoFlag(page, 'mowbiteDemoSettings', {dashboard: {realMap: true}});
    await openMap(page);
    await expect(page.locator(`${tiles}:visible`).first()).toBeVisible();
    await page.evaluate(() => {
      // the renderer's canvas is on no page, its context is taken where it's asked for next
      (window as unknown as {made: WebGL2RenderingContext[]}).made = [];
      const made = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) {
        const gl = (made as (...a: unknown[]) => unknown).call(this, kind, ...more);
        if (kind === 'webgl2' && gl) (window as unknown as {made: WebGL2RenderingContext[]}).made.push(gl as WebGL2RenderingContext);
        return gl;
      } as typeof made;
    });
    // opened again the map gets a renderer of its own, then that one is lost
    await switchTo(page, '/');
    await switchTo(page, '/map');
    await expect(page.locator(`${tiles}:visible`).first()).toBeVisible();
    await page.evaluate(() => (window as unknown as {made: WebGL2RenderingContext[]}).made.forEach((gl) => gl.getExtension('WEBGL_lose_context')?.loseContext()));
    await expect(page.locator('[data-real-ground]:visible')).toHaveCount(0);
    await expect(page.locator('svg[data-garden]:visible').first()).toBeVisible();
    await switchTo(page, '/');
    await switchTo(page, '/map');
    await expect(page.locator(`${tiles}:visible`).first()).toBeVisible();
  });

  test('gives way to the garden style while decorating', async ({page}) => {
    await needsChip(page);
    await demoFlag(page, 'mowbiteDemoSettings', {dashboard: {realMap: true}});
    await openMap(page);
    await expect(page.locator(`${tiles}:visible`).first()).toBeVisible();
    await openLayers(page);
    await page.getByRole('button', {name: 'Map settings'}).click();
    await page.getByRole('button', {name: 'Decorate'}).click();
    await expect(page.getByRole('button', {name: 'Cancel', exact: true})).toBeVisible();
    await expect(page.locator(tiles)).toHaveCount(0);
    await expect(page.locator('[data-edge]')).toHaveCount(0);
    await expect(page.locator('svg[data-garden]:visible').first()).toBeVisible();
    await page.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(page.locator(`${tiles}:visible`).first()).toBeVisible();
  });

  test('starts without the grid and the outlines, switched on they stay on', async ({page}) => {
    await needsChip(page);
    await demoFlag(page, 'mowbiteDemoSettings', {mower: NX, icons: {mower: 'nx100'}, dashboard: {realMap: true, map: 'always'}});
    await page.goto('/');
    await expect(page.locator(tiles).first()).toBeVisible();
    // its model from above in place of the icon
    await expect(page.locator('image[data-above]').first()).toBeAttached();
    await openLayers(page);
    await page.getByRole('button', {name: 'Background', exact: true}).click();
    const grid = page.getByRole('checkbox', {name: 'Grid'});
    await expect(grid).not.toBeChecked();
    await grid.check();
    expect(await page.evaluate(() => [localStorage.getItem('mapRealShown'), localStorage.getItem('mapGrid')])).toEqual(['["grid"]', null]);
  });

  test('gives way to the garden style on a device that takes too long for it', async ({page}) => {
    await needsChip(page);
    await page.addInitScript(() => {
      // each tile holds the page up
      const copy = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...all: unknown[]) {
        for (const from = performance.now(); performance.now() - from < 600; );
        (copy as (...a: unknown[]) => void).apply(this, all);
      } as typeof copy;
    });
    await demoFlag(page, 'mowbiteDemoSettings', {dashboard: {realMap: true, map: 'always'}});
    await page.goto('/');
    await expect(page.locator(tiles).first()).toBeAttached();
    await expect(page.locator('[data-real-ground]')).toHaveCount(0);
    await expect(page.locator('svg[data-garden]:visible').first()).toBeVisible();
  });
});
