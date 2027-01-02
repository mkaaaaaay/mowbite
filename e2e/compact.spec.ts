import type {Page} from '@playwright/test';
import {cutOff, demoAction, demoAround, demoBack, demoDocked, demoDrop, demoEmergency, demoFlag, demoFlagNow, demoHas, demoRefuseReset, demoState, demoStopped, demoWith, expect, middle, model3d, needsChip, NX, SIM, STILL_TILTED, test, view3d, WITH_CHIP} from './app';

// The dashboard with the 3D model as the stage of the status card: its head and the buttons on it, the map fits under it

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

  test('says how far it got, the battery, the Wi-Fi and the GPS in its head, with no rows for them', async ({page}) => {
    await open(page);
    await expect(status(page).getByText(/^\d+\s?% · .+ left · since \d\d:\d\d/)).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^Battery level \d+\s%$/})).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^Wi-Fi: -\d+ dBm · /})).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^GPS: .+ cm · RTK fix$/})).toBeVisible();
    for (const label of ['Progress', 'Battery', 'Wi-Fi']) await expect(status(page).getByText(label, {exact: true})).toHaveCount(0);
    // a warning still gets its row
    await demoAround(page, {rain: true});
    await expect(status(page).getByText('Rain', {exact: true})).toBeVisible();
    await expect(status(page).getByText(/^0\.\d\d m\/s$/)).toBeVisible();
    // the same in an emergency stop, without how far it got and how fast it drives
    await demoEmergency(page, ['LIFT']);
    await expect(status(page).getByRole('heading', {name: 'Emergency stop'})).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^Battery level \d+\s%$/})).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^GPS: /})).toBeVisible();
    for (const gone of [/ left/, / m\/s$/, /^Progress$/, /^Free the mower/, /^Careful:/]) await expect(status(page).getByText(gone)).toHaveCount(0);
  });

  test('leaves out what is switched off', async ({page}) => {
    await open(page, {hidden: ['progress', 'battery', 'wifi']});
    await expect(status(page).getByText(/^since \d\d:\d\d/)).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^Battery level \d+\s%$/})).toBeVisible();
    await expect(status(page).getByRole('img', {name: /^Wi-Fi/})).toHaveCount(0);
  });

  test('has the GPS in the color of the fix', async ({page}) => {
    await open(page);
    const gps = status(page).locator('[data-gps]');
    await expect(gps).toHaveAttribute('data-gps', 'fix');
    await demoAround(page, {accuracy: 0.14});
    await expect(gps).toHaveAttribute('data-gps', 'warn');
    await expect(gps).toHaveText('GPS 14.0 cm');
    await demoAround(page, {accuracy: 999});
    await expect(gps).toHaveText('GPS no fix');
    await expect(gps).toHaveAttribute('data-gps', 'warn');
  });

  test('has the temperatures once they are picked, a warning anyway', async ({page}) => {
    await open(page);
    const motor = model3d(page).getByText('Mow motor');
    await expect(motor).toHaveCount(0);
    await demoAround(page, {motorTemp: 96});
    await expect(motor).toBeVisible();
    await demoAround(page, {motorTemp: 40});
    await expect(motor).toHaveCount(0);

    await page.getByRole('button', {name: 'Open 3D view'}).click();
    await view3d(page).getByRole('button', {name: 'Show', exact: true}).click();
    // (the voltage has no place on it)
    await expect(view3d(page).getByRole('switch', {name: 'Voltage, Dashboard'})).toHaveCount(0);
    await view3d(page).getByRole('switch', {name: 'Mow motor (°C), Dashboard'}).check();
    // the plain dashboard keeps its own list
    await view3d(page).getByRole('button', {name: 'Standard'}).click();
    await expect(view3d(page).getByRole('switch', {name: 'Left ESC (°C), Dashboard'})).toBeChecked();
    await view3d(page).getByRole('button', {name: '3D model'}).click();
    await expect(view3d(page).getByRole('switch', {name: 'Left ESC (°C), Dashboard'})).not.toBeChecked();
    await view3d(page).getByRole('button', {name: 'Done'}).click();
    await view3d(page).getByRole('button', {name: 'Close'}).click();
    await expect(motor).toBeVisible();
    await expect(model3d(page).getByText('Left ESC')).toHaveCount(0);
  });

  test('is seen from below too once dragged sideways, and turns back', async ({page}) => {
    await open(page);
    const on = page.getByRole('button', {name: 'Open 3D view'});
    const {x, y} = await middle(on);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 15, y, {steps: 3});
    await page.mouse.move(x + 15, y - 60, {steps: 6});
    await page.mouse.up();
    // (that far up it stops at the lawn without the way below it)
    await expect(on).toHaveAttribute('data-turned', '');
    await expect(view3d(page)).toHaveCount(0);
    await expect(on).not.toHaveAttribute('data-turned', '', {timeout: 20_000});
  });

  for (const [width, height] of [[320, 600], [360, 740], [844, 390]])
    test(`has all of its head and buttons on the screen, ${width}×${height}`, async ({page, isMobile}) => {
      test.skip(!isMobile, 'phones');
      await page.setViewportSize({width, height});
      await page.addInitScript(() => localStorage.setItem('lang', 'de'));
      await demoWith(page, 'Cameras');
      await open(page, {camera: true});
      // (the demo's own line over the page isn't there with a mower)
      await page.addStyleTag({content: '[data-page] > div:has(> button):not(:has(main)) {display: none}'});
      const parts = [status(page).getByRole('heading').first(), status(page).locator('[class*="_signs"]'), button(page, 'Kamerabild'), ...(await status(page).locator('button[class*="_command"]').all())];
      const tabs = (await page.locator('nav:visible').last().boundingBox())!;
      for (const p of parts) {
        const b = (await p.boundingBox())!;
        expect(b.y + b.height).toBeLessThan(tabs.y);
      }
      expect(await cutOff(status(page))).toEqual([]);
      // (no label broken inside a word)
      for (const b of parts.slice(3)) expect((await b.boundingBox())!.height).toBeCloseTo(58, 0);
      // the values stand clear of the buttons, also of a label in two lines
      const speed = (await status(page).getByText(/ m\/s$/).last().boundingBox())!;
      expect(speed.y + speed.height).toBeLessThan((await button(page, 'Pause').boundingBox())!.y);
    });

  test('a longer head makes the stage higher, the buttons stay at its foot', async ({page}) => {
    await page.setViewportSize({width: 360, height: 740});
    await open(page);
    const [stage, pause] = [(await model3d(page).boundingBox())!, (await button(page, 'Pause').boundingBox())!];
    await status(page).getByRole('heading').first().evaluate((h) => (h.textContent = 'Mowing the big back garden behind the house, on the left of the pond'));
    const now = (await model3d(page).boundingBox())!;
    expect(now.height).toBeGreaterThan(stage.height + 20);
    const at = (await button(page, 'Pause').boundingBox())!;
    expect(now.y + now.height - at.y).toBeCloseTo(stage.y + stage.height - pause.y, 0);
  });

  test('a tap on Pause as the emergency stop comes does not reset it', async ({page}) => {
    await open(page);
    const at = await middle(button(page, 'Pause'));
    const reset = button(page, 'Reset emergency stop');
    await demoEmergency(page, ['STOP']);
    await expect(reset).toBeVisible();
    // it stands where Pause was
    const r = (await reset.boundingBox())!;
    expect(at.x > r.x && at.x < r.x + r.width && at.y > r.y && at.y < r.y + r.height).toBe(true);
    await page.mouse.click(at.x, at.y);
    await expect(reset).toBeEnabled();
    expect(await demoStopped(page)).toBe(1);
    await expect(view3d(page)).toHaveCount(0);
    // then it does
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => demoStopped(page)).toBe(0);
    // what sets it off is held back in its place
    await expect(reset).toHaveCount(0);
    await expect(button(page, 'Go home')).toBeDisabled();
  });

  test('a refused reset stands over the button, under the stage, held back a moment there', async ({page}) => {
    await demoWith(page, 'Os');
    await open(page);
    await demoEmergency(page, ['TILT']);
    const reset = button(page, 'Reset emergency stop');
    await expect(reset).toBeEnabled();
    await demoRefuseReset(page, STILL_TILTED);
    await reset.click();
    const why = status(page).getByText('Stand it level, then reset it again.');
    await expect(why).toBeVisible();
    await expect(reset).toBeDisabled();
    await expect(reset).toBeEnabled();
    const [stage, words, below] = [(await model3d(page).boundingBox())!, (await why.boundingBox())!, (await reset.boundingBox())!];
    expect(words.y).toBeGreaterThanOrEqual(stage.y + stage.height);
    expect(below.y).toBeGreaterThanOrEqual(words.y + words.height);
    await demoRefuseReset(page, null);
    await reset.click();
    await expect.poll(() => demoStopped(page)).toBe(0);
  });

  const ink = (page: Page) => status(page).getByRole('heading').evaluate((h) => Math.min(...getComputedStyle(h).color.match(/\d+/g)!.slice(0, 3).map(Number)));

  test('gets dark round what an emergency stop came from, with light words in the light design, until it is reset', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('theme', 'light'));
    await open(page);
    await expect(status(page)).not.toHaveAttribute('data-glow');
    expect(await ink(page)).toBeLessThan(80);
    await demoEmergency(page, ['COLLISION']);
    await expect(status(page)).toHaveAttribute('data-glow', 'stop');
    await expect.poll(() => ink(page)).toBeGreaterThan(200);
    // gray and light again without the connection, dark once it's back
    await demoDrop(page);
    await expect(lost(page)).toBeVisible();
    await expect(status(page)).not.toHaveAttribute('data-glow');
    await expect.poll(() => ink(page)).toBeLessThan(80);
    await demoBack(page);
    await expect(status(page)).toHaveAttribute('data-glow', 'stop');
    await button(page, 'Reset emergency stop').click();
    await expect.poll(() => demoStopped(page)).toBe(0);
    await expect(status(page)).not.toHaveAttribute('data-glow');
  });

  test('gets dark round what is too warm, an emergency stop goes before it, in the 3D view too', async ({page}) => {
    await open(page);
    await demoAround(page, {motorTemp: 96});
    await expect(status(page)).toHaveAttribute('data-glow', 'heat');
    await expect(status(page).getByText('96 °C')).toBeVisible();
    await demoEmergency(page, ['LIFT']);
    await expect(status(page)).toHaveAttribute('data-glow', 'stop');
    await expect(status(page).getByText('96 °C')).toBeVisible();
    await page.getByRole('button', {name: 'Open 3D view'}).click();
    await expect(view3d(page).locator('> [data-glow="stop"]')).toBeVisible();
  });

  // everything in the card and under it with its place, and what the card says
  const places = async (page: Page) => {
    const boxes = [];
    for (const l of [status(page), model3d(page), ...(await status(page).locator('button:visible, a:visible').all()), page.locator('main section').nth(1)]) boxes.push(await l.boundingBox());
    return boxes.map((b) => [b!.x, b!.y, b!.width, b!.height].map(Math.round));
  };
  const lost = (page: Page) => status(page).getByText(/^(Connection lost, last data at|Verbindung verloren, letzte Daten um) /);

  for (const [name, before] of [
    ['mowing', async () => {}],
    ['on its way home', async (page: Page) => {
      await demoAction(page, 'mower_logic:mowing/abort_mowing');
      await expect.poll(() => demoState(page)).toBe('DOCKING');
    }],
    ['in the dock', async (page: Page) => demoDocked(page)],
    ['in an emergency stop', async (page: Page) => {
      await demoEmergency(page, ['STOP']);
      await expect(button(page, 'Reset emergency stop')).toBeEnabled();
    }],
  ] as const)
    test(`nothing moves when the connection is lost ${name}`, async ({page}) => {
      await open(page);
      await before(page);
      await page.waitForTimeout(1500);
      const was = await places(page);
      await demoDrop(page);
      await expect(lost(page)).toBeVisible();
      expect(await places(page)).toEqual(was);
      await expect(status(page).getByRole('img', {name: /^Battery level/})).toBeVisible();
      for (const sign of [/^GPS/, /^Wi-Fi/]) await expect(status(page).getByRole('img', {name: sign})).toHaveCount(0);
      for (const gone of [/ m\/s$/, / rpm$/, /^–$/, / left · /]) await expect(status(page).getByText(gone)).toHaveCount(0);
      for (const b of await status(page).locator('button[class*="_command"], button[class*="_reset"]').all()) await expect(b).toBeDisabled();
    });

  test('a drive announced gives way to the locked buttons when the connection is lost, the card as high as before', async ({page}) => {
    await demoWith(page, 'Os');
    await open(page);
    await demoDocked(page);
    await demoFlagNow(page, 'mowbiteDemoAnnounced', {by: 'schedule', command: 'mowing.start', seconds_left: 30});
    await expect(status(page).locator('[data-announced]')).toBeVisible();
    await page.waitForTimeout(500);
    const was = await status(page).boundingBox();
    await demoDrop(page);
    await expect(button(page, 'Start')).toBeDisabled();
    expect(await status(page).boundingBox()).toEqual(was);
  });

  for (const [name, label] of [['the reset of an emergency stop', 'Reset emergency stop'], ['the start', 'Start']] as const)
    test(`${name} is held back a moment once the connection is back`, async ({page}) => {
      await open(page);
      if (label === 'Start') await demoDocked(page);
      else await demoEmergency(page, ['STOP']);
      await expect(button(page, label)).toBeEnabled();
      await demoDrop(page);
      await expect(lost(page)).toBeVisible();
      // how long it stays locked with the data fresh again (ms)
      const held = page.evaluate(
        (label) =>
          new Promise<number>((done) => {
            let fresh = 0;
            const look = () => {
              const card = document.querySelector('main section')!;
              const b = [...card.querySelectorAll('button')].find((b) => b.textContent === label);
              if (!fresh && !card.textContent!.includes('Connection lost')) fresh = performance.now();
              if (fresh && b && !b.disabled) done(performance.now() - fresh);
              else requestAnimationFrame(look);
            };
            look();
          }),
        label,
      );
      await demoBack(page);
      expect(await held).toBeGreaterThan(700);
    });

  test('without the connection the emergency stop keeps its reason and what to do, its reset locked at its place', async ({page}) => {
    await demoWith(page, 'Os');
    await open(page);
    await demoEmergency(page, ['TILT']);
    const reset = button(page, 'Reset emergency stop');
    await expect(reset).toBeEnabled();
    await demoRefuseReset(page, STILL_TILTED);
    await reset.click();
    const why = status(page).getByText('Stand it level, then reset it again.');
    await expect(why).toBeVisible();
    await expect(reset).toBeEnabled();
    const at = (await reset.boundingBox())!;
    await demoDrop(page);
    await expect(lost(page)).toBeVisible();
    await expect(status(page).locator('[class*="_reason"]')).toBeVisible();
    await expect(why).toBeVisible();
    await expect(reset).toBeDisabled();
    expect((await reset.boundingBox())!.y).toBeCloseTo(at.y, 0);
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
    await page.setViewportSize({width: 412, height: 915});
    const before = (await map(page).boundingBox())!;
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
