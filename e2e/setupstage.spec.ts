import type {Locator, Page} from '@playwright/test';
import {demoEmergency, demoFlag, demoNoJob, demoWith, expect, model3d, needsChip, stepsStay, test, WITH_CHIP} from './app';

// the 3D stage over the steps of the sizes
test.use(WITH_CHIP);
const step = (page: Page, id: string) => page.locator(`[data-step="${id}"]`);

test('the disc has it over its question, green once saved', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup', 'Geometry', 'Discs', 'SizeSteps');
  await page.goto('/setup/?step=disc');
  await needsChip(page);
  await demoNoJob(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  await expect(stage).toHaveAttribute('data-scene', 'disc');
  const s = step(page, 'disc');
  const [over, title] = [await stage.boundingBox(), await s.getByRole('heading', {name: 'Blade disc'}).boundingBox()];
  if ((page.viewportSize()?.width ?? 0) < 900) expect(over!.y + over!.height).toBeLessThanOrEqual(title!.y);
  await s.getByRole('radio', {name: 'Small 22 cm'}).click();
  await expect(stage).not.toHaveAttribute('data-saved');
  await s.getByRole('button', {name: 'Continue'}).click();
  await expect(stage).toHaveAttribute('data-saved', 'true');
});

test('the wheels have it over their question, green once saved', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup', 'Geometry', 'WheelSets', 'SizeSteps');
  await page.goto('/setup/?step=wheel_set');
  await needsChip(page);
  await demoNoJob(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  await expect(stage).toHaveAttribute('data-scene', 'wheel_set');
  const s = step(page, 'wheel_set');
  const [over, title] = [await stage.boundingBox(), await s.getByRole('heading', {name: 'Wheel set'}).boundingBox()];
  if ((page.viewportSize()?.width ?? 0) < 900) expect(over!.y + over!.height).toBeLessThanOrEqual(title!.y);
  await s.getByRole('radio', {name: 'New wheels'}).click();
  await expect(stage).not.toHaveAttribute('data-saved');
  await s.getByRole('button', {name: 'Continue'}).click();
  await expect(stage).toHaveAttribute('data-saved', 'true');
});

test('stays in view with the field typed in over the keyboard', async ({page}) => {
  test.skip((page.viewportSize()?.width ?? 0) > 900, 'a phone has a keyboard over the page');
  await demoWith(page, 'Os', 'Setup', 'Geometry', 'SizeSteps');
  await page.goto('/setup/?step=dimensions');
  await needsChip(page);
  const s = step(page, 'dimensions');
  await s.locator('select').selectOption({index: 0});
  await expect(model3d(page)).toHaveAttribute('data-model3d', 'ready');
  const last = s.locator('input[inputmode="decimal"]').last();
  await last.focus();
  const {width, height} = page.viewportSize()!;
  await page.setViewportSize({width, height: Math.round(height * 0.6)});
  await expect(page.locator('[data-typing]')).toHaveCount(1);
  await expect(model3d(page)).toBeInViewport({ratio: 0.99});
  await expect(last).toBeInViewport({ratio: 0.99});
  await page.setViewportSize({width, height});
  await expect(page.locator('[data-typing]')).toHaveCount(0);
});

test('stays while the steps on it change, and has each in the color of its state', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoFlag(page, 'mowbiteDemoSetupFail', 'fix');
  await demoWith(page, 'Os', 'Setup');
  await page.goto('/setup/?step=correction');
  await needsChip(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  const height = async () => (await stage.boundingBox())!.height;
  const [canvas, high] = [await stage.locator('canvas').first().elementHandle(), await height()];
  const same = () => stage.locator('canvas').first().evaluate((el, was) => el === was, canvas);
  const s = step(page, 'correction');
  await s.getByRole('radio', {name: /NTRIP/}).check();
  await expect(stage).not.toHaveAttribute('data-saved');
  await s.getByRole('button', {name: 'Save'}).click();
  await expect(stage).toHaveAttribute('data-saved', 'true');
  const goTo = (id: string) => page.evaluate((to) => (window as unknown as {next: {router: {push: (to: string) => void}}}).next.router.push(`/setup/?step=${to}`), id);

  await goTo('fix');
  const fix = step(page, 'fix');
  await expect(stage).toHaveAttribute('data-scene', 'fix');
  await expect(stage).not.toHaveAttribute('data-saved');
  await fix.getByRole('button', {name: 'Start'}).click();
  await expect(fix).toHaveAttribute('data-state', 'failed');
  await expect(stage).not.toHaveAttribute('data-saved');
  await fix.getByRole('button', {name: 'Repeat'}).click();
  await expect(stage).toHaveAttribute('data-saved', 'true');

  await goTo('board');
  await expect(stage).toHaveAttribute('data-scene', 'board');
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  expect(await same()).toBe(true);
  expect(await height()).toBeCloseTo(high, 0);
});

