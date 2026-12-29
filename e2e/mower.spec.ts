import {
  bladeOn,
  demoAction,
  demoAround,
  demoCall,
  demoDocked,
  demoDrive,
  demoDrop,
  demoEmergency,
  demoFlag,
  demoFlagNow,
  demoHas,
  demoRefuseReset,
  demoStick,
  demoWith,
  expect,
  layoutNow,
  moved,
  recordStation,
  SIM,
  tab,
  test,
} from './app';
import type {Locator, Page} from '@playwright/test';
import de from '@/lib/i18n/de';
import {length} from '@/lib/planProgress';

const state = async (page: Page) => (await demoHas<{current_state: string}>(page, 'robot_state/json')).current_state;

// pause turns into continue under the finger: a second tap right after mustn't take the pause back
test('pause and continue, a quick second tap on pause does nothing', async ({page}) => {
  await page.goto('/');
  // the demo mower is out mowing when it opens
  await expect.poll(() => state(page)).toBe('MOWING');
  const pause = page.getByRole('button', {name: 'Pause', exact: true});
  await pause.dblclick();
  const go = page.getByRole('button', {name: 'Continue', exact: true});
  await expect(go).toBeVisible();
  await expect(go).toBeDisabled();
  await expect.poll(() => state(page)).toBe('PAUSED');
  // a moment later it takes taps again
  await expect(go).toBeEnabled();
  expect(await state(page)).toBe('PAUSED');
  await go.click();
  await expect.poll(() => state(page)).toBe('MOWING');
  await expect(pause).toBeVisible();
});

// the actions come retained, once: the overview needs them too when the app was opened on a page without buttons
for (const from of ['/activity/', '/sensors/'])
  test(`the overview has its buttons when the app was opened on ${from}`, async ({page}) => {
    test.skip(SIM, 'the demo mower only');
    await page.goto(from);
    await page.waitForFunction(() => 'mowbiteDemo' in window);
    await tab(page, '/').click();
    await expect(page.getByRole('button', {name: 'Pause', exact: true})).toBeVisible();
  });

// the blade in recording mode (mowing by hand): off when it's switched off, and when the phone is put away
test('the blade in recording mode goes off with its button and when the phone is put away', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  const on = page.locator('button:visible', {hasText: 'Blade on'});
  const off = page.locator('button:visible', {hasText: 'Blade off'});
  const turning = page.getByRole('button', {name: 'Blade running · Show the hint'});
  // both at their own place, off tappable whenever connected, also while it's off
  await expect(off).toBeEnabled();
  // one tap only asks
  await on.click();
  await expect(on).toHaveText('Sure? Blade on');
  await expect(turning).toBeHidden();
  await page.waitForTimeout(700);
  await on.click();
  await expect(turning).toBeVisible();
  // off goes at once, on stays held back for a moment after it
  await off.click();
  await expect(turning).toBeHidden();
  await expect(on).toBeDisabled();
  await expect(on).toBeEnabled();
  await bladeOn(page);
  await expect(turning).toBeVisible();
  const away = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', {configurable: true, get: () => hidden});
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await away(true);
  await away(false);
  await expect(turning).toBeHidden();
  await expect(on).toBeEnabled();
});

const pose = async (page: Page) => (await demoHas<{pose: {x: number; y: number}}>(page, 'robot_state/json')).pose;
// the stick's pad (a module's class names end in its own name, the rest is a hash)
const stick = (page: Page) => page.locator('[class*="_pad"]:has([class*="_knob"])');
// the stick of the upright layout held forward
async function holdStick(page: Page) {
  const box = (await stick(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 8, {steps: 4});
}

// a second finger on Sideways while the stick is held: the stick is gone from under the first one, the mower stops anyway
test('the mower stops when the layout changes under a held stick', async ({page, isMobile}) => {
  test.skip(!isMobile, 'Sideways is on phones');
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await holdStick(page);
  const from = await pose(page);
  await expect.poll(async () => Math.hypot((await pose(page)).x - from.x, (await pose(page)).y - from.y)).toBeGreaterThan(0.05);
  await page.getByRole('button', {name: 'Landscape', exact: true}).dispatchEvent('click');
  await page.mouse.up();
  await expect(page.getByRole('button', {name: 'Portrait'})).toBeVisible();
  // the wheels stop a second after the last command
  await page.waitForTimeout(1500);
  const stopped = await pose(page);
  await page.waitForTimeout(1500);
  const later = await pose(page);
  expect(Math.hypot(later.x - stopped.x, later.y - stopped.y)).toBeLessThan(0.01);
});

// the top step is the mower's: a Tron goes 0.55 m/s and turns 0.7 rad/s at most (MowBite OS cuts off what's over),
// OpenMower 0.50 and 1.5
for (const [who, platform, top, turn] of [
  ['a Tron', 'airseekers_tron', 0.55, 0.7],
  ['OpenMower', '', 0.5, 1.5],
] as const)
  test(`full stick at the top step on ${who}`, async ({page}) => {
    if (platform) {
      await demoWith(page, 'Os');
      await demoFlag(page, 'mowbiteDemoPlatform', platform);
    }
    await page.goto('/record/');
    await demoDocked(page);
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    const steps = page.getByRole('group', {name: 'Speed m/s'}).getByRole('button');
    await expect(steps).toHaveText(['0.15', '0.25', '0.35', top.toFixed(2)]);
    await steps.last().click();
    const box = (await stick(page).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, box.y + 8, {steps: 4});
    await expect.poll(async () => (await demoStick(page)).vx).toBeCloseTo(top, 3);
    await page.mouse.move(box.x + box.width - 8, y, {steps: 8});
    await expect.poll(async () => (await demoStick(page)).vz).toBeCloseTo(-turn, 3);
    await page.mouse.up();
    await expect.poll(async () => (await demoStick(page)).vx).toBe(0);
  });

// the same with a second finger on the docking station's guide, there and back: the first one is on a new stick then
test('the mower stops when the docking station guide opens or closes under a held stick', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  for (const name of ['Record the dock again', 'Cancel']) {
    await holdStick(page);
    const from = await pose(page);
    await expect.poll(async () => Math.hypot((await pose(page)).x - from.x, (await pose(page)).y - from.y)).toBeGreaterThan(0.05);
    await page.getByRole('button', {name, exact: true}).dispatchEvent('click');
    // still held and moved on the new stick, which doesn't take it: the wheels stop a second after the last command
    const box = (await stick(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 16, {steps: 2});
    await page.waitForTimeout(1500);
    const stopped = await pose(page);
    await page.waitForTimeout(1500);
    const later = await pose(page);
    expect(Math.hypot(later.x - stopped.x, later.y - stopped.y)).toBeLessThan(0.01);
    await page.mouse.up();
  }
});

// on OpenMower an emergency stop holds recording where it is: reset on the page, what's recorded stays
test('an emergency stop while recording is reset on the record page', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await demoEmergency(page);
  const reset = page.locator('button:visible', {hasText: 'Reset emergency stop'});
  await expect(page.getByText('Free the mower, then reset the emergency stop so it can drive again.')).toBeVisible();
  await reset.click();
  await expect(reset).toBeHidden();
  await expect(stick(page)).toBeVisible();
  expect(await state(page)).toBe('AREA_RECORDING');
});

// the reset button takes the stick's place once the emergency stop comes: a tap meant for the stick mustn't reset it
test('an emergency stop on the record page holds its reset a moment', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await expect(stick(page)).toBeVisible();
  await demoEmergency(page);
  const reset = page.locator('button:visible', {hasText: 'Reset emergency stop'});
  await expect(reset).toBeDisabled();
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(reset).toBeHidden();
});

