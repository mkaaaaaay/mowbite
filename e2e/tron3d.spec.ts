import type {Locator, Page} from '@playwright/test';
import {cube, demoAction, demoCall, demoDocked, demoDrive, demoDrop, demoEmergency, demoFlag, demoFlagNow, demoHas, demoRefuseReset, demoState, demoStopped, demoWith, expect, fingers, middle, model3d as model, needsChip, open3d as openDrawn, SIM, STILL_TILTED, tab, test, touchDrag, view3d as view, WITH_CHIP} from './app';

test.use(WITH_CHIP);

const openIt = (page: Page) => cube(page).click();

// the demo as a Tron out mowing
async function tron(page: Page) {
  await demoWith(page, 'Os', 'Host', 'Ntrip');
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await page.goto('/');
}
// the model for the dashboard, picked in the 3D view, and back there
async function pickModel(page: Page) {
  await openIt(page);
  await view(page).getByRole('button', {name: 'Show', exact: true}).click();
  await view(page).getByRole('button', {name: '3D model'}).click();
  await view(page).getByRole('button', {name: 'Done'}).click();
  await view(page).getByRole('button', {name: 'Close'}).click();
  await expect(view(page)).toHaveCount(0);
}

test.describe('the 3D view', () => {
  test.skip(SIM, 'the demo mower only');

  test('is only there for a Tron', async ({page}) => {
    await page.goto('/');
    await demoHas(page, 'robot_state/json');
    await expect(page.getByText('Progress')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Open 3D view'})).toHaveCount(0);
  });

  test('has its button beside the one of the camera, both clear of each other and of the headline', async ({page, isMobile}) => {
    await demoWith(page, 'Cameras');
    await tron(page);
    const buttons = ['Camera picture', 'Open 3D view'].map((name) => page.getByRole('button', {name, exact: true}));
    for (const width of isMobile ? [340, 412] : [1280]) {
      await page.setViewportSize({width, height: 800});
      for (const b of buttons) await expect(b).toBeVisible();
      // each line of the headline, short and long ones, measured in one go: the card moves once as the map below loads
      for (const title of ['Mowing', 'Calibration drive running', 'Einrichtungsschritt läuft']) {
        const {camera, cube, lines} = await buttons[1].evaluate((b, title) => {
          const box = (r: DOMRect) => ({top: r.top, bottom: r.bottom, left: r.left, right: r.right});
          const h2 = b.parentElement!.querySelector('h2')!;
          h2.textContent = title;
          const r = document.createRange();
          r.selectNodeContents(h2);
          const camera = b.parentElement!.querySelector('[aria-label="Camera picture"]')!;
          return {camera: box(camera.getBoundingClientRect()), cube: box(b.getBoundingClientRect()), lines: [...r.getClientRects()].map(box)};
        }, title);
        expect(cube.right).toBeLessThan(camera.left);
        expect(cube.top).toBeCloseTo(camera.top, 0);
        expect(lines.length).toBeGreaterThan(0);
        for (const l of lines) expect(l.right).toBeLessThanOrEqual(l.top + 3 < cube.bottom ? cube.left : camera.right);
      }
    }
    await buttons[1].click();
    await expect(view(page)).toBeVisible();
  });

  test.describe("where the device can't draw it", () => {
    test.beforeEach(({page}) =>
      page.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = () => null;
      }),
    );
    test('says so with the values and STOP still there, and the dashboard keeps its rows', async ({page}) => {
      await tron(page);
      await openIt(page);
      await expect(view(page).getByRole('status')).toHaveText("This device can't show the 3D view.");
      await expect(view(page).getByText(/^\d+\u202f%$/)).toBeVisible();
      await expect(view(page).getByRole('group')).toHaveCount(0);
      await view(page).locator('[data-remote-stop] button').click({trial: true});
      await page.keyboard.press('Escape');
      await expect(view(page)).toHaveCount(0);
      await expect(page.getByRole('button', {name: 'Open 3D view'})).toBeFocused();

      await pickModel(page);
      await expect(model(page)).toHaveCount(0);
      await expect(page.locator('main').getByText('GPS', {exact: true}).first()).toBeVisible();
      await expect(page.locator('main').getByText(/ m\/s$/).first()).toBeVisible();
    });

    test('takes what each of the two shows', async ({page}) => {
      await tron(page);
      await openIt(page);
      await view(page).getByRole('button', {name: 'Show', exact: true}).click();
      const choice = view(page).getByRole('region', {name: 'Show'});
      await expect(choice.getByRole('switch', {name: /^Weather/})).toBeDisabled();
      await expect(choice.getByText('Only works while "Show the weather for the garden" is on in Settings.')).toBeVisible();
      await expect(choice.getByRole('switch', {name: 'Voltage, 3D view'})).not.toBeChecked();

      // each row can be moved above STOP
      const stop = (await view(page).locator('[data-remote-stop] button').boundingBox())!;
      await choice.evaluate((e) => e.scrollTo(0, e.scrollHeight));
      const last = (await choice.getByRole('switch').last().boundingBox())!;
      expect(last.y + last.height).toBeLessThan(stop.y);

      await expect(view(page).getByText(/^Battery\d/)).toBeVisible();
      await choice.getByRole('switch', {name: 'Battery, 3D view'}).uncheck();
      await choice.getByRole('switch', {name: 'GPS accuracy, Dashboard'}).uncheck();
      await choice.getByRole('button', {name: 'Done'}).click();
      await expect(choice).toHaveCount(0);
      await expect(view(page).getByText(/^Battery\d/)).toHaveCount(0);
      await expect(view(page).getByText(/^GPS\d/)).toBeVisible();
      await view(page).getByRole('button', {name: 'Close'}).click();
      await expect(page.locator('main').getByText(/^GPS/)).toHaveCount(0);
    });

    test('has blade off over it while mowing by hand', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoHandLease', 3600);
      await tron(page);
      await page.getByRole('button', {name: 'Go home'}).first().click();
      await demoDocked(page);
      await openIt(page);
      await demoCall(page, 'manual_mowing.start', {});
      await demoDrive(page, [[-0.5, 0, 2]]);
      await demoCall(page, 'manual_mowing.blade_on', {});
      const off = view(page).locator('[data-manual-bar]').getByRole('button', {name: 'Blade off'});
      const stop = view(page).locator('[data-remote-stop] button');
      await expect(stop).toBeVisible();
      const [a, b] = [(await off.boundingBox())!, (await stop.boundingBox())!];
      expect(a.x + a.width <= b.x || a.y >= b.y + b.height || a.y + a.height <= b.y).toBe(true);
      await stop.click({trial: true});
      await off.click();
      await expect.poll(async () => (await demoHas<{blade_running?: number}>(page, 'robot_state/json')).blade_running).not.toBe(1);
    });
  });
});

