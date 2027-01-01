import type {Page} from '@playwright/test';
import type {MowerMap} from '@/hooks/useMowerMap';
import {areaPoint, demoAction, demoAround, demoCall, demoDocked, demoFlag, demoFlagNow, demoHas, demoNoJob, demoWith, expect, handles, lawnPoint, openLayers, openMap, pickedOutline, SIM, tab, test, touchDrag, visibleAreas} from './app';
import {unfoldAll} from './texts';

// the biggest lawn picked, its name in the field
async function pickLawn(page: Page) {
  await page.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'}));
  const at = await lawnPoint(page);
  await page.mouse.click(at.x, at.y);
  const name = page.getByRole('textbox').first();
  await expect(name).not.toHaveValue('');
  return name;
}

test('an area picked stays picked while another page is open', async ({page}) => {
  await openMap(page);
  const at = await lawnPoint(page);
  await page.mouse.click(at.x, at.y);
  const name = page.getByRole('textbox').first();
  await expect(name).not.toHaveValue('');
  const picked = await name.inputValue();
  expect((await handles(page)).length).toBeGreaterThan(2);

  await tab(page, '/sensors').click();
  await expect(page.getByRole('heading', {level: 1, name: 'Sensors'})).toBeVisible();
  await expect(visibleAreas(page)).toHaveCount(0);
  await tab(page, '/map').click();
  await expect(page.getByRole('textbox').first()).toHaveValue(picked);
});

test('the dock comes alive while the mower is on its way home, the mower shows that it charges there', async ({page}) => {
  await openMap(page);
  const dock = page.locator('svg g[class*="dock"]:visible');
  const alive = dock.locator('animate, animateTransform');
  const charges = page.locator('svg circle[fill="#2fae4a"]:visible');
  await expect(dock).toHaveCount(1);
  await expect(alive).toHaveCount(0);

  await demoAction(page, 'mower_logic:mowing/abort_mowing');
  await expect(alive).not.toHaveCount(0);
  await expect(dock).toHaveCount(1);
  await expect(charges).toHaveCount(0);

  await demoDocked(page);
  await demoAround(page, {battery: 0.4});
  await expect(charges).toHaveCount(1);
  await expect(alive).toHaveCount(0);
  await expect(dock).toHaveCount(1);
});

// the browser draws every frame while an animation runs, on the charger that would be for hours
test("the mower's icon comes to rest a while after the mower, and at once with the map hidden", async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.clock.install();
  const running = () =>
    page
      .locator('[data-map-editor] svg')
      .evaluateAll((all) => all.filter((svg) => svg instanceof SVGSVGElement && !svg.animationsPaused() && svg.querySelector('animate, animateTransform')).length);
  // drawn ahead in the background
  await page.goto('/');
  await demoDocked(page);
  await demoAround(page, {battery: 0.4});
  await expect(page.locator('[data-map-editor] g[class*="dock"]')).toHaveCount(1);
  expect(await running()).toBe(0);

  await tab(page, '/map').click();
  await expect(page.locator('svg circle[fill="#2fae4a"]:visible')).toHaveCount(1);
  await expect.poll(running).toBe(1);
  await page.clock.fastForward(12000);
  await expect.poll(running).toBe(0);

  await demoAction(page, 'mower_logic:idle/start_mowing');
  await expect.poll(running).toBeGreaterThan(0);
  await tab(page, '/sensors').click();
  await expect(visibleAreas(page)).toHaveCount(0);
  await expect.poll(running).toBe(0);
});

test('the zoom buttons still work after another page was opened while a zoom eased', async ({page}) => {
  await openMap(page);
  const width = async () => (await visibleAreas(page).first().boundingBox())?.width ?? 0;
  const zoomIn = page.getByRole('button', {name: 'Zoom in'}).first();
  await zoomIn.click();
  await tab(page, '/sensors').click();
  await expect(visibleAreas(page)).toHaveCount(0);
  await tab(page, '/map').click();
  await expect(visibleAreas(page).first()).toBeVisible();
  await page.waitForTimeout(500);
  const before = await width();
  await zoomIn.click();
  await expect.poll(width).toBeGreaterThan(before * 1.2);
});

// the stop lies at the bottom right on MowBite OS, the map's buttons at the other side then
test("the map's buttons are on the left with the stop in the app, at once when the page loads again", async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await demoWith(page, 'Os');
  const side = () =>
    page.locator('[data-map-tools]:visible').evaluate((el) => {
      const [tools, map] = [el, el.parentElement!].map((e) => e.getBoundingClientRect());
      return tools.left - map.left < map.right - tools.right ? 'left' : 'right';
    });
  await page.goto('/');
  await expect.poll(side).toBe('left');
  await tab(page, '/map').click();
  await expect.poll(side).toBe('left');

  // the first time the buttons are drawn, before the mower has said what it runs
  await page.addInitScript(() => {
    const seen = ((window as unknown as {sides: string[]}).sides = []) as string[];
    new MutationObserver(() => {
      const el = document.querySelector('[data-map-tools]');
      if (el) seen.push(el.closest('[data-tools-left]') ? 'left' : 'right');
    }).observe(document, {childList: true, subtree: true, attributes: true, attributeFilter: ['data-tools-left']});
  });
  await page.goto('/');
  await expect.poll(side).toBe('left');
  expect(await page.evaluate(() => [...new Set((window as unknown as {sides: string[]}).sides)])).toEqual(['left']);
});

