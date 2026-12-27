import type {Page} from '@playwright/test';
import de from '@/lib/i18n/de';
import {demoDrop, demoFlag, demoFlagNow, demoHas, demoState, demoWith, expect, SIM, tab, test} from './app';

test.skip(SIM, 'the demo mower only');

type Line = {t: number; level: 'WARN' | 'ERROR' | 'FATAL'; node: string; msg: string};
const now = () => Date.now() / 1000;
const LINES: Line[] = [
  {t: now() - 500, level: 'WARN', node: '/mowbite_base', msg: 'Left wheel slipped: 0.41 m driven, 0.12 m moved'},
  {t: now() - 400, level: 'ERROR', node: '/mowbite_planner', msg: `Path to swath 14 blocked after 3 tries: ${'cells 118,42 118,43 119,43 '.repeat(20)}end`},
  {t: now() - 300, level: 'WARN', node: '/mowbite_planner', msg: '<img src=x onerror="window.broken = 1"><b>bold</b>'},
  {t: now() - 200, level: 'FATAL', node: '/mowbite_camera', msg: 'No frame for 2.0 s'},
];
const mower = async (page: Page, ...more: Parameters<typeof demoWith>[1][]) => {
  await demoWith(page, 'Os', 'Expert', ...more);
  await demoFlag(page, 'mowbiteDemoLog', LINES);
};
const lines = (page: Page) => page.locator('main:visible [data-level]');
const pick = (page: Page, name: string) => page.locator('main:visible').getByRole('button', {name, exact: true}).click();
const seen = (page: Page, state: 'visible' | 'hidden') =>
  page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', {value: v, configurable: true});
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);

test.describe('the way there', () => {
  test('the last line of the mower settings, and found by what is on the page', async ({page}) => {
    await mower(page);
    await page.goto('/settings/');
    const line = page.locator('#expert');
    await expect(line).toHaveText('ExpertMower log, position, and all sensors');
    // under the garden file, the last one of its section
    expect(await line.evaluate((e) => [e.previousElementSibling?.id, e.nextElementSibling])).toEqual(['garden', null]);
    await line.click();
    await expect(page).toHaveURL(/\/expert\/$/);
    await expect(page.getByRole('heading', {level: 1, name: 'Expert', exact: true})).toBeVisible();
    await page.locator('main:visible').getByRole('link', {name: 'Back', exact: true}).click();
    await expect(page).toHaveURL(/\/settings\/$/);
    for (const word of ['expert', 'raw values', 'coordinates']) {
      await page.getByRole('searchbox', {name: 'Search settings'}).fill(word);
      const hit = page.getByRole('list', {name: 'Search settings'}).getByRole('button', {name: /^Expert/});
      await expect(hit).toBeVisible();
    }
    await page.getByRole('searchbox', {name: 'Search settings'}).press('Enter');
    await expect(page).toHaveURL(/\/expert\/$/);
  });

  test('only what the mower has: the log alone on an earlier MowBite OS', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/settings/');
    await page.locator('#expert').click();
    await expect(page.locator('main:visible').getByRole('button', {name: 'Mower log'})).toBeVisible();
    await expect(page.locator('main:visible').getByRole('button', {name: 'Sensors'})).toHaveCount(0);
  });

  test('nothing of it with OpenMower', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoLog', LINES);
    await page.goto('/settings/');
    await expect(page.locator('#garden')).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.locator('#expert')).toHaveCount(0);
    await page.getByRole('searchbox', {name: 'Search settings'}).fill('raw values');
    await expect(page.getByText('No settings found for “raw values”.')).toBeVisible();
    await page.goto('/expert/');
    await expect(page.getByRole('heading', {level: 1, name: 'Expert', exact: true})).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.locator('main:visible').getByRole('button')).toHaveCount(0);
  });
});