// the connection lost in an emergency stop on the record page: over its box why its buttons are grey, its words stay,
// the gps line doesn't show the last values as now. upright and sideways on a phone
for (const [width, height] of [
  [412, 839],
  [740, 360],
])
  test.describe(() => {
    test.use({viewport: {width, height}});
    test(`an emergency stop on the record page without the connection says so, ${width}×${height}`, async ({page, isMobile}) => {
      test.skip(SIM, 'the demo mower only');
      test.skip(height < 500 && !isMobile, 'sideways on a phone');
      const upright = height > width;
      const gps = page.locator('span:visible', {hasText: /^GPS · /});
      await page.goto('/record/');
      await demoDocked(page);
      await page.getByRole('button', {name: 'Start recording mode'}).click();
      if (upright) await expect(gps).toHaveCount(1);
      await demoEmergency(page);
      const reset = page.locator('button:visible', {hasText: 'Reset emergency stop'});
      await expect(reset).toBeEnabled();
      await demoDrop(page);
      await expect(page.getByText("No connection to the mower, the buttons work again once it's back.")).toBeVisible();
      await expect(page.getByText('Free the mower, then reset the emergency stop so it can drive again.')).toBeVisible();
      await expect(reset).toBeDisabled();
      await expect(gps).toHaveCount(0);
      if (upright) await expect(page.getByText(/^Connection lost, last data at /)).toBeVisible();
      await page.evaluate(() => scrollTo(0, 0));
      const now = await layoutNow(page);
      expect.soft(now.covered, 'buttons not on top').toEqual([]);
      expect.soft(now.cut, 'buttons not whole on the screen').toEqual([]);
      if (now.belowTop !== null) expect.soft(now.belowTop, 'room under the bar at the top').toBeGreaterThanOrEqual(8);
    });
  });

// the connection lost while the blade turns: only the wheels stop by themselves then. without the blade it says so as ever
for (const [width, height] of [
  [412, 839],
  [740, 360],
])
  test.describe(() => {
    test.use({viewport: {width, height}});
    test(`without the connection it says that the blade may keep turning, ${width}×${height}`, async ({page, isMobile}) => {
      test.skip(SIM, 'the demo mower only');
      test.skip(height < 500 && !isMobile, 'sideways on a phone');
      const wheels = page.getByText('No connection to the mower, it stops by itself.');
      const blade = page.getByText('No connection! The wheels stop, but the blade may keep turning. Press STOP on the mower now.');
      for (const on of [false, true]) {
        await page.goto('/record/');
        await demoDocked(page);
        await expect(page.getByText('Keep the mower in sight. The wheels stop when you let go, switch apps or lose the connection, but the blade may keep turning. In an emergency, always press STOP on the mower.')).toBeVisible();
        await page.getByRole('button', {name: 'Start recording mode'}).click();
        if (on) await bladeOn(page);
        await demoDrop(page);
        await expect(on ? blade : wheels).toBeInViewport();
        await expect(on ? wheels : blade).toHaveCount(0);
      }
    });
  });

// the container switches the blade off once it doesn't hear the app that switched it on: said here until the next start
for (const [width, height] of [
  [412, 839],
  [740, 360],
])
  test.describe(() => {
    test.use({viewport: {width, height}});
    test(`the blade stays on while the app is heard and goes off without it, ${width}×${height}`, async ({page, isMobile}) => {
      test.skip(SIM, 'the demo mower only');
      test.skip(height < 500 && !isMobile, 'sideways on a phone');
      const said = page.getByText('Blade turned off for safety: the connection to the app was gone for more than 6 seconds. Turn it on again to go on mowing.');
      await page.goto('/record/');
      await demoDocked(page);
      await page.getByRole('button', {name: 'Start recording mode'}).click();
      await bladeOn(page);
      await page.waitForTimeout(8000);
      expect(await bladeFlag(page)).toBe(true);
      await demoFlagNow(page, 'mowbiteDemoKeepLost', true);
      await expect.poll(() => bladeFlag(page)).toBe(false);
      await expect(said).toBeInViewport();
      const now = await layoutNow(page);
      expect.soft(now.covered, 'buttons not on top').toEqual([]);
      expect.soft(now.cut, 'buttons not whole on the screen').toEqual([]);
      await page.screenshot({path: test.info().outputPath('taken.png')});
      await demoFlagNow(page, 'mowbiteDemoKeepLost', false);
      await bladeOn(page);
      await expect(said).toHaveCount(0);
      // switched off from here: nothing to say
      await page.locator('button:visible', {hasText: 'Blade off'}).first().click();
      await expect.poll(() => bladeFlag(page)).toBe(false);
      await page.waitForTimeout(1000);
      await expect(said).toHaveCount(0);
    });
  });

// MowBite OS has no blade while recording: the mower as a whole stops
test('the recording page of MowBite OS says that it stops, nothing of a blade', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await demoFlag(page, 'mowbiteDemoOs', true);
  await page.goto('/record/');
  await demoDocked(page);
  await expect(page.getByText('Keep the mower in sight. It stops as soon as you let go of the joystick, switch apps or lose the connection.')).toBeVisible();
  await expect(page.getByText(/the blade may keep turning/)).toHaveCount(0);
});

// the stick takes the reset button's place once the emergency stop is let go: a second tap meant for the reset mustn't
// drive, also not when it's held on
test('after an emergency reset on the record page the stick waits a moment', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  // when the reset was tapped and when the stick was pressed, by the page's clock, and whether it showed as off then
  await page.evaluate(() => {
    const at: Record<string, number> = ((window as unknown as {tapAt: Record<string, number>}).tapAt = {});
    for (const type of ['click', 'pointerdown']) document.addEventListener(type, () => (at[type] = performance.now()), true);
    const off = (e: Event) => ((e.target as Element).closest('[class*="_pad"]')?.matches('[class*="_off"]') ? 1 : 0);
    document.addEventListener('pointerdown', (e) => (at.off = off(e)), true);
  });
  let from = await pose(page);
  // only a press within the second it waits tells: a busy pc can be late for it, then once more
  for (let late = 0; ; late++) {
    await demoEmergency(page);
    await page.locator('button:visible', {hasText: 'Reset emergency stop'}).click();
    const box = (await stick(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 8);
    await page.mouse.down();
    const at = await page.evaluate(() => (window as unknown as {tapAt: Record<string, number>}).tapAt);
    // held past the second and moved on
    await page.waitForTimeout(1300);
    await page.mouse.move(box.x + box.width / 2, box.y + 16, {steps: 2});
    await page.waitForTimeout(600);
    await page.mouse.up();
    if (at.pointerdown - at.click < 1000) {
      expect(at.off, 'the stick shows as off while it waits').toBe(1);
      break;
    }
    expect(late, 'the press came too late every time').toBeLessThan(2);
    from = await pose(page);
  }
  const still = await pose(page);
  expect(Math.hypot(still.x - from.x, still.y - from.y)).toBeLessThan(0.01);
  // a moment later it drives again
  await holdStick(page);
  await expect.poll(async () => Math.hypot((await pose(page)).x - from.x, (await pose(page)).y - from.y)).toBeGreaterThan(0.05);
  await page.mouse.up();
});

// a block ends a press: a pad held through an emergency stop and its reset doesn't drive on, only one pressed anew
test('a pad held through an emergency stop drives again only once pressed anew', async ({page, isMobile}) => {
  test.skip(!isMobile, 'Sideways is on phones');
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await page.getByRole('button', {name: 'Landscape', exact: true}).click();
  // forward and back, drawn turned: the finger to the right is forward
  const box = (await page.locator('[class*="_pad"]:has([class*="_grip"])').first().boundingBox())!;
  const hold = async () => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, {steps: 4});
  };
  const moved = async (from: {x: number; y: number}) => {
    const now = await pose(page);
    return Math.hypot(now.x - from.x, now.y - from.y);
  };
  await hold();
  let from = await pose(page);
  await expect.poll(() => moved(from)).toBeGreaterThan(0.05);
  await demoEmergency(page);
  // reset with a second finger once it's let, the first one stays and moves on past the second it waits
  const reset = page.locator('button:visible', {hasText: 'Reset emergency stop'});
  await expect(reset).toBeEnabled();
  await reset.dispatchEvent('click');
  await expect.poll(() => state(page)).toBe('AREA_RECORDING');
  await page.waitForTimeout(1300);
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, {steps: 2});
  // the wheels stop a second after the last command
  await page.waitForTimeout(1500);
  from = await pose(page);
  await page.waitForTimeout(1500);
  expect(await moved(from)).toBeLessThan(0.01);
  await page.mouse.up();
  await hold();
  await expect.poll(() => moved(from)).toBeGreaterThan(0.05);
  await page.mouse.up();
});

// the same on the overview: start comes where the reset button was
// the reset button takes the place of what was under the finger once the emergency stop comes: a tap meant for that
// mustn't reset it
test('an emergency stop on the overview holds its reset a moment', async ({page}) => {
  await page.goto('/');
  await demoDocked(page);
  await expect(page.getByRole('button', {name: 'Start', exact: true})).toBeVisible();
  await demoEmergency(page);
  const reset = page.getByRole('button', {name: 'Reset emergency stop'});
  await expect(reset).toBeDisabled();
  await expect(reset).toBeEnabled();
});

