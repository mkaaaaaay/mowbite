import type {Page} from '@playwright/test';
import de from '@/lib/i18n/de';
import {
  bladeOn,
  demoAction,
  demoDocked,
  demoDrive,
  demoEmergency,
  demoFlag,
  demoHas,
  demoState,
  demoWith,
  expect,
  lawnPoint,
  SIM,
  tab,
  test,
  visibleAreas,
} from './app';

// the pages without a tab of their own, by the tab each belongs to
const PAGES = [
  ['/record/', '/map', 'Record', 'Map'],
  ['/hand/', '/', 'Hand mowing', 'Dashboard'],
  ['/setup/', '/settings', 'Setup', 'Settings'],
  ['/calibration/', '/settings', 'Calibration', 'Settings'],
  ['/expert/', '/settings', 'Expert', 'Settings'],
] as const;
const back = (page: Page) => page.locator('main:visible').getByRole('link', {name: 'Back', exact: true});
const url = (path: string) => new RegExp(`${path === '/' ? '' : path}/$`);
// MowBite OS on a Tron with all the pages
const tron = async (page: Page) => {
  await demoWith(page, 'Os', 'Setup', 'Calibration', 'Geometry', 'Expert');
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
};
// a page loaded anew forgets this, a link within the app keeps it
const mark = (page: Page) => page.evaluate(() => void ((window as unknown as {sameLoad: boolean}).sameLoad = true));
const sameLoad = (page: Page) => page.evaluate(() => 'sameLoad' in window);

