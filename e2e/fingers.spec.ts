import type {Locator, Page} from '@playwright/test';
import {
  bladeOn as bladeOnRecording,
  demoDocked,
  demoDrive,
  demoFlag,
  demoHas,
  demoState,
  demoStick,
  demoWith,
  expect,
  fingers,
  middle,
  SIM,
  test,
} from './app';

// what stops the mower or its blade while the other hand drives: a browser makes no click of a finger while another one
// is down, nor of one that slips
const named = (page: Page, name: string) => page.getByRole('button', {name, exact: true}).first();
const stop = (page: Page) => page.getByRole('button', {name: 'STOP', exact: true});
const emergency = (page: Page) => expect.poll(async () => (await demoHas<{emergency: number}>(page, 'robot_state/json')).emergency);
const turning = (page: Page) => expect.poll(async () => (await demoHas<{blade_running?: number}>(page, 'robot_state/json')).blade_running === 1);
const flag = async (page: Page) =>
  !!(await demoHas<{action_id: string; enabled: number}[]>(page, 'actions/json')).find((a) => a.action_id === 'mower_logic:area_recording/stop_manual_mowing')?.enabled;

async function handMowing(page: Page) {
  await demoWith(page, 'Os');
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await page.goto('/hand/');
  await demoDocked(page);
  await page.getByRole('button', {name: 'Understood'}).click();
  await expect.poll(() => demoState(page)).toBe('MANUAL_MOWING');
  await demoDrive(page, [[-0.5, 0, 2]]);
}
async function handBlade(page: Page) {
  await named(page, 'Blade on').click();
  await page.waitForTimeout(700);
  await named(page, 'Sure? Blade on').click();
  await turning(page).toBe(true);
}
// the left pad (or the stick) held a little under its middle: the mower drives backward, away from its station
async function hold(page: Page, pad: Locator) {
  const hand = await fingers(page);
  const at = await middle(pad);
  await hand.down(1, at);
  await hand.move(1, {x: at.x, y: at.y + 30});
  await expect.poll(async () => Math.abs((await demoStick(page)).vx)).toBeGreaterThan(0.05);
  return hand;
}

test.describe('two fingers', () => {
  test.describe('sideways', () => {
    test.use({viewport: {width: 640, height: 360}});
    test.beforeEach(({isMobile}) => test.skip(SIM || !isMobile, 'a phone, the demo mower'));

    test('STOP works while a pad is held', async ({page}) => {
      await handMowing(page);
      const hand = await hold(page, page.locator('[class*="padLeft"]'));
      await hand.down(2, await middle(stop(page)));
      await emergency(page).toBe(1);
      await hand.up(2);
      await hand.up(1);
    });

    test('blade off works while a pad is held, mowing by hand', async ({page}) => {
      await handMowing(page);
      await handBlade(page);
      const hand = await hold(page, page.locator('[class*="padLeft"]'));
      await hand.down(2, await middle(named(page, 'Blade off')));
      await turning(page).toBe(false);
      await hand.up(2);
      await hand.up(1);
    });

    test('blade off works while a pad is held, recording mode', async ({page}) => {
      await page.goto('/record/');
      await demoDocked(page);
      await named(page, 'Start recording mode').click();
      await demoDrive(page, [[-0.5, 0, 3]]);
      await bladeOnRecording(page);
      await expect.poll(() => flag(page)).toBe(true);
      const hand = await hold(page, page.locator('[class*="padLeft"]'));
      await hand.down(2, await middle(named(page, 'Turn the blade off')));
      await expect.poll(() => flag(page)).toBe(false);
      await hand.up(2);
      await hand.up(1);
    });
  });

  test.describe('upright', () => {
    test.beforeEach(({isMobile}) => test.skip(SIM || !isMobile, 'a phone, the demo mower'));

    test('STOP works while the stick is held', async ({page}) => {
      await handMowing(page);
      const hand = await hold(page, page.locator('[class*="_pad"]:has([class*="_knob"])'));
      await hand.down(2, await middle(stop(page)));
      await emergency(page).toBe(1);
      await hand.up(2);
      await hand.up(1);
    });

    test('a finger that slips on STOP still stops the mower, one that goes elsewhere does not', async ({page}) => {
      await demoWith(page, 'Os');
      await page.goto('/schedule/');
      const at = await middle(stop(page));
      const hand = await fingers(page);
      await hand.down(1, at);
      for (const dy of [20, 60, 120, 200]) await hand.move(1, {x: at.x, y: at.y - dy});
      await hand.up(1);
      await page.waitForTimeout(700);
      await expect(page.getByText('Mower stopped, the emergency stop is on.')).toHaveCount(0);
      await emergency(page).toBe(0);

      await hand.down(1, at);
      for (const dx of [8, 16, 24]) await hand.move(1, {x: at.x - dx, y: at.y});
      await hand.up(1);
      await emergency(page).toBe(1);
    });

    // the button goes with the blade: the finger lifts where something else is by then
    test('a tap on blade off reaches nothing under it', async ({page}) => {
      await handMowing(page);
      await handBlade(page);
      const clicks = () => page.evaluate(() => (window as unknown as {clicks: number}).clicks);
      const off = await middle(named(page, 'Blade off'));
      await page.evaluate(() => {
        const w = window as unknown as {clicks: number};
        w.clicks = 0;
        window.addEventListener('click', () => w.clicks++, true);
      });
      const hand = await fingers(page);
      await hand.down(1, off);
      await turning(page).toBe(false);
      await hand.up(1);
      await page.waitForTimeout(500);
      expect(await clicks()).toBe(0);
    });
  });
});
