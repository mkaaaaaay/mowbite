import type {Page} from '@playwright/test';
import {bladeOn, demoCameras, demoDocked, demoFlag, demoWith, expect, SIM, tab, test} from './app';

// the picture the camera view shows right now, as text: the demo draws the camera's name into each one of its stream
const picture = (page: Page) =>
  page.evaluate(() => {
    const img = document.querySelector<HTMLImageElement>('[data-camera] img');
    return img?.src
      ? fetch(img.src).then(
          (r) => r.text(),
          () => '',
        )
      : '';
  });

// the camera picture switched on for the dashboard, and back there
async function onDashboard(page: Page) {
  await tab(page, '/settings').click();
  await page.getByRole('tab', {name: 'App'}).click();
  await page.locator('#look summary').click();
  await page.getByRole('checkbox', {name: 'Camera picture'}).check();
  await tab(page, '/').click();
  return page.locator('[data-camera]');
}

// the cameras of a mower with MowBite OS: the demo is an OpenMower and has none until a test switches them on. it's out
// mowing when it opens, the blade running: no picture until it's home
test.describe('cameras', () => {
  test.skip(SIM, 'the demo mower only');

  test('webrtc turned down: the same camera once more with mjpeg', async ({page}) => {
    await demoWith(page, 'Cameras');
    await page.addInitScript(() => ((window as {mowbiteDemoCameraWebrtc?: boolean}).mowbiteDemoCameraWebrtc = true));
    await page.goto('/');
    const camera = await onDashboard(page);
    await demoDocked(page);
    await expect(camera.locator('img')).toBeVisible();
    await expect(camera).not.toContainText('No picture');
  });

  test("reached over the mower's own Wi-Fi: the sentence, no picture asked for", async ({page}) => {
    await demoWith(page, 'Host', 'Os', 'Cameras');
    await demoFlag(page, 'mowbiteDemoHotspot', 'inside');
    await page.goto('/');
    const camera = await onDashboard(page);
    await demoDocked(page);
    await expect(camera).toContainText("The live picture isn't available on the mower's Wi-Fi yet.");
    await expect(camera.locator('img')).toHaveCount(0);
  });

  test('AI view switches the boxes in the picture, only where the camera has them', async ({page}) => {
    // (a newer MowBite OS takes the switch, the plain demo is an OpenMower)
    await demoWith(page, 'Os', 'Cameras');
    await page.goto('/');
    const camera = await onDashboard(page);
    await demoDocked(page);
    const ai = camera.getByRole('button', {name: 'AI view'});
    await expect(ai).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => picture(page)).toContain('leaf 0.87');
    await ai.click();
    await expect(ai).toHaveAttribute('aria-pressed', 'false');
    await expect(camera.locator('img')).toBeVisible();
    await expect.poll(() => picture(page)).not.toContain('leaf 0.87');
    await camera.getByRole('button', {name: 'Rear camera'}).click();
    await expect(camera.getByRole('button', {name: 'AI view'})).toHaveCount(0);
  });

  test('on the dashboard once switched on: why there is none while the blade runs, then the picture, the cameras to switch', async ({page}) => {
    await demoWith(page, 'Cameras');
    await page.goto('/');
    await expect(page.locator('[data-camera]')).toHaveCount(0);

    const camera = await onDashboard(page);
    await expect(camera).toContainText('No picture');
    await expect(camera).toContainText('Not while the blade is running');

    await demoDocked(page);
    await expect(camera.locator('img')).toBeVisible();
    await expect(camera).not.toContainText('No picture');
    const front = camera.getByRole('button', {name: 'Front camera'});
    await expect(front).toHaveAttribute('aria-pressed', 'true');
    await camera.getByRole('button', {name: 'Rear camera'}).click();
    await expect(camera.getByRole('button', {name: 'Rear camera'})).toHaveAttribute('aria-pressed', 'true');
    await expect(camera.locator('img')).toHaveCount(1);
    await expect.poll(() => picture(page)).toContain('Rear camera');

    // a tap on the picture puts the buttons on it away and brings them back
    await camera.getByRole('button', {name: 'Hide the buttons'}).click();
    await expect(front).toBeHidden();
    await camera.getByRole('button', {name: 'Show the buttons'}).click();
    await expect(front).toBeVisible();

    // over the whole screen and back, the picture stays the same one
    await camera.getByRole('button', {name: 'Full screen', exact: true}).click();
    await expect(camera.getByRole('button', {name: 'Leave full screen'})).toBeVisible();
    await expect(camera.getByRole('button', {name: 'Hide the camera picture'})).toHaveCount(0);
    await camera.getByRole('button', {name: 'Leave full screen'}).click();
    await expect(camera.getByRole('button', {name: 'Full screen', exact: true})).toBeVisible();
    await expect.poll(() => picture(page)).toContain('Rear camera');

    // turned down: the reason, and once more. two watching already is tried once more quietly first
    await page.evaluate(() => ((window as {mowbiteDemoCameraRefuse?: string[]}).mowbiteDemoCameraRefuse = ['CAMERA_BUSY', 'CAMERA_BUSY']));
    await camera.getByRole('button', {name: 'Left side camera'}).click();
    await expect(camera).toContainText('Connecting to the camera');
    await expect(camera).toContainText('Two are watching already, at most two at a time');
    await camera.getByRole('button', {name: 'Try again'}).click();
    await expect.poll(() => picture(page)).toContain('Obstacle camera left');

    // off on the picture itself, on again in the status card
    await camera.getByRole('button', {name: 'Hide the camera picture'}).click();
    await expect(camera).toHaveCount(0);
    const onOff = page.getByRole('button', {name: 'Camera picture', exact: true});
    await expect(onOff).toHaveAttribute('aria-pressed', 'false');
    // small at the top right, beside the headline rather than above it
    const [own, beside] = await Promise.all([onOff.boundingBox(), onOff.locator('..').boundingBox()]);
    expect(own!.width).toBe(30);
    expect(Math.abs(own!.x + own!.width - (beside!.x + beside!.width))).toBeLessThan(1);
    await onOff.click();
    await expect(camera.locator('img')).toBeVisible();
  });

  test('switching through quickly asks only for the last camera, one turned down as busy is tried once more quietly', async ({page}) => {
    await demoWith(page, 'Cameras');
    await page.goto('/');
    const camera = await onDashboard(page);
    await demoDocked(page);
    await expect.poll(() => picture(page)).toContain('Stereo camera');

    const asked = () => page.evaluate(() => (window as {mowbiteDemoCameraAsked?: number}).mowbiteDemoCameraAsked ?? 0);
    const before = await asked();
    await camera.getByRole('button', {name: 'Left side camera'}).click();
    await camera.getByRole('button', {name: 'Right side camera'}).click();
    await camera.getByRole('button', {name: 'Rear camera'}).click();
    await expect.poll(() => picture(page)).toContain('Rear camera');
    expect(await asked()).toBe(before + 1);

    await page.evaluate(() => ((window as {mowbiteDemoCameraRefuse?: string}).mowbiteDemoCameraRefuse = 'CAMERA_BUSY'));
    await camera.getByRole('button', {name: 'Front camera'}).click();
    await expect.poll(() => picture(page)).toContain('Stereo camera');
    await expect(camera).not.toContainText('No picture');
  });

  test('a camera locked after a crash: unlocked with two taps, turned down while the mower works', async ({page}) => {
    await demoWith(page, 'Cameras');
    await demoFlag(page, 'mowbiteDemoCameraLocked', 'stereo');
    await page.goto('/');
    const camera = await onDashboard(page);
    await expect(camera).toContainText('crashed while this camera ran');
    await expect(camera).toContainText('kernel panic');
    const unlock = camera.locator('[data-camera-unlock]');
    const twice = async () => {
      await unlock.click();
      await expect(unlock).toHaveText('Really unlock the camera?');
      await page.waitForTimeout(700);
      await unlock.click();
    };
    await twice();
    await expect(camera.getByRole('alert')).toContainText('only while the mower stands');

    await demoDocked(page);
    await twice();
    await expect(camera.locator('img')).toBeVisible();
    await expect(camera).not.toContainText('No picture');
  });

  test("a stream its address doesn't let in: why, and the next try with a new one from the mower", async ({page}) => {
    await demoWith(page, 'Cameras');
    await page.goto('/');
    const camera = await onDashboard(page);
    await demoDocked(page);
    await expect.poll(() => picture(page)).toContain('Stereo camera');

    await page.evaluate(() => ((window as {mowbiteDemoCameraStatus?: number}).mowbiteDemoCameraStatus = 401));
    await camera.getByRole('button', {name: 'Rear camera'}).click();
    await expect(camera).toContainText("The mower didn't accept the connection.");
    await expect(camera).toContainText('HTTP 401');
    await expect(camera.locator('img')).toHaveCount(0);
    await camera.getByRole('button', {name: 'Try again'}).click();
    await expect.poll(() => picture(page)).toContain('Rear camera');
    await expect(camera).not.toContainText('No picture');
  });

  test('none on a mower without them, ones that come up while the app is open show without a reload and leave when their process ends', async ({page}) => {
    await page.goto('/settings/');
    await page.getByRole('tab', {name: 'App'}).click();
    await page.locator('#look summary').click();
    await expect(page.getByRole('checkbox', {name: 'Mow motor', exact: true})).toBeVisible();
    await expect(page.getByRole('checkbox', {name: 'Camera picture'})).toHaveCount(0);

    await demoCameras(page, true);
    await page.getByRole('checkbox', {name: 'Camera picture'}).check();
    await tab(page, '/').click();
    const camera = page.locator('[data-camera]');
    await demoDocked(page);
    await expect.poll(() => picture(page)).toContain('Stereo camera');

    await demoCameras(page, false);
    await expect(camera).toHaveCount(0);
    await demoCameras(page, true);
    await expect.poll(() => picture(page)).toContain('Stereo camera');
  });

  test('in recording mode the map or a camera', async ({page}) => {
    await demoWith(page, 'Cameras');
    await page.goto('/record/');
    await demoDocked(page);
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    const view = page.getByRole('group', {name: 'View'}).first();
    await expect(view.getByRole('button', {name: 'Map'})).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-camera]')).toHaveCount(0);

    await view.getByRole('button', {name: 'Rear camera'}).click();
    await expect.poll(() => picture(page)).toContain('Rear camera');
    // the stick stays on the picture
    await expect(page.locator('[data-camera]')).toBeVisible();

    // the blade by hand: no picture, and why
    await bladeOn(page);
    await expect(page.locator('[data-camera]')).toContainText('Not while the blade is running');
    await page.locator('button:visible', {hasText: 'Blade off'}).click();
    await expect(page.locator('[data-camera] img')).toBeVisible();

    await view.getByRole('button', {name: 'Map'}).click();
    await expect(page.locator('[data-camera]')).toHaveCount(0);
  });

  test('sideways the choice at the top', async ({page, isMobile}) => {
    test.skip(!isMobile, 'Sideways is on phones');
    await demoWith(page, 'Cameras');
    await page.goto('/record/');
    await demoDocked(page);
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    await page.getByRole('button', {name: 'Landscape', exact: true}).click();
    await expect(page.getByRole('button', {name: 'Portrait'})).toBeVisible();
    const view = page.getByRole('group', {name: 'View'});
    await view.getByRole('button', {name: 'Front'}).click();
    await expect.poll(() => picture(page)).toContain('Stereo camera');
    await expect(page.getByRole('button', {name: 'Zoom in'})).toHaveCount(0);
    await view.getByRole('button', {name: 'Map'}).click();
    await expect(page.getByRole('button', {name: 'Zoom in'})).toBeVisible();
  });
});