test.describe('the 3D view drawn', () => {
  test.skip(SIM, 'the demo mower only');

  test.beforeEach(async ({page}) => {
    await needsChip(page);
    await tron(page);
  });

  test('shows the values at their parts, one group at a time, and none without data', async ({page}) => {
    await openDrawn(page);
    await expect(view(page).getByRole('status')).toHaveCount(0);
    const temps = view(page).getByRole('button', {name: 'Temperatures'});
    await temps.click();
    await expect(view(page).getByText('Battery Temp')).toBeVisible();
    await expect(view(page).getByText('Left ESC')).toBeVisible();
    const gps = view(page).getByRole('button', {name: 'GPS', exact: true});
    await gps.click();
    await expect(temps).toHaveAttribute('aria-pressed', 'false');
    await expect(view(page).getByText('Left ESC')).toHaveCount(0);
    await expect(view(page).getByText(/^Corrections /)).toBeVisible();
    await gps.click();
    await expect(view(page).getByText(/^Corrections /)).toHaveCount(0);

    await gps.click();
    await demoDrop(page);
    await expect(view(page).getByRole('status')).toHaveText('No data from the mower right now');
    await expect(view(page).getByText(/^Corrections /)).toHaveCount(0);
    await expect(view(page).getByText(/ rpm$/)).toHaveCount(0);
    await expect(gps).toBeDisabled();
  });

  test('has a bubble level and the speed of each wheel from the live channel, neither without it', async ({page, isMobile}) => {
    const level = view(page).locator('[data-level]');
    const show = view(page).getByRole('button', {name: 'Show', exact: true});
    const choice = view(page).getByRole('region', {name: 'Show'});
    await openDrawn(page);
    await expect(view(page).getByRole('button', {name: 'GPS', exact: true})).toBeVisible();
    await expect(level).toHaveCount(0);
    await expect(view(page).getByRole('button', {name: 'Driving', exact: true})).toHaveCount(0);
    await show.click();
    await expect(choice.getByText('Tilt (bubble level)')).toHaveCount(0);

    await demoWith(page, 'Live');
    await page.reload();
    await openDrawn(page);
    await expect(level).toBeVisible();
    await expect(level).toHaveText(/^Pitch \d\.\d°Roll \d\.\d°G-force 1\.\d\d g$/);
    // clear of the speed and of STOP
    const size = page.viewportSize()!;
    for (const at of isMobile ? [size, {width: 340, height: 700}, {width: 640, height: 360}] : [size]) {
      await page.setViewportSize(at);
      await page.waitForTimeout(300);
      // (away for a moment while a slow device draws the new size)
      let box: Awaited<ReturnType<typeof level.boundingBox>> = null;
      await expect.poll(async () => (box = await level.boundingBox())).not.toBeNull();
      const l = box!;
      for (const other of ['[class*="_speed"]', '[data-remote-stop] button']) {
        const o = (await view(page).locator(other).boundingBox())!;
        expect(l.x + l.width <= o.x || o.x + o.width <= l.x || l.y + l.height <= o.y).toBe(true);
      }
    }
    await page.setViewportSize(size);
    const driving = view(page).getByRole('button', {name: 'Driving', exact: true});
    await driving.click();
    await expect(view(page).getByText('Left wheel')).toBeVisible();
    await expect(view(page).getByText('Right wheel')).toBeVisible();

    await show.click();
    await choice.getByRole('switch', {name: 'Tilt (bubble level), 3D view'}).uncheck();
    await choice.getByRole('button', {name: 'Done'}).click();
    await expect(level).toHaveCount(0);
  });

  test('turns on the dashboard without opening, and opens with a tap', async ({page}) => {
    await pickModel(page);
    await expect(model(page)).toHaveAttribute('data-model3d', 'ready');
    // the values it shows aren't in the rows again
    await expect(page.locator('main').getByRole('img', {name: /^GPS: /})).toHaveCount(1);
    await expect(page.locator('main').getByText('GPS', {exact: true})).toHaveCount(0);

    const on = page.getByRole('button', {name: 'Open 3D view'});
    await expect(on).toHaveCount(1);
    const {x, y} = await middle(on);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 90, y + 4, {steps: 6});
    await page.mouse.up();
    await expect(on).toHaveAttribute('data-turned', '');
    await expect(view(page)).toHaveCount(0);
    await on.click();
    await expect(view(page)).toHaveAttribute('data-view3d', 'ready');
  });

  // a finger 30 px sideways in 48 ms, let go after resting so long (ms), another one on it for a moment before (second).
  // (in the page: a busy device would slow it down)
  const swing = (on: Locator, change: {rest?: number; by?: number; moves?: number; last?: string; second?: boolean} = {}) =>
    on.evaluate((el, {rest = 0, by = 30, moves = 6, last = 'pointerup', second}) => {
      const {left, top, width, height} = el.getBoundingClientRect();
      const wait = (ms: number) => {
        for (const to = performance.now() + ms; performance.now() < to; );
      };
      const send = (type: string, dx: number, buttons = 1, pointerId = 77) =>
        el.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerId, isPrimary: pointerId === 77, clientX: left + width / 2 + dx, clientY: top + height / 2, buttons}));
      send('pointerdown', 0);
      if (second) {
        send('pointerdown', 50, 1, 78);
        send('pointerup', 50, 0, 78);
      }
      for (let i = 1; i <= moves; i++) {
        wait(48 / moves);
        send('pointermove', (by * i) / moves);
      }
      wait(rest);
      send(last, by, 0);
    }, change);

  test('goes on turning on the dashboard once let go with a swing', async ({page}) => {
    await pickModel(page);
    await expect(model(page)).toHaveAttribute('data-model3d', 'ready');
    const on = page.getByRole('button', {name: 'Open 3D view'});
    // (30 px alone don't turn it that far, there and back again)
    for (const without of [{rest: 120}, {by: -30, last: 'pointercancel'}, {second: true}, {by: -30, rest: 120}]) {
      await swing(on, without);
      await page.waitForTimeout(1000);
      await expect(on).not.toHaveAttribute('data-turned');
    }
    await swing(on);
    await expect(on).toHaveAttribute('data-turned', '');
    await expect(view(page)).toHaveCount(0);
  });

  test('goes on turning after a swing so short that it moved only once', async ({page}) => {
    await pickModel(page);
    await expect(model(page)).toHaveAttribute('data-model3d', 'ready');
    const on = page.getByRole('button', {name: 'Open 3D view'});
    await swing(on, {moves: 1});
    await expect(on).toHaveAttribute('data-turned', '');
  });

  test('stands still after a swing on a device set to less motion', async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await pickModel(page);
    await expect(model(page)).toHaveAttribute('data-model3d', 'ready');
    const on = page.getByRole('button', {name: 'Open 3D view'});
    await swing(on);
    await page.waitForTimeout(1000);
    await expect(on).not.toHaveAttribute('data-turned');
  });

  test('goes on turning in the 3D view until a finger holds it', async ({page}) => {
    await openDrawn(page);
    await demoDocked(page);
    await view(page).getByRole('button', {name: 'GPS', exact: true}).click();
    const on = view(page).locator('canvas').first();
    const mark = view(page).locator('[class$="_mark"]').first();
    await expect(mark).toBeVisible();
    const moved = async (rest: number, held = false) => {
      await view(page).getByRole('button', {name: 'Reset view'}).click();
      await page.waitForTimeout(1500);
      const before = (await mark.boundingBox())!.x;
      await swing(on, {rest});
      if (held) await on.dispatchEvent('pointerdown', {pointerId: 78, buttons: 1});
      await page.waitForTimeout(1500);
      if (held) await on.dispatchEvent('pointerup', {pointerId: 78});
      return (await mark.boundingBox())!.x - before;
    };
    const [still, swung, held] = [await moved(120), await moved(0), await moved(0, true)];
    expect(Math.abs(swung - still)).toBeGreaterThan(10);
    expect(Math.abs(held - still)).toBeLessThan(Math.abs(swung - still));
  });

  test('grows out of the model and back into it, STOP in reach all the way', async ({page}) => {
    await pickModel(page);
    await expect(model(page)).toHaveAttribute('data-model3d', 'ready');
    // with every picture: is it on the way, and is a STOP on top at its place
    await page.evaluate(() => {
      const seen = {ways: 0, missed: 0, whole: 0, on: true};
      Object.assign(window, {seen});
      // whole again before it's gone, once it's on the way
      new MutationObserver((all) => {
        for (const m of all) if ((m.target as Element).parentElement?.matches('[data-view3d]') && !(m.target as Element).hasAttribute('style')) seen.whole++;
      }).observe(document.body, {subtree: true, attributes: true, attributeFilter: ['style']});
      const look = () => {
        if (document.querySelector('[data-view3d] > [style*="clip-path"]')) seen.ways++;
        const free = [...document.querySelectorAll('[data-remote-stop] button')].some((b) => {
          const {x, y, width, height} = b.getBoundingClientRect();
          return b.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        });
        if (!free) seen.missed++;
        if (seen.on) requestAnimationFrame(look);
      };
      look();
    });
    const ways = () => page.evaluate(() => (window as unknown as {seen: {ways: number}}).seen.ways);
    await page.waitForTimeout(500);
    await openIt(page);
    await expect.poll(ways).toBeGreaterThan(3);
    await expect(view(page).locator('> [style*="clip-path"]')).toHaveCount(0);
    const there = await ways();
    await view(page).getByRole('button', {name: 'Close'}).click();
    await expect(view(page)).toHaveCount(0);
    expect(await ways()).toBeGreaterThan(there + 3);
    // (once on the way there)
    expect(await page.evaluate(() => (window as unknown as {seen: {whole: number}}).seen.whole)).toBe(1);
    expect(await page.evaluate(() => (window as unknown as {seen: {missed: number}}).seen.missed)).toBe(0);
    await expect(model(page)).toHaveAttribute('data-model3d', 'ready');
  });

  const foot = (page: Page) => view(page).locator('[class*="_foot"]');
  // STOP, the groups and the row of buttons: none on another, STOP on top of everything
  const layout = async (page: Page) => {
    const stop = view(page).locator('[data-remote-stop] button');
    await stop.click({trial: true});
    // (off it, the pointer lifts it)
    await page.mouse.move(0, 0);
    await page.waitForTimeout(250);
    await expect.poll(() => view(page).locator('button').evaluateAll((all) => all.filter((b) => !/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/.test(getComputedStyle(b).transform)).length)).toBe(0);
    const [s, groups, row] = await Promise.all(
      [stop, view(page).getByRole('group', {name: 'Show'}), foot(page).locator('[class*="_buttonRow"]')].map(async (l) => (await l.boundingBox())!),
    );
    const size = page.viewportSize()!;
    const low = size.height <= 480;
    if (low) {
      // in one row, STOP over the buttons
      expect(s.y + s.height + 15).toBeLessThan(row.y);
      expect(groups.x + groups.width).toBeLessThanOrEqual(row.x);
      expect(row.height).toBe(62);
    } else if (size.width < 900) {
      expect(s.y + s.height + 15).toBeLessThan(groups.y);
      expect(row.height).toBe(size.width < 400 ? 78 : 62);
    } else {
      expect(s.x).toBeGreaterThan(row.x + row.width + 15);
      expect(row.height).toBe(62);
    }
    if (!low) expect(groups.y + groups.height).toBeLessThanOrEqual(row.y + 0.5);
    expect(size.height - row.y - row.height).toBe(12);
    const buttons = await Promise.all((await foot(page).locator('button[class*="_command"]').all()).map(async (b) => (await b.boundingBox())!));
    // together as wide as the row, no word sticking out
    if (buttons.length) expect(buttons.at(-1)!.x + buttons.at(-1)!.width - buttons[0].x).toBeCloseTo(row.width, 0);
    expect(await foot(page).locator('button[class*="_command"]').evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth || b.scrollHeight > b.clientHeight).length)).toBe(0);
    for (const b of buttons) {
      expect(b.y).toBeGreaterThanOrEqual(row.y - 0.5);
      expect(b.y + b.height).toBeLessThanOrEqual(row.y + row.height + 0.5);
      const [dx, dy] = [Math.max(s.x - b.x - b.width, b.x - s.x - s.width), Math.max(s.y - b.y - b.height, b.y - s.y - s.height)];
      expect(Math.max(dx, dy)).toBeGreaterThan(15);
    }
    return {stop: s, row, buttons: buttons.length};
  };

  test('has the buttons of the dashboard at its foot, STOP clear above them and at one place', async ({page, isMobile}) => {
    await demoWith(page, 'DockTest');
    await page.reload();
    await openDrawn(page);
    const button = (name: string) => view(page).getByRole('button', {name, exact: true});
    const sizes = isMobile ? [340, 412] : [1280];
    // mowing: three of them
    await expect(button('Pause')).toBeEnabled();
    const places: object[] = [];
    for (const width of sizes) {
      await page.setViewportSize({width, height: 860});
      const l = await layout(page);
      expect(l.buttons).toBe(3);
      places.push([l.stop, l.row]);
    }
    await button('Pause').click();
    await expect.poll(() => demoState(page)).toBe('PAUSED');
    await expect(button('Continue')).toBeEnabled();
    const same = async (count: number) => {
      for (const [i, width] of sizes.entries()) {
        await page.setViewportSize({width, height: 860});
        const l = await layout(page);
        expect(l.buttons).toBe(count);
        expect([l.stop, l.row]).toEqual(places[i]);
      }
    };
    await same(3);
    // in an emergency none, the place stays
    await demoEmergency(page, ['STOP']);
    await expect(button('Continue')).toHaveCount(0);
    await same(0);
  });

  test('has one button in the dock and two beside it, home is asked for first and never with the same tap', async ({page, isMobile}) => {
    await demoWith(page, 'DockTest');
    await page.reload();
    await demoDocked(page);
    await demoCall(page, 'manual_mowing.start', {});
    await demoDrive(page, [[-0.5, 0, 3]]);
    await demoCall(page, 'manual_mowing.stop', {});
    await expect.poll(() => demoState(page)).toBe('IDLE');
    await openDrawn(page);
    const button = (name: string) => view(page).getByRole('button', {name, exact: true});
    await expect(button('Go home')).toBeEnabled();
    await expect(button('Start')).toBeEnabled();
    await expect(view(page).getByRole('link', {name: 'Mow by hand'})).toHaveCount(0);
    for (const width of isMobile ? [340, 412] : [1280]) {
      await page.setViewportSize({width, height: 860});
      await page.waitForTimeout(1100);
      const row = (await foot(page).boundingBox())!;
      await button('Go home').dblclick();
      if (await button('Drive home').count()) {
        // as high as what it stands for, locked for a moment
        expect(await foot(page).boundingBox()).toEqual(row);
        await button('Cancel').click();
      }
      await expect(button('Drive home')).toHaveCount(0);
      expect(await demoState(page)).toBe('IDLE');
    }
    await button('Go home').click();
    await expect(button('Drive home')).toBeDisabled();
    await expect(button('Cancel')).toBeEnabled();
    await button('Cancel').click();
    await expect(button('Start')).toBeDisabled();
    await expect(button('Go home')).toBeDisabled();
    await expect(button('Start')).toBeEnabled();
    await button('Go home').click();
    await expect(button('Drive home')).toBeEnabled();
    // escape takes the question back first
    await page.keyboard.press('Escape');
    await expect(button('Drive home')).toHaveCount(0);
    await expect(view(page)).toBeVisible();
    await button('Go home').click();
    await button('Drive home').click();
    await expect.poll(() => demoState(page)).toBe('DOCKING');
  });

  test('counts a drive announced down in place of the buttons and calls it off', async ({page}) => {
    await demoDocked(page);
    await openDrawn(page);
    await expect(view(page).getByRole('button', {name: 'Start', exact: true})).toBeEnabled();
    await demoFlagNow(page, 'mowbiteDemoAnnounced', {by: 'remote', command: 'mowing.start', seconds_left: 9});
    const box = view(page).locator('[data-announced]');
    await expect(box).toContainText(/Mowing starts in \d s/);
    expect((await layout(page)).buttons).toBe(0);
    await box.getByRole('button', {name: 'Cancel'}).click();
    await expect(box).toHaveCount(0);
    await expect(view(page).getByRole('button', {name: 'Start', exact: true})).toBeDisabled();
    await expect(view(page).getByRole('button', {name: 'Start', exact: true})).toBeEnabled();
  });

  test('pause and calling off work at once, also right after it opened', async ({page}) => {
    await demoWith(page, 'DockTest');
    await page.reload();
    await page.emulateMedia({reducedMotion: 'reduce'});
    await openIt(page);
    await view(page).getByRole('button', {name: 'Pause', exact: true}).click();
    await expect.poll(() => demoState(page)).toBe('PAUSED');
    await expect(view(page).getByRole('button', {name: 'Continue', exact: true})).toBeEnabled();
    await page.waitForTimeout(1100);
    await demoFlagNow(page, 'mowbiteDemoAnnounced', {by: 'remote', command: 'mowing.start', seconds_left: 9});
    const box = view(page).locator('[data-announced]');
    await expect(box.getByRole('button', {name: 'Cancel'})).toBeEnabled();
    await box.getByRole('button', {name: 'Cancel'}).click();
    await expect(box).toHaveCount(0);
  });

  test('the second tap of the one that opened it starts nothing', async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await demoDocked(page);
    await openIt(page);
    await view(page).getByRole('button', {name: 'Start', exact: true}).click();
    await page.waitForTimeout(1200);
    expect(await demoState(page)).toBe('IDLE');
    await view(page).getByRole('button', {name: 'Start', exact: true}).click();
    await expect.poll(() => demoState(page)).not.toBe('IDLE');
  });

  test('has the bar of mowing by hand in place of its buttons, STOP and the groups free above it', async ({page}) => {
    await demoDocked(page);
    await openDrawn(page);
    const row = (await foot(page).locator('[class*="_buttonRow"]').boundingBox())!;
    await demoCall(page, 'manual_mowing.start', {});
    const bar = view(page).locator('[data-manual-bar]');
    await expect(bar).toBeVisible();
    const b = (await bar.boundingBox())!;
    expect([b.y, b.height]).toEqual([row.y, row.height]);
    await expect(view(page).locator('[data-remote-stop] button')).toBeVisible();
    await layout(page);
    const groups = view(page).getByRole('group', {name: 'Show'}).getByRole('button');
    for (const g of [groups.first(), groups.last()]) await g.click({trial: true, timeout: 5000});
  });

  const reset = (page: Page) => view(page).getByRole('button', {name: 'Reset emergency stop'});
  const note = (page: Page) => view(page).locator('[class*="_stopped"]');
  // nothing it says is cut off or under something else, STOP is free
  const whole = async (page: Page) => {
    const [n, s] = await Promise.all([note(page), view(page).locator('[data-remote-stop] button')].map(async (l) => (await l.boundingBox())!));
    expect(await note(page).evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
    expect(n.y).toBeGreaterThan(55);
    expect(n.y + n.height <= s.y || n.x + n.width <= s.x).toBe(true);
    await view(page).locator('[data-remote-stop] button').click({trial: true});
  };

  test('resets an emergency stop in place of its buttons, held back for a moment before and after', async ({page, isMobile}) => {
    await demoWith(page, 'DockTest');
    await page.reload();
    await openDrawn(page);
    const button = (name: string) => view(page).getByRole('button', {name, exact: true});
    await expect(button('Pause')).toBeEnabled();
    const stop = (await view(page).locator('[data-remote-stop] button').boundingBox())!;
    // (paused before, the demo mows on after the reset. not by a tap, that would lock them too)
    await demoAction(page, 'mower_logic:mowing/pause');
    await expect(button('Continue')).toBeEnabled();
    // a tap meant for one of them doesn't reset it
    await demoEmergency(page, ['TILT']);
    await expect(reset(page)).toBeDisabled();
    await expect(reset(page)).toBeEnabled();
    expect(await view(page).locator('[data-remote-stop] button').boundingBox()).toEqual(stop);
    await expect(note(page)).toContainText('Emergency stop: tilted too far');
    for (const gone of ['Free the mower', 'Careful:']) await expect(note(page)).not.toContainText(gone);
    await expect(button('Continue')).toHaveCount(0);
    // turned down it says why
    await demoRefuseReset(page, STILL_TILTED);
    await reset(page).click();
    await expect(note(page)).toContainText('Not reset: still tilted (34°, less than 26° needed)');
    await expect(note(page)).toContainText('Stand it level, then reset it again.');
    for (const width of isMobile ? [340, 412] : [1280]) {
      await page.setViewportSize({width, height: 640});
      await whole(page);
    }
    await demoRefuseReset(page, null);
    await reset(page).click();
    await expect.poll(() => demoStopped(page)).toBe(0);
    for (const name of ['Continue', 'Go home']) await expect(button(name)).toBeDisabled();
    for (const name of ['Continue', 'Go home']) await expect(button(name)).toBeEnabled();
    await expect(note(page)).toHaveCount(0);
    expect(await demoState(page)).toBe('PAUSED');
  });

  test('a second tap on the reset sets nothing off', async ({page}) => {
    await openDrawn(page);
    await demoAction(page, 'mower_logic:mowing/pause');
    await expect(view(page).getByRole('button', {name: 'Continue', exact: true})).toBeEnabled();
    await demoEmergency(page, ['TILT']);
    await expect(reset(page)).toBeEnabled();
    const b = (await reset(page).boundingBox())!;
    for (const x of [0.17, 0.5]) {
      await page.mouse.click(b.x + b.width * x, b.y + b.height / 2);
      await expect.poll(() => demoStopped(page)).toBe(0);
      await page.mouse.click(b.x + b.width * x, b.y + b.height / 2);
      await page.waitForTimeout(500);
      expect(await demoState(page)).toBe('PAUSED');
      await demoEmergency(page, ['TILT']);
      await expect(reset(page)).toBeEnabled();
    }
  });

  test('the second tap of the one that opened it resets nothing', async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await demoHas(page, 'robot_state/json');
    await demoEmergency(page, ['TILT']);
    await expect(page.locator('main').getByRole('button', {name: 'Reset emergency stop'})).toBeEnabled();
    await openIt(page);
    await expect(reset(page)).toBeDisabled();
    await expect(reset(page)).toBeEnabled();
    expect(await demoStopped(page)).toBe(1);
  });

  test('an emergency stop with the blade of recording resets only in two taps there too', async ({page}) => {
    await openDrawn(page);
    await demoEmergency(page);
    // as this device keeps it while the stop lasts (hooks/useBladeStop)
    await expect(note(page)).toBeVisible();
    await page.evaluate(() => localStorage.setItem('bladeStop demo', JSON.stringify('recording')));
    await expect(note(page)).toContainText("Emergency stop while mowing by hand: don't reset it, turn the mower off completely first");
    await expect(reset(page)).toHaveCount(0);
    const later = view(page).getByRole('button', {name: 'Reset only after turning off'});
    await expect(later).toBeEnabled();
    await later.click();
    await expect(view(page).getByRole('button', {name: 'Was the mower fully off? Then tap again'})).toBeVisible();
    await page.waitForTimeout(300);
    expect(await demoStopped(page)).toBe(1);
  });

  test('from away the reset asks first over it, STOP in reach, and says why it does not go', async ({page, isMobile}) => {
    await demoFlag(page, 'mowbiteDemoAway', true);
    await demoFlag(page, 'mowbiteDemoHomeOnly', 1);
    await page.reload();
    await openDrawn(page);
    await demoEmergency(page, ['COLLISION']);
    await expect(note(page).locator('[data-home-only="hands"]')).toBeVisible();
    await page.waitForTimeout(1200);
    await expect(reset(page)).toBeDisabled();
    for (const [width, height] of isMobile ? [[340, 640], [667, 320]] : [[1280, 800]]) {
      await page.setViewportSize({width, height});
      await whole(page);
    }
    await demoFlagNow(page, 'mowbiteDemoHomeOnly', 0);
    await expect(reset(page)).toBeEnabled();
    await reset(page).click();
    const sheet = page.getByRole('alertdialog', {name: 'Reset emergency stop remotely?'});
    const yes = sheet.getByRole('button', {name: 'Reset emergency stop'});
    await expect(yes).toBeDisabled();
    // over the view, the stop of the sheet on top
    await sheet.getByRole('button', {name: 'Cancel'}).click({trial: true});
    await page.locator('[data-remote-stop] button').last().click({trial: true});
    await sheet.getByRole('button', {name: 'Cancel'}).click();
    await expect(sheet).toHaveCount(0);
    expect(await demoStopped(page)).toBe(1);
    await reset(page).click();
    await yes.click();
    await expect.poll(() => demoStopped(page)).toBe(0);
    await expect(view(page)).toBeVisible();
  });

  test('offers no reset with the hardware off', async ({page}) => {
    await demoWith(page, 'Setup');
    await demoFlag(page, 'mowbiteDemoHardwareOff', true);
    await page.reload();
    await demoDocked(page);
    await demoEmergency(page);
    await expect(page.getByRole('heading', {level: 2, name: 'Hardware off'})).toBeVisible();
    await openIt(page);
    await page.waitForTimeout(1200);
    await expect(reset(page)).toHaveCount(0);
    await expect(note(page)).toHaveCount(0);
  });

  test('on its side it has the groups and the buttons in one row, STOP at one place over them', async ({page, isMobile}) => {
    test.skip(!isMobile, 'a phone');
    await demoWith(page, 'DockTest');
    await page.reload();
    await openDrawn(page);
    const button = (name: string) => view(page).getByRole('button', {name, exact: true});
    const sizes = [[667, 320], [860, 360], [915, 412]];
    const speed = view(page).locator('[class*="_speed"]').first();
    await expect(button('Pause')).toBeEnabled();
    const places: object[] = [];
    const at = async (each: (i: number) => Promise<void>) => {
      for (const [i, [width, height]] of sizes.entries()) {
        await page.setViewportSize({width, height});
        await each(i);
      }
    };
    const stopAt = async () => (await view(page).locator('[data-remote-stop] button').boundingBox())!;
    await at(async () => {
      const l = await layout(page);
      expect(l.buttons).toBe(3);
      places.push(l.stop);
      const s = (await speed.boundingBox())!;
      expect(s.x + s.width).toBeLessThan(page.viewportSize()!.width / 2 - 100);
    });
    await demoEmergency(page, ['STOP']);
    await expect(reset(page)).toBeEnabled();
    await at(async (i) => {
      expect((await layout(page)).stop).toEqual(places[i]);
      await whole(page);
      const [n, s] = [(await note(page).boundingBox())!, (await speed.boundingBox())!];
      expect(n.x).toBeGreaterThanOrEqual(s.x + s.width);
    });
    await reset(page).click();
    await expect.poll(() => demoStopped(page)).toBe(0);
    await demoDocked(page);
    await demoCall(page, 'manual_mowing.start', {});
    const bar = view(page).locator('[data-manual-bar]');
    await expect(bar).toBeVisible();
    await at(async (i) => {
      const l = await layout(page);
      expect(l.stop).toEqual(places[i]);
      expect(await bar.boundingBox()).toEqual(l.row);
    });
    await demoDrive(page, [[-0.5, 0, 3]]);
    await demoCall(page, 'manual_mowing.stop', {});
    await expect(button('Go home')).toBeEnabled();
    await button('Go home').click();
    await expect(button('Drive home')).toBeEnabled();
    await at(async () => {
      const [q, f] = [(await foot(page).locator('[class*="_ask"]').boundingBox())!, (await foot(page).boundingBox())!];
      expect(q.height).toBe(62);
      expect(await foot(page).locator('[class*="_ask"]').evaluate((e) => [...e.children].every((c) => c.getBoundingClientRect().height <= 62.5))).toBe(true);
      expect(f.height).toBe(85);
      // the words keep off the edges of their button
      const free = await foot(page).locator('[class*="_ask"] button').evaluateAll((all) => all.map((b) => {
        const r = document.createRange();
        r.selectNodeContents(b);
        return b.getBoundingClientRect().width - r.getBoundingClientRect().width;
      }));
      expect(Math.min(...free)).toBeGreaterThanOrEqual(20);
    });
    if (await view(page).locator('[data-remote-stop] button').count()) expect(await stopAt()).toEqual(places.at(-1));
  });

  test('opens and closes at once with less motion', async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await pickModel(page);
    await expect(model(page)).toHaveAttribute('data-model3d', 'ready');
    const clipped = page.locator('[data-view3d] > [style*="clip-path"]');
    await openDrawn(page);
    await expect(clipped).toHaveCount(0);
    await page.getByRole('button', {name: 'Close'}).click();
    expect(await view(page).count()).toBe(0);
  });

  test('says from below how long the blades and since the cleaning, and what is due', async ({page}) => {
    await openIt(page);
    const below = view(page).getByRole('button', {name: 'View from below'});
    await below.click();
    await expect(view(page).getByText(/^Blades[\d.]+ of 80 h$/)).toBeVisible();
    await expect(view(page).getByText(/^Cleaning[\d.]+ of 200 h$/)).toBeVisible();
    await expect(below).toHaveAccessibleName('View from below');
    // a group picked goes before them
    await view(page).getByRole('button', {name: 'GPS', exact: true}).click();
    await expect(view(page).getByText(/ of 80 h$/)).toHaveCount(0);
    await view(page).getByRole('button', {name: 'Close'}).click();

    await tab(page, '/activity').click();
    const due = page.getByRole('button', {name: 'every 80 h'});
    if (!(await due.isVisible())) await page.locator('summary', {hasText: 'Mowing hours and maintenance'}).click();
    await due.click();
    await page.getByLabel('Due after').fill('1');
    await page.getByRole('button', {name: 'Save'}).click();
    await expect(page.getByRole('button', {name: 'every 1 h'})).toBeVisible();
    await tab(page, '/').click();
    await openIt(page);
    await expect(below).toHaveAccessibleName('View from below, Maintenance due');
    await below.click();
    await expect(view(page).getByText(/^Blades[\d.]+ of 1 hdue$/)).toBeVisible();
  });

  test('takes fingers on the dashboard: sideways, two apart, and the page still scrolls over it', async ({page, isMobile}) => {
    test.skip(!isMobile, 'fingers');
    await pickModel(page);
    await expect(model(page)).toHaveAttribute('data-model3d', 'ready');
    const on = page.getByRole('button', {name: 'Open 3D view'});
    const at = await middle(on);
    await touchDrag(page, at, {x: at.x + 5, y: at.y - 150}, {hold: 0});
    await expect.poll(async () => (await middle(on)).y).toBeLessThan(at.y - 60);
    await expect(on).not.toHaveAttribute('data-turned');

    const now = await middle(on);
    await touchDrag(page, now, {x: now.x - 120, y: now.y + 5}, {hold: 0});
    await expect(on).toHaveAttribute('data-turned', '');
    await expect(page).toHaveURL(/\/$/);
    expect((await middle(on)).y).toBeCloseTo(now.y, 0);

    const {down, move, up} = await fingers(page);
    await down(1, {x: now.x - 20, y: now.y});
    await down(2, {x: now.x + 20, y: now.y});
    for (let i = 1; i <= 6; i++) await move(2, {x: now.x + 20 + i * 10, y: now.y});
    await up(2);
    await up(1);
    await expect(on).toHaveAttribute('data-close', '');
    await expect(view(page)).toHaveCount(0);
    // back by itself a while after
    await expect(on).not.toHaveAttribute('data-turned', '', {timeout: 20_000});
  });

  test('has the reset of an emergency stop on its lawn', async ({page}) => {
    await pickModel(page);
    await expect(model(page)).toHaveAttribute('data-model3d', 'ready');
    await demoEmergency(page, ['STOP']);
    const reset = page.locator('main').getByRole('button', {name: /reset/i}).first();
    await expect(reset).toBeVisible();
    const [stage, r] = [(await model(page).boundingBox())!, (await reset.boundingBox())!];
    expect(r.y).toBeGreaterThan(stage.y + stage.height / 2);
    expect(r.y + r.height).toBeLessThan(stage.y + stage.height);
  });
});