test('after an emergency reset start waits a moment', async ({page}) => {
  await page.goto('/');
  await demoDocked(page);
  await demoEmergency(page);
  const start = page.getByRole('button', {name: 'Start', exact: true});
  await expect(start).toBeHidden();
  // seen in the page itself: on a busy computer the lock can be over before it's looked at from here
  await page.evaluate(() => {
    const seen: [number, boolean][] = [];
    Object.assign(window, {startSeen: seen});
    new MutationObserver(() => {
      const b = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Start' && b.offsetParent);
      if (b && seen.at(-1)?.[1] !== b.disabled) seen.push([performance.now(), b.disabled]);
    }).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['disabled']});
  });
  await page.getByRole('button', {name: 'Reset emergency stop'}).click();
  await expect(start).toBeVisible();
  expect(await state(page)).toBe('IDLE');
  // a moment later it takes taps again
  await expect(start).toBeEnabled();
  const seen = await page.evaluate(() => (window as unknown as {startSeen: [number, boolean][]}).startSeen);
  expect(seen.map(([, locked]) => locked)).toEqual([true, false]);
  expect(seen[1][0] - seen[0][0]).toBeGreaterThan(900);
});

// the overview says why the emergency stop came (the ros log), and why MowBite OS didn't let go of it when it was reset:
// still tilted, until it stands level and the next reset goes through
test('an emergency stop says why, a reset turned down says why not', async ({page}) => {
  await page.goto('/');
  await demoDocked(page);
  await demoRefuseReset(page, {reason: 'STILL_TILTED', angle: 34.4, limit: 26, severity: 'warning', resume: 'user', message: 'still tilted by 34 deg'});
  await demoEmergency(page, ['TILT']);
  await expect(page.getByText('Tilted too far', {exact: true})).toBeVisible();
  const reset = page.getByRole('button', {name: 'Reset emergency stop'});
  await reset.click();
  await expect(page.getByText('Not reset: still tilted (34°, less than 26° needed)')).toBeVisible();
  await expect(page.getByText('Stand it level, then reset it again.')).toBeVisible();
  await demoRefuseReset(page, null);
  await reset.click();
  await expect(reset).toBeHidden();
  await expect(page.getByText(/^Not reset/)).toBeHidden();
});

// going home is held back for a moment after it too: the row comes up where the reset was
test('after the reset of an emergency stop neither continue nor going home is under the finger at once', async ({page}) => {
  await page.goto('/');
  const main = page.locator('main:visible');
  await expect(main.getByRole('button', {name: 'Pause', exact: true})).toBeEnabled();
  // (not by a tap, that would lock them too)
  await demoAction(page, 'mower_logic:mowing/pause');
  const row = ['Continue', 'Go home'].map((name) => main.getByRole('button', {name, exact: true}));
  await expect(row[1]).toBeEnabled();
  await demoEmergency(page, ['TILT']);
  await main.getByRole('button', {name: 'Reset emergency stop'}).click();
  for (const b of row) await expect(b).toBeDisabled();
  for (const b of row) await expect(b).toBeEnabled();
});

// a line without its second point drops the whole area on OpenMower: stop right after Record obstacle asks first
test('stop right after record obstacle asks before the area is lost', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  const button = (name: string) => page.locator('button:visible', {hasText: name}).first();
  await button('Record outline').click();
  await holdStick(page);
  await page.waitForTimeout(1500);
  await page.mouse.up();
  await button('Stop').click();
  await expect(button('Record obstacle')).toBeVisible();
  await button('Record obstacle').click();
  await button('Stop').click();
  const ask = page.getByRole('alertdialog', {name: 'Stop already?'});
  await expect(ask).toBeVisible();
  await ask.getByRole('button', {name: 'Keep recording'}).click();
  await expect(ask).toBeHidden();
  await expect(button('Stop')).toBeVisible();
  await button('Stop').click();
  await ask.getByRole('button', {name: 'Discard area'}).click();
  await expect(button('Record outline')).toBeVisible();
});

// discard area sits next to save: the first tap only asks
test('discard area takes a second tap', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  const button = (name: string) => page.locator('button:visible', {hasText: name}).first();
  await button('Record outline').click();
  await holdStick(page);
  await page.waitForTimeout(1500);
  await page.mouse.up();
  await button('Stop').click();
  await button('Discard area').click();
  await expect(button('Really discard?')).toBeVisible();
  await expect(button('Save as mowing area')).toBeVisible();
  await button('Really discard?').click();
  await expect(button('Record outline')).toBeVisible();
});

// the open line of the recording, its length in metres
const lineLength = async (page: Page) => {
  const overlay = await demoHas<{polygons: {poly: {x: number; y: number}[]; is_closed: number}[]}>(page, 'map_overlay/json');
  return length(overlay.polygons.find((p) => !p.is_closed)?.poly ?? []);
};

// MowBite OS's back button, the demo has its recording.undo behind a switch: the end of the line goes, the mower stays
// and auto points are off
test('back takes the end of the line away while the mower stays', async ({page}) => {
  await demoWith(page, 'Undo');
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  const button = (name: string) => page.locator('button:visible', {hasText: name}).first();
  await button('Record outline').click();
  await holdStick(page);
  await expect.poll(() => lineLength(page), {timeout: 15000}).toBeGreaterThan(1.5);
  await page.mouse.up();
  // the wheels stop a second after the last command
  await page.waitForTimeout(1500);
  const [before, at] = [await lineLength(page), await pose(page)];
  await button('Back 1 m').click();
  // auto points go off with it, the next one isn't set where the mower stands
  await expect(button('Auto points: off')).toBeVisible();
  await expect.poll(() => lineLength(page)).toBeLessThan(before - 0.9);
  expect(await lineLength(page)).toBeGreaterThan(before - 1.2);
  const now = await pose(page);
  expect(Math.hypot(now.x - at.x, now.y - at.y)).toBeLessThan(0.01);
  // no point left: nothing to take back
  await button('Back 1 m').click();
  await expect(button('Back 1 m')).toBeHidden();
  await expect(button('Stop')).toBeVisible();
});

// on MowBite OS points taken back lose the exact edge: said with why, and the outline thrown away and started again
// from where the mower stands
test('the exact edge lost while recording, the outline started again', async ({page}) => {
  await demoWith(page, 'Os', 'Undo');
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  const button = (name: string) => page.locator('button:visible', {hasText: name}).first();
  const lost = page.getByText(/^No exact edge any more/);
  await button('Record outline').click();
  await holdStick(page);
  await expect.poll(() => lineLength(page), {timeout: 15000}).toBeGreaterThan(1.5);
  await expect(lost).toHaveCount(0);
  await expect(button('Record again for the exact edge')).toBeHidden();
  await page.mouse.up();
  await page.waitForTimeout(1500);
  await button('Back 1 m').click();
  await expect(lost).toContainText('(recording interrupted)');
  await button('Record again for the exact edge').click();
  await page.waitForTimeout(700);
  await button('Sure? Discard the line and start again here').click();
  await expect.poll(() => lineLength(page)).toBeLessThan(0.2);
  await expect(button('Stop')).toBeVisible();
  await expect(button('Save as mowing area')).toBeHidden();
});

test('no back button on OpenMower', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  const button = (name: string) => page.locator('button:visible', {hasText: name}).first();
  await button('Record outline').click();
  await expect(button('Set point here').or(button('Auto points: on'))).toBeVisible();
  await expect(button('Back 1 m')).toBeHidden();
});

// saved is told once the map has the area
test('a saved area is told saved once it is in the map', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  const areas = async () => (await demoHas<{areas: unknown[]}>(page, 'map/json')).areas.length;
  const before = await areas();
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  const button = (name: string) => page.locator('button:visible', {hasText: name}).first();
  await button('Record outline').click();
  await holdStick(page);
  await page.waitForTimeout(1500);
  await page.mouse.up();
  await button('Stop').click();
  await button('Save as mowing area').click();
  await expect(page.getByText('Mowing area saved.').first()).toBeVisible();
  expect(await areas()).toBe(before + 1);
});

// a job the mower interrupted keeps the lanes of the old map, recording mode doesn't end it: an area recorded ends it
// once the mode is left, only switching the mode on and off leaves it
const offered = async (page: Page) =>
  (await demoHas<{action_id: string; enabled: number}[]>(page, 'actions/json')).find((a) => a.action_id === 'mower_logic:idle/reset_job')?.enabled;