test.describe('the log', () => {
  test('newest first, narrowed by level, part and words, a long line whole after a tap', async ({page}) => {
    await mower(page);
    await page.goto('/expert/');
    await expect(lines(page)).toHaveCount(4);
    await expect(lines(page).first()).toContainText('No frame for 2.0 s');
    await expect(lines(page).first()).toContainText('mowbite_camera');
    // what the mower wrote stays text
    await expect(lines(page).nth(1)).toContainText('<img src=x onerror="window.broken = 1"><b>bold</b>');
    expect(await page.evaluate(() => 'broken' in window)).toBe(false);

    const long = lines(page).nth(2).getByRole('button');
    const height = async () => (await long.boundingBox())!.height;
    const cut = await height();
    await long.click();
    await expect(long).toHaveAttribute('aria-expanded', 'true');
    expect(await height()).toBeGreaterThan(cut);

    await pick(page, 'Warnings');
    await expect(lines(page)).toHaveCount(2);
    await pick(page, 'Errors');
    await expect(lines(page)).toHaveCount(2);
    await expect(lines(page).first()).toHaveAttribute('data-level', 'FATAL');
    await page.getByRole('combobox').selectOption('mowbite_planner');
    await expect(lines(page)).toHaveCount(1);
    await page.getByRole('searchbox').fill('wheel');
    await expect(lines(page)).toHaveCount(0);
    await expect(page.getByText('No line matches the filter.')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Copy', exact: true})).toBeDisabled();
    await pick(page, 'All');
    await page.getByRole('combobox').selectOption('');
    await expect(lines(page)).toHaveCount(1);
  });

  test('new lines come in, stand still while paused and are counted, the copy has whole lines', async ({page, context}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await mower(page);
    await page.goto('/expert/');
    await expect(lines(page)).toHaveCount(4);
    await expect(page.getByText('New lines arrive every few seconds.')).toBeVisible();
    await pick(page, 'Pause');
    await expect(page.getByText('Paused. No new lines.')).toBeVisible();
    const more = (n: number) => [...LINES, ...Array.from({length: n}, (_, i): Line => ({t: now() - 1 + i / 10, level: 'WARN', node: '/mowbite_ntrip', msg: `No corrections ${i}`}))];
    await demoFlagNow(page, 'mowbiteDemoLog', more(1));
    await expect(page.getByText('Paused. 1 new line is waiting.')).toBeVisible();
    await expect(lines(page)).toHaveCount(4);
    await pick(page, 'Warnings');
    await pick(page, 'Copy');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.split('\n')).toHaveLength(2);
    expect(copied).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d WARN mowbite_base: Left wheel slipped: 0\.41 m driven, 0\.12 m moved\n/);
    await pick(page, 'Continue');
    await expect(lines(page)).toHaveCount(3);
    await expect(lines(page).first()).toContainText('No corrections 0');
  });

  test('says when the mower had nothing to say, and since when it is gone', async ({page}) => {
    await demoWith(page, 'Os', 'Expert');
    await page.goto('/expert/');
    await expect(page.getByText('The mower reported no warnings or errors.')).toBeVisible();
    await demoFlagNow(page, 'mowbiteDemoLog', LINES);
    await expect(lines(page)).toHaveCount(4);
    await demoDrop(page);
    await expect(page.getByText(/^The mower isn't responding right now\. These lines are from \d+:\d\d:\d\d( [AP]M)?\.$/)).toBeVisible({timeout: 30_000});
    await expect(lines(page)).toHaveCount(4);
  });

  test('asks only while its tab is open and seen', async ({page}) => {
    await mower(page);
    // (the demo reads this for each logs.recent)
    await page.addInitScript(() => {
      const w = window as unknown as {asked: number; mowbiteDemoLog: unknown};
      const log = w.mowbiteDemoLog;
      w.asked = 0;
      Object.defineProperty(w, 'mowbiteDemoLog', {get: () => (w.asked++, log)});
    });
    const asked = () => page.evaluate(() => (window as unknown as {asked: number}).asked);
    const still = async () => {
      await page.waitForTimeout(500);
      const before = await asked();
      await page.waitForTimeout(4000);
      expect(await asked()).toBe(before);
    };
    await page.goto('/expert/');
    await expect(lines(page)).toHaveCount(4);
    const first = await asked();
    await expect.poll(asked).toBeGreaterThan(first);
    await seen(page, 'hidden');
    await still();
    const away = await asked();
    await seen(page, 'visible');
    await expect.poll(asked, {timeout: 2000}).toBeGreaterThan(away);
    await pick(page, 'Position');
    await still();
    await pick(page, 'Mower log');
    await expect(lines(page)).toHaveCount(4);
    await tab(page, '/sensors').click();
    await expect(page).toHaveURL(/\/sensors\/$/);
    await still();
  });

  test('a thousand lines stay quick on a phone', async ({page, isMobile}) => {
    test.skip(!isMobile, 'a phone is what this is about');
    await demoWith(page, 'Os', 'Expert');
    const many = Array.from({length: 1000}, (_, i): Line => ({t: now() - 5000 + i, level: i % 5 ? 'WARN' : 'ERROR', node: `/mowbite_${i % 7}`, msg: `Line ${i} ${'some more words '.repeat(i % 12)}`}));
    await demoFlag(page, 'mowbiteDemoLog', many);
    const cdp = await page.context().newCDPSession(page);
    await page.goto('/expert/');
    await expect(lines(page)).toHaveCount(1000);
    // a phone of the middle
    await cdp.send('Emulation.setCPUThrottlingRate', {rate: 4});
    // how long a tap keeps the page from drawing
    const until = (act: 'Warnings' | 'All') =>
      page.evaluate(
        (name) =>
          new Promise<number>((done) => {
            const button = [...document.querySelectorAll('main button')].find((b) => b.textContent === name) as HTMLButtonElement;
            const t = performance.now();
            button.click();
            requestAnimationFrame(() => setTimeout(() => done(performance.now() - t)));
          }),
        act,
      );
    const [fewer, all] = [await until('Warnings'), await until('All')];
    await expect(lines(page)).toHaveCount(1000);
    // new lines coming in and the scrolling, by the frames drawn
    const frames = await page.evaluate(
      () =>
        new Promise<number[]>((done) => {
          const at: number[] = [];
          const t0 = performance.now();
          const step = (t: number) => {
            at.push(t);
            window.scrollBy(0, 60);
            if (t - t0 < 5000) requestAnimationFrame(step);
            else done(at.slice(1).map((v, i) => v - at[i]));
          };
          requestAnimationFrame(step);
        }),
    );
    const sorted = [...frames].sort((a, b) => a - b);
    const measured = {fewer, all, frame: sorted[Math.floor(sorted.length / 2)], late: sorted[Math.floor(sorted.length * 0.95)], worst: sorted[sorted.length - 1]};
    test.info().annotations.push({type: 'measured (ms)', description: JSON.stringify(measured, (_, v) => (typeof v === 'number' ? Math.round(v) : v))});
    // (about 17 ms a frame, five times that on a busy computer: only what is far off fails)
    expect(fewer).toBeLessThan(3000);
    expect(all).toBeLessThan(4500);
    expect(measured.frame).toBeLessThan(250);
  });
});

test.describe('the position', () => {
  test('the way since the page was opened, and where the mower is', async ({page, context}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await mower(page);
    await page.goto('/expert/');
    await pick(page, 'Position');
    const main = page.locator('main:visible');
    await expect.poll(() => demoState(page)).toBe('MOWING');
    await expect(main.getByText('Track from the last 5 minutes · grid 1 m')).toBeVisible();
    const points = () => main.locator('polyline').evaluateAll((all) => all.reduce((n, p) => n + (p.getAttribute('points') ?? '').split(' ').length, 0));
    await expect.poll(points).toBeGreaterThan(3);
    const facts = main.locator('dl');
    await expect(facts).toContainText(/Accuracy\d+\.\d cm · RTK fix/);
    await expect(facts).toContainText(/Heading\d+° \((north|south|)(east|west|)\) · accurate to within 0\.6°/);
    await expect(facts).toContainText(/On the map-?\d+\.\d\d m (east|west), \d+\.\d\d m (north|south)/);
    await expect(facts).toContainText(/Coordinates\d+\.\d{6}°\u00a0N, \d+\.\d{6}°\u00a0E/);
    await expect(facts).toContainText(/Last update\d\.\d s ago/);
    // kept while another tab is open
    const before = await points();
    await pick(page, 'Sensors');
    await pick(page, 'Position');
    expect(await points()).toBeGreaterThanOrEqual(before);
    // as a map takes it: latitude first, decimal points
    await pick(page, 'Copy coordinates');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^\d+\.\d{6}, \d+\.\d{6}$/);
    await expect(main.getByText("The coordinates reveal where your garden is. Only share them if you're fine with that.")).toBeVisible();
    // nowhere but on the page
    const pose = (await demoHas<{pose: {x: number; y: number}}>(page, 'robot_state/json')).pose;
    expect(Number.isFinite(pose.x)).toBe(true);
    const lat = (await facts.textContent())!.match(/(\d+\.\d{6})°\u00a0N/)![1].slice(0, -2);
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]))).not.toContain(lat);
    // gone with it
    await tab(page, '/sensors').click();
    await expect(page).toHaveURL(/\/sensors\/$/);
    await page.goBack();
    await pick(page, 'Position');
    expect(await points()).toBeLessThan(before + 3);
  });

  test('says when none came for a while', async ({page}) => {
    await mower(page);
    await page.goto('/expert/');
    await pick(page, 'Position');
    const main = page.locator('main:visible');
    await expect(main.locator('dl')).toBeVisible();
    await expect(main.getByText(/^No new position/)).toHaveCount(0);
    await demoDrop(page);
    await expect(main.getByText(/^No new position for \d+ s\.$/)).toBeVisible({timeout: 20_000});
    await expect(main.locator('dl')).toContainText(/Last update\d+(\.\d)? s ago/);
  });
});

