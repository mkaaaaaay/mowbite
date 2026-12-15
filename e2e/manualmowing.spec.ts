import type {Locator, Page} from '@playwright/test';
import {demoCall, demoDocked, demoDrive, demoEmergency, demoFlag, demoFlagNow, demoHas, demoWith, expect, SIM, tab, test} from './app';

const RED = 'rgb(255, 138, 150)';
const bar = (page: Page) => page.locator('[data-manual-bar]');
const off = (page: Page) => bar(page).getByRole('button', {name: 'Blade off'});
const said = (page: Page) => bar(page).getByRole('status');
const box = async (l: Locator) => (await l.boundingBox())!;
// well before a call gives up waiting for its answer
const SOON = 2000;

// MowBite OS on a Tron, idle in its station. the blade switched on as another phone waits for its alive a long time
async function tron(page: Page, path = '/', ...parts: Parameters<typeof demoWith>[1][]) {
  await demoWith(page, 'Os', ...parts);
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoFlag(page, 'mowbiteDemoHandLease', 3600);
  await page.goto(path);
  await demoDocked(page);
}

// the mode and its blade as another phone switches them, the blade a metre further out (never on the station's contacts)
async function manual(page: Page, call: 'start' | 'stop' | 'blade_on' | 'blade_off') {
  if (call === 'blade_on') await demoDrive(page, [[-0.5, 0, 2]]);
  await demoCall(page, `manual_mowing.${call}`, {});
}
const bladeOn = (page: Page) => expect.poll(async () => (await demoHas<{blade_running?: number}>(page, 'robot_state/json')).blade_running === 1);

