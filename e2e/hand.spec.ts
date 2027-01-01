import type {Page} from '@playwright/test';
import de from '@/lib/i18n/de';
import {
  bladeOn as bladeOnSaid,
  demoAction,
  demoCall,
  demoDocked,
  demoDrive,
  demoDrop,
  demoEmergency,
  demoFlag,
  demoFlagNow,
  demoHas,
  demoState,
  demoStick,
  demoWith,
  expect,
  layoutNow,
  moved,
  SIM,
  tab,
  test,
} from './app';

const ASK = 'Before mowing by hand';
const STAYS_OFF =
  'Emergency stop while mowing by hand: the blade stays off, even after the reset. Free the mower, then reset the emergency stop. To go on mowing, turn the blade on again.';
const ask = (page: Page) => page.getByRole('alertdialog', {name: ASK});
const named = (page: Page, name: string) => page.getByRole('button', {name, exact: true});
const entry = (page: Page) => page.getByRole('link', {name: 'Mow by hand'});
const blade = (page: Page) => expect.poll(async () => (await demoHas<{blade_running?: number}>(page, 'robot_state/json')).blade_running === 1);
const state = (page: Page) => expect.poll(() => demoState(page));
// the stick's pad (a module's class names end in its own name, the rest is a hash)
const stick = (page: Page) => page.locator('[class*="_pad"]:has([class*="_knob"])');
const sentVx = (page: Page) => expect.poll(async () => (await demoStick(page)).vx);

// MowBite OS on a Tron (or another mower), idle in its station
async function mower(page: Page, path = '/', platform = 'airseekers_tron') {
  await demoWith(page, 'Os');
  await demoFlag(page, 'mowbiteDemoPlatform', platform);
  await page.goto(path);
  await demoDocked(page);
}

// past the question into the mode, a metre out of the station (the blade never turns on its contacts)
async function inMode(page: Page) {
  await mower(page, '/hand/');
  await ask(page).getByRole('button', {name: 'Understood'}).click();
  await state(page).toBe('MANUAL_MOWING');
  await demoDrive(page, [[-0.5, 0, 2]]);
}

async function bladeOn(page: Page) {
  const on = named(page, 'Blade on');
  await expect(on).toBeEnabled();
  await on.click();
  await expect(named(page, 'Sure? Blade on')).toBeVisible();
  await page.waitForTimeout(700);
  await named(page, 'Sure? Blade on').click();
  await blade(page).toBe(true);
}

