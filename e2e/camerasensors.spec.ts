import {demoFlag, demoFlagNow, demoWith, expect, SIM, test} from './app';

test.skip(SIM, 'the demo mower only');

test('the cameras and the correction data of MowBite OS: a row each, a tap opens what a camera reports', async ({page}) => {
  await demoWith(page, 'Os', 'Cameras', 'Obstacles', 'Ntrip');
  await demoFlag(page, 'mowbiteDemoSight', 'NO_POSE');
  await page.goto('/sensors/');
  const corrections = page.locator('[data-card="corrections"]');
  await expect(corrections.locator('[data-row="os_ntrip_state"]')).toHaveText('NTRIPConnected');
  await expect(corrections.locator('summary')).toHaveText(/^Correction data age\d+\.\d.s$/);
  await corrections.locator('summary').click();
  await expect(corrections.getByText(/^\d+\.\d–\d+\.\d s$/)).toBeVisible();

  const cameras = page.locator('[data-card="cameras"]');
  await expect(cameras.locator('[data-row]')).toHaveCount(4);
  await expect(cameras.locator('[data-row="os_obstacle_sight"]')).toHaveText("Obstacle detectionCan't seeThe mower doesn't know its position or heading yet");
  const front = cameras.locator('[data-row="stereo_state"]');
  await expect(front.locator('summary')).toHaveText('Front cameraReadyNothing detected · 4.9 images/s');
  await expect(front.getByText('Images analyzed')).toBeHidden();
  await front.locator('summary').click();
  await expect(front.locator('dl')).toHaveText('Images analyzed4.9/sProcessing time per image86 msLive viewoff, nobody watching');
  await expect(front.getByText(/^Live view \d+–\d+ images\/s$/)).toBeVisible();
  await expect(cameras.locator('dl')).toHaveCount(1);
  // none of them has a card of its own any more
  await expect(page.getByRole('heading', {name: 'Other'})).toHaveCount(0);

  // a pause, a state the app doesn't know, and one that stopped reporting: none of them looks like running
  await demoFlagNow(page, 'mowbiteDemoSensors', {stereo_state: 'paused_hot: SoC 92 C', vision_state: 'dreaming: of sheep', vision_right_state: null, rain: 'dry'});
  await expect(front.locator('summary')).toHaveText("Front cameraToo hotThe mower's computer is too hot, the camera pauses");
  await expect(cameras.locator('[data-row="vision_state"] summary')).toHaveText('Left side cameradreamingof sheep');
  await expect(cameras.locator('[data-row="vision_right_state"] summary')).toHaveText('Right side camera–', {timeout: 20_000});
});

test('a mower without cameras has none of these cards, a sensor the app does not know keeps its own', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoSensors', {rain: 'dry'});
  await page.goto('/sensors/');
  await expect(page.locator('[data-card="temperatures"]')).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Other'})).toBeVisible();
  await expect(page.getByText('dry', {exact: true})).toBeVisible();
  await expect(page.locator('[data-card="cameras"], [data-card="corrections"]')).toHaveCount(0);
});