test("the map's buttons go back to the right once the mower runs OpenMower again", async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await page.addInitScript(() => localStorage.setItem('mapToolsLeft demo', 'true'));
  await page.goto('/');
  await expect(page.locator('[data-map-tools]:visible')).toBeVisible();
  await expect(page.locator('[data-tools-left]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('mapToolsLeft demo'))).toBe('false');
});

// the strip on the map is the real one: a blade set in the planner is enough, its default isn't
for (const [set, shown] of [
  [{mower_width: 0.215}, true],
  [{}, false],
] as const)
  test(`the strip the blade cut is ${shown ? 'on the map with the blade set in the planner' : "not offered with the planner's default only"}`, async ({page}) => {
    test.skip(SIM, 'the demo mower only');
    await demoWith(page, 'Planner');
    await demoFlag(page, 'mowbiteDemoPlannerSet', {robot_width: null, ...set});
    await openMap(page);
    const track = await openLayers(page, 'Track');
    await expect(track.getByRole('checkbox', {name: 'Track', exact: true})).toBeVisible();
    await expect(track.getByRole('checkbox', {name: 'Cut width'})).toHaveCount(shown ? 1 : 0);
    // the mower stays its icon either way
    await expect(page.getByRole('checkbox', {name: 'Mower', exact: true})).toHaveCount(0);
    const strip = page.locator('g[class*="_swath"]:visible');
    if (shown) await expect(strip.first()).toBeVisible();
    else await expect(strip).toHaveCount(0);
  });

test("the plan's drives and its leftovers are off the map until switched on, kept for the next time", async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await demoWith(page, 'Planner');
  await demoFlag(page, 'mowbiteDemoPlanParts', true);
  await openMap(page);
  await demoDocked(page);
  const lawn = async () => {
    const at = await lawnPoint(page);
    await page.mouse.click(at.x, at.y);
  };
  await lawn();
  const lanes = page.locator('path[class*="_stripes"]:not([class*="_planTurns"], [class*="_planMopUp"]):visible');
  const leftovers = page.locator('path[class*="_planMopUp"]:visible');
  const drives = page.locator('path[class*="_planTransit"]:visible');
  await expect(lanes).toHaveCount(1);
  await expect(drives).toHaveCount(0);
  await expect(leftovers).toHaveCount(0);
  const plain = (await lanes.getAttribute('d'))!;
  const layers = page.getByRole('button', {name: 'Layers'}).first();
  await expect(layers, 'not marked: nothing the owner switched off').not.toHaveClass(/partly/);
  await openLayers(page, 'Plan');
  const drivesBox = page.getByRole('checkbox', {name: 'Drives in the plan'});
  const leftoversBox = page.getByRole('checkbox', {name: 'Mowing leftovers in the plan'});
  await expect(drivesBox).not.toBeChecked();
  await expect(leftoversBox).not.toBeChecked();
  await expect(page.getByRole('checkbox', {name: 'Turns in the plan'})).toBeChecked();

  await drivesBox.check();
  await expect(drives).toHaveCount(1);
  await expect(lanes).toHaveAttribute('d', plain);
  await leftoversBox.check();
  await expect(leftovers).toHaveCount(1);

  await page.reload();
  await expect(visibleAreas(page).first()).toBeVisible();
  await demoDocked(page);
  await lawn();
  await expect(drives).toHaveCount(1);
});

test('the coverage takes the strip off the track, switched off again it is back', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await demoWith(page, 'Planner');
  await demoFlag(page, 'mowbiteDemoPlannerSet', {robot_width: null, mower_width: 0.215});
  await openMap(page);
  const strip = page.locator('g[class*="_swath"]:visible');
  const thin = page.locator('g[class*="_thin"]:visible');
  const track = page.locator('[class*="_track"]:visible');
  await expect(strip.first()).toBeVisible();
  await expect(thin.first()).toBeVisible();
  const ground = await openLayers(page, 'Background');
  for (const layer of ['Wi-Fi', 'GPS']) {
    await ground.getByRole('radio', {name: layer}).click();
    await expect(page.locator('[data-cover-switch]:visible')).toBeVisible();
    await expect(strip).toHaveCount(0);
    await expect(thin.first(), 'the line as thin as on the strip').toBeVisible();
    await expect(track.first()).toBeVisible();
  }
  await ground.getByRole('radio', {name: 'Off'}).click();
  await expect((await openLayers(page, 'Track')).getByRole('checkbox', {name: 'Cut width'})).toBeChecked();
  await expect(strip.first()).toBeVisible();
  await expect(thin.first()).toBeVisible();
});

for (const [held, size] of [
  ['upright', {width: 340, height: 740}],
  ['sideways', {width: 740, height: 340}],
] as const)
  for (const os of [false, true])
    test(`the grid's label is clear of the buttons and the legend on a small phone held ${held}${os ? ', the buttons on the left' : ''}`, async ({page, isMobile}) => {
      test.skip(SIM || !isMobile, 'the demo mower on a phone');
      if (os) await demoWith(page, 'Os');
      await page.addInitScript(() => localStorage.setItem('mapCoverage demo', '"wifi"'));
      await page.setViewportSize(size);
      for (const path of ['/', '/map']) {
        await page.goto(path);
        const label = page.locator('[data-grid-label]:visible');
        await expect(label).toHaveText(/^grid /);
        await expect(page.locator('[data-cover-switch]:visible')).toBeVisible();
        const under = await label.evaluate((e) => {
          const box = (of: Element) => of.getBoundingClientRect();
          const [at, map] = [box(e), box(e.parentElement!)];
          const others = [...e.parentElement!.querySelectorAll('[data-map-tools] button, [data-cover-switch] > *, [class*="imageryBar"]')].filter((o) => o.checkVisibility());
          const inside = at.left >= map.left && at.right <= map.right && at.bottom <= map.bottom;
          return {inside, buttons: others.length > 2, over: others.filter((o) => box(o).left < at.right && box(o).right > at.left && box(o).top < at.bottom && box(o).bottom > at.top).map((o) => o.textContent || o.ariaLabel)};
        });
        expect(under, path).toEqual({inside: true, buttons: true, over: []});
      }
    });