const WAITING = 'An interrupted mow is waiting. Recording an area ends it, the next start plans on the new map.';

// the page left by a tab ends recording mode
async function leaveByTab(page: Page) {
  await tab(page, '/').click();
  await page.getByRole('alertdialog', {name: 'End recording mode?'}).getByRole('button', {name: 'End recording mode'}).click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => state(page)).toBe('IDLE');
}

test('an area recorded ends the interrupted job once recording mode is left', async ({page}) => {
  await page.goto('/record/');
  // sent home in the middle of its job
  await demoDocked(page);
  expect(await offered(page)).toBe(1);
  await expect(page.getByText(WAITING)).toBeVisible();
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  const button = (name: string) => page.locator('button:visible', {hasText: name}).first();
  // backwards out of the station, then an outline along two sides of a square
  await demoDrive(page, [
    [-0.4, 0, 3],
    [0, 0, 1],
  ]);
  await button('Record outline').click();
  await demoDrive(page, [
    [-0.4, 0, 3],
    [0, Math.PI / 4, 2],
    [0.4, 0, 3],
    [0, 0, 1],
  ]);
  await button('Stop').click();
  await button('Save as mowing area').click();
  await expect(page.getByText('Mowing area saved.').first()).toBeVisible();
  // the same way back onto the station (from elsewhere the demo drives home by itself, OpenMower stays idle there)
  await demoDrive(page, [
    [-0.4, 0, 3],
    [0, -Math.PI / 4, 2],
    [0.4, 0, 6],
    [0, 0, 1],
  ]);
  await leaveByTab(page);
  await expect.poll(() => offered(page)).toBe(0);
  await expect(page.getByRole('button', {name: 'Discard the interrupted mow'})).toBeHidden();
  // back on the record page (in the app, a reload would forget it): told until recording mode starts again
  await page.goBack();
  await expect(page).toHaveURL(/\/record\/?$/);
  await expect(page.getByText('The interrupted mow was planned on the old map, it ended with the recording. The next start plans on the new one.')).toBeVisible();
  await expect(page.getByText(WAITING)).toBeHidden();
});

test('switching recording mode on and off leaves the interrupted job', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  expect(await offered(page)).toBe(1);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await expect.poll(() => state(page)).toBe('AREA_RECORDING');
  await leaveByTab(page);
  // longer than a drop after the mode is waited for
  await page.waitForTimeout(11_000);
  expect(await offered(page)).toBe(1);
  await expect(page.getByRole('button', {name: 'Discard the interrupted mow'})).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/record\/?$/);
  await expect(page.getByText(WAITING)).toBeVisible();
});

// recording mode left on without its page (another phone, the back button): the overview leads back to it, and out of
// it while nothing would be lost
test('the overview in recording mode leads back to recording and out of it', async ({page}) => {
  await page.goto('/');
  await demoDocked(page);
  await demoAction(page, 'mower_logic:idle/start_area_recording');
  const back = page.getByRole('link', {name: 'Back to recording'});
  const end = page.getByRole('button', {name: 'Leave recording mode'});
  await expect(back).toBeVisible();
  await end.click();
  await expect.poll(() => state(page)).not.toBe('AREA_RECORDING');
  await expect(back).toBeHidden();
  await demoAction(page, 'mower_logic:idle/start_area_recording');
  // an outline being recorded: ending would lose it, only the way back is offered
  await demoAction(page, 'mower_logic:area_recording/start_recording');
  await expect(back).toBeVisible();
  await expect(end).toBeHidden();
  await back.click();
  await expect(page).toHaveURL(/\/record\/?$/);
  await expect(page.locator('button:visible', {hasText: 'Discard area'}).first()).toBeVisible();
});

// the station's guide has no blade buttons: asked for with the blade on, it switches it off first
test('the guide for the docking station opens with the blade off', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await bladeOn(page);
  const turning = page.getByRole('button', {name: 'Blade running · Show the hint'});
  await expect(turning).toBeVisible();
  await page.locator('button:visible', {hasText: /Record (the )?dock\b/}).first().click();
  await expect(page.getByText('it measures where it charges')).toBeVisible();
  await expect(turning).toBeHidden();
  expect((await demoHas<{action_id: string; enabled: number}[]>(page, 'actions/json')).find((a) => a.action_id.endsWith('stop_manual_mowing'))?.enabled).toBeFalsy();
});

// a float puts the station off by decimetres: it measures only with an rtk fix
test('the guide for the docking station waits for an rtk fix', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await demoAround(page, {accuracy: 0.12});
  await page.locator('button:visible', {hasText: /Record (the )?dock\b/}).first().click();
  const waiting = page.getByText('Waiting for an RTK fix');
  await expect(waiting).toBeVisible();
  await demoAround(page, {accuracy: 0.02});
  await expect(page.getByText('it measures where it charges')).toBeVisible();
  await expect(waiting).toBeHidden();
});

// with the blade turning a reload asks first: what the page sends while it unloads doesn't get out
test('a reload while the blade turns in recording mode asks first', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await bladeOn(page);
  await expect(page.getByRole('button', {name: 'Blade running · Show the hint'})).toBeVisible();
  const asked = new Promise<string>((done) =>
    page.once('dialog', (d) => {
      done(d.type());
      void d.dismiss();
    }),
  );
  void page.reload().catch(() => {});
  expect(await asked).toBe('beforeunload');
  await expect(page.getByRole('button', {name: 'Blade running · Show the hint'})).toBeVisible();
});

// OpenMower's flag for the blade of mowing by hand stays through an emergency stop: once that's reset it turns again
const bladeFlag = async (page: Page) =>
  !!(await demoHas<{action_id: string; enabled: number}[]>(page, 'actions/json')).find((a) => a.action_id.endsWith('stop_manual_mowing'))?.enabled;

test('after an emergency stop the blade goes off although the first ones get lost, also with the stop reset elsewhere', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await bladeOn(page);
  const turning = page.getByRole('button', {name: 'Blade running · Show the hint'});
  await expect(turning).toBeVisible();
  await demoFlagNow(page, 'mowbiteDemoBladeDeaf', 2);
  await demoEmergency(page);
  await page.waitForTimeout(500);
  await demoAction(page, 'mower_logic/reset_emergency');
  // on again, as the mower and the page have it, and held back until it's off
  expect(await bladeFlag(page)).toBe(true);
  await expect(turning).toBeVisible();
  await expect(page.locator('button:visible', {hasText: 'Blade on'})).toBeDisabled();
  await expect.poll(() => bladeFlag(page)).toBe(false);
  await expect(turning).toBeHidden();
  await expect(page.locator('button:visible', {hasText: 'Blade on'})).toBeEnabled();
});

// the emergency stop's reset as each stop has it: one that came with the blade only for after switching the mower off,
// plain and in two taps, any other at once
const RESET = {now: 'Reset emergency stop', later: 'Reset only after turning off', asking: 'Was the mower fully off? Then tap again'};
const resetButton = (page: Page) => page.locator('button:visible', {hasText: new RegExp(`^(${Object.values(RESET).join('|').replace('?', '\\?')})$`)});
const stopped = async (page: Page) => !!(await demoHas<{emergency: number}>(page, 'robot_state/json')).emergency;

// an emergency stop that came with the blade turning: its box says not to reset but to switch the mower off first, never
// how to reset it, also once the blade is off, until that stop is gone. one without the blade says how to go on
test('an emergency stop with the blade turning never says how to reset, also once the blade is off', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await bladeOn(page);
  const box = resetButton(page).locator('..');
  const goOn = 'Free the mower, then reset the emergency stop so it can drive again.';
  await demoEmergency(page);
  await expect(box).toContainText(AFTER_STOP);
  await expect(box).not.toContainText(goOn);
  await expect(box).not.toContainText('Or reset the emergency stop on the mower');
  // the off gets through
  await expect.poll(() => bladeFlag(page)).toBe(false);
  await page.waitForTimeout(500);
  await expect(box).toContainText(AFTER_STOP);
  await expect(box).not.toContainText(goOn);
  await demoAction(page, 'mower_logic/reset_emergency');
  await expect(box).toHaveCount(0);
  await demoEmergency(page);
  await expect(box).toContainText(goOn);
  await expect(box).not.toContainText(AFTER_STOP);
});

