import {demoFlag, expect, needsChip, NX, openLayers, openMap, SIM, test, WITH_CHIP} from './app';

test.use(WITH_CHIP);

test.describe('the realistic map on the dashboard', () => {
  test.skip(SIM, 'the demo mower only');

  test('is off at first, switched in the layers there and nowhere else', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoSettings', {});
    await page.goto('/');
    const garden = page.locator('svg[data-garden]:visible');
    await openLayers(page);
    const real = page.getByRole('checkbox', {name: 'Realistic map'});
    await expect(real).not.toBeChecked();
    await expect(page.locator('[data-map-layers]:visible').getByRole('link', {name: 'Decorate'})).toHaveCount(0);
    await expect(garden).toHaveCount(0);
    await real.check();
    await expect(garden.first()).toBeVisible();

    // the map page stays plain, without the switch
    await openMap(page);
    await expect(garden).toHaveCount(0);
    await openLayers(page);
    await expect(real).toHaveCount(0);
  });

  test('leads right into decorating, with the garden drawn only meanwhile', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoSettings', {dashboard: {realMap: true}});
    await page.goto('/');
    await openLayers(page);
    await page.locator('[data-map-layers]:visible').getByRole('link', {name: 'Decorate'}).click();
    await expect(page).toHaveURL(/\/map/);
    await expect(page.locator('svg[data-garden]:visible').first()).toBeVisible();
    await page.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(page.locator('svg[data-garden]:visible')).toHaveCount(0);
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