test('a point dragged moves the area, undo takes it back', async ({page, isMobile}) => {
  await openMap(page);
  const at = await lawnPoint(page);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await handles(page)).length).toBeGreaterThan(2);
  const before = await pickedOutline(page);
  // the point nearest the middle of the map a finger can reach, dragged a little
  const [p] = await handles(page);
  const to = {x: p.x + 25, y: p.y + 20};
  if (isMobile) {
    let loupe = false;
    await touchDrag(page, p, to, {during: async () => void (loupe = await page.locator('[class*="loupe"]').isVisible())});
    expect(loupe, 'the loupe while the finger drags').toBe(true);
  } else {
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, {steps: 8});
    await page.mouse.up();
  }
  await expect.poll(() => pickedOutline(page)).not.toBe(before);
  await page.getByRole('button', {name: 'Undo'}).first().click();
  await expect.poll(() => pickedOutline(page)).toBe(before);
});

test('a point only moves with the main button, and a move with no button down ends the drag', async ({page, isMobile}) => {
  test.skip(isMobile, 'a mouse');
  await openMap(page);
  const at = await lawnPoint(page);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await handles(page)).length).toBeGreaterThan(2);
  const before = await pickedOutline(page);
  const [p] = await handles(page);
  // the right button on a point doesn't pick it up
  await page.mouse.move(p.x, p.y);
  await page.mouse.down({button: 'right'});
  await page.mouse.move(p.x + 40, p.y + 30, {steps: 6});
  await page.mouse.up({button: 'right'});
  expect(await pickedOutline(page)).toBe(before);

  // (the right button panned the map: the point is elsewhere on the screen now)
  const [q] = await handles(page);
  // the left button, then a move that reports nothing pressed (the up went elsewhere): the point stays where it was last
  const cdp = await page.context().newCDPSession(page);
  const mouse = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number, buttons: number) =>
    cdp.send('Input.dispatchMouseEvent', {type, x, y, buttons, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1});
  await mouse('mouseMoved', q.x, q.y, 0);
  await mouse('mousePressed', q.x, q.y, 1);
  for (let i = 1; i <= 6; i++) await mouse('mouseMoved', q.x + i * 4, q.y + i * 3, 1);
  await mouse('mouseMoved', q.x + 60, q.y + 50, 0);
  await expect.poll(() => pickedOutline(page)).not.toBe(before);
  const ended = await pickedOutline(page);
  await mouse('mouseMoved', q.x + 90, q.y + 80, 0);
  await mouse('mouseReleased', q.x + 90, q.y + 80, 0);
  await cdp.detach();
  expect(await pickedOutline(page)).toBe(ended);
});

test('the garden stands still while the angle is turned, a tap right after it keeps the new angle', async ({page, isMobile}) => {
  test.skip(!isMobile, 'the slider on the map');
  await openMap(page);
  await openLayers(page);
  await page.getByRole('button', {name: 'map settings'}).click();
  await page.getByRole('radio', {name: 'Garden', exact: true}).click();
  await page.keyboard.press('Escape');
  const at = await lawnPoint(page);
  await page.touchscreen.tap(at.x, at.y);
  const box = page.locator('[class*="angleOnMap"]:visible');
  const slider = box.getByRole('slider', {name: 'Mow angle (°)'});
  const lawns = () => page.locator('svg[data-garden]:visible pattern[id*="lawn"]').evaluateAll((all) => all.map((el) => el.getAttribute('patternTransform')).join());
  await expect(slider).toBeVisible();
  const before = await lawns();
  expect(before).toContain('rotate');
  // seen in the same task as the change: nothing on the ground is drawn again yet
  await slider.fill('37');
  await expect(box.locator('strong')).toHaveText('37°');
  await page.getByRole('checkbox', {name: 'active', exact: false}).first().tap();
  await expect(page.getByRole('checkbox', {name: 'active', exact: false}).first()).not.toBeChecked();
  await expect(box.locator('strong')).toHaveText('37°');
  await expect.poll(lawns).not.toBe(before);
  // turned on its own the lawn follows once it rests
  const rests = await lawns();
  await slider.fill('80');
  expect(await lawns()).toBe(rests);
  await expect.poll(lawns).not.toBe(rests);
});

test('the open menu follows the slider, a change in it right after that keeps the angle', async ({page, isMobile}) => {
  test.skip(SIM, 'the demo mower only');
  await demoWith(page, 'Planner');
  await openMap(page);
  const at = await lawnPoint(page);
  await page.mouse.click(at.x, at.y);
  await page.locator('#fold-area > summary').click();
  const direction = page.locator('#fold-area [class*="areaDirection"]');
  // on a phone it's on the map only
  const slider = (isMobile ? page.locator('[class*="angleOnMap"]') : direction).getByRole('slider', {name: 'Mow angle (°)'});
  const field = direction.getByRole('spinbutton').first();
  await slider.fill('41');
  await expect(field).toHaveValue('41');
  await slider.fill('57');
  await expect(field).toHaveValue('57');
  const range = direction.getByRole('spinbutton', {name: 'Min. angle (°)'});
  await range.click();
  await range.pressSequentially('10');
  await expect(range).toHaveValue('10');
  await expect(field).toHaveValue('57');
});