// its reset, never as inviting as that of any other stop: plain, for after switching off, the first tap only asks, the
// question goes again unanswered. another stop's reset goes at once
for (const where of ['/record/', '/'])
  test(`an emergency stop with the blade resets only in two taps, ${where}`, async ({page}) => {
    await page.goto('/record/');
    await demoDocked(page);
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    await bladeOn(page);
    await demoEmergency(page);
    await expect.poll(() => bladeFlag(page)).toBe(false);
    if (where === '/') {
      await tab(page, '/').click();
      await page.getByRole('button', {name: /^(End recording mode|Leave anyway)$/}).click();
      await expect(page).not.toHaveURL(/record/);
    }
    const reset = resetButton(page);
    await expect(reset).toHaveText(RESET.later);
    await expect(reset).toBeEnabled();
    // not the red edge of the reset of any other stop
    const red = (b: HTMLElement) => {
      const probe = b.parentElement!.appendChild(document.createElement('span'));
      probe.style.color = 'var(--error)';
      const error = getComputedStyle(probe).color;
      probe.remove();
      return getComputedStyle(b).borderTopColor === error;
    };
    expect(await reset.evaluate(red), 'plain, not red').toBe(false);
    await reset.click();
    await expect(reset).toHaveText(RESET.asking);
    await page.waitForTimeout(300);
    expect(await stopped(page), 'the first tap only asks').toBe(true);
    // unanswered it goes back
    await expect(reset).toHaveText(RESET.later, {timeout: 6000});
    expect(await stopped(page)).toBe(true);
    await reset.click();
    await expect(reset).toHaveText(RESET.asking);
    await page.waitForTimeout(700);
    await reset.click();
    await expect.poll(() => stopped(page)).toBe(false);
    await expect(reset).toHaveCount(0);
    // a stop without the blade: red, one tap
    await demoEmergency(page);
    await expect(reset).toHaveText(RESET.now);
    // locked for a moment after the stop, red once it can be tapped
    await expect(reset).toBeEnabled();
    expect(await reset.evaluate(red), 'red').toBe(true);
    await page.waitForTimeout(1200);
    await reset.click();
    await expect.poll(() => stopped(page)).toBe(false);
  });

// the station's guide in such a stop: its box says the same and has the same reset
test("the docking station's guide in an emergency stop with the blade says to switch off first", async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await bladeOn(page);
  await demoEmergency(page);
  await expect.poll(() => bladeFlag(page)).toBe(false);
  await page.locator('button:visible', {hasText: /Record (the )?dock\b/}).first().click();
  await expect(page.locator('button:visible', {hasText: /Record (the )?dock\b/})).toHaveCount(0);
  const reset = resetButton(page);
  await expect(reset).toHaveText(RESET.later);
  await expect(reset.locator('..')).toContainText(AFTER_STOP);
  await expect(reset.locator('..')).not.toContainText('Free the mower, then reset the emergency stop so it can drive again.');
});

// blade on can't be tapped in any emergency stop: the mower doesn't start it then. off stays
test('blade on is locked in an emergency stop, blade off is not', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  const on = page.locator('button:visible', {hasText: /^(Blade on|Sure\? Blade on)$/});
  await expect(on).toBeEnabled();
  await demoEmergency(page);
  await page.waitForTimeout(1200);
  await expect(on).toBeDisabled();
  await expect(page.locator('button:visible', {hasText: 'Blade off'})).toBeEnabled();
  await demoAction(page, 'mower_logic/reset_emergency');
  await expect(on).toBeEnabled({timeout: 5000});
});

// the same on the overview, on its way there from the recording page, and kept on this device for a page loaded again
test('an emergency stop while mowing says the mower mows on once reset, only then', async ({page}) => {
  const mowsOn = page.getByText('Careful: once reset, it may mow on by itself straight away, with the blade running.');
  await page.goto('/');
  await expect.poll(() => state(page)).toBe('MOWING');
  await demoEmergency(page);
  // (OpenMower tells the job as paused then)
  await expect.poll(() => state(page)).toBe('PAUSED');
  await expect(page.getByRole('heading', {name: 'Emergency stop'})).toBeVisible();
  await expect(mowsOn).toBeVisible();
  await demoAction(page, 'mower_logic/reset_emergency');
  await expect(mowsOn).toHaveCount(0);
});

// what to do comes first, its reset under it and the values last, also once the connection is gone: only locked then
test('the overview in an emergency stop says what to do over its reset, the values under it', async ({page}) => {
  await page.goto('/');
  await expect.poll(() => state(page)).toBe('MOWING');
  const top = async (l: Locator) => (await l.boundingBox())?.y ?? NaN;
  const speed = page.getByText('Speed', {exact: true});
  const ring = page.getByRole('img', {name: /^Battery level \d+/});
  await expect(ring).toBeVisible();
  await demoEmergency(page, ['LIFT']);
  const reset = page.getByRole('button', {name: 'Reset emergency stop'});
  const goOn = page.getByText('Free the mower, then reset the emergency stop so it can drive again.');
  const careful = page.getByText('Careful: once reset, it may mow on by itself straight away, with the blade running.');
  await expect(reset).toBeEnabled();
  const order = [await top(ring), await top(goOn), await top(careful), await top(reset), await top(speed)];
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await demoDrop(page);
  await expect(reset).toBeDisabled({timeout: 30_000});
  await expect(goOn).toHaveCount(0);
  await expect(careful).toHaveCount(0);
  expect(await top(reset)).toBeLessThan(await top(speed));
});

test('the overview in an emergency stop that came with the blade never says how to reset', async ({page}) => {
  const goOn = page.getByText('Free the mower, then reset the emergency stop so it can drive again.');
  const keptHere = () => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('bladeStop') && localStorage.getItem(k) === '"recording"'));
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await bladeOn(page);
  await demoEmergency(page);
  await expect.poll(() => bladeFlag(page)).toBe(false);
  await tab(page, '/').click();
  // (the page asks first while the mower is in recording mode)
  await page.getByRole('button', {name: /^(End recording mode|Leave anyway)$/}).click();
  await expect(page).not.toHaveURL(/record/);
  await expect(page.getByText(AFTER_STOP)).toBeVisible();
  await expect(goOn).toHaveCount(0);
  expect(await keptHere()).toBe(true);
  await demoAction(page, 'mower_logic/reset_emergency');
  await expect.poll(keptHere).toBe(false);
  await demoEmergency(page);
  await expect(goOn).toBeVisible();
  await expect(page.getByText(AFTER_STOP)).toHaveCount(0);
});

// the blade's warning in recording mode: the (i) at the end of what to do now (the pill brings it), in an emergency stop its
// sentence about that in the stop's box; the whole of it behind the (i)
// what the line says, with the (i)'s own letter after it
const withI = (text: string) => `${text}i`;
const AFTER_STOP = "Emergency stop while mowing by hand: don't reset it, turn the mower off completely first, otherwise the blade can start again.";
const BLADE_TIP = {
  'en-US':
    "If the connection drops: press STOP on the mower. The blade is turning, also while the mower stands still. It goes off when you turn it off, leave this page or the app. If the connection drops or the page reloads or closes, it keeps turning: then press STOP on the mower (emergency stop). Emergency stop while mowing by hand: don't reset it, turn the mower off completely first, otherwise the blade can start again. Never reach for the blade while the mower has power, not even with the emergency stop on.",
  'de-DE':
    'Bricht die Verbindung ab: Drücke STOP am Mäher. Das Messer dreht sich auch im Stand. Es stoppt, wenn du es ausschaltest oder diese Seite oder die App verlässt. Bricht die Verbindung ab oder wird die Seite neu geladen oder geschlossen, läuft es weiter – drücke dann sofort STOP am Mäher (Notaus). Notaus beim Handmähen: Setze den Notaus nicht zurück, sondern schalte den Mäher zuerst komplett aus – sonst kann das Messer wieder anlaufen. Greif niemals ans Messer, solange der Mäher Strom hat – auch nicht im Notaus.',
};