test.describe('the sensors', () => {
  test('all of them by name with their own id, searched, a tap opens the last 48 h', async ({page}) => {
    await mower(page, 'Ntrip');
    await demoFlag(page, 'mowbiteDemoSensors', {os_correction_age: null, os_ntrip_state: '<i>streaming</i>'});
    await page.goto('/expert/');
    await pick(page, 'Sensors');
    const main = page.locator('main:visible');
    const rows = main.locator('[data-sensor]');
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    await expect(main.getByText(`${count} sensors`, {exact: true})).toBeVisible();
    const names = await rows.locator('span:first-child').allTextContents();
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));

    const battery = rows.and(page.locator('[data-sensor="om_v_battery"]'));
    await expect(battery).toContainText(/V Battery\d+\.\d\d.Vom_v_battery\d+ s ago/);
    await battery.locator('summary').click();
    await expect(battery.locator('svg polyline')).toHaveCount(1);
    await expect(battery.locator('svg polygon')).toHaveCount(1);
    await expect(battery).toContainText(/last 48 hourslowest \d+\.\d\d.Vaverage \d+\.\d\d.Vhighest \d+\.\d\d.V/);

    // one without a value yet, and a text: as text, without a history
    const age = rows.and(page.locator('[data-sensor="os_correction_age"]'));
    await expect(age).toContainText('–os_correction_ageno value yet');
    const text = rows.and(page.locator('[data-sensor="os_ntrip_state"]'));
    await expect(text).toContainText('<i>streaming</i>');
    await text.locator('summary').click();
    await expect(text).toContainText('There is no history for text values.');

    await main.getByRole('searchbox').fill('v_batt');
    await expect(rows).toHaveCount(1);
    await expect(main.getByText('1 sensor', {exact: true})).toBeVisible();
    await main.getByRole('searchbox').fill('nothing like it');
    await expect(main.getByText('No sensor matches your search.')).toBeVisible();
  });
});