test('the lanes show while the angle is turned with the plan off in the layers, and go again', async ({page, isMobile}) => {
  test.skip(SIM, 'the demo mower only');
  await openMap(page);
  await demoDocked(page);
  const layers = await openLayers(page);
  await layers.getByRole('button', {name: 'Map only'}).click();
  await layers.getByRole('button', {name: 'Close'}).click();
  await pickLawn(page);
  const lanes = page.locator('path[class*="_stripes"]:visible');
  const kept = () => page.evaluate(() => ['mapHidden', 'mapShown', 'mapGroupsOff'].map((k) => localStorage.getItem(k)));
  const before = await kept();
  await expect(lanes).toHaveCount(0);
  if (!isMobile) await page.locator('#fold-mow > summary').click();
  await page.locator(isMobile ? '[class*="angleOnMap"]' : '#fold-mow').getByRole('slider', {name: 'Mow angle (°)'}).fill('41');
  await expect(lanes.first()).toBeVisible();
  // (a moment after the last turn)
  await expect(lanes).toHaveCount(0);
  expect(await kept()).toEqual(before);
});

test('the slider and the settings say where the lanes are once turned further', async ({page, isMobile}) => {
  test.skip(SIM, 'the demo mower only');
  await demoWith(page, 'Planner');
  await demoFlag(page, 'mowbiteDemoAngleSteps', 4);
  await openMap(page);
  await demoNoJob(page);
  await pickLawn(page);
  const fold = page.locator('#fold-area');
  await fold.locator('> summary').click();
  const direction = fold.locator('[class*="areaDirection"]');
  const onMap = page.locator('[class*="angleOnMap"]:visible');
  const slider = (isMobile ? onMap : direction).getByRole('slider', {name: 'Mow angle (°)'});
  for (const [set, lanes] of [[242, 250], [355, 3], [20, 28]]) {
    await slider.fill(String(set));
    // (the mower's own plan, not the estimate before it)
    await expect(fold).toContainText(`from the mower, ${lanes % 180}°`);
    await expect(direction).toContainText(`Turned further: the lanes are now at ${lanes}°.`);
    if (isMobile) await expect(onMap.locator('strong')).toHaveText(`${set}°now ${lanes}°`);
  }
  // nothing further for this lawn
  await direction.locator('label').filter({hasText: 'Turn further (°)'}).getByRole('spinbutton').fill('0');
  await expect(fold).toContainText('from the mower, 20°');
  await expect(direction).not.toContainText('Turned further');
  await expect(direction).not.toContainText('The lanes are at');
  if (isMobile) await expect(onMap.locator('strong')).toHaveText('20°');
  // only kept in the range
  await direction.getByRole('spinbutton', {name: 'Min. angle (°)'}).fill('30');
  await direction.getByRole('spinbutton', {name: 'Max. angle (°)'}).fill('30');
  await expect(fold).toContainText('from the mower, 30°');
  await expect(direction).toContainText('The lanes are at 30°.');
  await expect(direction).not.toContainText('Turned further');
  if (isMobile) await expect(onMap.locator('strong')).toHaveText('20°now 30°');
});

test("a mow angle set takes the place of the direction in the area's planner settings", async ({page, isMobile}) => {
  test.skip(SIM, 'the demo mower only');
  await demoWith(page, 'Planner');
  await openMap(page);
  await demoNoJob(page);
  const map = await demoHas<MowerMap>(page, 'map/json');
  const own = {angle: 1, angle_strategy: 'optimal', fill_pattern: 'lanes'};
  await demoCall(page, 'map.replace', {...map, areas: map.areas.map((a) => (a.properties.type === 'mow' ? {...a, properties: {...a.properties, planner: own}} : a))});
  const picked = await (await pickLawn(page)).inputValue();
  if (!isMobile) await page.locator('#fold-area > summary').click();
  await page.locator(isMobile ? '[class*="angleOnMap"]' : '#fold-area').getByRole('slider', {name: 'Mow angle (°)'}).fill('41');
  await page.locator('[class*="changesBar"] [class*="saveButton"]').click();
  const saved = async () => (await demoHas<MowerMap>(page, 'map/json')).areas.find((a) => a.properties.name === picked)!.properties;
  await expect.poll(async () => (await saved()).planner).toEqual({fill_pattern: 'lanes'});
  expect((await saved()).angle).toBeCloseTo((41 * Math.PI) / 180);
});

test('decorating from the map settings: a picture set, moved and taken back', async ({page, isMobile}) => {
  await openMap(page);
  // in the layers of the map
  await openLayers(page);
  await page.getByRole('button', {name: 'map settings'}).click();
  const garden = page.getByRole('radio', {name: 'Garden', exact: true});
  await garden.click();
  await page.getByRole('button', {name: 'Decorate'}).click();
  // the row of pictures under the map, the first one picked
  const tile = page.locator('[class*="decorTiles"] [role="radio"]').first();
  await expect(tile).toBeVisible();
  await tile.click();
  const before = await visibleAreas(page).count();
  const at = await lawnPoint(page);
  if (isMobile) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  // set and picked: its handles to turn and size it
  await expect(page.locator('[class*="thingHandles"]').first()).toBeVisible();
  const set = await page.evaluate(() => document.querySelectorAll('polygon[data-area]').length);
  expect(set).toBeGreaterThanOrEqual(before);
  if (isMobile) await touchDrag(page, at, {x: at.x + 30, y: at.y + 10});
  // with a picture set it asks once more
  await page.getByRole('button', {name: 'Cancel'}).click();
  await page.getByRole('button', {name: 'Discard changes?'}).click();
  await expect(page.locator('[class*="decorTiles"]')).toHaveCount(0);
  await expect(tab(page, '/map')).not.toContainText('Unsaved changes');
});

