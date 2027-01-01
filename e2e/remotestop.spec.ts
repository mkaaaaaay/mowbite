import type {Locator, Page} from '@playwright/test';
import {
  demoAction,
  demoAhead,
  demoCall,
  demoDocked,
  demoDrive,
  demoDrop,
  demoEmergency,
  demoFlag,
  demoFlagNow,
  demoHas,
  demoState,
  demoWith,
  expect,
  openLayers,
  openMap,
  SIM,
  tab,
  test,
} from './app';
import {unfoldAll} from './texts';

// MowBite OS's stop without a login (api 77): the red STOP on every page and what came of a press
test.describe('the STOP button', () => {
  test.skip(SIM, 'the demo mower only');
  const stop = (page: import('@playwright/test').Page) => page.getByRole('button', {name: 'STOP', exact: true});
  const emergency = async (page: import('@playwright/test').Page) => (await demoHas<{emergency: number}>(page, 'robot_state/json')).emergency;

  test('stops the mowing mower with one press, on any page', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/schedule/');
    await stop(page).click();
    await expect(page.getByText('Mower stopped, the emergency stop is on.')).toBeVisible();
    await expect(page.getByText("This button doesn't replace STOP on the mower.")).toBeVisible();
    expect(await emergency(page)).toBe(1);
  });

  // the choice of the mower in the setup stands still, but isn't plain idle: the button is there
  test('leaves a mower that stands as it is', async ({page}) => {
    await demoWith(page, 'Os', 'Setup');
    await demoFlag(page, 'mowbiteDemoSetupPlatform', 'choice');
    await page.goto('/');
    await expect(page.getByRole('heading', {name: 'Choose the mower'})).toBeVisible();
    await demoAction(page, 'mower_logic:mowing/abort_mowing');
    await demoAhead(page, 1800);
    await stop(page).click();
    await expect(page.getByText('The mower stands still, nothing was stopped.')).toBeVisible();
    expect(await emergency(page)).toBe(0);
  });

  test('in the setup only where the mower mows, there again on the next page and over the sign-in', async ({page}) => {
    await demoWith(page, 'Os', 'Setup', 'Trial', 'DockTest');
    for (const id of ['dock_test', 'mow']) {
      await page.goto(`/setup/?step=${id}`);
      await expect(page.locator(`[data-step="${id}"]`)).toBeVisible();
      await expect(stop(page)).toBeVisible();
    }
    await page.goto('/setup/');
    await expect(page.getByRole('heading', {level: 1, name: 'Setup'})).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
    await page.goto('/setup/?step=board');
    const board = page.locator('[data-step="board"]');
    await board.getByRole('button', {name: 'Start'}).click();
    await expect(board.getByRole('button', {name: 'Cancel'})).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
    await tab(page, '/schedule').click();
    await expect(stop(page)).toBeVisible();
    // signed out: the step's own button is under the sign-in
    await demoWith(page, 'Login');
    await demoFlag(page, 'mowbiteDemoLogin', 'set');
    await page.goto('/setup/?step=board');
    await expect(page.getByRole('heading', {name: 'Sign in'})).toBeVisible();
    await stop(page).click({trial: true});
  });

  test('is gone while the mower stands calmly, back once it drives, in an emergency and without the connection', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/');
    await expect(stop(page)).toBeVisible();
    await demoDocked(page);
    await expect(stop(page)).toHaveCount(0);
    await demoAction(page, 'mower_logic:idle/start_mowing');
    await expect(stop(page)).toBeVisible();
    await demoDocked(page);
    await expect(stop(page)).toHaveCount(0);
    await demoEmergency(page);
    await expect(stop(page)).toBeVisible();
  });

  test('is there while a drive is announced, though the mower still stands idle', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/');
    await demoDocked(page);
    await expect(stop(page)).toHaveCount(0);
    await demoFlagNow(page, 'mowbiteDemoAnnounced', {by: 'schedule', command: 'mowing.start', seconds_left: 10});
    await expect(stop(page)).toBeVisible();
    expect(await demoState(page)).toBe('IDLE');
    await stop(page).click();
    await expect(page.getByText('Mower stopped, the emergency stop is on.')).toBeVisible();
    expect(await emergency(page)).toBe(1);
  });

  test('stays when the connection to a resting mower is lost', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/');
    await demoDocked(page);
    await expect(stop(page)).toHaveCount(0);
    await demoDrop(page);
    await expect(stop(page)).toBeVisible({timeout: 10000});
  });

  test('says to press STOP at the mower without an answer', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoStopSilent', true);
    await page.goto('/');
    await stop(page).click();
    await expect(page.getByText('Stop sent, waiting for the mower…')).toBeVisible();
    await expect(page.getByText('The stop is not confirmed. Press STOP on the mower.')).toBeVisible({timeout: 4000});
  });

  test('is only there from api 77 on', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoOsApi', 76);
    await page.goto('/');
    await expect(page.getByText('Mowing').first()).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
  });

  test('is never there on OpenMower', async ({page}) => {
    await page.goto('/');
    await expect(page.getByText('Mowing').first()).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
  });

  test('in german', async ({page}) => {
    await demoWith(page, 'Os');
    await page.addInitScript(() => localStorage.setItem('lang', 'de'));
    await page.goto('/');
    await stop(page).click();
    await expect(page.getByText('Mäher angehalten, der Notaus ist an.')).toBeVisible();
    await expect(page.getByText('Der Knopf ersetzt nicht STOP am Mäher.')).toBeVisible();
  });
});