// mowing by hand as a mode of its own (MowBite OS on a Tron): its page, asked before anything is sent
test.describe('mowing by hand on its own page', () => {
  test.skip(SIM, 'the demo mower only');

  test('the overview offers it on a Tron while idle, on no other mower', async ({page}) => {
    await mower(page);
    await expect(entry(page)).toBeVisible();
    await mower(page, '/', 'nx60i');
    await expect(page.getByRole('heading', {name: 'In the dock'})).toBeVisible();
    await expect(entry(page)).toHaveCount(0);
  });

  test('the overview has it small at the end of the row of buttons, ending it takes a row of its own', async ({page, isMobile}) => {
    await demoWith(page, 'DockTest');
    await mower(page);
    const main = page.locator('main:visible');
    const start = main.getByRole('button', {name: 'Start', exact: true});
    const box = async (l: typeof start) => (await l.boundingBox())!;
    const beside = async (row: (typeof start)[]) => {
      const boxes = await Promise.all([...row, entry(page)].map(box));
      const hand = boxes.at(-1)!;
      expect(hand.width).toBeCloseTo(84, 0);
      for (const [i, b] of boxes.slice(0, -1).entries()) {
        expect(b.x + b.width).toBeLessThan(boxes[i + 1].x);
        expect([b.y, b.height]).toEqual([hand.y, hand.height]);
      }
    };
    for (const width of isMobile ? [340, 412] : [1280]) {
      await page.setViewportSize({width, height: 860});
      await expect(entry(page)).toHaveText('By hand');
      await beside([start]);
    }

    await demoCall(page, 'manual_mowing.start', {});
    const end = main.getByRole('button', {name: 'End mowing by hand'});
    await expect(end).toBeVisible();
    await expect(entry(page)).toHaveCount(0);
    expect((await box(end)).width).toBeGreaterThan(200);
    await demoDrive(page, [[-0.5, 0, 2]]);
    await end.click();
    // start and the way home stand under the finger then, held back for a moment
    const home = main.getByRole('button', {name: 'Go home', exact: true});
    await expect(start).toBeDisabled();
    await expect(home).toBeDisabled();
    await expect(named(page, 'Mow by hand')).toBeDisabled();
    await expect(start).toBeEnabled();
    await expect(home).toBeEnabled();
    await expect(entry(page)).toBeVisible();
    // (off the button under it, which lifts it, and until it's back down)
    await page.mouse.move(0, 0);
    for (const width of isMobile ? [340, 412] : [1280]) {
      await page.setViewportSize({width, height: 860});
      await expect(() => beside([start, home])).toPass({timeout: 5000});
    }
  });

  test('the overview has it over the whole width with its full name where no other button is', async ({page}) => {
    await mower(page);
    await expect(entry(page)).toHaveText('By hand');
    await demoFlagNow(page, 'mowbiteDemoAnnounced', {by: 'schedule', command: 'mowing.start', seconds_left: 9});
    await expect(entry(page)).toHaveText('Mow by hand');
    expect((await entry(page).boundingBox())!.width).toBeGreaterThan(200);
  });

  test('from away the overview says that it only goes at home', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoAway', true);
    await mower(page);
    await expect(named(page, 'Mow by hand')).toBeDisabled();
    await expect(page.locator('main:visible [data-home-only]')).toHaveText('Only at home: Mow by hand');
    await expect(page.locator('main:visible').getByRole('button', {name: 'Start', exact: true})).toBeEnabled();
  });

  test('the app guide has a step for it on a Tron', async ({page}) => {
    await mower(page, '/guide/app/');
    const title = page.getByRole('heading', {level: 1, name: 'Hand mowing'});
    for (let i = 0; i < 10 && !(await title.isVisible()); i++) await page.getByRole('button', {name: 'Next'}).last().click();
    await expect(title).toBeVisible();
    await expect(page.getByText(/^A mower with MowBite OS that offers it lets you mow by hand\. /)).toBeVisible();
  });

  test('OpenMower has no entry', async ({page}) => {
    await page.goto('/');
    await demoDocked(page);
    await expect(page.getByRole('heading', {name: 'In the dock'})).toBeVisible();
    await expect(entry(page)).toHaveCount(0);
  });

  test('asks each time it opens, nothing goes out before it is answered', async ({page}) => {
    await mower(page);
    await entry(page).click();
    await expect(page).toHaveURL(/\/hand\/$/);
    await expect(ask(page)).toBeVisible();
    await page.waitForTimeout(500);
    expect(await demoState(page)).toBe('IDLE');
    await ask(page).getByRole('button', {name: 'Cancel'}).click();
    await expect(page).toHaveURL(/\/$/);
    expect(await demoState(page)).toBe('IDLE');

    await entry(page).click();
    await expect(ask(page)).toBeVisible();
    await ask(page).getByRole('button', {name: 'Understood'}).click();
    await state(page).toBe('MANUAL_MOWING');
    await expect(ask(page)).toHaveCount(0);
  });

  test('blade on takes two taps and lasts while the page is open, blade off ends it', async ({page}) => {
    await inMode(page);
    await bladeOn(page);
    // well past the mower's wait for a word from this phone
    await page.waitForTimeout(3000);
    expect((await demoHas<{blade_running?: number}>(page, 'robot_state/json')).blade_running).toBe(1);
    await named(page, 'Blade off').click();
    await blade(page).toBe(false);
    await expect(named(page, 'Blade on')).toBeVisible();
  });

  test('in an emergency blade on is locked and blade off stays, after the reset a tap only asks again', async ({page}) => {
    await inMode(page);
    await named(page, 'Blade on').click();
    await expect(named(page, 'Sure? Blade on')).toBeVisible();
    // (well inside the first tap's few seconds)
    await demoEmergency(page);
    await expect(named(page, 'Blade on')).toBeDisabled({timeout: 1000});
    await expect(named(page, 'Blade off')).toBeEnabled();
    await demoAction(page, 'mower_logic/reset_emergency');
    // held back a moment once the reset shows, where the reset button was
    await expect(page.locator('button:visible', {hasText: 'Reset emergency stop'})).toHaveCount(0);
    await expect(named(page, 'Blade on')).toBeDisabled({timeout: 300});
    await expect(named(page, 'Blade on')).toBeEnabled();
    await named(page, 'Blade on').click();
    await expect(named(page, 'Sure? Blade on')).toBeVisible();
    await page.waitForTimeout(300);
    expect((await demoHas<{blade_running?: number}>(page, 'robot_state/json')).blade_running).toBe(0);
  });

  // the mower keeps the blade off after the reset: said so, the reset is the plain one. kept on this device for a page
  // loaded again
  test('an emergency stop that came with the blade says it stays off, the reset is plain and takes one tap', async ({page}) => {
    const goOn = page.getByText('Free the mower, then reset the emergency stop so it can drive again.');
    const stays = page.getByText(STAYS_OFF);
    const reset = page.locator('button:visible', {hasText: 'Reset emergency stop'});
    const pill = (name: string) => page.getByRole('button', {name: `${name} · Show the hint`});
    const keptHere = () =>
      page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('bladeStop') && localStorage.getItem(k) === '"manual"'));
    await inMode(page);
    // without the blade: how to reset as everywhere
    await demoEmergency(page);
    await expect(goOn).toBeVisible();
    await expect(stays).toHaveCount(0);
    await expect(pill('Emergency stop')).toBeVisible();
    await reset.click();
    await expect(reset).toHaveCount(0);
    await expect(pill('Hand mowing')).toBeVisible();

    await bladeOn(page);
    await demoEmergency(page);
    await blade(page).toBe(false);
    await expect(stays).toBeVisible();
    await expect(goOn).toHaveCount(0);
    await expect(page.getByText(/don't reset it/)).toHaveCount(0);
    await expect(pill('Emergency stop')).toBeVisible();
    expect(await keptHere()).toBe(true);
    // on the overview too
    await tab(page, '/').click();
    await expect(page).not.toHaveURL(/hand/);
    await expect(stays).toBeVisible();
    await expect(page.locator('button:visible', {hasText: /Reset only after|Was the mower fully off/})).toHaveCount(0);
    // one tap resets, the blade is still off
    await reset.click();
    await expect(reset).toHaveCount(0);
    await expect.poll(keptHere).toBe(false);
    expect((await demoHas<{blade_running?: number}>(page, 'robot_state/json')).blade_running).not.toBe(1);
  });

  test('blade on stays locked while the blade spins up', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoHandSpinUp', 3);
    await inMode(page);
    await named(page, 'Blade on').click();
    await page.waitForTimeout(700);
    await named(page, 'Sure? Blade on').click();
    // past the tap's own lock, not measured as running yet
    await page.waitForTimeout(1500);
    expect((await demoHas<{blade_running?: number}>(page, 'robot_state/json')).blade_running).toBe(0);
    await expect(named(page, 'Blade on')).toBeDisabled({timeout: 500});
    await blade(page).toBe(true);
  });

  test('with the blade full stick back goes as fast as the mower allows, forward and without it the step chosen', async ({page}) => {
    await inMode(page);
    await bladeOn(page);
    await page.getByRole('group', {name: 'Speed m/s'}).getByRole('button', {name: '0.55'}).click();
    const pad = (await stick(page).boundingBox())!;
    const x = pad.x + pad.width / 2;
    await page.mouse.move(x, pad.y + pad.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, pad.y + 8, {steps: 4});
    await sentVx(page).toBeCloseTo(0.55, 3);
    await page.mouse.move(x, pad.y + pad.height - 8, {steps: 8});
    await sentVx(page).toBeCloseTo(-0.12, 3);
    await page.mouse.up();
    await sentVx(page).toBe(0);

    await named(page, 'Blade off').click();
    await blade(page).toBe(false);
    await page.mouse.move(x, pad.y + pad.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, pad.y + pad.height - 8, {steps: 8});
    await sentVx(page).toBeCloseTo(-0.55, 3);
    await page.mouse.up();
  });

  test('a camera picture standing still says for how long and leads to the map, nothing else', async ({page}) => {
    await demoWith(page, 'Cameras');
    await inMode(page);
    await page.getByRole('group', {name: 'View'}).first().getByRole('button', {name: 'Rear camera'}).click();
    await expect(page.locator('[data-camera] img')).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.getByText(/^Picture still for/)).toHaveCount(0);

    await demoFlagNow(page, 'mowbiteDemoCameraStill', true);
    await expect(page.getByText('Picture frozen for 2 s')).toBeVisible();
    await expect(page.locator('[class*="_pictureStill"]')).toHaveCount(1);
    await expect(page.locator('[data-camera]')).toBeVisible();
    await expect(named(page, 'Blade on')).toBeEnabled();
    await page.getByRole('button', {name: 'To the map'}).click();
    await expect(page.locator('[data-camera]')).toHaveCount(0);
    await expect(page.getByText(/^Picture still for/)).toHaveCount(0);
    await expect(page.locator('[class*="_pictureStill"]')).toHaveCount(0);
  });

  test('putting the page away lets go of the blade', async ({page}) => {
    await inMode(page);
    await bladeOn(page);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', {value: true, configurable: true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await blade(page).toBe(false);
  });

  test('the stick takes only the main button and has no menu', async ({page}) => {
    await inMode(page);
    const pad = (await stick(page).boundingBox())!;
    const x = pad.x + pad.width / 2;
    // (the last command is the drive out of the station)
    const before = (await demoStick(page)).vx;
    await page.mouse.move(x, pad.y + pad.height / 2);
    await page.mouse.down({button: 'right'});
    await page.mouse.move(x, pad.y + 8, {steps: 4});
    await page.waitForTimeout(500);
    expect((await demoStick(page)).vx).toBe(before);
    await page.mouse.up({button: 'right'});
    const kept = await stick(page).evaluate((el) => !el.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true})));
    expect(kept).toBe(true);
  });

  test('a press whose release went elsewhere lets go on the next move, so does the window losing focus', async ({page}) => {
    await inMode(page);
    const pad = (await stick(page).boundingBox())!;
    const x = pad.x + pad.width / 2;
    const forward = async () => {
      await page.mouse.move(x, pad.y + pad.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, pad.y + 8, {steps: 4});
      await sentVx(page).toBeGreaterThan(0);
    };
    await forward();
    await stick(page).dispatchEvent('pointermove', {pointerType: 'mouse', pointerId: 1, isPrimary: true, buttons: 0, clientX: x, clientY: pad.y + 8});
    await sentVx(page).toBe(0);
    await page.mouse.up();

    await forward();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await sentVx(page).toBe(0);
    await page.mouse.up();
  });

  test('leaving with the blade on asks, then switches it off and ends the mode', async ({page}) => {
    await inMode(page);
    await bladeOn(page);
    await tab(page, '/settings').click();
    const leave = page.getByRole('alertdialog', {name: 'End mowing by hand?'});
    await expect(leave).toBeVisible();
    await expect(page).toHaveURL(/\/hand\/$/);
    await leave.getByRole('button', {name: 'Blade off and end'}).click();
    await expect(page).toHaveURL(/\/settings\/$/);
    await blade(page).toBe(false);
    await state(page).toBe('IDLE');
  });

  test('the question before leaving goes when the blade went off meanwhile, the page stays', async ({page}) => {
    await inMode(page);
    await bladeOn(page);
    await tab(page, '/settings').click();
    const leave = page.getByRole('alertdialog', {name: 'End mowing by hand?'});
    await expect(leave).toBeVisible();
    await demoCall(page, 'manual_mowing.blade_off', {});
    await blade(page).toBe(false);
    await expect(leave).toHaveCount(0);
    await expect(page).toHaveURL(/\/hand\/$/);
    expect(await demoState(page)).toBe('MANUAL_MOWING');
  });

  test('the overview greys it out without the connection, ending it stays', async ({page}) => {
    await mower(page);
    await expect(entry(page)).toBeVisible();
    await demoDrop(page);
    await expect(named(page, 'Mow by hand')).toBeDisabled();
    await expect(entry(page)).toHaveCount(0);

    await mower(page);
    await demoCall(page, 'manual_mowing.start', {});
    await state(page).toBe('MANUAL_MOWING');
    const end = page.locator('main section').getByRole('button', {name: 'End mowing by hand'});
    await expect(end).toBeEnabled();
    await demoDrop(page);
    await expect(page.locator('main section').first()).toContainText('Connection lost');
    await expect(end).toBeEnabled();
  });

  test('the overview greys it out for another mower until the owner says it is this one', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoOtherMower', true);
    await mower(page);
    await expect(named(page, 'Mow by hand')).toBeDisabled();
    await expect(entry(page)).toHaveCount(0);
    await named(page, 'Yes, this is my mower').click();
    await expect(entry(page)).toBeVisible();
  });

  test('without a fresh state the bar says the blade may be on and offers blade off', async ({page}) => {
    await mower(page);
    await demoCall(page, 'manual_mowing.start', {});
    await state(page).toBe('MANUAL_MOWING');
    const bar = page.locator('[data-manual-bar]');
    await expect(bar.getByText('Mowing by hand', {exact: true})).toBeVisible();
    await expect(bar.getByRole('button', {name: 'Blade off'})).toHaveCount(0);
    await demoDrop(page);
    await expect(bar.getByText('Mowing by hand · blade may be on')).toBeVisible();
    await expect(bar.getByRole('button', {name: 'Blade off'})).toBeVisible();
  });

  test("the question says a blade another phone switched on and switches it off", async ({page}) => {
    await mower(page);
    await demoFlagNow(page, 'mowbiteDemoHandLease', 3600);
    await demoCall(page, 'manual_mowing.start', {});
    await state(page).toBe('MANUAL_MOWING');
    await demoDrive(page, [[-0.5, 0, 2]]);
    await demoCall(page, 'manual_mowing.blade_on', {});
    await blade(page).toBe(true);
    // the bar on the overview leads to the page, not shown there itself
    await page.locator('[data-manual-bar]').getByRole('link', {name: 'Open'}).click();
    await expect(page).toHaveURL(/\/hand\/$/);
    await expect(page.locator('[data-manual-bar]')).toHaveCount(0);
    await expect(ask(page).getByText('The blade is running.')).toBeVisible();
    await ask(page).getByRole('button', {name: 'Blade off'}).click();
    await blade(page).toBe(false);
    await expect(ask(page).getByText('The blade is running.')).toHaveCount(0);
  });
});

