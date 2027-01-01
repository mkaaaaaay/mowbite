import type {Page} from '@playwright/test';
import {demoAround, demoEmergency, demoFlag, demoWith, expect, needsChip, NX, SIM, test, WITH_CHIP} from './app';

// The setup's motion sensor: the mower's 3D model shows what to do and goes along with it

test.use(WITH_CHIP);

const imu = (page: Page) => page.locator('[data-step="imu"]');
const stage = (page: Page) => imu(page).locator('[data-model3d]');
const waiting = (page: Page) => imu(page).locator('li[data-state="waiting"]');
const hold = (page: Page, hand: NonNullable<Parameters<typeof demoAround>[1]['hand']>) => demoAround(page, {hand});
const open = async (page: Page, settings: object = {mower: NX, icons: {mower: 'punisher'}}) => {
  await demoWith(page, 'Setup', 'Imu', 'Live');
  await demoFlag(page, 'mowbiteDemoSettings', settings);
  await page.goto('/setup/?step=imu');
  await expect(imu(page)).toBeVisible();
};
const start = (page: Page) => imu(page).getByRole('button', {name: 'Start'}).click();

test.describe('the setup on the 3D model', () => {
  test.skip(SIM, 'the demo mower only');
  test.beforeEach(({page}) => needsChip(page));

  test('shows every part, with the angle measured and a tick, then goes on', async ({page}) => {
    await open(page);
    await expect(stage(page)).toHaveAttribute('data-show', 'front_up');
    await start(page);
    await expect(stage(page)).toHaveAttribute('data-model3d', 'ready');
    // the start is further down than the picture on a wide screen
    await expect(stage(page)).toBeInViewport({ratio: 0.9});
    // the parts come before the help while it runs
    const [list, help] = [await imu(page).locator('ol').boundingBox(), await imu(page).getByText('Tilt and turn the mower by hand').boundingBox()];
    expect(help!.y).toBeGreaterThan(list!.y);
    const angle = stage(page).locator('[data-angle]');
    await expect(angle).toHaveText('');
    await hold(page, {nose: 7});
    await expect(angle).toHaveText('7°');
    await hold(page, {nose: 12});
    await expect(stage(page).locator('svg')).toBeVisible();
    await expect(waiting(page)).toContainText("The mower isn't level yet");
    await expect(stage(page)).toHaveAttribute('data-show', 'left_up');
    await hold(page, {});
    await expect(waiting(page)).not.toContainText("isn't level");
    await hold(page, {left: 12});
    await expect(stage(page)).toHaveAttribute('data-show', 'turn_left');
    await hold(page, {turn: 32});
    await expect(stage(page)).toHaveAttribute('data-show', 'tilt_stop');
    // the angle of the last one comes over the live channel
    await hold(page, {nose: 36});
    await expect(angle).toHaveText('36°');
    // all of what to do is in view over the buttons, with the whole picture
    await expect
      .poll(async () => {
        const [part, cancel] = [await waiting(page).boundingBox(), await imu(page).getByRole('button', {name: 'Cancel'}).boundingBox()];
        return part!.y + part!.height <= cancel!.y || part!.x + part!.width <= cancel!.x;
      })
      .toBe(true);
    await expect(stage(page)).toBeInViewport({ratio: 0.99});
    await demoEmergency(page, ['TILT']);
    await expect(imu(page)).toHaveAttribute('data-state', 'ok');
    await expect(stage(page).locator('svg')).toBeVisible();
    await expect(imu(page)).toHaveCount(0);
  });

  test('stands still on a device set to less motion', async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await open(page);
    await start(page);
    await expect(stage(page)).toHaveAttribute('data-model3d', 'ready');
    await page.waitForTimeout(800);
    const arc = () => stage(page).locator('canvas').last().evaluate((c: HTMLCanvasElement) => c.toDataURL());
    const before = await arc();
    await page.waitForTimeout(1500);
    expect((await arc()) === before).toBe(true);
    await hold(page, {nose: 6});
    await expect(stage(page).locator('[data-angle]')).toHaveText('6°');
  });

  test('keeps the picture for a mower without a model', async ({page}) => {
    await open(page, {mower: {width: 0.5, front: 0.5, rear: 0.2}, icons: {}});
    await start(page);
    await expect(waiting(page)).toContainText('Lift the front');
    await expect(imu(page).getByText('Part 1 of 4')).toBeVisible();
    await expect(stage(page)).toHaveCount(0);
  });
});

test.describe('the safety inputs on the 3D model', () => {
  test.skip(SIM, 'the demo mower only');
  test.beforeEach(({page}) => needsChip(page));

  const SA650 = {width: 0.4, front: 0.425, rear: 0.157, blade: 0.18, bladeAhead: 0.178, bladeOffset: 0};
  const step = (page: Page, id: string) => page.locator(`[data-step="${id}"]`);
  const shown = (page: Page) => page.locator('[data-model3d]');
  const begin = async (page: Page, id: string) => {
    await page.goto(`/setup/?step=${id}`);
    await step(page, id).getByRole('button', {name: 'Start'}).click();
  };
  // each part by its picture, set off and let go of
  const pass = async (page: Page, id: string, reason: string, parts: string[]) => {
    await begin(page, id);
    for (const part of parts) {
      await expect(shown(page)).toHaveAttribute('data-show', part);
      await expect(shown(page)).toHaveAttribute('data-model3d', 'ready');
      await demoEmergency(page, [reason]);
      await expect(step(page, id)).toContainText(/Emergency stop triggered, now (let go|put it down)/);
      await expect(shown(page).locator('svg')).toBeVisible();
    }
    await expect(step(page, id)).toHaveAttribute('data-state', 'ok');
  };

  test('on the NX60i: both STOP buttons, lifted four ways, the hood pressed for each sensor', async ({page}) => {
    await demoWith(page, 'Setup', 'Inputs', 'Live');
    await demoFlag(page, 'mowbiteDemoSettings', {mower: NX, icons: {mower: 'nx100'}});
    await pass(page, 'stop', 'STOP', ['stop_top', 'stop_rear']);
    await pass(page, 'lift', 'LIFT', ['lift_left', 'lift_right', 'lift_front', 'lift_short']);
    await pass(page, 'bumper', 'COLLISION', ['bumper_left', 'bumper_right']);
  });

  test('keeps the picture where the mower has no button at the rear', async ({page}) => {
    await demoWith(page, 'Setup', 'Inputs');
    await demoFlag(page, 'mowbiteDemoSettings', {mower: SA650, icons: {mower: 'sa650'}});
    await begin(page, 'stop');
    await expect(step(page, 'stop').getByText('Part 1 of 2')).toBeVisible();
    await expect(shown(page)).toHaveCount(0);
    await begin(page, 'lift');
    await expect(shown(page)).toHaveAttribute('data-show', 'lift_left');
  });
});