// recording mode on a phone, the blade turning: what's said about it lies on nothing one taps and stays on the screen, an
// emergency stop's reset stays on top, no button moves when either comes. across it's the remote, upright the map
for (const [width, height] of [
  [863, 360],
  [740, 360],
  [667, 375],
  [640, 360],
  [568, 320],
  [412, 839],
  [360, 740],
  [320, 568],
])
  for (const locale of ['en-US', 'de-DE'] as const)
    test.describe(() => {
      test.use({viewport: {width, height}, locale});
      test(`the blade's warning in recording mode lies on nothing one taps, ${width}×${height} ${locale}`, async ({page, isMobile}) => {
        test.skip(SIM || !isMobile, 'a phone, the demo mower');
        const say = (text: string) => (locale === 'de-DE' ? (de[text] ?? text) : text);
        const button = (text: string) => page.locator('button:visible', {hasText: say(text)});
        const note = page.locator('[data-blade-note]');
        const checks = (now: Awaited<ReturnType<typeof layoutNow>>) => {
          expect.soft(now.inside, 'the note is on the screen').toBe(true);
          expect.soft(now.under, 'under the note').toEqual([]);
          expect.soft(now.covered, 'buttons not on top').toEqual([]);
          expect.soft(now.cut, 'buttons not whole on the screen').toEqual([]);
          if (now.belowTop !== null) expect.soft(now.belowTop, 'room under the bar at the top').toBeGreaterThanOrEqual(8);
          expect.soft(now.onStep, "under the step's pill").toEqual([]);
          if (now.clear !== null) expect.soft(now.clear, 'room under what is said at the top').toBeGreaterThanOrEqual(8);
          expect.soft(now.mowerFree, 'the mower under what is said at the top').not.toBe(false);
          if (now.overGrid !== null) expect.soft(now.overGrid, 'the hint over the grid').toBeGreaterThanOrEqual(8);
          expect.soft(now.iGap, "room between the (i)'s tap and each other button").toBeGreaterThanOrEqual(8);
        };
        // across the blade's off is at the top left, the same place and size whatever it says, and not in the row at
        // the bottom; upright it's the button after the others
        const across = width > height;
        const off = page.getByRole('button', {name: say('Turn the blade off')});
        const offNow = async (words: string) => {
          if (!across) return expect(off).toHaveCount(0);
          await expect(off.locator('span > span:visible')).toHaveText(say(words));
          const o = (await off.boundingBox())!;
          expect.soft(o.height, "the off's height").toBeGreaterThanOrEqual(44);
          expect.soft(Math.round(o.x), 'the off at the left').toBeLessThanOrEqual(12);
          expect.soft(Math.round(o.y), 'the off at the top').toBeLessThanOrEqual(10);
          await expect(page.locator('[class*="remoteButtons"] button', {hasText: say('Blade off')})).toHaveCount(0);
          await expect(off).toBeEnabled();
        };
        await page.goto('/record/');
        await demoDocked(page);
        await button('Start recording mode').click();
        await expect(button('Blade on')).toBeVisible();
        await page.evaluate(() => scrollTo(0, 0));
        const before = await layoutNow(page);
        await offNow('Blade off');
        if (!across) await expect(button('Blade off')).toBeVisible();

        // what to do now with the (i), the pill brings it: across it keeps the step, the blade's off says it turns
        await bladeOn(page, say);
        await offNow('Blade running · Off');
        await page.getByRole('button', {name: `${say(across ? 'Recording mode' : 'Blade running')} · ${say('Show the hint')}`}).click();
        await expect(note.getByRole('button', {name: say('More info')})).toBeVisible();
        expect(await note.evaluate((n) => !!n.closest('[class*="remoteNote"], [class*="sayBody"]')), 'in what to do now').toBe(true);
        await page.evaluate(() => scrollTo(0, 0));
        const on = await layoutNow(page);
        checks(on);
        expect.soft(moved(before.at, on.at), 'buttons moved with the blade on').toEqual({});

        // the off gets lost: no step in an emergency stop, the sentence about it and the (i) in the stop's box
        await demoFlagNow(page, 'mowbiteDemoBladeDeaf', 99);
        await demoEmergency(page);
        await expect(button(RESET.later)).toBeVisible();
        await expect(note).toHaveText(withI(say(AFTER_STOP)));
        expect(await note.evaluate((n) => !!n.closest('[class*="remoteWarn"], [class*="alarm"]')), "in the emergency stop's box").toBe(true);
        await page.evaluate(() => scrollTo(0, 0));
        const stop = await layoutNow(page);
        checks(stop);
        await offNow('Blade running · Off');
        expect(Object.keys(stop.at)).toContain(say(RESET.later));
        // its own middle is the reset itself, also where the page has to be scrolled to it
        const reset = button(RESET.later);
        await reset.scrollIntoViewIfNeeded();
        expect(await reset.evaluate((b) => {
          const r = b.getBoundingClientRect();
          return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }), 'the reset on top').toBe(true);
        expect.soft(moved(on.at, stop.at), 'buttons moved with the emergency stop').toEqual({});
      });

      // the whole warning behind the (i), unchanged, on the screen; while it turns and in the emergency stop, the tightest case
      test(`a tap on the blade's (i) shows the whole warning, ${width}×${height} ${locale}`, async ({page, isMobile}) => {
        test.skip(SIM || !isMobile, 'a phone, the demo mower');
        const say = (text: string) => (locale === 'de-DE' ? (de[text] ?? text) : text);
        const button = (text: string) => page.locator('button:visible', {hasText: say(text)});
        const tip = page.getByRole('tooltip');
        const i = page.locator('[data-blade-note]').getByRole('button', {name: say('More info')});
        const onScreen = async () => {
          const t = (await tip.boundingBox())!;
          expect.soft(t.x >= 0 && t.y >= 0 && t.x + t.width <= width && t.y + t.height <= height, 'the whole of it on the screen').toBe(true);
          return t;
        };
        await page.goto('/record/');
        await demoDocked(page);
        await button('Start recording mode').click();
        await bladeOn(page, say);
        await page.getByRole('button', {name: `${say(width > height ? 'Recording mode' : 'Blade running')} · ${say('Show the hint')}`}).click();
        const [w, h] = await i.evaluate((e) => {
          const r = e.getBoundingClientRect();
          const after = getComputedStyle(e, '::after');
          return [r.width - parseFloat(after.left) - parseFloat(after.right), r.height - parseFloat(after.top) - parseFloat(after.bottom)];
        });
        expect(w, 'width one taps').toBeGreaterThanOrEqual(32);
        expect(h, 'height one taps').toBeGreaterThanOrEqual(32);
        await i.tap();
        await expect(tip).toHaveText(BLADE_TIP[locale]);
        const s = await onScreen();
        await page.touchscreen.tap(s.x + s.width / 2, s.y + s.height / 2);
        await expect(tip).toHaveCount(0);
        await expect(page.locator('[data-blade-note]')).toBeVisible();

        await demoFlagNow(page, 'mowbiteDemoBladeDeaf', 99);
        await demoEmergency(page);
        await expect(button(RESET.later)).toBeVisible();
        await expect(tip).toHaveCount(0);
        await i.tap();
        await expect(tip).toHaveText(BLADE_TIP[locale]);
        const t = await onScreen();
        // a tap on it only closes it, also where it lies over the emergency stop's reset
        await page.waitForTimeout(1500);
        const reset = button(RESET.later);
        await expect(reset).toBeEnabled();
        const r = (await reset.boundingBox())!;
        const over = [r.x + r.width / 2, r.y + r.height / 2].every((v, k) => v >= [t.x, t.y][k] && v <= [t.x + t.width, t.y + t.height][k]);
        await page.touchscreen.tap(over ? r.x + r.width / 2 : t.x + t.width / 2, over ? r.y + r.height / 2 : t.y + t.height / 2);
        await expect(tip).toHaveCount(0);
        await page.waitForTimeout(500);
        await expect(reset).toBeVisible();
        expect((await demoHas<{emergency: number}>(page, 'robot_state/json')).emergency).toBeTruthy();
      });
    });