test('decorating changes the picture of an obstacle or a way, never its shape', async ({page, isMobile}) => {
  test.skip(SIM, 'the demo mower only');
  await demoFlag(page, 'mowbiteDemoSettings', {mapStyle: 'garden'});
  await openMap(page);
  await demoNoJob(page);
  await openLayers(page);
  await page.getByRole('button', {name: 'map settings'}).click();
  await page.getByRole('button', {name: 'Decorate'}).click();
  await expect(page.locator('[class*="decorTiles"]')).toBeVisible();
  const card = page.locator('[class*="pinHead"]');
  const press = (at: {x: number; y: number}) => (isMobile ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
  const map = () => demoHas<MowerMap>(page, 'map/json');
  const before = await map();
  for (const kind of ['obstacle', 'nav']) {
    const at = await areaPoint(page, kind);
    await press(at);
    await expect(card).toBeVisible();
    await expect(page.getByRole('button', {name: 'Remove', exact: true})).toHaveCount(0);
    // its outline, without points, and a drag on its edge or its middle leaves it alone
    const outline = await pickedOutline(page);
    expect(outline).not.toBe('');
    expect(await handles(page)).toHaveLength(0);
    const shape = await page.locator('polygon[data-area]:visible').evaluateAll((all) => all.map((p) => p.getAttribute('points')));
    for (const from of [at, await areaPoint(page, kind, true)]) {
      if (isMobile) await touchDrag(page, from, {x: from.x + 24, y: from.y + 24}, {steps: 6});
      else {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + 24, from.y + 24, {steps: 4});
        await page.mouse.up();
      }
    }
    expect(await page.locator('polygon[data-area]:visible').evaluateAll((all) => all.map((p) => p.getAttribute('points')))).toEqual(shape);
    await expect(tab(page, '/map')).not.toContainText('Unsaved changes');
    // another picture
    const was = await card.innerText();
    await card.getByRole('button', {name: 'Swap'}).click();
    await page.getByRole('dialog', {name: 'Picture on the map'}).getByRole('button', {name: 'Tree stump'}).click();
    await expect(card).toContainText('Tree stump');
    expect(was).not.toContain('Tree stump');
  }
  // taken back with the rest, the mower's map stays as it is
  await page.getByRole('button', {name: 'Cancel', exact: true}).click();
  await page.getByRole('button', {name: 'Discard changes?'}).click();
  await expect(page.locator('[class*="decorTiles"]')).toHaveCount(0);
  expect((await map()).areas).toEqual(before.areas);
  for (const kind of ['obstacle', 'nav']) {
    await press(await areaPoint(page, kind));
    await expect(page.locator('[class*="lookButton"]')).toContainText('(auto)');
    await expect(page.locator('[class*="lookButton"]')).not.toContainText('Tree stump');
  }
});

test("the map settings' title stays while they scroll", async ({page}) => {
  await openMap(page);
  await openLayers(page);
  await page.getByRole('button', {name: 'map settings'}).click();
  const panel = page.getByRole('dialog', {name: 'Map settings'});
  const title = panel.getByRole('heading', {name: 'Map settings', exact: true});
  await panel.getByRole('button', {name: 'Esri World Imagery'}).click();
  const last = panel.getByLabel('Esri API key');
  const top = async () => Math.round((await title.boundingBox())!.y);
  // (from the bottom the panel slides to its place)
  await expect(last).toBeAttached();
  const before = await top();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  expect(await top()).toBe(before);
  await panel.getByRole('button', {name: 'Close'}).click();
  await expect(panel).toHaveCount(0);
});

test('saving over a map that was changed on another phone asks first', async ({page}) => {
  await openMap(page);
  // in the dock and without the job it was on: saving while it mows or with that job asks something else first
  await demoNoJob(page);
  const at = await lawnPoint(page);
  await page.mouse.click(at.x, at.y);
  const name = page.getByRole('textbox').first();
  await expect(name).not.toHaveValue('');
  const picked = await name.inputValue();
  await name.fill('Changed here');
  // meanwhile another phone saves the map with a new name for another area
  const names = async () => (await demoHas<MowerMap>(page, 'map/json')).areas.map((a) => a.properties.name);
  const other = await demoHas<MowerMap>(page, 'map/json');
  other.areas.find((a) => a.properties.type === 'mow' && a.properties.name !== picked)!.properties.name = 'Changed elsewhere';
  await demoCall(page, 'map.replace', other);
  await expect(page.getByText('The map on the mower was changed since you started editing here')).toBeVisible();
  // the first tap only shows that, the second one saves this version
  const save = page.locator('button:visible', {hasText: 'Save anyway'}).first();
  await save.click();
  await expect(page.locator('[class*="warningArmed"]')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await names()).toContain('Changed elsewhere');
  await save.click();
  await expect.poll(names).toContain('Changed here');
  await expect(page.getByText('The map on the mower was changed since you started editing here')).toHaveCount(0);
});