test('is in view again once the access to the corrections is saved under it', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoFlag(page, 'mowbiteDemoNtripList', 'none');
  await demoWith(page, 'Os', 'Setup', 'Ntrip');
  await page.goto('/setup/?step=ntrip');
  await needsChip(page);
  await demoNoJob(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  const s = step(page, 'ntrip');
  await s.getByRole('button', {name: 'Change'}).click();
  const save = s.getByRole('button', {name: 'Save'});
  await save.evaluate((el) => el.scrollIntoView({block: 'start'}));
  await expect(stage).not.toBeInViewport({ratio: 0.99});
  await save.click();
  await expect(stage).toHaveAttribute('data-saved', 'true');
  await expect(stage).toBeInViewport({ratio: 0.99});
});

test('an emergency stop takes its place until it is reset', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup');
  await page.goto('/setup/?step=board');
  await needsChip(page);
  const stage = model3d(page);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  await demoEmergency(page, ['STOP']);
  const s = step(page, 'board');
  await expect(s.getByRole('alert')).toContainText('The emergency stop is still on.');
  await expect(stage).toHaveCount(0);
  await s.getByRole('button', {name: 'Reset emergency stop'}).click();
  await expect(s.getByRole('alert')).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
});

test('without a graphics chip a step has its drawing', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup');
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) {
      return /webgl/.test(kind) ? null : (get as (...a: unknown[]) => unknown).call(this, kind, ...more);
    } as typeof get;
  });
  await page.goto('/setup/?step=board');
  await expect(step(page, 'board').locator('[data-symbol="board"]')).toBeVisible();
  await expect(model3d(page)).toHaveCount(0);
  await page.goto('/setup/?step=platform');
  await expect(step(page, 'platform').locator('[data-platform="yardforce_nx60i"] [data-picture="nx100"]')).toBeVisible();
});

// a step under way: its points ticked
const begin = async (page: Page, id: string) => {
  await step(page, id).getByRole('button', {name: /^(Start|Repeat)$/}).click();
  const sheet = page.getByRole('dialog');
  for (const box of await sheet.getByRole('checkbox').all()) await box.check();
  await sheet.getByRole('button').last().click();
  await expect(sheet).toHaveCount(0);
};
const waiting = (page: Page, id: string) => step(page, id).locator('li[data-state="waiting"]');
const goTo = async (page: Page, id: string) => {
  await page.locator('main[data-view]').dispatchEvent('pointerdown');
  await page.evaluate((to) => (window as unknown as {next: {router: {push: (to: string) => void}}}).next.router.push(`/setup/?step=${to}`), id);
  await expect(step(page, id)).toBeVisible();
};
const stopReset = async (page: Page, id: string) => {
  const reset = step(page, id).getByRole('button', {name: 'Reset emergency stop'});
  await reset.click();
  await expect(reset).toHaveCount(0);
};
// STOP and lifting passed, as the steps that turn something need them
const inputsPassed = async (page: Page) => {
  await goTo(page, 'stop');
  await step(page, 'stop').getByRole('button', {name: 'Start'}).click();
  await demoEmergency(page, ['STOP']);
  await stopReset(page, 'stop');
  await demoEmergency(page, ['STOP']);
  await expect(step(page, 'stop')).toHaveAttribute('data-state', 'ok');
  await goTo(page, 'lift');
  await step(page, 'lift').getByRole('button', {name: 'Start'}).click();
  await demoEmergency(page, ['LIFT']);
  await expect(step(page, 'lift')).toHaveAttribute('data-state', 'ok');
};
// on a phone the stage and what's to do under it are in view at once, over the buttons (measured in one go: a page that draws
// is slow to answer, and a part only waits for some seconds)
const inOneView = async (under: Locator) => {
  const {stage, todo, bar} = await under.evaluate((el) => {
    const box = (e: Element) => e.getBoundingClientRect().toJSON() as DOMRect;
    const seen = <T extends Element>(q: string) => [...document.querySelectorAll<T>(q)].filter((e) => e.checkVisibility());
    const cancel = seen<HTMLButtonElement>('button').findLast((b) => b.textContent === 'Cancel')!;
    return {stage: box(seen('[data-model3d]')[0]), todo: box(el), bar: innerWidth < 900 ? box(cancel) : null};
  });
  expect(stage.top).toBeGreaterThanOrEqual(0);
  expect(todo.bottom).toBeLessThanOrEqual(bar?.top ?? under.page().viewportSize()!.height);
  if (bar) expect(stage.bottom).toBeLessThanOrEqual(todo.top);
};