// a phone held sideways: the stop button in the remote control under its right pad, the one of the layout gives way to
// it. recording mode sideways has none (user's choice, 04.12.: letting go of the pads stops the mower there)
test.describe(() => {
  test.use({viewport: {width: 640, height: 360}});
  test('sideways the stop button is under the right pad and stops the mower, recording mode has none', async ({page, isMobile}) => {
    test.skip(SIM || !isMobile, 'a phone, the demo mower');
    const remote = page.locator('[data-no-swipe]:has([class*="bottomBar"])');
    const stops = page.getByRole('button', {name: 'STOP', exact: true});
    await mower(page, '/hand/');
    await ask(page).getByRole('button', {name: 'Understood'}).click();
    await state(page).toBe('MANUAL_MOWING');
    await expect(remote).toBeVisible();
    await expect(stops).toHaveCount(1);
    await expect(remote.locator('[data-remote-stop]')).toHaveCount(1);
    const [stop, pad] = [(await stops.boundingBox())!, (await page.locator('[class*="padRight"]').boundingBox())!];
    expect(stop.y).toBeGreaterThan(pad.y + pad.height);
    expect(Math.abs(stop.x + stop.width / 2 - (pad.x + pad.width / 2))).toBeLessThan(2);
    expect(stop.y + stop.height).toBeLessThanOrEqual(360);
    await stops.click();
    await expect.poll(async () => (await demoHas<{emergency: number}>(page, 'robot_state/json')).emergency).toBe(1);
    await expect(page.getByText('Mower stopped, the emergency stop is on.')).toBeInViewport();

    await page.goto('/record/');
    await demoDocked(page);
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    await expect(remote).toBeVisible();
    await expect(remote.locator('[data-remote-stop]')).toHaveCount(0);
  });
});