// both ways: an update to MowBite OS with the turned map, and back to the version before
for (const [way, before, after] of [['turned by an update', undefined, 'utm'], ['turned back', 'utm', undefined]] as const) {
  test(`edits from before the map was ${way} are neither merged nor saved`, async ({page}) => {
    test.skip(SIM, 'the demo mower only');
    await openMap(page);
    await demoNoJob(page);
    const map = await demoHas<MowerMap>(page, 'map/json');
    await demoCall(page, 'map.replace', {...map, frame: before});
    const at = await lawnPoint(page);
    await page.mouse.click(at.x, at.y);
    const name = page.getByRole('textbox').first();
    await expect(name).not.toHaveValue('');
    await name.fill('Changed here');
    const turned = {...map, frame: after, areas: map.areas.map((a) => ({...a, outline: a.outline.map((p) => ({x: p.x + 0.2, y: p.y}))}))};
    await demoCall(page, 'map.replace', turned);
    await expect(page.getByText("An update converted the map on the mower. Your unsaved changes no longer match it and can't be saved.")).toBeVisible();
    await expect(page.getByText('Saving puts your version in its place')).toHaveCount(0);
    await expect(page.getByText('merge both')).toHaveCount(0);
    const save = page.locator('button:visible', {hasText: 'Save anyway'}).first();
    await save.click();
    await expect(page.locator('[class*="warningArmed"]')).toBeVisible();
    await save.click();
    await expect(page.getByText('Map not changed: the map is from a different version or another program').first()).toBeVisible();
    const now = await demoHas<MowerMap>(page, 'map/json');
    expect(now.areas.map((a) => a.properties.name)).not.toContain('Changed here');
    expect(now.areas[0].outline[0].x).toBeCloseTo(turned.areas[0].outline[0].x);
    await page.getByText('discard my changes and load it').click();
    await expect(page.getByText("An update converted the map on the mower. Your unsaved changes no longer match it and can't be saved.")).toHaveCount(0);
    await expect(tab(page, '/map')).not.toContainText('Unsaved changes');
  });
}

test('with the picked area gone while it is merged or cut the editor is back at all areas', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await openMap(page);
  await demoNoJob(page);
  const map = await demoHas<MowerMap>(page, 'map/json');
  const draw = page.getByRole('button', {name: 'Draw'}).first();
  const name = await pickLawn(page);
  const picked = await name.inputValue();
  await name.fill('Changed here');
  const areas = map.areas.map((a) => (a.properties.type === 'mow' && a.properties.name !== picked ? {...a, properties: {...a.properties, name: 'Changed elsewhere'}} : a));
  await demoCall(page, 'map.replace', {...map, areas});
  // its changes dropped
  const drop = page.getByText('discard my changes and load it');
  await expect(drop).toBeVisible();
  await page.getByRole('button', {name: 'Merge', exact: true}).click();
  await expect(page.getByText(/^Tap the area to merge into/)).toBeVisible();
  await drop.click();
  await expect(draw).toBeVisible();
  // taken off the map on another phone
  await expect(await pickLawn(page)).toHaveValue(picked);
  await page.getByRole('button', {name: 'Subtract', exact: true}).click();
  await expect(page.getByText(/^Tap the area to cut out of/)).toBeVisible();
  await demoCall(page, 'map.replace', {...map, areas: areas.filter((a) => a.properties.name !== picked)});
  await expect(draw).toBeVisible();
  await expect(await pickLawn(page)).toHaveValue('Changed elsewhere');
});

test('undo and redo while merging let go of the second area', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await openMap(page);
  const name = await pickLawn(page);
  const picked = await name.inputValue();
  await name.fill('Changed here');
  // (the biggest first)
  const path = page.locator('polygon[class*="_navArea"]:visible').first();
  const merge = page.getByRole('button', {name: 'Merge', exact: true});
  const taps = page.getByText(/^Tap the area to merge into/);
  const sum = page.getByText(/\+ Path =/);
  for (const [step, left] of [['Undo', picked], ['Redo', 'Changed here']] as const) {
    await merge.click();
    await expect(taps).toBeVisible();
    await expect(sum).toHaveCount(0);
    await path.dispatchEvent('click');
    await expect(sum).toBeVisible();
    await page.getByRole('button', {name: step}).first().click();
    await expect(taps).toHaveCount(0);
    await expect(name).toHaveValue(left);
  }
  await merge.click();
  await expect(taps).toBeVisible();
  await expect(sum).toHaveCount(0);
});

// a hint about the map (an obstacle outside every area the mower drives on) in a card of its own with a title
test('hints about the map stand in a card with a title', async ({page}) => {
  await openMap(page);
  await demoNoJob(page);
  const map = await demoHas<MowerMap>(page, 'map/json');
  const far = Math.max(...map.areas.flatMap((a) => a.outline.map((p) => p.x))) + 50;
  const square = [0, 1, 1, 0].map((dx, i) => ({x: far + dx, y: i < 2 ? 0 : 1}));
  map.areas.push({id: 'far-stone', properties: {name: 'Far stone', type: 'obstacle'}, outline: square});
  await demoCall(page, 'map.replace', map);
  const card = page.locator('section', {has: page.getByRole('heading', {name: 'Notes on the map', exact: true})});
  await expect(card).toBeVisible();
  await expect(card).toContainText('Far stone: lies outside every active mowing and navigation area and has no effect there.');
});