test('the wheels turn on it, and it says nothing of the one asked for', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup');
  await page.goto('/setup/?step=wheels');
  await needsChip(page);
  await inputsPassed(page);
  await goTo(page, 'wheels');
  await stopReset(page, 'wheels');
  const [s, stage] = [step(page, 'wheels'), model3d(page)];
  await expect(stage).toHaveAttribute('data-model3d', 'ready');
  await expect(stage).toHaveAttribute('data-scene', 'wheels');
  const frame = page.locator('[data-kind="wheels"]');

  const asks = s.locator('[data-question="wheel"]');
  await begin(page, 'wheels');
  await expect(frame).toContainText('Part 1 of 5');
  await asks.getByRole('button', {name: 'Left wheel'}).click({timeout: 15000});
  await expect(s).toHaveAttribute('data-state', 'failed');
  await expect(stage).not.toHaveAttribute('data-saved');

  await begin(page, 'wheels');
  await expect(asks).toBeVisible({timeout: 15000});
  await expect(frame).toContainText('Part 5 of 5');
  await expect(async () => inOneView(asks)).toPass({timeout: 15000});
  // neither in the page nor for a screen reader
  const said = await frame.evaluate((el) => [el, ...el.querySelectorAll('*')].map((e) => [...e.attributes].map((a) => a.value).join(' ')).join(' ') + el.textContent);
  expect(said).not.toMatch(/left|right/i);
  await expect(stage).not.toHaveAttribute('data-saved');
  await asks.getByRole('button', {name: 'Right wheel'}).click();
  await expect(stage).toHaveAttribute('data-saved', 'true');
});

test('the blade has what to do in view with it, and its result over the long help', async ({page}) => {
  test.slow();
  await demoFlag(page, 'mowbiteDemoSetupFail', 'blade');
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup');
  await page.goto('/setup/?step=blade');
  await needsChip(page);
  await inputsPassed(page);
  await goTo(page, 'blade');
  await stopReset(page, 'blade');
  const [s, stage] = [step(page, 'blade'), model3d(page)];
  // allowed first, with a restart
  await begin(page, 'blade');
  await expect(s.getByText('MowBite OS is restarting')).toBeVisible();
  await expect(s.getByText('MowBite OS is restarting')).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-scene', 'blade');
  const asks = s.locator('[data-question="go_on"]');
  const run = async () => {
    await begin(page, 'blade');
    for (const [part, reason] of [['Press STOP', 'STOP'], ['Lift', 'LIFT'], ['Bumper', 'COLLISION']]) {
      await expect(waiting(page, 'blade')).toContainText(part, {timeout: 15000});
      await expect(stage).toHaveAttribute('data-model3d', 'ready');
      await expect(async () => inOneView(waiting(page, 'blade'))).toPass({timeout: 3000});
      await demoEmergency(page, [reason]);
      await expect(waiting(page, 'blade')).toContainText(/now (let go|put it down)/);
      // the stop belongs to the step, the stage stays
      await expect(s.getByRole('alert')).toHaveCount(0);
      await expect(stage).toHaveAttribute('data-model3d', 'ready');
      if (reason === 'COLLISION') break;
      await expect(asks).toBeVisible();
      await expect(async () => inOneView(asks)).toPass({timeout: 3000});
      // (a click by the mouse would scroll the page itself while the question still moves in)
      await asks.getByRole('button', {name: 'Go on'}).dispatchEvent('click');
    }
  };
  const at = async (l: Locator) => (await l.boundingBox())!.y;
  const overHelp = async (said: string) => {
    const [title, verdict, help] = [await at(s.getByRole('heading', {name: 'Blade'})), await at(s.getByText(said, {exact: true}).first()), await at(s.getByText('The blade disc is off.'))];
    expect([title < verdict, verdict < help]).toEqual([true, true]);
  };
  await run();
  await expect(s).toHaveAttribute('data-state', 'failed');
  await overHelp('Not passed');
  await run();
  await expect(stage).toHaveAttribute('data-saved', 'true');
  await overHelp('Passed');
});