// what to do now shows on opening until the stick moves, at most 5 s, the pill brings it back; no button moves as it goes.
// the blade turns only the pill red, its warning is behind the (i) of what to do now
for (const [width, height] of [
  [640, 360],
  [412, 839],
])
  test.describe(() => {
    test.use({viewport: {width, height}});
    test(`what to do now shows for a moment, ${width}×${height}`, async ({page, isMobile}) => {
      test.skip(SIM || !isMobile, 'a phone, the demo mower');
      const button = (text: string) => page.locator('button:visible', {hasText: text});
      const hint = page.getByText('Drive to the edge of the new area', {exact: true});
      await page.goto('/record/');
      await demoDocked(page);
      await button('Start recording mode').click();
      await expect(hint).toBeVisible();
      await page.evaluate(() => scrollTo(0, 0));
      const before = await layoutNow(page);
      await expect(hint).toBeHidden({timeout: 7_000});
      await page.evaluate(() => scrollTo(0, 0));
      expect(moved(before.at, (await layoutNow(page)).at), 'buttons moved as it went').toEqual({});
      await page.getByRole('button', {name: 'Recording mode · Show the hint'}).click();
      await expect(hint).toBeVisible();

      // (across the pill keeps the step, the blade's off at the top left says it turns)
      await bladeOn(page);
      const pill = page.getByRole('button', {name: `${width > height ? 'Recording mode' : 'Blade running'} · Show the hint`});
      if (width > height) await expect(page.getByRole('button', {name: 'Turn the blade off'}).locator('span > span:visible')).toHaveText('Blade running · Off');
      await expect(pill).toBeVisible();
      await expect(page.getByText('Blade is running.')).toHaveCount(0);
      await pill.click();
      await expect(page.locator('[data-blade-note]').getByRole('button', {name: 'More info'})).toBeVisible();
      await button('Blade off').click();
      await expect(page.locator('[data-blade-note]')).toHaveCount(0);
      await expect(page.getByRole('button', {name: 'Recording mode · Show the hint'})).toBeVisible();
      // upright: the stick held takes it away at once
      if (height > width) {
        await page.getByRole('button', {name: 'Recording mode · Show the hint'}).click();
        await expect(hint).toBeVisible();
        await holdStick(page);
        await expect(hint).toBeHidden({timeout: 1_000});
        await page.mouse.up();
      }
    });
  });

// across the blade's off is one button at the top left: it sends its off whatever the mower says about the blade, also
// in an emergency stop, and stays where and as big as it is
test.describe(() => {
  test.use({viewport: {width: 568, height: 320}});
  test("across the blade's off at the top left always switches off", async ({page, isMobile}) => {
    test.skip(SIM || !isMobile, 'a phone, the demo mower');
    const deaf = () => page.evaluate(() => Number((window as unknown as {mowbiteDemoBladeDeaf?: number}).mowbiteDemoBladeDeaf));
    const off = page.getByRole('button', {name: 'Turn the blade off'});
    const says = off.locator('span > span:visible');
    await page.goto('/record/');
    await demoDocked(page);
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    await expect(says).toHaveText('Blade off');
    const at = await off.boundingBox();
    expect(at!.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('[class*="remoteButtons"] button', {hasText: 'Blade off'})).toHaveCount(0);

    // the mower says it's off: the off goes out all the same
    await demoFlagNow(page, 'mowbiteDemoBladeDeaf', 3);
    await off.tap();
    await expect.poll(deaf).toBe(2);
    await demoFlagNow(page, 'mowbiteDemoBladeDeaf', 0);

    // turning: in its red, one tap and it's off
    await expect(page.locator('button:visible', {hasText: 'Blade on'})).toBeEnabled();
    await bladeOn(page);
    await expect(says).toHaveText('Blade running · Off');
    expect(await off.boundingBox()).toEqual(at);
    await off.tap();
    await expect.poll(() => bladeFlag(page)).toBe(false);
    await expect(says).toHaveText('Blade off');

    // in an emergency stop, the blade's flag still on: it's there and each tap sends (the page's own off comes every 2 s)
    await expect(page.locator('button:visible', {hasText: 'Blade on'})).toBeEnabled();
    await bladeOn(page);
    await expect.poll(() => bladeFlag(page)).toBe(true);
    await demoFlagNow(page, 'mowbiteDemoBladeDeaf', 1000);
    await demoEmergency(page);
    await expect(page.locator('button:visible', {hasText: RESET.later})).toBeVisible();
    await expect(off).toBeEnabled();
    expect(await off.boundingBox()).toEqual(at);
    const lost = await deaf();
    for (let i = 0; i < 4; i++) await off.tap();
    expect(lost - (await deaf())).toBeGreaterThanOrEqual(4);
    await demoFlagNow(page, 'mowbiteDemoBladeDeaf', 0);
    await off.tap();
    await expect.poll(() => bladeFlag(page)).toBe(false);
  });
});

// the tightest: a low screen, an outline being recorded (two rows of buttons) and the blade's sentence in the stop's box
for (const locale of ['en-US', 'de-DE'] as const)
  test.describe(() => {
    test.use({viewport: {width: 568, height: 320}, locale});
    test(`an emergency stop while recording with the blade on keeps under the bar and on the screen, 568×320 ${locale}`, async ({page, isMobile}) => {
      test.skip(SIM || !isMobile, 'a phone, the demo mower');
      const say = (text: string) => (locale === 'de-DE' ? (de[text] ?? text) : text);
      const button = (text: string) => page.locator('button:visible', {hasText: say(text)});
      await page.goto('/record/');
      await demoDocked(page);
      await button('Start recording mode').click();
      await bladeOn(page, say);
      await demoDrive(page, [
        [-0.4, 0, 3],
        [0, 0, 1],
      ]);
      await button('Record outline').first().click();
      await demoDrive(page, [[-0.4, 0, 20]]);
      // what to do now gone: the step's pill is back in its row, of the recording it shows the length only
      const length = say('Recording · {m} m').replace('{m}', '[\\d.,]+');
      const pill = page.getByRole('button', {name: new RegExp(`^${length} · ${say('Show the hint')}$`)});
      await expect(pill).toBeVisible({timeout: 8_000});
      await expect(pill.locator('span > span:visible')).toHaveText(/^[\d.,]+ m$/);
      const going = await layoutNow(page);
      expect.soft(going.onStep, "under the step's pill").toEqual([]);
      expect.soft(going.cut, 'buttons not whole on the screen').toEqual([]);
      await demoFlagNow(page, 'mowbiteDemoBladeDeaf', 99);
      await demoEmergency(page);
      await expect(button(RESET.later)).toBeVisible();
      await expect(page.locator('[data-blade-note]')).toHaveText(withI(say(AFTER_STOP)));
      const stop = await layoutNow(page);
      expect.soft(stop.inside, 'the note is on the screen').toBe(true);
      expect.soft(stop.belowTop, 'room under the bar at the top').toBeGreaterThanOrEqual(8);
      expect.soft(stop.onStep, "under the step's pill").toEqual([]);
      expect.soft(stop.covered, 'buttons not on top').toEqual([]);
      expect.soft(stop.cut, 'buttons not whole on the screen').toEqual([]);
      await expect(page.getByRole('button', {name: say('Turn the blade off')})).toBeEnabled();
    });
  });

// another phone's blade, on a page without the stick
test('the dashboard switches the blade off after an emergency stop too, and before its own reset', async ({page}) => {
  await page.goto('/');
  await demoDocked(page);
  await demoAction(page, 'mower_logic:idle/start_area_recording');
  await demoAction(page, 'mower_logic:area_recording/start_manual_mowing');
  await expect.poll(() => bladeFlag(page)).toBe(true);
  await demoEmergency(page);
  await expect.poll(() => bladeFlag(page)).toBe(false);
  // (the stop came with the blade: its reset takes two taps)
  const reset = resetButton(page);
  await expect(reset).toHaveText(RESET.later);
  await reset.click();
  await page.waitForTimeout(700);
  await reset.click();
  await expect(reset).toHaveCount(0);
  expect(await bladeFlag(page)).toBe(false);
});

// the one button for both skips, and out of its choice the whole area
const skipButton = (page: Page) => page.getByRole('button', {name: 'Skip', exact: true});
async function skipArea(page: Page) {
  await skipButton(page).click();
  await page.getByRole('button', {name: 'Skip area'}).click();
}

// paused OpenMower takes a skip and does it once it goes on: the countdown runs and it goes out
test('skip area while paused goes out and is done on continue', async ({page}) => {
  await page.goto('/');
  await expect.poll(() => state(page)).toBe('MOWING');
  const area = async () => (await demoHas<{current_area: number}>(page, 'robot_state/json')).current_area;
  await expect.poll(area).toBeGreaterThanOrEqual(0);
  const before = await area();
  await page.getByRole('button', {name: 'Pause', exact: true}).click();
  await expect.poll(() => state(page)).toBe('PAUSED');
  await skipArea(page);
  const undo = page.getByRole('button', {name: /^Undo \(\d s\)$/});
  await expect(undo).toBeVisible();
  await expect(undo).toBeHidden({timeout: 8000});
  await page.getByRole('button', {name: 'Continue', exact: true}).click();
  await expect.poll(area).not.toBe(before);
});