test.describe('pages under a tab', () => {
  test.skip(SIM, 'the demo mower only');

  for (const [path, parent, title, name] of PAGES)
    test(`${path} belongs to its tab, the arrow by its title leads there`, async ({page}) => {
      await tron(page);
      await page.goto(path);
      if (path === '/hand/') await page.getByRole('button', {name: 'Understood'}).click();
      await expect(page.getByRole('heading', {level: 1, name: title, exact: true})).toBeVisible();
      // marked, but the page shown isn't the tab's own
      const own = page.getByRole('navigation').getByRole('link', {name, exact: true});
      await expect(page.locator('nav a[aria-current]')).toHaveCount(1);
      await expect(own).toHaveAttribute('aria-current', 'true');
      await expect(own).toHaveClass(/active/);
      await mark(page);
      await back(page).click();
      await expect(page).toHaveURL(url(parent));
      await expect(own).toHaveAttribute('aria-current', 'page');
      await expect(back(page)).toHaveCount(0);
      expect(await sameLoad(page)).toBe(true);
    });

  test("the overview's tab stays red during an emergency stop, on the page under it too", async ({page}) => {
    await tron(page);
    await page.goto('/hand/');
    await page.getByRole('button', {name: 'Understood'}).click();
    await demoEmergency(page, ['LIFT']);
    const own = page.getByRole('navigation').getByRole('link', {name: 'Dashboard, Emergency stop'});
    await expect(own).toHaveAttribute('aria-current', 'true');
    await expect(own.locator('circle[class*="alarmDot"]')).toBeVisible();
  });

  // a page that asks before it's left: the tab and the arrow by the title ask the same, the answer to stay stays
  async function bothAsk(page: Page, path: string, parent: string, question: string) {
    const ask = page.getByRole('alertdialog', {name: question});
    const said: string[] = [];
    for (const way of [tab(page, parent), back(page)]) {
      await way.click();
      await expect(ask).toBeVisible();
      said.push(await ask.innerText());
      await expect(page).toHaveURL(url(path));
      await ask.getByRole('button', {name: 'Stay'}).click();
      await expect(ask).toHaveCount(0);
      // (a way that goes on after the question would be there by now)
      await page.waitForTimeout(500);
      await expect(page).toHaveURL(url(path));
    }
    expect(said[1]).toBe(said[0]);
    await back(page).click();
    return ask;
  }

  test('the arrow out of a recording asks like the tab', async ({page, isMobile}) => {
    await page.goto('/record/');
    await demoDocked(page);
    await expect(back(page)).toBeVisible();
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    await demoDrive(page, [
      [-0.4, 0, 3],
      [0, 0, 1],
    ]);
    await page.locator('button:visible', {hasText: 'Record outline'}).first().click();
    await demoDrive(page, [[-0.4, 0, 3]]);
    // upright on the phone the title goes and the arrow with it
    if (isMobile) return expect(back(page)).toHaveCount(0);
    const ask = await bothAsk(page, '/record', '/map', 'End recording mode?');
    expect(await demoState(page)).toBe('AREA_RECORDING');
    await expect(ask).toContainText("The area isn't saved yet and is lost when recording mode ends.");
    await ask.getByRole('button', {name: 'Discard and end'}).click();
    await expect(page).toHaveURL(url('/map'));
    await expect.poll(() => demoState(page)).toBe('IDLE');
  });

  test('the arrow out of mowing by hand asks like the tab while the blade turns', async ({page, isMobile}) => {
    await tron(page);
    await page.goto('/hand/');
    await demoDocked(page);
    await page.getByRole('button', {name: 'Understood'}).click();
    await expect.poll(() => demoState(page)).toBe('MANUAL_MOWING');
    await demoDrive(page, [[-0.5, 0, 2]]);
    await bladeOn(page);
    const blade = expect.poll(async () => (await demoHas<{blade_running?: number}>(page, 'robot_state/json')).blade_running === 1);
    await blade.toBe(true);
    if (isMobile) return expect(back(page)).toHaveCount(0);
    const ask = await bothAsk(page, '/hand', '/', 'End mowing by hand?');
    expect(await demoState(page)).toBe('MANUAL_MOWING');
    await ask.getByRole('button', {name: 'Blade off and end'}).click();
    await expect(page).toHaveURL(url('/'));
    await expect.poll(async () => (await demoHas<{blade_running?: number}>(page, 'robot_state/json')).blade_running === 1).toBe(false);
    await expect.poll(() => demoState(page)).toBe('IDLE');
  });

  // changes to the map stay while the app runs: no question from the tab, none from the arrow, nothing lost
  test('the arrow back to the map keeps its unsaved changes', async ({page}) => {
    await page.goto('/record/');
    await tab(page, '/map').click();
    await expect(visibleAreas(page).first()).toBeVisible();
    await mark(page);
    const at = await lawnPoint(page);
    await page.mouse.click(at.x, at.y);
    const name = page.getByRole('textbox').first();
    await expect(name).not.toHaveValue('');
    await name.fill('Changed here');
    const unsaved = tab(page, '/map').getByTitle('Unsaved changes');
    await expect(unsaved).toBeVisible();
    for (const way of [tab(page, '/map'), back(page)]) {
      await page.goBack();
      await expect(page).toHaveURL(url('/record'));
      await expect(unsaved).toBeVisible();
      await way.click();
      await expect(page).toHaveURL(url('/map'));
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await expect(unsaved).toBeVisible();
      await expect(name).toHaveValue('Changed here');
    }
    expect(await sameLoad(page)).toBe(true);
  });

  test('no arrow while the calibration is driven by hand, the drive goes on when a tab leaves it', async ({page}) => {
    await page.goto('/calibration/');
    await demoDocked(page);
    await expect(back(page)).toBeVisible();
    await page.getByRole('button', {name: 'Start calibration'}).click();
    const sheet = page.getByRole('dialog', {name: 'Ready to calibrate?'});
    await sheet.getByRole('checkbox', {name: /Room to drive/}).check();
    await sheet.getByRole('checkbox', {name: /You stay with it/}).check();
    await sheet.getByRole('button', {name: "Let's go"}).click();
    await page.getByRole('button', {name: 'Start calibration'}).click();
    await expect(page.getByText('Stand still 10 s', {exact: true})).toBeVisible();
    await expect(back(page)).toHaveCount(0);
    await tab(page, '/settings').click();
    await expect(page).toHaveURL(url('/settings'));
    expect(await demoState(page)).toBe('AREA_RECORDING');
  });

  test("the arrow leaves MowBite OS's calibration drive like the tab: it goes on, STOP stays", async ({page}) => {
    await demoWith(page, 'Os', 'Calibration', 'Geometry', 'DockTest');
    await page.goto('/calibration/');
    const sub = () => demoHas<{current_sub_state: string}>(page, 'robot_state/json').then((s) => s.current_sub_state);
    // stopped on the lawn, off its dock
    await expect.poll(() => demoState(page)).toBe('MOWING');
    await demoAction(page, 'mower_logic:mowing/abort_mowing');
    await demoAction(page, 'mower_logic:docking/abort_docking');
    await expect.poll(() => demoState(page)).toBe('IDLE');
    await page.getByRole('button', {name: 'Start the calibration drive'}).click();
    const sheet = page.getByRole('dialog', {name: 'The mower moves in a moment'});
    for (const box of await sheet.getByRole('checkbox').all()) await box.check();
    await sheet.getByRole('button', {name: 'Let the mower drive'}).click();
    await expect.poll(sub).toBe('CALIBRATING');
    const stop = page.getByRole('button', {name: 'STOP', exact: true});
    for (const way of [tab(page, '/settings'), back(page)]) {
      await expect(page.getByRole('heading', {name: 'Calibration drive running'})).toBeVisible();
      const at = await stop.boundingBox();
      await way.click();
      await expect(page).toHaveURL(url('/settings'));
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      expect(await sub()).toBe('CALIBRATING');
      expect(await stop.boundingBox()).toEqual(at);
      await page.goBack();
      await expect(page).toHaveURL(url('/calibration'));
    }
  });

  // the title first, then the state, then the weather: the title whole beside the arrow, the weather whole or not there
  for (const locale of ['en-US', 'de-DE'])
    test.describe(locale, () => {
      test.use({locale});
      test('the title is whole on a narrow phone, the weather gives way first', async ({page, isMobile}) => {
        test.skip(!isMobile, 'the room of a phone');
        await tron(page);
        const h = Math.floor(Date.now() / 3_600_000) * 3600;
        await page.route('https://api.open-meteo.com/**', (r) =>
          r.fulfill({
            json: {
              current: {temperature_2m: 21, weather_code: 1, is_day: 1, precipitation: 0},
              hourly: {time: [h], precipitation: [0], precipitation_probability: [0]},
              daily: {time: [h], temperature_2m_max: [24], temperature_2m_min: [12]},
            },
          }),
        );
        const say = (text: string) => (locale === 'de-DE' ? de[text] : text);
        const seen: string[] = [];
        const look = async (path: string) => {
          for (const width of [540, 412, 360, 340]) {
            await page.setViewportSize({width, height: 780});
            const at = await page.evaluate(() => {
              const row = [...document.querySelectorAll('main h1')].find((e) => e.checkVisibility())!.closest('[class*="_sub"]')!;
              const box = (s: string) => row.querySelector(s)!.getBoundingClientRect();
              const h1 = row.querySelector('h1')!;
              const chip = row.querySelector('[data-status] > span')!;
              const [arrow, title, state, weather, rest] = [box('a[aria-label]'), h1.getBoundingClientRect(), box('[data-status]'), box('[class*="_weather"]'), box('[class*="_rest"] > div')];
              const out = weather.top >= rest.bottom;
              return {
                arrow: [arrow.width, arrow.height],
                title: h1.scrollWidth <= h1.clientWidth && title.height < 50 && title.left >= arrow.right && title.right <= innerWidth - 16,
                state: state.right <= innerWidth - 16 && (state.left >= title.right || state.top >= title.bottom),
                whole: chip.scrollWidth <= chip.clientWidth,
                weather: out ? 'gone' : weather.left >= state.right && weather.right <= innerWidth - 15.5 && weather.top >= rest.top ? 'there' : 'cut',
                wide: document.documentElement.scrollWidth <= innerWidth,
              };
            });
            const where = `${path} ${width}`;
            expect(at, where).toMatchObject({arrow: [42, 42], title: true, state: true, wide: true});
            expect(at.weather, where).not.toBe('cut');
            // it only shows next to a state that's whole
            if (at.weather === 'there') expect(at.whole, where).toBe(true);
            seen.push(`${width} ${at.weather}`);
          }
        };
        // a load anew would forget it
        await page.goto('/settings/#look');
        await page.getByRole('switch', {name: say('Show the weather for the garden')}).check();
        for (const [path, , title] of PAGES) {
          await page.evaluate((to) => (window as unknown as {next: {router: {push: (to: string) => void}}}).next.router.push(to), path);
          if (path === '/hand/') await page.getByRole('button', {name: say('Understood')}).click();
          await expect(page.getByRole('heading', {level: 1, name: say(title), exact: true})).toBeVisible();
          await expect(page.locator('main:visible [data-status]')).toBeVisible();
          await expect(page.locator('main:visible [class*="_weather"]')).toBeAttached();
          await look(path);
        }
        // a long word for the state
        await demoDocked(page);
        await expect(page.locator('main:visible [data-status]')).toHaveText(say('Charging in the dock'));
        await look('docked');
        expect(seen).toContain('540 there');
        expect(seen).toContain('340 gone');
      });
    });
});
