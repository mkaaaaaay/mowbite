import type {Page} from '@playwright/test';
import {demoEmergency, demoFlag, demoWith, expect, needsChip, SIM, tab, test, WITH_CHIP} from './app';

// where on the mower a problem came from, as a picture in the activity
test.use(WITH_CHIP);

// how many WebGL contexts the page made and how many of them are still open
const countContexts = (page: Page) =>
  page.addInitScript(() => {
    const made = HTMLCanvasElement.prototype.getContext;
    const all = new Set<WebGL2RenderingContext>();
    Object.assign(window, {contexts: () => [all.size, [...all].filter((gl) => !gl.isContextLost()).length]});
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) {
      const gl = (made as (...a: unknown[]) => unknown).call(this, kind, ...more);
      if (kind === 'webgl2' && gl) all.add(gl as WebGL2RenderingContext);
      return gl;
    } as typeof made;
  });
const contexts = (page: Page) => page.evaluate(() => (window as unknown as {contexts: () => [number, number]}).contexts());

// a Tron with MowBite OS whose bumper went off, its line in the activity tapped
async function bumped(page: Page) {
  await demoWith(page, 'Os');
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await page.goto('/');
  await page.waitForFunction(() => 'mowbiteDemo' in window);
  await demoEmergency(page, ['COLLISION']);
  await tab(page, '/activity').click();
  const head = page.getByRole('button', {name: /Emergency stop: bumper/});
  await head.click();
  return head;
}

test.describe('the picture of what set it off', () => {
  test.skip(SIM, 'the demo mower only');

  test('shows the bumper alight, drawn once and with no context left', async ({page}) => {
    await countContexts(page);
    await page.goto('/');
    await needsChip(page);
    const head = await bumped(page);
    const picture = page.locator('img[data-set-off-at="bumper"]');
    await expect(picture).toBeVisible();
    await expect(page.getByText('Free the mower and reset the emergency stop so it can drive again.')).toBeVisible();
    const red = await picture.evaluate((img: HTMLImageElement) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [img.naturalWidth, img.naturalHeight];
      const g = canvas.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const {data} = g.getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] > 180 && data[i + 1] < 90) count++;
      return [img.naturalWidth, img.naturalHeight, count];
    });
    expect(red.slice(0, 2)).toEqual([608, 380]);
    expect(red[2]).toBeGreaterThan(1000);
    const [made, open] = await contexts(page);
    expect(open).toBe(0);

    await head.click();
    await expect(picture).toHaveCount(0);
    await head.click();
    await expect(picture).toBeVisible();
    expect(await contexts(page)).toEqual([made, 0]);
  });

  test('is left out where the device can\'t draw it', async ({page}) => {
    await page.addInitScript(() => {
      const made = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) {
        return /webgl/.test(kind) ? null : (made as (...a: unknown[]) => unknown).call(this, kind, ...more);
      } as typeof made;
    });
    await bumped(page);
    await expect(page.getByText('Free the mower and reset the emergency stop so it can drive again.')).toBeVisible();
    await expect(page.locator('[data-set-off-at]')).toHaveCount(0);
  });
});