// mowing by hand on a phone: no button moves when the blade comes on or an emergency stop comes, what's said lies on
// nothing one taps, the reset is on top at its own middle. upright, across and drawn turned
for (const [width, height, turned] of [
  [412, 839, false],
  [412, 839, true],
  [640, 360, false],
  [568, 320, false],
] as const)
  for (const locale of ['en-US', 'de-DE'] as const)
    test.describe(() => {
      test.use({viewport: {width, height}, locale});
      test(`mowing by hand keeps its buttons where they are, ${width}×${height}${turned ? ' turned' : ''} ${locale}`, async ({page, isMobile}) => {
        test.skip(SIM || !isMobile, 'a phone, the demo mower');
        const say = (text: string) => (locale === 'de-DE' ? (de[text] ?? text) : text);
        const button = (text: string) => page.locator('button:visible', {hasText: say(text)});
        // (on a Tron the blade stays off after the reset: the plain one)
        const reset = page.locator('button:visible', {hasText: say('Reset emergency stop')});
        const checks = (now: Awaited<ReturnType<typeof layoutNow>>) => {
          if (now.note) expect.soft(now.inside, 'the note is on the screen').toBe(true);
          expect.soft(now.under, 'under the note').toEqual([]);
          expect.soft(now.covered, 'buttons not on top').toEqual([]);
          expect.soft(now.cut, 'buttons not whole on the screen').toEqual([]);
          // (drawn turned the top is a side of the screen)
          if (now.belowTop !== null && !turned) expect.soft(now.belowTop, 'room under the bar at the top').toBeGreaterThanOrEqual(8);
          if (now.clear !== null) expect.soft(now.clear, 'room under what is said at the top').toBeGreaterThanOrEqual(8);
          expect.soft(now.mowerFree, 'the mower under what is said at the top').not.toBe(false);
          if (now.iGap !== null) expect.soft(now.iGap, "room between the (i)'s tap and each other button").toBeGreaterThanOrEqual(8);
        };
        await mower(page, '/hand/');
        await button('Understood').click();
        await state(page).toBe('MANUAL_MOWING');
        await demoDrive(page, [[-0.5, 0, 2]]);
        if (turned) {
          // (the hint with it shows for a moment: the pill brings it back)
          await page.getByRole('button', {name: `${say('Hand mowing')} · ${say('Show the hint')}`}).click();
          await button('Landscape recommended').click();
        }
        await expect(button('Blade on')).toBeEnabled();
        await page.evaluate(() => scrollTo(0, 0));
        const before = await layoutNow(page);
        checks(before);
        const shot = (step: string) => page.screenshot({path: test.info().outputPath(`hand-${width}x${height}${turned ? '-turned' : ''}-${locale}-${step}.png`)});
        await shot('1-ready');

        await bladeOnSaid(page, say);
        await blade(page).toBe(true);
        await expect(page.locator('[data-blade-note]')).toBeVisible();
        await page.evaluate(() => scrollTo(0, 0));
        const on = await layoutNow(page);
        checks(on);
        expect.soft(moved(before.at, on.at), 'buttons moved with the blade on').toEqual({});
        await shot('2-blade');

        await demoEmergency(page);
        await expect(reset).toBeVisible();
        await expect(page.getByText(say(STAYS_OFF))).toBeVisible();
        await page.evaluate(() => scrollTo(0, 0));
        const stop = await layoutNow(page);
        checks(stop);
        expect.soft(moved(on.at, stop.at), 'buttons moved with the emergency stop').toEqual({});
        await reset.scrollIntoViewIfNeeded();
        expect(
          await reset.evaluate((b) => {
            const r = b.getBoundingClientRect();
            return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          }),
          'the reset on top',
        ).toBe(true);
        await shot('3-stop');
      });
    });