test('is in view once a check that plays on it alone starts', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoWith(page, 'Os', 'Setup');
  await page.setViewportSize({width: page.viewportSize()!.width, height: 560});
  await page.goto('/setup/?step=board');
  await needsChip(page);
  await expect(model3d(page)).toHaveAttribute('data-model3d', 'ready');
  const s = step(page, 'board');
  await page.evaluate(() => window.scrollTo({top: document.documentElement.scrollHeight, behavior: 'instant'}));
  await expect(model3d(page)).not.toBeInViewport({ratio: 0.9});
  await s.getByRole('button', {name: /^(Start|Repeat)$/}).click();
  await expect(model3d(page)).toBeInViewport({ratio: 0.99});
});

test('the stops of the measurement while the wheels turn each have their own picture', async ({page}) => {
  test.setTimeout(240_000);
  await stepsStay(page);
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoFlag(page, 'mowbiteDemoFirmware', 'none');
  await demoWith(page, 'Os', 'Setup');
  await page.goto('/setup/?step=fw_link');
  await needsChip(page);
  const stage = model3d(page);
  // plays the owner: what the running step asks for
  const play = async (id: string, seen = async () => {}) => {
    const s = step(page, id);
    const button = (name: string | RegExp) => s.getByRole('button', {name});
    if (await button('Reset emergency stop').isVisible()) await button('Reset emergency stop').click();
    await button(/^(Start|Repeat)$/).click();
    const sheet = page.getByRole('dialog');
    await expect(async () => expect((await sheet.count()) || (await s.getAttribute('data-state')) !== 'open').toBeTruthy()).toPass();
    if (await sheet.count()) {
      for (const box of await sheet.getByRole('checkbox').all()) await box.check();
      await sheet.getByRole('button').last().click();
    }
    await expect(s).toHaveAttribute('data-state', /running|ok/);
    await seen();
    while ((await s.getAttribute('data-state')) === 'running') {
      if (await button('Reset emergency stop').isVisible()) await button('Reset emergency stop').click();
      else if (await button('Right wheel').isVisible()) await button('Right wheel').click();
      else if (await button('Go on').isVisible()) await button('Go on').click();
      else if (id !== 'fw_latch') {
        // (gone again any moment)
        const text = (await waiting(page, id).allInnerTexts()).join();
        const reason = /now (let go|put it down)/.test(text) ? null : /STOP/.test(text) ? 'STOP' : /Lift/.test(text) ? 'LIFT' : /Bumper/.test(text) ? 'COLLISION' : null;
        if (reason) await demoEmergency(page, [reason]);
      }
      await page.waitForTimeout(200);
    }
    await expect(s).toHaveAttribute('data-state', 'ok');
  };
  // the first start allows the blade and restarts
  await begin(page, 'fw_link');
  await expect(step(page, 'fw_link').getByText('MowBite OS is restarting')).toBeVisible();
  await expect(step(page, 'fw_link').getByText('MowBite OS is restarting')).toHaveCount(0);
  const PICTURES: Record<string, string> = {fw_link: 'link', fw_latch: 'latch', fw_setpoint: 'setpoint', fw_wheels: 'wheels', fw_stop_moving: 'stop_moving', fw_no_command: 'no_command', fw_silence: 'silence', fw_driver_end: 'driver_end'};
  for (const id of ['fw_link', 'fw_stop', 'fw_lift', 'fw_bumper', 'fw_latch', 'fw_wheels', 'fw_stop_moving', 'fw_no_command', 'fw_silence', 'fw_setpoint', 'fw_driver_end']) {
    await goTo(page, id);
    const scene = PICTURES[id];
    if (!scene) await expect(page.locator('[data-scene]')).toHaveCount(0);
    await play(id, async () => {
      if (!scene) return;
      await expect(stage).toHaveAttribute('data-scene', scene);
      await expect(stage).not.toHaveAttribute('data-saved');
    });
    if (scene) await expect(stage).toHaveAttribute('data-saved', 'true');
  }
});