// a job the mower interrupted keeps the lanes of the old map: saving asks first and drops it, without one it doesn't ask
test('saving with an interrupted job asks first and drops the job', async ({page}) => {
  await openMap(page);
  // sent home in the middle of its job
  await demoDocked(page);
  const offered = async () => {
    const actions = await demoHas<{action_id: string; enabled: number}[]>(page, 'actions/json');
    return actions.find((a) => a.action_id === 'mower_logic:idle/reset_job')?.enabled;
  };
  const names = async () => (await demoHas<MowerMap>(page, 'map/json')).areas.map((a) => a.properties.name);
  expect(await offered()).toBe(1);
  const at = await lawnPoint(page);
  await page.mouse.click(at.x, at.y);
  const name = page.getByRole('textbox').first();
  await expect(name).not.toHaveValue('');
  await name.fill('Changed here');
  // (its label also says whether the map has warnings)
  const save = page.locator('[class*="changesBar"] [class*="saveButton"]');
  const ask = page.getByText('The interrupted mow was planned on the old map, saving ends it.');
  await save.click();
  await expect(ask).toBeVisible();
  await expect(save).toHaveText('Save anyway');
  await page.waitForTimeout(500);
  expect(await names()).not.toContain('Changed here');
  expect(await offered()).toBe(1);
  await save.click();
  await expect.poll(names).toContain('Changed here');
  await expect.poll(offered).toBe(0);
  await expect(ask).toHaveCount(0);
  // no job left: saved at once
  await name.fill('Changed again');
  await save.click();
  await expect.poll(names).toContain('Changed again');
  await expect(ask).toHaveCount(0);
});

// OpenMower from before 1.5.0 has no such action and doesn't tell of a paused job: what changes the lanes asks each time
test("an OpenMower that can't drop a paused job: a change to the lanes asks first, a name doesn't", async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await demoFlag(page, 'mowbiteDemoNoResetJob', true);
  await openMap(page);
  await demoDocked(page);
  const areas = async () => (await demoHas<MowerMap>(page, 'map/json')).areas;
  const at = await lawnPoint(page);
  await page.mouse.click(at.x, at.y);
  const name = page.getByRole('textbox').first();
  await expect(name).not.toHaveValue('');
  await name.fill('Changed here');
  const save = page.locator('[class*="changesBar"] [class*="saveButton"]');
  const ask = page.getByText('A paused mow keeps following the old lanes, even through new obstacles. Restart OpenMower after saving so the lanes are planned again.');
  await save.click();
  await expect.poll(async () => (await areas()).map((a) => a.properties.name)).toContain('Changed here');
  await expect(ask).toHaveCount(0);

  await page.getByRole('checkbox', {name: /^active/}).first().click();
  await save.click();
  await expect(ask).toBeVisible();
  await expect(save).toHaveText('Save anyway');
  const kept = JSON.stringify(await areas());
  await page.waitForTimeout(500);
  expect(JSON.stringify(await areas())).toBe(kept);
  await save.click();
  await expect.poll(async () => JSON.stringify(await areas())).not.toBe(kept);
  await expect(ask).toHaveCount(0);

  // the same where an area is recorded
  await page.goto('/record/');
  await expect(ask).toBeVisible();
});

// drawing a new area: the view stays where it is with every point, undo takes back only the last point
test('drawing keeps the view still, undo takes back the last point', async ({page}) => {
  await openMap(page);
  await page.getByRole('button', {name: 'Draw'}).first().click();
  const svg = visibleAreas(page).first().locator('xpath=ancestor::*[local-name()="svg"][last()]');
  // (the svg reaches past the frame it's shown in)
  const box = (await page.locator('[class*="_frame"]:has(svg):visible').first().boundingBox())!;
  const view = () => svg.getAttribute('viewBox');
  const before = await view();
  for (const [dx, dy] of [
    [0.06, 0.45],
    [0.3, 0.3],
    [0.45, 0.55],
  ]) {
    await page.mouse.click(box.x + box.width * dx, box.y + box.height * dy);
    // (not a double click)
    await page.waitForTimeout(400);
  }
  await expect(page.getByText(/\(3 so far\)/)).toBeVisible();
  // the points aren't in the map yet
  await expect(page.getByText('Everything saved')).toBeHidden();
  expect(await view()).toBe(before);
  await page.getByRole('button', {name: 'Undo'}).first().click();
  await expect(page.getByText(/\(2 so far\)/)).toBeVisible();
  await page.getByRole('button', {name: 'Remove last point'}).click();
  await expect(page.getByText(/\(1 so far\)/)).toBeVisible();
});

test('a point pulled out of a drawn line goes again when a second finger starts a pinch', async ({page, isMobile}) => {
  test.skip(!isMobile, 'two fingers');
  await openMap(page);
  await page.getByRole('button', {name: 'Draw'}).first().click();
  const box = (await page.locator('[class*="_frame"]:has(svg):visible').first().boundingBox())!;
  const [a, b] = [0.2, 0.7].map((dx) => ({x: box.x + box.width * dx, y: box.y + box.height * 0.5}));
  for (const p of [a, b]) {
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(400);
  }
  await expect(page.getByText(/\(2 so far\)/)).toBeVisible();
  // held on the middle of the line, pulled away, then the second finger
  const mid = {x: (a.x + b.x) / 2, y: a.y};
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, points: {x: number; y: number}[]) =>
    cdp.send('Input.dispatchTouchEvent', {type: type as 'touchStart', touchPoints: points.map((p, id) => ({...p, id, radiusX: 4, radiusY: 4, force: 1}))});
  await touch('touchStart', [mid]);
  await page.waitForTimeout(450);
  const pulled = {x: mid.x, y: mid.y + 40};
  for (let i = 1; i <= 8; i++) {
    await touch('touchMove', [{x: mid.x, y: mid.y + i * 5}]);
    await page.waitForTimeout(30);
  }
  await expect(page.getByText(/\(3 so far\)/)).toBeVisible();
  await touch('touchStart', [pulled, {x: pulled.x + 80, y: pulled.y + 60}]);
  await page.waitForTimeout(100);
  await touch('touchEnd', []);
  await cdp.detach();
  await expect(page.getByText(/\(2 so far\)/)).toBeVisible();
});

