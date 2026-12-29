import type {Page} from '@playwright/test';
import {demoAction, demoAround, demoDocked, demoEmergency, demoFlag, demoHas, demoState, expect, model3d, needsChip, NX, SIM, test, WITH_CHIP} from './app';

// The dashboard with the 3D model in the status card: its head says what else has rows, the map fits under it

test.use(WITH_CHIP);

const status = (page: Page) => page.locator('main section').first();
const map = (page: Page) => page.locator('main section[class*="_map"]');
const button = (page: Page, name: string | RegExp) => status(page).getByRole('button', {name, exact: true});
const undo = (page: Page) => button(page, /^Undo \(\d s\)$/);

async function open(page: Page, dashboard: object = {}) {
  await demoFlag(page, 'mowbiteDemoSettings', {mower: NX, icons: {mower: 'punisher'}, dashboard: {model: true, ...dashboard}});
  await page.goto('/');
  await expect.poll(() => demoState(page)).toBe('MOWING');
  await expect(model3d(page)).toHaveAttribute('data-model3d', 'ready');
}

test.describe('the dashboard with the 3D model', () => {
  test.skip(SIM, 'the demo mower only');
  test.beforeEach(({page}) => needsChip(page));

  test('says how far it got, the voltage and the Wi-Fi in its head, with no rows for them', async ({page}) => {
    await open(page);
    await expect(status(page).getByText(/^\d+\s?% · .+ left · since \d\d:\d\d/)).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^Battery level \d+\s%, \d\d\.\d V$/})).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^Wi-Fi: -\d+ dBm · /})).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^GPS: .+ cm · RTK fix$/})).toBeVisible();
    for (const label of ['Progress', 'Battery', 'Wi-Fi']) await expect(status(page).getByText(label, {exact: true})).toHaveCount(0);
    // a warning still gets its row
    await demoAround(page, {rain: true});
    await expect(status(page).getByText('Rain', {exact: true})).toBeVisible();
    // and an emergency stop all of them
    await demoEmergency(page);
    await expect(status(page).getByText('Progress', {exact: true})).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^Battery level \d+\s%$/})).toBeVisible();
  });

  test('leaves out what is switched off', async ({page}) => {
    await open(page, {hidden: ['progress', 'battery', 'wifi']});
    await expect(status(page).getByText(/^since \d\d:\d\d/)).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^Battery level \d+\s%$/})).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^Wi-Fi/})).toHaveCount(0);
  });

  test('has the satellite in the color of the fix', async ({page}) => {
    await open(page);
    const gps = status(page).locator('[data-gps]');
    await expect(gps).toHaveAttribute('data-gps', 'fix');
    await demoAround(page, {accuracy: 0.14});
    await expect(gps).toHaveAttribute('data-gps', 'float');
    await expect(gps).toHaveText('14.0 cm');
    await demoAround(page, {accuracy: 999});
    await expect(gps).toHaveAttribute('data-gps', 'none');
    await expect(gps).toHaveText('no fix');
    await expect(gps).toHaveAttribute('data-warn', 'true');
  });

  test('its map ends above the tabs with the mower in the middle of it', async ({page, isMobile}) => {
    test.skip(!isMobile, 'one column only');
    for (const size of [{width: 412, height: 839}, {width: 360, height: 740}]) {
      await page.setViewportSize(size);
      if (page.url() === 'about:blank') await open(page);
      const tabs = (await page.locator('nav:visible').last().boundingBox())!;
      const seen = async () => (await map(page).boundingBox())!;
      const top = (await seen()).y;
      const height = Math.min(size.width - 32, Math.max(242, tabs.y - top - 10));
      await expect.poll(async () => Math.abs((await seen()).height - height)).toBeLessThan(2);
      const mower = map(page).locator('g[class*="_mower"]:visible').first();
      await expect
        .poll(async () => {
          const [m, b] = [(await mower.boundingBox())!, await seen()];
          return Math.max(Math.abs(m.x + m.width / 2 - b.x - b.width / 2), Math.abs(m.y + m.height / 2 - b.y - b.height / 2));
        })
        .toBeLessThan(12);
    }
    // a row more above it: only its height changes
    const before = (await map(page).boundingBox())!;
    await page.setViewportSize({width: 412, height: 839});
    await demoAround(page, {rain: true});
    await expect(status(page).getByText('Rain', {exact: true})).toBeVisible();
    await expect.poll(async () => (await map(page).boundingBox())!.y).toBeGreaterThan(before.y);
    const [tabs, rained] = [(await page.locator('nav:visible').last().boundingBox())!, (await map(page).boundingBox())!];
    expect(Math.abs(tabs.y - rained.y - rained.height - 10)).toBeLessThan(3);
  });

  test('shows all of the garden in it while the mower stands', async ({page, isMobile}) => {
    test.skip(!isMobile, 'one column only');
    await page.setViewportSize({width: 360, height: 740});
    await open(page, {map: 'always'});
    await button(page, 'Go home').click();
    await demoDocked(page);
    await expect
      .poll(async () => {
        const b = (await map(page).boundingBox())!;
        const areas = await map(page).locator('polygon[data-area]:visible').evaluateAll((all) =>
          all.map((a) => a.getBoundingClientRect()).map(({top, bottom, left, right}) => ({top, bottom, left, right})),
        );
        return areas.length > 0 && b.height < b.width - 20 && areas.every((a) => a.top > b.y && a.bottom < b.y + b.height && a.left > b.x && a.right < b.x + b.width);
      })
      .toBe(true);
  });
});

