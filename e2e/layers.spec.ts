import type {Locator, Page} from '@playwright/test';
import {demoFlag, demoNoJob, demoStopped, demoWith, expect, lawnPoint, NX, openLayers, openMap, SIM, tab, test} from './app';

// the page rolls to the map when the layers open on a phone
const settled = async (page: Page) => {
  const map = page.locator('[data-map-tools]:visible').first();
  let was = NaN;
  await expect
    .poll(async () => {
      const {y} = (await map.boundingBox())!;
      const same = y === was;
      was = y;
      return same;
    }, {intervals: [150]})
    .toBe(true);
};
// where a point of the map is on the page: the biggest mowing area by its box (0 to 1)
const onLawn = async (page: Page, x: number, y: number) => {
  await settled(page);
  const boxes = await Promise.all((await page.locator('polygon[class*="_mowArea"]:visible').all()).map(async (l) => (await l.boundingBox())!));
  const b = boxes.sort((p, q) => q.width * q.height - p.width * p.height)[0];
  return {x: b.x + b.width * x, y: b.y + b.height * y};
};

// the layers of the map in groups (MapLayers): on a phone a sheet under the map, the stop in the app stays free over it
test.describe('the layers of the map', () => {
  test.skip(SIM, 'the demo mower only');
  const sheet = (page: Page) => page.locator('[data-map-layers]:visible');
  const box = async (page: Page, of: string) => (await page.locator(`${of}:visible`).first().boundingBox())!;

  // the stop on top all over, and nothing to tap of the layers under it
  const stopFree = (page: Page) =>
    page.evaluate(() => {
      const stop = [...document.querySelectorAll('[data-remote-stop] > button')].find((b) => b.getClientRects().length)!;
      const r = stop.getBoundingClientRect();
      const at = [0.2, 0.5, 0.8].flatMap((x) => [0.2, 0.5, 0.8].map((y) => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y)));
      const list = document.querySelector('[data-map-layers] > :nth-child(2)')!.getBoundingClientRect();
      const others = [...document.querySelectorAll('[data-map-layers] :is(button, input, label)')].filter((e) => {
        const b = e.getBoundingClientRect();
        // (what's scrolled out of the list isn't there)
        const [top, bottom] = e.closest('[data-map-layers] > :nth-child(2)') ? [Math.max(b.top, list.top), Math.min(b.bottom, list.bottom)] : [b.top, b.bottom];
        return bottom - top > 1 && b.left < r.right && b.right > r.left && top < r.bottom - 1 && bottom > r.top + 1;
      });
      return {over: at.every((e) => !!e && stop.contains(e)), under: others.map((e) => e.textContent || e.getAttribute('aria-label'))};
    });

  for (const [width, height, theme] of [
    [412, 839, 'frost'],
    [360, 640, 'light'],
    [340, 740, 'sunny'],
  ] as const)
    test(`leave the stop free while the mower mows, ${width} px wide`, async ({page, isMobile}) => {
      test.skip(!isMobile, 'a phone');
      await page.setViewportSize({width, height});
      await page.addInitScript((t) => localStorage.setItem('theme', t), theme);
      await demoWith(page, 'Os', 'Planner');
      await page.goto('/');
      for (const path of ['/', '/map']) {
        if (path !== '/') {
          await tab(page, path).click();
          await expect(page.getByRole('heading', {level: 1, name: 'Map'})).toBeVisible();
          await expect(sheet(page)).toHaveCount(0);
        }
        for (const [group, thing] of [[], ['Areas'], ['Background'], ['Plan', 'Mowing plan'], ['Warnings', 'Too close'], ['Mower', 'Mower icon']]) {
          const rows = await openLayers(page, group);
          if (thing) await rows.getByRole('button', {name: thing, exact: true}).click();
          await page.waitForTimeout(400);
          expect([path, group, thing, await stopFree(page)]).toEqual([path, group, thing, {over: true, under: []}]);
          if (thing) await page.locator('[data-map-layers] [data-back]').click();
        }
        // what's found in the middle of the map (the dashboard's follows the mower)
        await settled(page);
        const map = await box(page, '[class*="_frame"]');
        await page.touchscreen.tap(map.x + map.width / 2, map.y + map.height / 2);
        await expect(sheet(page).getByText('Here on the map')).toBeVisible();
        await page.waitForTimeout(400);
        expect([path, 'here', await stopFree(page)]).toEqual([path, 'here', {over: true, under: []}]);
      }
      await page.getByRole('button', {name: 'STOP', exact: true}).click();
      await expect.poll(() => demoStopped(page)).toBe(1);
      await expect(sheet(page)).toBeVisible();
    });

  test('lie under the map on a phone, folded without scrolling, and the page goes back where it was', async ({page, isMobile}) => {
    test.skip(!isMobile, 'a phone');
    await demoWith(page, 'Planner');
    await openMap(page);
    await expect(page.getByRole('button', {name: 'Pin the map'})).toBeVisible();
    const layers = await openLayers(page);
    const map = page.locator('[data-map-tools]:visible').locator('..');
    await expect.poll(async () => Math.round((await map.boundingBox())!.y)).toBeLessThanOrEqual(8);
    const [at, below, nav] = [(await map.boundingBox())!, await box(page, '[data-map-layers]'), await box(page, 'nav')];
    expect(below.y).toBeGreaterThanOrEqual(at.y + at.height);
    // (on the bar, over its line at the top)
    expect(below.y + below.height - nav.y).toBeGreaterThanOrEqual(0);
    expect(below.y + below.height - nav.y).toBeLessThan(4);
    const list = layers.locator('> :nth-child(2)');
    expect(await list.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
    // an opened group goes to the top of the list, as far as it scrolls
    const group = await openLayers(page, 'Areas');
    await openLayers(page, 'Track');
    await expect(group).toHaveCount(0);
    await expect
      .poll(() =>
        list.evaluate((e) => {
          const down = e.querySelector('[data-open]')!.getBoundingClientRect().top - e.getBoundingClientRect().top;
          return e.scrollTop > 0 && (down < 2 || e.scrollTop + e.clientHeight >= e.scrollHeight - 1);
        }),
      )
      .toBe(true);
    await layers.getByRole('button', {name: 'Close'}).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(0);
    await expect(page.getByRole('button', {name: 'Layers'}).first()).toBeFocused();
  });

  test('are all in sight on the phone\'s dashboard, folded without scrolling', async ({page, isMobile}) => {
    test.skip(!isMobile, 'a phone');
    await demoWith(page, 'Planner');
    await page.goto('/');
    const list = (await openLayers(page)).locator('> :nth-child(2)');
    await settled(page);
    expect(await list.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
  });

  test('are gone on another page and closed when the map is opened again', async ({page}) => {
    await openMap(page);
    await openLayers(page);
    await tab(page, '/schedule').click();
    await expect(page.getByRole('heading', {level: 1, name: 'Schedule'})).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await tab(page, '/map').click();
    await expect(page.getByRole('button', {name: 'Layers'}).first()).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  });

  test('switch a whole group off and on again with its ticks as they were', async ({page}) => {
    await demoWith(page, 'Planner');
    await openMap(page);
    const layers = await openLayers(page);
    // without a tick in it the group is off, ticked again it has one
    const [all, areas] = [layers.getByRole('checkbox', {name: 'Areas', exact: true}), await openLayers(page, 'Areas')];
    const [obstacles, ways] = [areas.getByRole('checkbox', {name: 'Obstacles'}), areas.getByRole('checkbox', {name: 'Navigation areas'})];
    const drawn = page.locator('polygon[class*="_navArea"]:visible');
    const stones = page.locator('polygon[class*="_obstacleArea"]:visible');
    await expect(drawn.first()).toBeVisible();
    await ways.uncheck();
    await expect(drawn).toHaveCount(0);
    await all.uncheck();
    await expect(stones).toHaveCount(0);
    await expect(obstacles).toBeChecked();
    await expect(obstacles).toBeDisabled();
    await expect(ways).not.toBeChecked();
    await expect(page.getByRole('button', {name: 'Layers'}).first()).toHaveClass(/partly/);
    await page.reload();
    await expect(page.locator('[data-map-tools]:visible')).toBeVisible();
    await expect(stones).toHaveCount(0);
    await openLayers(page, 'Areas');
    await all.check();
    await expect(stones.first()).toBeVisible();
    await expect(drawn).toHaveCount(0);
    await expect(ways).not.toBeChecked();
    for (const l of await areas.getByRole('checkbox').all()) await l.setChecked(false);
    await expect(all).not.toBeChecked();
    await all.check();
    await expect(obstacles).toBeChecked();
  });

  test('without the mower group its outline still shows where it is', async ({page}) => {
    await demoWith(page, 'Planner');
    await openMap(page);
    const layers = await openLayers(page);
    await layers.getByRole('checkbox', {name: 'Mower', exact: true}).uncheck();
    await expect(page.locator('[class*="_mowerBody"]:visible').first()).toBeVisible();
  });

  test('what only shows with the mowing plan or the track waits while that is off', async ({page}) => {
    await demoWith(page, 'Planner');
    await demoFlag(page, 'mowbiteDemoPlanParts', true);
    await openMap(page);
    await demoNoJob(page);
    const at = await lawnPoint(page);
    await page.mouse.click(at.x, at.y);
    const turns = page.locator('path[class*="_planTransit"]:visible');
    const layers = await openLayers(page);
    const group = layers.getByRole('checkbox', {name: 'Plan', exact: true});
    const plan = await openLayers(page, 'Plan');
    const tick = (name: string) => plan.getByRole('checkbox', {name, exact: true});
    await tick('Drives in the plan').check();
    await expect(turns).toHaveCount(1);
    await tick('Mowing plan').uncheck();
    await expect(turns).toHaveCount(0);
    await expect(group).not.toBeChecked();
    for (const name of ['Turns in the plan', 'Drives in the plan']) {
      await expect(tick(name)).toBeChecked();
      await expect(tick(name)).toBeDisabled();
    }
    await expect(tick('Mowing leftovers in the plan')).not.toBeChecked();
    // the group brings the plan back, the others as they were
    await group.click();
    await expect(tick('Mowing plan')).toBeChecked();
    await expect(tick('Drives in the plan')).toBeEnabled();
    await expect(tick('Mowing leftovers in the plan')).not.toBeChecked();
    await expect(turns).toHaveCount(1);
    const track = await openLayers(page, 'Track');
    await track.getByRole('checkbox', {name: 'Track', exact: true}).uncheck();
    await expect(track.getByRole('checkbox', {name: 'Driving without the blade'})).toBeDisabled();
    // the cut width shows on its own
    await expect(track.getByRole('checkbox', {name: 'Cut width'})).toBeEnabled();
    await expect(layers.getByRole('checkbox', {name: 'Track', exact: true}).first()).toBeChecked();
    await track.getByRole('checkbox', {name: 'Cut width'}).uncheck();
    await expect(layers.getByRole('checkbox', {name: 'Track', exact: true}).first()).not.toBeChecked();
  });

  for (const [width, os] of [[412, true], [412, false], [340, true], [340, false]] as const)
    test(`the hint and the imagery's bar keep above the angle slider, ${width} px wide with ${os ? 'MowBite OS' : 'OpenMower'}`, async ({page, isMobile}) => {
      test.skip(!isMobile, 'the slider on the map');
      await page.setViewportSize({width, height: 839});
      await page.route(/gdi\.berlin\.de/, (r) => r.fulfill({status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'}));
      await page.addInitScript(() => localStorage.setItem('mapImagery', 'be'));
      await demoWith(page, 'Planner', ...(os ? (['Os'] as const) : []));
      await openMap(page);
      await demoNoJob(page);
      const at = await lawnPoint(page);
      await page.touchscreen.tap(at.x, at.y);
      const slider = await box(page, '[class*="_angleOnMap"]');
      const bar = await box(page, '[class*="_imageryBar"]');
      const tools = await box(page, '[data-map-tools]');
      const apart = (a: typeof bar, b: typeof bar) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(bar.y + bar.height).toBeLessThanOrEqual(slider.y);
      expect(apart(bar, tools), 'the buttons of the map').toBe(true);
      await openLayers(page);
      // (both at once, the page rolls)
      const [said, now] = await page.getByText('Tap what you want to change').evaluate((hint) =>
        [hint, hint.parentElement!.querySelector('[class*="_imageryBar"]')!].map((e) => e.getBoundingClientRect()).map(({top, bottom}) => ({top, bottom})),
      );
      expect(said.bottom).toBeLessThanOrEqual(now.top);
      await page.keyboard.press('Escape');
      // lined up, the imagery has the place
      await page.getByRole('button', {name: 'Align…'}).click();
      await expect(page.locator('[class*="_angleOnMap"]:visible')).toHaveCount(0);
      await expect(page.locator('[data-align-bar]')).toBeInViewport({ratio: 1});
      await page.locator('[data-align-bar]').getByRole('button', {name: 'Finish'}).click();
      await expect(page.locator('[class*="_angleOnMap"]:visible')).toHaveCount(1);
    });

  test('without the background nothing is asked of the imagery', async ({page}) => {
    let asked = 0;
    await page.route(/gdi\.berlin\.de/, (r) => {
      asked++;
      return r.fulfill({status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'});
    });
    await page.addInitScript(() => localStorage.setItem('mapImagery', 'be'));
    await openMap(page);
    const tiles = page.locator('g[class*="_imagery"] image');
    await expect.poll(() => asked).toBeGreaterThan(0);
    await expect(tiles.first()).toBeAttached();
    const layers = await openLayers(page);
    await layers.getByRole('checkbox', {name: 'Background'}).uncheck();
    await expect(tiles).toHaveCount(0);
    await expect(page.locator('[data-grid-label]:visible')).toHaveCount(0);
    const before = asked;
    await page.reload();
    await expect(page.locator('[data-map-tools]:visible')).toBeVisible();
    await page.getByRole('button', {name: 'Zoom in'}).first().click();
    await page.waitForTimeout(1500);
    expect(asked).toBe(before);
  });
});

test.describe('the colors of the map', () => {
  test.skip(SIM, 'the demo mower only');
  const paint = (page: Page, of: string, what: string) => page.locator(`${of}:visible`).first().evaluate((e, w) => getComputedStyle(e).getPropertyValue(w), what);
  const track = '[class*="_track"][points]';
  const panelOf = async (page: Page) => {
    await openLayers(page);
    await page.getByRole('button', {name: 'map settings'}).click();
    return page.getByRole('dialog', {name: 'Map settings'});
  };

  test('picked for a line count in the garden style too, the ones of its areas do not', async ({page}) => {
    await openMap(page);
    const panel = await panelOf(page);
    await panel.getByRole('radio', {name: 'Garden', exact: true}).click();
    const order = '[class*="_orderLabel"] circle';
    const [cream, lime] = ['rgb(243, 234, 211)', 'rgb(233, 246, 201)'];
    expect([await paint(page, track, 'stroke'), await paint(page, order, 'fill')]).toEqual([lime, cream]);
    await panel.getByRole('button', {name: 'Areas'}).click();
    await expect(panel.getByText('areas, paths, and obstacles are images')).toBeVisible();
    await panel.getByRole('button', {name: 'Mowing area', exact: true}).click();
    await panel.getByLabel('Custom color').fill('#0000ff');
    expect(await paint(page, order, 'fill')).toBe(cream);
    await panel.getByRole('button', {name: 'Track', exact: true}).click();
    await panel.getByRole('button', {name: 'Track', exact: true}).nth(1).click();
    await panel.getByLabel('Custom color').fill('#ff0000');
    expect(await paint(page, track, 'stroke')).toBe('rgb(255, 0, 0)');
    await panel.getByRole('radio', {name: 'Plain', exact: true}).click();
    expect([await paint(page, track, 'stroke'), await paint(page, order, 'fill')]).toEqual(['rgb(255, 0, 0)', 'rgb(0, 0, 255)']);
  });

  test('are in the groups of the layers, one is reset on its own and all at once', async ({page}) => {
    await openMap(page);
    const panel = await panelOf(page);
    const all = panel.getByRole('button', {name: 'Reset all'});
    await expect(all).toBeDisabled();
    await panel.getByRole('button', {name: 'Mower and dock'}).click();
    await panel.getByRole('button', {name: 'Mower outline', exact: true}).click();
    const root = (name: string) => page.evaluate((n) => document.documentElement.style.getPropertyValue(n), name);
    await panel.getByLabel('Custom color').fill('#00ff00');
    expect([await root('--c-body'), await root('--c-bodySpace')]).toEqual(['#00ff00', '#00ff00']);
    await panel.getByRole('button', {name: 'default'}).click();
    await expect(all).toBeDisabled();
    await panel.getByRole('radio', {name: 'thick'}).click();
    await panel.getByLabel('Custom color').fill('#00ff00');
    expect([await root('--c-body'), await root('--w-body')]).toEqual(['#00ff00', '2.5px']);
    await all.click();
    expect([await root('--c-body'), await root('--own-body'), await root('--w-body')]).toEqual(['#ff1fa3', '', '']);
    await expect(panel.getByRole('radio', {name: 'normal'})).toBeChecked();
  });
});

test('a world of colors changes the usual ones, an own color stays through it', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  const root = (...names: string[]) => page.evaluate((n) => n.map((x) => document.documentElement.style.getPropertyValue(x)), names);
  await openMap(page);
  await (await openLayers(page)).getByRole('button', {name: 'Map settings'}).click();
  const panel = page.getByRole('dialog', {name: 'Map settings'});
  const world = (name: string) => panel.getByRole('radio', {name, exact: true});
  const all = panel.getByRole('button', {name: 'Reset all'});
  await expect(world('Default')).toBeChecked();
  await world('Red-green safe').click();
  await expect(world('Red-green safe')).toBeChecked();
  expect(await root('--c-mow', '--o-mow', '--c-obstacle', '--c-mower')).toEqual(['#2f9c8c', '0.75', '#ff8a1f', '#ff5fc0']);
  await expect(all).toBeDisabled();
  await panel.getByRole('button', {name: 'Areas', exact: true}).click();
  await panel.getByRole('button', {name: 'Obstacles', exact: true}).click();
  await expect(panel.getByRole('slider', {name: 'Opacity'})).toHaveValue('90');
  await panel.getByRole('radio', {name: '#29b6f6'}).click();
  await world('Vivid').click();
  expect(await root('--c-mow', '--c-obstacle')).toEqual(['#2ea84a', '#29b6f6']);
  await all.click();
  expect(await root('--c-mow', '--c-obstacle')).toEqual(['#2ea84a', '#ff3d2e']);
  await world('Default').click();
  expect(await root('--c-mow', '--o-mow', '--c-obstacle', '--own-obstacle')).toEqual(['#67e087', '', '#ef5350', '']);
});

test("the dock's icon is drawn at its real size like the mower's", async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await openMap(page);
  const dock = page.locator('g[class*="_dock"]:visible').first();
  const width = async () => (await dock.boundingBox())!.width;
  const was = await width();
  await (await openLayers(page)).getByRole('button', {name: 'Map settings'}).click();
  const panel = page.getByRole('dialog', {name: 'Map settings'});
  await panel.getByRole('button', {name: /^Dock/}).click();
  await expect(panel.getByRole('button', {name: 'Same size at every zoom'})).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('slider')).toBeEnabled();
  await panel.getByRole('button', {name: 'Real size'}).click();
  await expect(panel.getByRole('slider')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  for (let i = 0; i < 6; i++) await page.getByRole('button', {name: 'Zoom in'}).first().click();
  await expect.poll(width).toBeGreaterThan(was * 1.5);
});

test.describe('a tap on the map with the layers open', () => {
  test.skip(SIM, 'the demo mower only');
  const tapAt = async (page: Page, {x, y}: {x: number; y: number}, touch: boolean) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  const middleOf = async (page: Page, of: string) => {
    await settled(page);
    const b = (await page.locator(`${of}:visible`).first().boundingBox())!;
    return {x: b.x + b.width / 2, y: b.y + b.height / 2};
  };
  const layersOf = (page: Page) => page.getByRole('group', {name: 'Layers', exact: true});
  const picked = '[class*="_selected"]:visible';

  test('lists what is there, one of it opens its settings and goes back to the list', async ({page, isMobile}) => {
    await demoWith(page, 'Planner');
    await openMap(page);
    await openLayers(page);
    // (the box may lie over the middle on a big screen)
    await tapAt(page, await onLawn(page, 0.75, 0.9), isMobile);
    const box = layersOf(page);
    await expect(box.getByText('Here on the map')).toBeVisible();
    await expect(box.getByRole('button', {name: 'Back'})).toBeFocused();
    const names = await box.locator('[data-thing]').evaluateAll((l) => l.map((e) => e.getAttribute('data-thing')));
    expect(names.length).toBeLessThanOrEqual(5);
    expect(names).toContain('track');
    await expect(page.locator(picked)).toHaveCount(0);
    await box.locator('[data-thing="track"]').click();
    await expect(box.getByRole('radio', {name: 'thick'})).toBeVisible();
    // (as big as the colors before it, not as a tick)
    expect((await box.getByLabel('Custom color').boundingBox())!.width).toBeGreaterThan(24);
    await box.getByRole('button', {name: 'Back'}).click();
    await expect(box.locator('[data-thing="track"]')).toBeFocused();
    await box.getByRole('checkbox', {name: 'Track', exact: true}).click();
    await expect(page.locator('[class*="_track"][points]:visible')).toHaveCount(0);
    await box.getByRole('button', {name: 'Back'}).click();
    await expect(box.getByRole('button', {name: 'Default'})).toBeVisible();
  });

  test('opens the settings of a single thing at once, back leads to its group', async ({page, isMobile}) => {
    await openMap(page);
    const box = await openLayers(page);
    await box.getByRole('button', {name: 'Map only'}).click();
    // (away from its number and its edges)
    await tapAt(page, await onLawn(page, 0.75, 0.8), isMobile);
    await expect(box.getByText('Mowing area', {exact: true})).toBeVisible();
    await box.getByRole('button', {name: 'Back'}).click();
    await expect(box.getByRole('button', {name: 'Areas', exact: true})).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator(picked)).toHaveCount(0);
  });

  test('sizes the dock like its icon in the map settings', async ({page, isMobile}) => {
    await openMap(page);
    const box = await openLayers(page);
    await box.getByRole('button', {name: 'Map only'}).click();
    const dock = page.locator('g[class*="_dock"]:visible').first();
    const width = async () => (await dock.boundingBox())!.width;
    const was = await width();
    await tapAt(page, await middleOf(page, 'g[class*="_dock"]'), isMobile);
    await box.locator('[data-thing="dock"]').click();
    await box.getByRole('radio', {name: 'large'}).click();
    await expect.poll(width).toBeGreaterThan(was * 1.2);
    await box.getByRole('button', {name: 'default'}).click();
    await expect.poll(width).toBeLessThan(was * 1.1);
  });

  test('picks no area and lets go of none, closed it picks one as before', async ({page, isMobile}) => {
    await openMap(page);
    const spot = () => onLawn(page, 0.75, 0.9);
    const box = await openLayers(page);
    await tapAt(page, await spot(), isMobile);
    await expect(page.locator(picked)).toHaveCount(0);
    await box.getByRole('button', {name: 'Close'}).click();
    await expect(box).toHaveCount(0);
    await tapAt(page, await spot(), isMobile);
    await expect(page.locator(picked).first()).toBeVisible();
    const points = page.locator('circle[class*="_vertex"]:visible');
    const were = await points.count();
    expect(were).toBeGreaterThan(2);
    await openLayers(page);
    await tapAt(page, await middleOf(page, 'g[class*="_dock"]'), isMobile);
    await expect(page.locator(picked).first()).toBeVisible();
    // on an outline point nothing lies over: it isn't moved nor taken for deleting
    await settled(page);
    const free = await points.evaluateAll((all) => {
      const at = all.map((c) => c.getBoundingClientRect()).map((b) => ({x: b.x + b.width / 2, y: b.y + b.height / 2}));
      return at.find(({x, y}) => document.elementFromPoint(x, y)?.closest('svg, button, label, div')?.matches('[class*="_svg"]'));
    });
    await tapAt(page, free!, isMobile);
    await expect(box.locator('[data-thing="vertex"]')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Delete point'})).toHaveCount(0);
    await expect(points).toHaveCount(were);
  });

  test('says so where there is nothing, and invites to it the first three times', async ({page, isMobile}) => {
    await openMap(page);
    const box = await openLayers(page);
    const invite = page.getByText('Tap what you want to change');
    await expect(invite).toBeVisible();
    for (const group of ['Plan', 'Track', 'Background', 'Areas']) {
      const tick = box.locator(`input[aria-label="${group}"]`);
      if (await tick.isChecked()) await tick.click();
    }
    await settled(page);
    const frame = (await page.locator('[class*="_frame"]:visible').first().boundingBox())!;
    await tapAt(page, {x: frame.x + 12, y: frame.y + frame.height / 2}, isMobile);
    await expect(page.getByText('Nothing here.')).toBeVisible();
    await expect(invite).toHaveCount(0);
    await expect(box.getByRole('button', {name: 'Default'})).toBeVisible();
    for (const shown of [1, 1, 0]) {
      await box.getByRole('button', {name: 'Close'}).click();
      await openLayers(page);
      await expect(invite).toHaveCount(shown);
    }
  });

  test('still moves the map', async ({page, isMobile}) => {
    test.skip(isMobile, 'with the mouse');
    await openMap(page);
    const box = await openLayers(page);
    const from = await onLawn(page, 0.75, 0.9);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 60, from.y - 40, {steps: 5});
    await page.mouse.up();
    await expect(box.getByRole('button', {name: 'Default'})).toBeVisible();
    await expect.poll(async () => (await onLawn(page, 0.75, 0.9)).x).toBeLessThan(from.x - 40);
  });
});

test.describe('a view of the map', () => {
  test.skip(SIM, 'the demo mower only');

  test('shows what belongs to it and is the one marked until something else is switched', async ({page}) => {
    await demoWith(page, 'Planner');
    await openMap(page);
    const layers = await openLayers(page);
    const marked = () => layers.locator('[aria-pressed="true"]').allInnerTexts();
    const ticked = () => layers.locator('input:checked').evaluateAll((l) => l.map((i) => i.getAttribute('aria-label')));
    const track = page.locator('[class*="_track"][points]:visible');
    const lawn = page.locator('polygon[class*="_mowArea"]:visible');
    expect(await marked()).toEqual(['Default']);
    const usual = await ticked();
    expect(usual).toEqual(['Areas', 'Plan', 'Track', 'Mower', 'Warnings', 'Background']);
    await layers.getByRole('button', {name: 'Map only'}).click();
    expect([await marked(), await ticked()]).toEqual([['Map only'], ['Areas', 'Mower', 'Background']]);
    await expect(track).toHaveCount(0);
    await expect(lawn.first()).toBeVisible();
    await layers.getByRole('button', {name: 'Mowing', exact: true}).click();
    expect([await marked(), await ticked()]).toEqual([['Mowing'], ['Areas', 'Plan', 'Track', 'Mower', 'Warnings']]);
    await expect(track.first()).toBeAttached();
    await layers.getByRole('button', {name: 'Plan', exact: true}).first().click();
    expect([await marked(), await ticked()]).toEqual([['Plan'], ['Areas', 'Plan', 'Mower', 'Warnings', 'Background']]);
    await layers.getByRole('checkbox', {name: 'Warnings', exact: true}).click();
    expect(await marked()).toEqual([]);
    await layers.getByRole('button', {name: 'Default'}).click();
    expect([await marked(), await ticked()]).toEqual([['Default'], usual]);
  });

  test('has its name on one line beside the others on a narrow phone', async ({page, isMobile}) => {
    test.skip(!isMobile, 'a phone');
    for (const lang of ['en', 'de']) {
      await page.addInitScript((l) => localStorage.setItem('lang', l), lang);
      await page.setViewportSize({width: 340, height: 740});
      await page.goto('/');
      const layers = page.locator('[data-map-layers]:visible');
      await page.getByRole('button', {name: lang === 'de' ? 'Ebenen' : 'Layers'}).first().click();
      const [first, last, close] = await Promise.all([layers.locator('[aria-pressed]').first(), layers.locator('[aria-pressed]').last(), layers.getByRole('button', {name: lang === 'de' ? 'Schließen' : 'Close'})].map(async (b) => (await b.boundingBox())!));
      expect(last.y).toBe(first.y);
      expect(last.height).toBe(36);
      expect(last.x + last.width).toBeLessThanOrEqual(close.x + 12);
    }
  });
});

test.describe('a thing of the map set from its layer', () => {
  test.skip(SIM, 'the demo mower only');
  const css = (page: Page, of: string, ...props: string[]) =>
    page.locator(`${of}:visible`).first().evaluate((e, w) => w.map((p) => getComputedStyle(e).getPropertyValue(p)), props);
  const open = async (page: Page, group: string, thing: string) => {
    const rows = await openLayers(page, group);
    await rows.getByRole('button', {name: thing, exact: true}).click();
    return page.getByRole('group', {name: 'Layers', exact: true});
  };

  test('shows on the map at once, the rest of the map steps back, back in its group it is as before', async ({page}) => {
    await openMap(page);
    const [track, lawn, mower] = ['[class*="_track"][points]', 'polygon[class*="_mowArea"]', 'g[class*="_mower"]'];
    const usual = await css(page, track, 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity');
    const box = await open(page, 'Track', 'Track');
    await expect(box.getByRole('button', {name: 'Back'})).toBeFocused();
    expect([await css(page, track, 'opacity'), await css(page, lawn, 'opacity'), await css(page, mower, 'opacity')]).toEqual([['1'], ['0.28'], ['0.6']]);
    const reset = box.getByRole('button', {name: 'default'});
    await expect(reset).toBeDisabled();
    await box.getByRole('radio', {name: '#fdd835'}).click();
    await box.getByRole('radio', {name: 'dashed'}).click();
    await box.getByRole('radio', {name: 'thick'}).click();
    await box.getByRole('slider', {name: 'Opacity'}).fill('40');
    expect(await css(page, track, 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity')).toEqual(['rgb(253, 216, 53)', '3px', '6px, 6px', '0.4']);
    await reset.click();
    expect(await css(page, track, 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity')).toEqual(usual);
    await box.getByRole('button', {name: 'Back'}).click();
    await expect(box.getByRole('checkbox', {name: 'Track', exact: true}).last()).toBeVisible();
    await expect(box.getByRole('button', {name: 'Track', exact: true}).last()).toBeFocused();
    expect(await css(page, lawn, 'opacity')).toEqual(['1']);
  });

  test('has the plan rest as pellets on this device, the turns take the color of the plan until they have their own', async ({page}) => {
    await demoWith(page, 'Planner');
    await demoFlag(page, 'mowbiteDemoPlanParts', true);
    await openMap(page);
    const rest = 'path[class*="_planTodo"]';
    let box = await open(page, 'Plan', 'Rest of the plan');
    await box.getByRole('radio', {name: 'pellets'}).click();
    expect(await css(page, rest, 'stroke-width', 'stroke-dasharray', 'stroke-linecap')).toEqual(['2.4px', '0px, 7px', 'round']);
    await box.getByRole('radio', {name: 'dotted'}).click();
    expect(await css(page, rest, 'stroke-width', 'stroke-dasharray')).toEqual(['1px', '0px, 4.6px']);
    await box.getByRole('button', {name: 'Back'}).click();
    box = await open(page, 'Plan', 'Mowing plan');
    await box.getByRole('radio', {name: '#29b6f6'}).click();
    const root = (name: string) => page.evaluate((n) => document.documentElement.style.getPropertyValue(n), name);
    expect([await root('--c-stripes'), await root('--c-planTurns'), await root('--c-planTransit')]).toEqual(['#29b6f6', '#29b6f6', '#29b6f6']);
    await page.reload();
    await expect(page.locator(rest).first()).toHaveClass(/_dotted/);
  });

  test('has the samples of the plan on the lawn, in the light design and the garden style too', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('theme', 'light'));
    await demoWith(page, 'Planner');
    await openMap(page);
    const sample = (row: Locator) =>
      row.locator('svg[class*="_sample"]').first().evaluate((e) => {
        const line = getComputedStyle(e.querySelector('path')!);
        // a mixed color comes as color(srgb …) from 0 to 1
        const ground = getComputedStyle(e).backgroundColor;
        const rgb = ground.match(/[\d.]+/g)!.map((v) => Math.round(+v * (ground.startsWith('color') ? 255 : 1)));
        return {ground: rgb.slice(0, 3), stroke: line.stroke, opacity: line.strokeOpacity};
      });
    const row = (rows: Locator, name: string) => rows.getByRole('button', {name, exact: true}).last();
    let rows = await openLayers(page, 'Plan');
    expect(await sample(row(rows, 'Rest of the plan'))).toMatchObject({ground: [79, 148, 101], stroke: 'rgb(22, 24, 29)', opacity: '0.6'});
    expect((await sample(row(rows, 'Mowing plan'))).ground).toEqual([79, 148, 101]);
    rows = await openLayers(page, 'Track');
    expect((await sample(row(rows, 'Track'))).ground).toEqual([48, 52, 58]);
    // the ground goes along with the palette
    await page.getByRole('group', {name: 'Layers', exact: true}).getByRole('button', {name: 'Map settings'}).click();
    const panel = page.getByRole('dialog', {name: 'Map settings'});
    await panel.getByRole('radio', {name: 'Vivid'}).click();
    await panel.getByRole('button', {name: 'Plan', exact: true}).click();
    expect((await sample(row(panel, 'Rest of the plan'))).ground).toEqual([46, 156, 72]);
    await panel.getByRole('radio', {name: 'Garden'}).click();
    const garden = await sample(row(panel, 'Rest of the plan'));
    expect(garden.ground).toEqual([69, 146, 59]);
    await page.keyboard.press('Escape');
    expect(await css(page, 'path[class*="_planTodo"]', 'stroke')).toEqual([garden.stroke]);
    // as pellets it keeps their color, on the map and in the sample
    const box = await open(page, 'Plan', 'Rest of the plan');
    await box.getByRole('radio', {name: 'pellets'}).click();
    const pellets = {stroke: 'rgb(255, 213, 79)', opacity: '0.9'};
    expect(await css(page, 'path[class*="_planTodo"]', 'stroke', 'stroke-opacity')).toEqual(Object.values(pellets));
    expect(await sample(box)).toMatchObject(pellets);
  });

  test('leaves the map as it is while nothing of the thing is on it', async ({page}) => {
    await demoWith(page, 'Planner');
    await openMap(page);
    const lawn = 'polygon[class*="_mowArea"]';
    const box = await open(page, 'Plan', 'Mowing plan');
    expect(await css(page, lawn, 'opacity')).toEqual(['1']);
    await box.getByRole('button', {name: 'Back'}).click();
    await open(page, 'Plan', 'Rest of the plan');
    expect(await css(page, lawn, 'opacity')).toEqual(['0.28']);
  });

  test('says when a warning can hardly be seen, and never makes one fainter than half', async ({page}) => {
    await demoWith(page, 'Planner');
    await openMap(page);
    const box = await open(page, 'Warnings', 'Too close');
    const hint = box.getByText('This color is hard to see on the mowing area.');
    await expect(hint).toHaveCount(0);
    await box.getByRole('radio', {name: '#67e087'}).click();
    await expect(hint).toBeVisible();
    const opacity = box.getByRole('slider', {name: 'Opacity'});
    await opacity.press('Home');
    await expect(opacity).toHaveValue('50');
    await box.getByRole('radio', {name: '#ff9800'}).click();
    await expect(hint).toHaveCount(0);
  });

  test("draws a mower at its real size once its sizes are set, there's nothing to choose then", async ({page}) => {
    await demoFlag(page, 'mowbiteDemoSettings', {
      mower: NX,
      icons: {mower: 'nx100', mowerSize: 3},
    });
    await openMap(page);
    const mower = page.locator('g[class*="_mower"]:visible').first();
    const width = async () => (await mower.boundingBox())!.width;
    const was = await width();
    // far out it's as small as it gets, the size set before counts for nothing
    expect(was).toBeLessThan(60);
    const box = await open(page, 'Mower', 'Mower icon');
    await expect(box.getByText('Color', {exact: true})).toBeVisible();
    await expect(box.getByRole('radio', {name: 'large'})).toHaveCount(0);
    await expect(box.getByRole('button', {name: 'default'})).toBeDisabled();
    await box.getByRole('button', {name: 'Back'}).click();
    await page.getByRole('group', {name: 'Layers', exact: true}).getByRole('button', {name: 'Map settings'}).click();
    const panel = page.getByRole('dialog', {name: 'Map settings'});
    await panel.getByRole('button', {name: /^Mower/}).first().click();
    await expect(panel.getByTitle('YardForce NX100')).toBeVisible();
    await expect(panel.getByRole('button', {name: 'Real size'})).toHaveCount(0);
    await expect(panel.getByRole('slider')).toHaveCount(0);
    await page.keyboard.press('Escape');
    for (let i = 0; i < 6; i++) await page.getByRole('button', {name: 'Zoom in'}).first().click();
    await expect.poll(width).toBeGreaterThan(was * 1.5);
  });
});