// a layer over the page (sheet, panel, question, full screen) covers the page's STOP: it brings its own at the same place
test.describe('the STOP over a layer', () => {
  test.skip(SIM, 'the demo mower only');
  // the layer a dialog lies in
  const around = (dialog: Locator) => dialog.locator('xpath=..');
  const said = 'Mower stopped, the emergency stop is on.';

  // on top (a trial click fails while something else would take the tap), where the page's own is, and nothing of the
  // layer's own under it once it's scrolled to its end (a tap area over the whole picture aside)
  async function stopOver(page: Page, layer: Locator, shot: string) {
    await layer.getByRole('button', {name: 'STOP', exact: true}).click({trial: true});
    // measured at rest: the pointer off the button (a hovered one lifts a pixel) and a sheet where it stops sliding in.
    // what runs longer than a moment (the credits, a blinking dot) isn't waited for, what is cut short counts as over
    await page.mouse.move(0, 0);
    await layer.evaluate((el) =>
      Promise.all(
        el
          .getAnimations({subtree: true})
          .filter((a) => Number(a.effect?.getComputedTiming().endTime) - Number(a.currentTime ?? 0) < 1000)
          .map((a) => a.finished.catch(() => {})),
      ),
    );
    const {places, under} = await layer.evaluate((el) => {
      for (const e of [el, ...el.querySelectorAll('*')]) if (e.scrollHeight > e.clientHeight + 1) e.scrollTop = e.scrollHeight;
      const places = [...document.querySelectorAll('[data-remote-stop] > button')].map((b) => {
        const r = b.getBoundingClientRect();
        return `${Math.round(r.right)},${Math.round(r.bottom)}`;
      });
      const stop = el.querySelector('[data-remote-stop] > button')!.getBoundingClientRect();
      const under = [...el.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="radio"], [role="checkbox"]')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const small = r.width * r.height < (innerWidth * innerHeight) / 2;
          return !e.closest('[data-remote-stop]') && small && r.left < stop.right && r.right > stop.left && r.top < stop.bottom && r.bottom > stop.top;
        })
        .map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim() || e.tagName);
      return {places, under};
    });
    expect(places.length).toBeGreaterThan(1);
    expect([...new Set(places)]).toHaveLength(1);
    expect(under).toEqual([]);
    await page.screenshot({path: test.info().outputPath(`stop-${shot}.png`)});
  }

  test("over a sheet: a press only stops, the answer stays once it's closed", async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/activity/');
    await page.getByRole('button', {name: 'Support package'}).first().click();
    const sheet = page.getByRole('dialog', {name: 'Support package'});
    await stopOver(page, around(sheet), 'support');
    await around(sheet).getByRole('button', {name: 'STOP', exact: true}).click();
    await expect(around(sheet).getByText(said)).toBeVisible();
    await expect(sheet).toBeVisible();
    expect((await demoHas<{emergency: number}>(page, 'robot_state/json')).emergency).toBe(1);
    // a tap beside the sheet closes it, the page's STOP still says what came of the press
    await around(sheet).click({position: {x: 8, y: 8}});
    await expect(sheet).toHaveCount(0);
    await expect(page.getByText(said)).toBeVisible();
  });

  test('over a sheet longer than the screen, clear of its buttons before it is scrolled', async ({page, isMobile}) => {
    test.skip(!isMobile, 'a phone');
    await page.setViewportSize({width: 390, height: 520});
    await demoWith(page, 'Os');
    await page.goto('/activity/');
    await page.getByRole('button', {name: 'Support package'}).first().click();
    const sheet = page.getByRole('dialog', {name: 'Support package'});
    await expect(sheet.locator('[data-save]')).toBeEnabled();
    await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const room = await sheet.evaluate((el) => {
      const stop = el.parentElement!.querySelector('[data-remote-stop] > button')!.getBoundingClientRect();
      return {scrolls: el.scrollHeight > el.clientHeight, above: stop.top - (el.getBoundingClientRect().top + el.clientTop + el.clientHeight)};
    });
    expect(room.scrolls).toBe(true);
    expect(room.above).toBeGreaterThanOrEqual(0);
  });

  test('over the question where a file goes in the app', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/activity/');
    await page.getByRole('button', {name: 'Support package'}).first().click();
    const save = page.getByRole('dialog', {name: 'Support package'}).locator('[data-save]');
    await expect(save).toBeEnabled();
    // from here on the page takes itself for the app: the file goes to the cache and asks
    await page.evaluate(() => {
      const w = window as {Capacitor?: {isNativePlatform?: () => boolean}};
      (w.Capacitor ??= {}).isNativePlatform = () => true;
    });
    await save.click();
    const choice = page.getByRole('dialog', {name: /^mowbite-support-.*\.zip$/});
    await expect(choice.getByRole('button', {name: 'Save to the device'})).toBeVisible();
    await stopOver(page, around(choice), 'save-choice');
    await choice.getByRole('button', {name: 'Cancel'}).click();
    await expect(choice).toHaveCount(0);
  });

  test('over a sheet of the login', async ({page}) => {
    await demoWith(page, 'Os', 'Login');
    await page.goto('/');
    await stopOver(page, around(page.getByRole('dialog', {name: 'Login recommended'})), 'login');
  });

  test('over the map panel', async ({page}) => {
    await demoWith(page, 'Os');
    await openMap(page);
    await openLayers(page);
    await page.getByRole('button', {name: 'map settings'}).click();
    await stopOver(page, around(page.getByRole('dialog', {name: 'Map settings'})), 'map');
  });

  test('over a question before saving', async ({page}) => {
    await demoWith(page, 'Os', 'Planner');
    await openMap(page);
    await expect(page.locator('#fold-plannerAll')).toBeAttached();
    await unfoldAll(page);
    await page.getByRole('switch', {name: 'Collision check'}).click();
    const fit = page.getByRole('alertdialog', {name: 'Turn the collision check off?'});
    await stopOver(page, around(fit), 'ask');
    await fit.getByRole('button', {name: 'Turn off'}).click();
    await stopOver(page, around(page.getByRole('alertdialog', {name: 'Save during a mow?'})), 'ask-job');
  });

  test('over the question when recording mode is left', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/record/');
    await demoDocked(page);
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    await expect(page.locator('button:visible', {hasText: 'Record outline'})).toBeVisible();
    await tab(page, '/').click();
    await stopOver(page, around(page.getByRole('alertdialog', {name: 'End recording mode?'})), 'record');
  });

  // mowing by hand on a Tron, the blade on already (another phone's): the page asks first
  async function byHand(page: Page) {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
    await page.goto('/');
    await demoDocked(page);
    await demoFlagNow(page, 'mowbiteDemoHandLease', 3600);
    await demoCall(page, 'manual_mowing.start', {});
    await expect.poll(() => demoState(page)).toBe('MANUAL_MOWING');
    await demoDrive(page, [[-0.5, 0, 2]]);
    await demoCall(page, 'manual_mowing.blade_on', {});
    await page.locator('[data-manual-bar]').getByRole('link', {name: 'Open'}).click();
    const asked = page.getByRole('alertdialog', {name: 'Before mowing by hand'});
    await expect(asked.getByText('The blade is running.')).toBeVisible();
    return asked;
  }

  test('over the questions of mowing by hand, before it and when it is left with the blade on', async ({page}) => {
    const asked = await byHand(page);
    await stopOver(page, around(asked), 'hand-ask');
    await asked.getByRole('button', {name: 'Understood'}).click();
    await tab(page, '/settings').click();
    await stopOver(page, around(page.getByRole('alertdialog', {name: 'End mowing by hand?'})), 'hand-leave');
  });

  test.describe(() => {
    test.use({viewport: {width: 640, height: 360}});

    test("over the question when mowing by hand is left sideways: where the remote control's own is", async ({page, isMobile}) => {
      test.skip(!isMobile, 'a phone');
      const asked = await byHand(page);
      await asked.getByRole('button', {name: 'Understood'}).click();
      await page.getByRole('button', {name: 'End mowing by hand'}).click();
      const leave = page.getByRole('alertdialog', {name: 'End mowing by hand?'});
      await stopOver(page, around(leave), 'hand-leave-sideways');
      const [stop, pad] = [(await around(leave).getByRole('button', {name: 'STOP', exact: true}).boundingBox())!, (await page.locator('[class*="padRight"]').boundingBox())!];
      expect(Math.abs(stop.x + stop.width / 2 - (pad.x + pad.width / 2))).toBeLessThan(2);
    });
  });

  test('over the start of the calibration drive, once the mower is no longer at rest', async ({page}) => {
    await demoWith(page, 'Os', 'Calibration', 'Geometry', 'DockTest');
    await page.goto('/calibration/');
    await page.waitForFunction(() => 'mowbiteDemo' in window);
    await demoAction(page, 'mower_logic:mowing/abort_mowing');
    await demoAction(page, 'mower_logic:docking/abort_docking');
    await expect.poll(async () => (await demoHas<{current_state: string}>(page, 'robot_state/json')).current_state).toBe('IDLE');
    await page.getByRole('button', {name: 'Start the calibration drive'}).click();
    const sheet = page.getByRole('dialog', {name: 'The mower moves in a moment'});
    await expect(sheet).toBeVisible();
    await expect(around(sheet).getByRole('button', {name: 'STOP', exact: true})).toHaveCount(0);
    // the next check of a page that's seen closes the sheet, up to two seconds after the emergency stop
    await page.evaluate(() => Object.defineProperty(document, 'visibilityState', {get: () => 'hidden'}));
    await demoEmergency(page);
    await stopOver(page, around(sheet), 'calibration');
  });

  test("over the credits, a press doesn't end them", async ({page}) => {
    await demoWith(page, 'Os');
    // on MowBite OS the app's version sits beside the OS's updates
    await page.goto('/settings/#update');
    const line = page.locator('#update [class*="versions"]').first();
    for (let i = 0; i < 7; i++) await line.click();
    const credits = page.getByRole('dialog', {name: 'Credits'});
    await stopOver(page, credits, 'credits');
    await credits.getByRole('button', {name: 'STOP', exact: true}).click();
    await expect(credits.getByText(said)).toBeVisible();
    await expect(credits).toBeVisible();
  });

  test('over the camera picture on the whole screen', async ({page}) => {
    await demoWith(page, 'Os', 'Cameras');
    await page.goto('/');
    await tab(page, '/settings').click();
    await page.getByRole('tab', {name: 'App'}).click();
    await page.locator('#look summary').click();
    await page.getByRole('checkbox', {name: 'Camera picture'}).check();
    await tab(page, '/').click();
    const camera = page.locator('[data-camera]');
    await camera.getByRole('button', {name: 'Full screen', exact: true}).click();
    await stopOver(page, camera, 'camera');
  });
});