test.describe('skipping', () => {
  test.skip(SIM, 'the demo mower only');
  const start = async (page: Page) => {
    await page.goto('/');
    await expect.poll(() => demoState(page)).toBe('MOWING');
    await expect(button(page, 'Skip')).toBeEnabled();
  };

  test('a double tap skips nothing and sets nothing off', async ({page}) => {
    await start(page);
    const {x, y, width, height} = (await button(page, 'Skip').boundingBox())!;
    await page.mouse.dblclick(x + width / 2, y + height / 2);
    await expect(button(page, 'Skip')).toBeVisible();
    await expect(undo(page)).toHaveCount(0);
    await expect(button(page, 'Whole area')).toHaveCount(0);
    // the second tap on what's chosen neither pauses nor sends it home
    for (const name of ['Skip this section', 'Skip area']) {
      await expect(button(page, 'Skip')).toBeEnabled();
      await button(page, 'Skip').click();
      await expect(button(page, name)).toBeEnabled();
      const at = (await button(page, name).boundingBox())!;
      await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2);
      await expect(undo(page)).toBeVisible();
      expect(await demoState(page)).toBe('MOWING');
      await undo(page).click();
      await expect(undo(page)).toHaveCount(0);
    }
  });

  test('neither can be chosen right after the choice opened, the way back can', async ({page}) => {
    await start(page);
    await page.clock.install();
    await button(page, 'Skip').click();
    for (const name of ['Skip this section', 'Skip area']) await expect(button(page, name)).toBeDisabled();
    await expect(button(page, 'Cancel')).toBeEnabled();
    await page.clock.runFor(1100);
    for (const name of ['Skip this section', 'Skip area']) await expect(button(page, name)).toBeEnabled();
  });

  test('the row stays as high while it can be taken back, on a narrow phone in German too', async ({page}) => {
    await needsChip(page);
    await page.setViewportSize({width: 360, height: 740});
    await page.addInitScript(() => localStorage.setItem('lang', 'de'));
    await open(page);
    const height = async () => (await button(page, 'Pause').boundingBox())!.height;
    const was = await height();
    await button(page, 'Überspringen').click();
    await button(page, 'Fläche überspringen').click();
    await expect(button(page, /^Rückgängig/)).toBeVisible();
    expect(await height()).toBe(was);
  });

  test('either one is taken back with the same button', async ({page}) => {
    await start(page);
    const at = async () => {
      const {current_area, current_path} = await demoHas<{current_area: number; current_path: number}>(page, 'robot_state/json');
      return `${current_area} ${current_path}`;
    };
    for (const name of ['Skip this section', 'Skip area']) {
      const before = await at();
      await button(page, 'Skip').click();
      await expect(button(page, 'Pause')).toHaveCount(0);
      await button(page, name).click();
      await undo(page).click();
      await expect(button(page, 'Pause')).toBeEnabled();
      await page.waitForTimeout(4500);
      expect(await at()).toBe(before);
    }
  });

  test('the choice closes by itself, and with an emergency stop', async ({page}) => {
    await start(page);
    await button(page, 'Skip').click();
    await expect(button(page, 'Cancel')).toBeVisible();
    await page.waitForTimeout(6000);
    await expect(button(page, 'Cancel')).toBeVisible();
    await expect(button(page, 'Cancel')).toHaveCount(0, {timeout: 4000});
    await expect(button(page, 'Pause')).toBeEnabled();
    await button(page, 'Skip').click();
    await demoAction(page, 'mower_logic:mowing/pause');
    await expect.poll(() => demoState(page)).toBe('PAUSED');
    await expect(button(page, 'Cancel')).toBeVisible();
    await demoEmergency(page);
    await expect(button(page, 'Cancel')).toHaveCount(0);
  });
});