// leaving the dashboard while the undo still counts drops the skip
test('leaving the page drops a waiting skip', async ({page}) => {
  await page.goto('/');
  await expect.poll(() => state(page)).toBe('MOWING');
  const area = async () => (await demoHas<{current_area: number}>(page, 'robot_state/json')).current_area;
  await expect.poll(area).toBeGreaterThanOrEqual(0);
  const before = await area();
  await page.getByRole('button', {name: 'Pause', exact: true}).click();
  await expect.poll(() => state(page)).toBe('PAUSED');
  await skipArea(page);
  await expect(page.getByRole('button', {name: /^Undo \(\d s\)$/})).toBeVisible();
  await tab(page, '/settings').click();
  await expect(page).toHaveURL(/\/settings\/$/);
  await tab(page, '/').click();
  await expect(skipButton(page)).toBeVisible();
  // longer than the countdown, the skip would have gone out meanwhile
  await page.waitForTimeout(5000);
  await page.getByRole('button', {name: 'Continue', exact: true}).click();
  await expect.poll(() => state(page)).toBe('MOWING');
  await page.waitForTimeout(1500);
  expect(await area()).toBe(before);
});

test('putting the app away drops a waiting skip', async ({page}) => {
  await page.goto('/');
  await expect.poll(() => state(page)).toBe('MOWING');
  const area = async () => (await demoHas<{current_area: number}>(page, 'robot_state/json')).current_area;
  await expect.poll(area).toBeGreaterThanOrEqual(0);
  const before = await area();
  await page.getByRole('button', {name: 'Pause', exact: true}).click();
  await expect.poll(() => state(page)).toBe('PAUSED');
  await skipArea(page);
  await expect(page.getByRole('button', {name: /^Undo \(\d s\)$/})).toBeVisible();
  const seen = (v: string) =>
    page.evaluate((v) => {
      Object.defineProperty(document, 'visibilityState', {value: v, configurable: true});
      document.dispatchEvent(new Event('visibilitychange'));
    }, v);
  await seen('hidden');
  await seen('visible');
  await expect(skipButton(page)).toBeVisible();
  // longer than the countdown, the skip would have gone out meanwhile
  await page.waitForTimeout(5000);
  await page.getByRole('button', {name: 'Continue', exact: true}).click();
  await expect.poll(() => state(page)).toBe('MOWING');
  await page.waitForTimeout(1500);
  expect(await area()).toBe(before);
});

// the emergency stop hides the undo of a waiting skip: it doesn't go out then
test('an emergency stop drops a waiting skip', async ({page}) => {
  await page.goto('/');
  await expect.poll(() => state(page)).toBe('MOWING');
  const area = async () => (await demoHas<{current_area: number}>(page, 'robot_state/json')).current_area;
  await expect.poll(area).toBeGreaterThanOrEqual(0);
  const before = await area();
  await page.getByRole('button', {name: 'Pause', exact: true}).click();
  await expect.poll(() => state(page)).toBe('PAUSED');
  await skipArea(page);
  await expect(page.getByRole('button', {name: /^Undo \(\d s\)$/})).toBeVisible();
  await demoEmergency(page);
  await page.getByRole('button', {name: 'Reset emergency stop'}).click();
  await expect(skipButton(page)).toBeVisible();
  // longer than the countdown, the skip would have gone out meanwhile
  await page.waitForTimeout(5000);
  await page.getByRole('button', {name: 'Continue', exact: true}).click();
  await expect.poll(() => state(page)).toBe('MOWING');
  await page.waitForTimeout(1500);
  expect(await area()).toBe(before);
});

// a new garden has no docking station yet: the guide measures where it charges and the way out of it
test('the docking station recorded with the guide, also without one in the map', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  const map = await demoHas<{docking_stations: unknown[]}>(page, 'map/json');
  await demoCall(page, 'map.replace', [{...map, docking_stations: []}]);
  await page.getByRole('button', {name: 'Record dock', exact: true}).click();
  await recordStation(page, 'New in the map.');
  const station = (await demoHas<{docking_stations: {position: {x: number; y: number}; heading: number}[]}>(page, 'map/json')).docking_stations[0];
  // where the demo's station stands, its way in to -x
  expect(station.position.x).toBeCloseTo(-1.1, 2);
  expect(station.position.y).toBeCloseTo(3.5, 2);
  expect(Math.cos(station.heading)).toBeCloseTo(-1, 3);
});

// recording: what to do now on the map, the steps in the card under it
test('recording says what to do on the map', async ({page}) => {
  await page.goto('/record/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Start recording mode'}).click();
  await expect(page.getByText('Drive to the edge of the new area', {exact: true})).toBeVisible();
  await page.locator('button:visible', {hasText: 'Record outline'}).first().click();
  await expect(page.getByText('Along the edge', {exact: true})).toBeVisible();
});

// a page stays with the mower it was opened with: another tab leaving the demo doesn't take this one out of it
test('a page in the demo stays in it while another tab leaves the demo', async ({page, context}) => {
  // (mqtt goes nowhere: nothing answers it)
  await context.routeWebSocket(/.*/, () => {});
  const list = JSON.stringify({mowers: [{id: 'b', name: 'B', host: 'mower2.test'}]});
  await page.addInitScript((l) => localStorage.setItem('appSettings', l), list);
  await page.goto('/schedule/');
  const schedule = page.getByRole('switch', {name: 'Mow by schedule'});
  await expect(schedule).toBeChecked();
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/cgi-bin/')) sent.push(`${r.method()} ${r.url()}`);
  });
  const other = await context.newPage();
  await other.goto('/settings/');
  await Promise.all([other.waitForEvent('load'), other.getByRole('button', {name: 'Leave', exact: true}).click()]);
  expect(await page.evaluate(() => localStorage.getItem('mower'))).toBeNull();
  const kept = await page.evaluate(() => localStorage.getItem('appSettings'));
  await schedule.uncheck();
  await expect(page.getByText("When it's off, the mower only mows when you start it.")).toBeVisible();
  await tab(page, '/settings').click();
  await page.getByRole('tab', {name: 'App'}).click();
  await page.locator('#look summary').click();
  await page.getByRole('switch', {name: 'Grass along the bottom of the screen'}).uncheck();
  // (a save goes out 0.4 s later)
  await page.waitForTimeout(1000);
  await expect(page.getByText('Demo: a made-up mower, nothing is saved')).toBeVisible();
  expect(sent).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('appSettings'))).toBe(kept);
  await other.close();
});

// a mower's address is checked before it's added, another port on the same host is another mower, remove asks once more
test('mowers: an address that is none is turned down, removing one needs a second tap', async ({context}) => {
  // (a page of its own, out of the demo: its requests to a container that isn't there fail in the console, mqtt goes
  // nowhere)
  await context.routeWebSocket(/.*/, () => {});
  const page = await context.newPage();
  await page.goto('/settings/#mowers');
  const address = page.getByLabel('Address of the other mower (IP or name in your network)');
  const add = async (typed: string) => {
    await address.fill(typed);
    await page.getByRole('button', {name: 'Add mower'}).click();
  };
  await add('300.1.2.3');
  await expect(page.getByText("That's not an address. Enter an IP or the mower's name in your network.")).toBeVisible();
  await expect(address).toHaveAttribute('aria-invalid', 'true');
  await add('mower2.test:8090');
  await add('mower2.test');
  await expect(page.getByText('mower2.test:8090')).toBeVisible();
  await expect(page.getByText('mower2.test:8082')).toBeVisible();
  await add('mower2.test:8090');
  await expect(page.getByText('This mower is already in the list.')).toBeVisible();
  await page.getByRole('button', {name: 'Remove', exact: true}).first().click();
  await expect(page.getByText('mower2.test:8090')).toBeVisible();
  await page.getByRole('button', {name: 'Really remove?'}).click();
  await expect(page.getByText('mower2.test:8090')).toHaveCount(0);
  await expect(page.getByText('mower2.test:8082')).toBeVisible();
  await page.close();
});

// a value of the battery past its limit: red with the limit OpenMower set under it, the others as they are
test('the battery value past its limit is marked with that limit', async ({page}) => {
  test.skip(SIM, 'the demo mower only');
  await demoFlag(page, 'mowbiteDemoChargeCurrent', 4.86);
  await page.goto('/sensors/');
  const value = page.locator('[data-out="om_charge_current"]');
  await expect(value).toContainText('4.86 A');
  await expect(value).toContainText('limit 2.00 A');
  await expect(page.locator('[data-out="om_v_battery"]')).toHaveCount(0);
  await expect(page.getByText('1 out of range')).toBeVisible();
});
