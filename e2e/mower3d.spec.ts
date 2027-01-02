import type {Page} from '@playwright/test';
import {statSync} from 'node:fs';
import {cube, demoEmergency, demoFlag, demoWith, expect, model3d, needsChip, NX, open3d as open, SIM, test, view3d as view, WITH_CHIP} from './app';

// The 3D view of the other mowers, a Tron's is in tron3d.spec.ts

test.use(WITH_CHIP);

const CLASSIC = {width: 0.425, front: 0.47, rear: 0.1, blade: 0.18, bladeAhead: 0.18, bladeOffset: 0};
const TANGO = {width: 0.535, front: 0.57, rear: 0.205, blade: 0.3, bladeAhead: 0.225, bladeOffset: 0};

// the settings the demo mower keeps
const withSettings = (page: Page, settings: object) => demoFlag(page, 'mowbiteDemoSettings', settings);
// how long each model file is that the page loads
function modelFiles(page: Page) {
  const files: [string, number][] = [];
  page.on('response', async (r) => {
    const name = /media\/(\w+)[^/]*\.bin/.exec(r.url())?.[1];
    if (name) files.push([name, (await r.body()).length]);
  });
  return files;
}

test.describe('the 3D view of other mowers', () => {
  test.skip(SIM, 'the demo mower only');

  test('is there with OpenMower too, for a mower with the sizes of one it has', async ({page}) => {
    await withSettings(page, {mower: NX});
    await page.goto('/');
    await expect(cube(page)).toBeVisible();
  });

  test('goes by the icon without sizes', async ({page}) => {
    await withSettings(page, {icons: {mower: 'nx100'}});
    await page.goto('/');
    await expect(cube(page)).toBeVisible();
  });

  test('is not there for a mower it has no model of', async ({page}) => {
    await withSettings(page, {mower: {...TANGO, width: 0.6}, icons: {mower: 'triangle'}, dashboard: {model: true}});
    await page.goto('/');
    await expect(page.locator('main').getByText('Progress')).toBeVisible();
    await expect(page.getByText(/^Mow ESC/)).toBeVisible();
    await expect(cube(page)).toHaveCount(0);
    await expect(page.locator('[data-model3d]')).toHaveCount(0);
  });

  test.describe('drawn', () => {
    test.beforeEach(({page}) => needsChip(page));

    test('an NX with OpenMower shows what it measures and loads nothing of a Tron', async ({page}) => {
      const files = modelFiles(page);
      await withSettings(page, {mower: NX, icons: {mower: 'punisher'}});
      await page.goto('/');
      await open(page);
      await view(page).getByRole('button', {name: 'Temperatures'}).click();
      for (const label of ['Mow ESC', 'Mow motor', 'Left ESC', 'Right ESC']) await expect(view(page).locator('small', {hasText: label})).toBeVisible();
      await view(page).getByRole('button', {name: 'Battery', exact: true}).click();
      await expect(view(page).locator('small', {hasText: 'Battery'})).toBeVisible();
      await expect(view(page).getByRole('button', {name: 'Pause'})).toBeEnabled();
      await expect.poll(() => files.length).toBe(3);
      expect(files.sort()).toEqual([['large', 1291208], ['shadow', 5184], ['station', 129128]]);
    });

    test('its model on the dashboard has the mow ESC beside it', async ({page}) => {
      const files = modelFiles(page);
      await withSettings(page, {mower: NX, dashboard: {model: true, temps3d: ['om_mow_esc_temp']}});
      await page.goto('/');
      const model = model3d(page);
      await expect(model).toHaveAttribute('data-model3d', 'ready');
      await expect(model.getByText('Mow ESC')).toBeVisible();
      await expect.poll(() => files.length).toBe(3);
      expect(files.sort()).toEqual([['shadow', 5184], ['small', 386052], ['station', 129128]]);
    });

    test('a Classic 500B is drawn as one, its logo can be switched off', async ({page}) => {
      const files = modelFiles(page);
      await withSettings(page, {mower: CLASSIC});
      await page.goto('/');
      await open(page);
      const show = view(page).getByRole('button', {name: 'Show', exact: true});
      const logo = view(page).getByRole('switch', {name: 'Brand logo'});
      await show.click();
      await expect(logo).toBeChecked();
      await logo.uncheck();
      await view(page).getByRole('button', {name: 'Done'}).click();
      await expect(logo).toHaveCount(0);
      await show.click();
      await expect(logo).not.toBeChecked();
      expect(files.sort()).toEqual([['large', 1301356], ['shadow', 5184], ['station', 129128]]);
    });

    test('a Tango is drawn in the look of its icon, each with its logo', async ({page}) => {
      const files = modelFiles(page);
      for (const icon of ['jd-tango', 'sabo-mowit', 'sabo-mowit-2']) {
        files.length = 0;
        await withSettings(page, {mower: TANGO, icons: {mower: icon}});
        await page.goto('/');
        await open(page);
        await view(page).getByRole('button', {name: 'Show', exact: true}).click();
        await expect(view(page).getByRole('switch', {name: 'Brand logo'})).toBeChecked();
        await expect.poll(() => files.map(([name]) => name).sort()).toEqual(['large', 'shadow', 'station']);
      }
    });

    test('the black NX has no logo to switch off', async ({page}) => {
      await withSettings(page, {mower: NX, icons: {mower: 'punisher'}});
      await page.goto('/');
      await open(page);
      await view(page).getByRole('button', {name: 'Show', exact: true}).click();
      await expect(view(page).getByRole('switch', {name: /^Weather/})).toBeVisible();
      await expect(view(page).getByRole('switch', {name: 'Brand logo'})).toHaveCount(0);
    });

    test('a Tron loads nothing of an NX', async ({page}) => {
      const files = modelFiles(page);
      await demoWith(page, 'Os', 'Host');
      await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
      await withSettings(page, {mower: NX, icons: {mower: 'nx100'}});
      await page.goto('/');
      await open(page);
      await expect.poll(() => files.length).toBe(3);
      expect(files.sort()).toEqual(['large', 'shadow', 'station'].map((name) => [name, statSync(`src/lib/mower3d/tron/${name}.bin`).size]));
    });

    test('an NX with MowBite OS has STOP over it and resets an emergency stop there', async ({page}) => {
      await demoWith(page, 'Os', 'Host');
      await demoFlag(page, 'mowbiteDemoPlatform', 'yardforce_nx60i');
      await withSettings(page, {mower: NX, icons: {mower: 'nx100'}});
      await page.goto('/');
      await open(page);
      await expect(view(page).locator('[data-remote-stop] button')).toBeVisible();
      await demoEmergency(page, ['TILT']);
      await expect(view(page).getByRole('button', {name: 'Reset emergency stop'})).toBeEnabled();
      await expect(view(page).getByRole('button', {name: 'Pause'})).toHaveCount(0);
    });
  });
});