test('a finger let go just as a point was picked up leaves the map usable', async ({page, isMobile}) => {
  test.skip(!isMobile, 'a finger');
  await openMap(page);
  const at = await lawnPoint(page);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await handles(page)).length).toBeGreaterThan(2);
  const before = await pickedOutline(page);
  const [p] = await handles(page);
  // held a little longer than the point takes to be picked up, let go at once, then the next touch drags the point
  await touchDrag(page, p, p, {hold: 330, steps: 1});
  await touchDrag(page, p, {x: p.x + 25, y: p.y + 20});
  await expect.poll(() => pickedOutline(page)).not.toBe(before);
});

// a mowing area as a narrow strip (lib/narrowStrip), with the demo's planner
test.describe('narrow strip', () => {
  test.skip(SIM, 'the demo mower only');
  test.beforeEach(({page}) => demoWith(page, 'Planner'));

  const strip = (page: Page) => page.getByRole('switch', {name: 'Narrow strip'});
  const settings = (page: Page) => page.locator('#fold-area');
  const pickUnfolded = async (page: Page) => {
    await pickLawn(page);
    await unfoldAll(page);
  };
  const BLIND = "Careful: the mower can't see what's behind it.";
  const NOT_MOWED = 'Nothing will be mowed here while "Narrow strip" is on.';

  test('an area is switched to one, with the warning until the mower looks behind itself', async ({page}) => {
    await demoWith(page, 'Os');
    await openMap(page);
    await expect(page.locator('#fold-plannerAll')).toBeAttached();
    await unfoldAll(page);
    await expect(strip(page), 'not for all areas').toHaveCount(0);

    await pickUnfolded(page);
    await expect(strip(page)).not.toBeChecked();
    await expect(settings(page)).toContainText('The mower turns around here as usual.');
    await expect(settings(page)).not.toContainText(BLIND);

    await strip(page).click();
    await expect(strip(page)).toBeChecked();
    await expect(settings(page)).toContainText('This area sets itself: Narrow strip: on');
    await expect(settings(page)).toContainText('The mower drives in forward while mowing');
    await expect(settings(page)).toContainText(BLIND);
    await expect(settings(page)).not.toContainText('You can change that.');
    await expect(settings(page)).toContainText('from the mower');

    await demoFlagNow(page, 'mowbiteDemoRearWatch', 'watching');
    await expect(settings(page)).not.toContainText(BLIND);
    await expect(settings(page)).toContainText('While backing out, it looks behind itself');

    await demoFlagNow(page, 'mowbiteDemoRearWatch', 'off');
    await expect(settings(page)).toContainText(BLIND);
    await expect(settings(page)).toContainText('You can change that.');
    await expect(settings(page).getByRole('link', {name: 'Settings › Mower › Obstacles'})).toHaveAttribute('href', /^\/settings\/?#obstacles$/);

    await settings(page).getByRole('button', {name: 'Same as all areas'}).click();
    await expect(strip(page)).not.toBeChecked();
    await expect(settings(page)).not.toContainText(BLIND);
  });

  test('an area the planner has no plan for says why, without an estimate', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoStripRefused', 'STRIP_TOO_LONG');
    await openMap(page);
    await pickUnfolded(page);
    await expect(settings(page)).toContainText('m to drive');
    await strip(page).click();
    await expect(settings(page)).toContainText(`The area is longer than 30 m. ${NOT_MOWED}`);
    await expect(settings(page)).toContainText('No mowing plan, "Narrow strip" doesn\'t work here.');
    for (const gone of ['m to drive', 'show mowing plan', 'estimate', 'Save the plan as a file', BLIND]) await expect(settings(page)).not.toContainText(gone);

    await strip(page).click();
    await expect(settings(page)).toContainText('m to drive');
    await expect(settings(page)).not.toContainText(NOT_MOWED);
  });

  test('it is locked until the planner has the mower dimensions', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoPlannerSet', {robot_width: null});
    await openMap(page);
    await pickUnfolded(page);
    await expect(strip(page)).toBeDisabled();
    await expect(settings(page)).toContainText('The mower dimensions are missing. Enter them under "Mower dimensions".');
  });

  test('OpenMower has none, an area that is one can still be switched off', async ({page}) => {
    await openMap(page);
    await pickUnfolded(page);
    await expect(settings(page)).toContainText('Collision check');
    await expect(strip(page)).toHaveCount(0);

    // from another phone, every mowing area
    const map = await demoHas<MowerMap>(page, 'map/json');
    await demoCall(page, 'map.replace', [{...map, areas: map.areas.map((a) => (a.properties.type === 'mow' ? {...a, properties: {...a.properties, planner: {drive: 'strip'}}} : a))}]);
    await expect(strip(page)).toBeChecked();
    await expect(settings(page)).toContainText(`This mower can't do this right now. ${NOT_MOWED}`);
    await strip(page).click();
    await expect(strip(page)).toHaveCount(0);
    await expect(settings(page)).not.toContainText(NOT_MOWED);
  });
});