// mowing by hand as a mode of its own (MowBite OS on a Tron): every page says so while it runs, in a bar at one place
test.describe('the bar while the mower mows by hand', () => {
  test.skip(SIM, 'the demo mower only');

  test('is on every page at the same place and moves nothing on the page', async ({page}) => {
    await tron(page);
    await expect(bar(page)).toHaveCount(0);
    const leave = page.getByRole('button', {name: 'Leave', exact: true});
    const before = await box(leave);
    await manual(page, 'start');
    await expect(said(page)).toHaveText('Mowing by hand');
    expect(await box(leave)).toEqual(before);
    const at = await box(bar(page));
    for (const path of ['/sensors', '/schedule', '/activity', '/settings', '/']) {
      await tab(page, path).click();
      await expect(page).toHaveURL(new RegExp(`${path === '/' ? '' : path}/$`));
      await expect(bar(page)).toBeVisible();
      expect(await box(bar(page)), path).toEqual(at);
    }
    await manual(page, 'stop');
    await expect(bar(page)).toHaveCount(0);
    expect(await box(leave)).toEqual(before);
  });

  test('turns red with the blade on and has blade off, both stay where they are', async ({page}) => {
    await tron(page);
    await manual(page, 'start');
    await expect(said(page)).toHaveText('Mowing by hand');
    const calm = await box(bar(page));
    await expect(off(page)).toHaveCount(0);
    await expect(bar(page).getByRole('status')).not.toHaveCSS('color', RED);

    await manual(page, 'blade_on');
    await expect(bar(page).getByRole('status')).toHaveText('Mowing by hand · blade on');
    await expect(bar(page).getByRole('status')).toHaveCSS('color', RED);
    expect(await box(bar(page))).toEqual(calm);
    const button = await box(off(page));
    expect(button.height).toBeGreaterThanOrEqual(44);

    await manual(page, 'blade_off');
    await expect(off(page)).toHaveCount(0);
    expect(await box(bar(page))).toEqual(calm);
    await manual(page, 'blade_on');
    expect(await box(off(page))).toEqual(button);
  });

  test('its words and blade off read over the lightest page too', async ({page}) => {
    await tron(page);
    await manual(page, 'start');
    await manual(page, 'blade_on');
    await expect(off(page)).toBeVisible();
    // how far the letters stand off their ground (WCAG), the bar's ground drawn over white
    const apart = await bar(page).evaluate((el) => {
      const rgba = (e: Element, p: 'color' | 'backgroundColor') => {
        const [r, g, b, a = 1] = getComputedStyle(e)[p].match(/[\d.]+/g)!.map(Number);
        return [r, g, b, a];
      };
      const over = (top: number[], under: number[]) => under.map((u, i) => top[i] * top[3] + u * (1 - top[3]));
      const light = (c: number[]) => {
        const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
      };
      const ratio = (a: number[], b: number[]) => Math.max(light(a), light(b)) / Math.min(light(a), light(b));
      const ground = over(rgba(el, 'backgroundColor'), [255, 255, 255]);
      const button = el.querySelector('button')!;
      return {
        words: ratio(rgba(el.querySelector('[role=status]')!, 'color'), ground),
        button: ratio(rgba(button, 'color'), over(rgba(button, 'backgroundColor'), ground)),
      };
    });
    expect(apart.words).toBeGreaterThanOrEqual(4.5);
    expect(apart.button).toBeGreaterThanOrEqual(4.5);
  });

  test('blade off switches the blade off, the bar stays red until the mower reports it off', async ({page}) => {
    await tron(page);
    await manual(page, 'start');
    await manual(page, 'blade_on');
    // taken, but the blade runs on: nothing here says off
    await demoFlagNow(page, 'mowbiteDemoManualOff', 'deaf');
    await off(page).click();
    await expect(off(page)).not.toHaveAttribute('aria-busy', 'true');
    await expect(bar(page).getByRole('status')).toHaveText('Mowing by hand · blade on');
    await bladeOn(page).toBe(true);

    await demoFlagNow(page, 'mowbiteDemoManualOff', undefined);
    await off(page).click();
    await expect(said(page)).toHaveText('Mowing by hand');
    await bladeOn(page).toBe(false);
  });

  test('blade off stays in reach while one waits for its answer', async ({page}) => {
    await tron(page);
    await manual(page, 'start');
    await manual(page, 'blade_on');
    await page.clock.install();
    await demoFlagNow(page, 'mowbiteDemoManualOff', 'lost');
    await off(page).click();
    await demoFlagNow(page, 'mowbiteDemoManualOff', undefined);
    await off(page).click({timeout: SOON});
    await expect(said(page)).toHaveText('Mowing by hand');
    await bladeOn(page).toBe(false);
    // the lost one running out says nothing once the blade reported
    await page.clock.fastForward(11_000);
    await expect(said(page)).toHaveText('Mowing by hand');
  });

  test('blade off shows that it waits for its answer and stays as it is', async ({page}) => {
    await tron(page);
    await manual(page, 'start');
    await manual(page, 'blade_on');
    const button = await box(off(page));
    await page.clock.install();
    await demoFlagNow(page, 'mowbiteDemoManualOff', 'lost');
    await off(page).click();
    await expect(off(page)).toHaveAttribute('aria-busy', 'true');
    // a turning sign takes the icon's place
    const signs = () => off(page).evaluate((b) => [getComputedStyle(b, '::before').opacity, getComputedStyle(b.querySelector('svg')!).opacity]);
    await expect.poll(signs).toEqual(['1', '0']);
    await page.mouse.move(0, 0);
    await expect.poll(() => box(off(page))).toEqual(button);
    // its wait runs out: the icon is back, with why
    await page.clock.fastForward(11_000);
    await expect(bar(page).getByRole('alert')).toHaveText("The mower didn't answer (yet).");
    await expect(off(page)).not.toHaveAttribute('aria-busy', 'true');
    await expect.poll(async () => (await signs())[1]).toBe('1');
  });

  test('of two blade offs only the later one says why it failed', async ({page}) => {
    await tron(page);
    await manual(page, 'start');
    await manual(page, 'blade_on');
    await page.clock.install();
    await demoFlagNow(page, 'mowbiteDemoManualOff', 'lost');
    await off(page).click();
    await demoFlagNow(page, 'mowbiteDemoManualOff', 'refuse');
    await off(page).click({timeout: SOON});
    await expect(bar(page).getByRole('alert')).toHaveText('The blade motor does not answer');
    await page.clock.fastForward(11_000);
    await expect(bar(page).getByRole('alert')).toHaveText('The blade motor does not answer');
  });

  test('a blade off the mower turns down says why, the button stays where it is', async ({page}) => {
    await tron(page);
    await manual(page, 'start');
    await manual(page, 'blade_on');
    const button = await box(off(page));
    const calm = await box(bar(page));
    await demoFlagNow(page, 'mowbiteDemoManualOff', 'refuse');
    await off(page).click();
    await expect(bar(page).getByRole('alert')).toHaveText('The blade motor does not answer');
    await expect(bar(page).getByRole('status')).toHaveText('Mowing by hand · blade on');
    await expect(off(page)).toBeEnabled();
    // (a mouse over a button lifts it a little, like every button)
    await page.mouse.move(0, 0);
    await expect.poll(() => box(off(page))).toEqual(button);
    // where the reason needs more room the bar grows upwards only
    const grown = await box(bar(page));
    expect(grown.y + grown.height).toBe(calm.y + calm.height);
    expect(grown.height).toBeGreaterThanOrEqual(calm.height);
    // the reason goes with the blade's next report
    await demoFlagNow(page, 'mowbiteDemoManualOff', undefined);
    await manual(page, 'blade_off');
    await expect(said(page)).toHaveText('Mowing by hand');
    expect(await box(bar(page))).toEqual(calm);
  });

  test('an emergency stop takes the blade and the button with it, the bar stays', async ({page}) => {
    await tron(page);
    await manual(page, 'start');
    await manual(page, 'blade_on');
    await expect(off(page)).toBeVisible();
    await demoEmergency(page);
    await expect(said(page)).toHaveText('Mowing by hand');
    await expect(off(page)).toHaveCount(0);
  });

  test("the page's end stays clear of the bar", async ({page}) => {
    await tron(page);
    await tab(page, '/settings').click();
    await manual(page, 'start');
    await expect(bar(page)).toBeVisible();
    const top = (await box(bar(page))).y;
    // scrolled to its end (the page may still be growing): where what's on the page ends, without the room under it
    const end = () =>
      page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const content = document.querySelector('[data-page]')!;
        return content.getBoundingClientRect().bottom - parseFloat(getComputedStyle(content).paddingBottom);
      });
    await expect.poll(end).toBeLessThanOrEqual(top);
  });

  test('lies over a camera shown on the whole screen, blade off in reach', async ({page}) => {
    await tron(page, '/', 'Cameras');
    await tab(page, '/settings').click();
    await page.getByRole('tab', {name: 'App'}).click();
    await page.locator('#look summary').click();
    await page.getByRole('checkbox', {name: 'Camera picture'}).check();
    await tab(page, '/').click();
    const camera = page.locator('[data-camera]');
    await manual(page, 'start');
    await manual(page, 'blade_on');
    await camera.getByRole('button', {name: 'Full screen', exact: true}).click();
    await expect(camera.getByRole('button', {name: 'Leave full screen'})).toBeVisible();
    await expect(off(page)).toBeVisible();
    const b = await box(off(page));
    const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent, [b.x + b.width / 2, b.y + b.height / 2]);
    expect(top).toBe('Blade off');
    await off(page).click();
    await expect(said(page)).toHaveText('Mowing by hand');
    await bladeOn(page).toBe(false);
  });

  test('is none outside the mode', async ({page}) => {
    await tron(page, '/record/');
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    await expect(page.locator('button:visible', {hasText: 'Record outline'})).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
  });
});