for (const locale of ['en-US', 'de-DE'])
  test.describe(`on a narrow phone, ${locale}`, () => {
    test.use({locale});
    test('nothing sticks out or is cut off', async ({page, isMobile}) => {
      test.skip(!isMobile, 'the room of a phone');
      await mower(page, 'Ntrip', 'Cameras');
      await demoFlag(page, 'mowbiteDemoSensors', {os_ntrip_state: 'a_text_without_a_single_space_in_it_and_quite_long_too'});
      await page.setViewportSize({width: 340, height: 780});
      const say = (text: string) => (locale === 'de-DE' ? de[text] : text);
      const fits = async (where: string) => {
        const out = await page.evaluate(() => {
          const main = [...document.querySelectorAll('main')].find((m) => m.checkVisibility())!;
          // (the title row has a test of its own, subpages.spec.ts)
          const all = [...main.children].slice(1).flatMap((c) => [c, ...c.querySelectorAll('*')]).filter((e) => e.checkVisibility() && !e.closest('svg'));
          const wide = all.filter((e) => e.getBoundingClientRect().right > innerWidth - 15 || e.getBoundingClientRect().left < 15);
          const cut = all.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && e.clientWidth > 0);
          return [document.documentElement.scrollWidth > innerWidth, ...[...wide, ...cut].map((e) => `${e.tagName} ${e.className} ${e.textContent?.slice(0, 40)}`)];
        });
        expect(out, where).toEqual([false]);
      };
      await page.goto('/expert/');
      await expect(lines(page)).toHaveCount(4);
      await fits('log');
      await lines(page).nth(2).getByRole('button').click();
      await pick(page, say('Pause'));
      await fits('log, paused');
      await pick(page, say('Position'));
      await expect(page.locator('main:visible dl')).toBeVisible();
      await fits('position');
      await pick(page, say('Sensors'));
      await page.locator('[data-sensor="om_v_battery"] summary').click();
      await expect(page.locator('[data-sensor="om_v_battery"] polyline')).toBeVisible();
      await fits('sensors');
    });
  });
