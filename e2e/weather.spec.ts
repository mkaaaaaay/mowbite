import type {Page} from '@playwright/test';
import {demoDocked, demoState, demoWith, expect, SIM, tab, test} from './app';

const H = 3600;
// midnight in Berlin, a Friday
const DAY = Date.parse('2026-12-25T00:00:00+01:00') / 1000;
// 7 days from the garden's midnight, dry but for Friday from 15 to 18 and Sunday afternoon
const forecast = () => {
  const hours = Array.from({length: 168}, (_, i) => i);
  const wet = (i: number) => (i >= 15 && i < 18) || (i >= 61 && i < 64);
  const days = Array.from({length: 7}, (_, i) => i);
  const each = (v: number) => days.map(() => v);
  return {
    current: {temperature_2m: 9, weather_code: 3, is_day: 1, precipitation: 0, snowfall: 0, snow_depth: 0, wind_speed_10m: 16, wind_gusts_10m: 33},
    hourly: {
      time: hours.map((i) => DAY + i * H),
      temperature_2m: hours.map((i) => 4 + (i % 24) / 4),
      weather_code: hours.map((i) => (wet(i) ? 61 : 3)),
      is_day: hours.map((i) => (i % 24 > 8 && i % 24 < 16 ? 1 : 0)),
      precipitation: hours.map((i) => (wet(i) ? 0.5 : 0)),
      precipitation_probability: hours.map((i) => (wet(i) ? 80 : 5)),
      snowfall: hours.map(() => 0),
    },
    daily: {
      time: days.map((i) => DAY + i * 24 * H),
      weather_code: days.map((i) => (i === 0 || i === 2 ? 61 : 3)),
      temperature_2m_max: days.map((i) => 9 - i),
      temperature_2m_min: days.map((i) => 4 - i),
      precipitation_probability_max: days.map((i) => (i === 0 || i === 2 ? 80 : 5)),
      precipitation_sum: days.map((i) => (i === 0 || i === 2 ? 1.5 : 0)),
      snowfall_sum: each(0),
      wind_gusts_10m_max: each(52),
      sunrise: days.map((i) => DAY + i * 24 * H + 8.5 * H),
      sunset: days.map((i) => DAY + i * 24 * H + 16.25 * H),
    },
  };
};

test.describe('the weather at the top right', () => {
  test.skip(SIM, 'the demo mower only');
  const top = (page: Page) => page.locator('main:visible').getByRole('button', {name: /9° ↑9° ↓4°/});
  const sheet = (page: Page) => page.getByRole('dialog', {name: 'Weather'});
  // Friday 12:20 at the garden, the weather switched on
  const open = async (page: Page, answer: () => string = () => JSON.stringify(forecast())) => {
    await page.clock.setFixedTime(new Date((DAY + 12 * H + 1200) * 1000));
    await page.route('https://api.open-meteo.com/**', (r) => r.fulfill({contentType: 'application/json', body: answer()}));
    await page.goto('/settings/#look');
    await page.getByRole('switch', {name: 'Show the weather for the garden'}).check();
    await expect(top(page)).toBeVisible();
  };

  test('opens the whole forecast, a day shows its hours until it is tapped again', async ({page, isMobile}) => {
    await open(page);
    await expect(top(page)).toContainText('Rain from around 15:00');
    await top(page).click();
    await expect(sheet(page).getByText('Dry until around 15:00', {exact: true})).toBeVisible();
    await expect(sheet(page).getByText('Wind 16\u00a0km/h, gusts 33\u00a0km/h')).toBeVisible();
    await expect(sheet(page).getByRole('link', {name: 'Weather data by Open-Meteo.com'})).toHaveAttribute('href', 'https://open-meteo.com/');
    await expect(sheet(page).getByText('as of 12:20')).toBeVisible();
    const hours = sheet(page).getByRole('listitem');
    const strip = sheet(page).getByRole('list');
    await expect(hours).toHaveCount(24);
    await expect(hours.first()).toContainText('Now');
    await expect(hours.nth(12)).toContainText('Sat');

    const days = sheet(page).locator('button[aria-pressed]');
    await expect(days).toHaveCount(7);
    await expect(days.nth(0)).toContainText('Today');
    const sunday = days.nth(2);
    await sunday.click();
    await expect(sunday).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet(page).getByRole('heading', {name: 'Sunday', exact: true})).toBeVisible();
    await expect(sheet(page).getByText('Daylight from 08:30 to 16:15, gusts up to 52\u00a0km/h')).toBeVisible();
    await expect(hours).toHaveCount(24);
    await expect(hours.first()).toContainText('00');
    await expect(hours.nth(13)).toContainText('80\u2009%');
    // a phone has it from 8 o'clock on
    const eight = async () => Math.round((await hours.nth(8).boundingBox())!.x - (await strip.boundingBox())!.x);
    if (isMobile) expect(await eight()).toBe(4);

    await sunday.click();
    await expect(sunday).toHaveAttribute('aria-pressed', 'false');
    await expect(sheet(page).getByRole('heading', {name: 'Next 24 hours'})).toBeVisible();
    expect(await strip.evaluate((e) => e.scrollLeft)).toBe(0);

    await sheet(page).getByRole('button', {name: 'Close'}).click();
    await expect(sheet(page)).toHaveCount(0);
    // a tap beside it closes it too
    await top(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.mouse.click(200, 20);
    await expect(sheet(page)).toHaveCount(0);
  });

  test("beside the arrow of a page only the rain's line goes first where it gets narrow", async ({page, isMobile}) => {
    test.skip(!isMobile, 'the room of a phone');
    await open(page);
    await page.evaluate(() => (window as unknown as {next: {router: {push: (to: string) => void}}}).next.router.push('/record/'));
    await expect(page.getByRole('heading', {level: 1, name: 'Record'})).toBeVisible();
    const at = async (width: number) => {
      await page.setViewportSize({width, height: 780});
      return top(page).evaluate((el) => {
        const [now, room, line] = [el, el.closest('[class*="_rest"] > div')!, el.querySelector('small')!].map((e) => e.getBoundingClientRect());
        if (now.top >= room.bottom) return 'nothing';
        if (now.left < room.left) return 'cut';
        if (now.height < 42) return 'too low for a finger';
        return line.width ? 'all' : 'now';
      });
    };
    const seen: string[] = [];
    for (let width = 520; width >= 280; width -= 4) seen.push(await at(width));
    expect(seen.filter((s, i) => s !== seen[i - 1])).toEqual(['all', 'now', 'nothing']);
  });

  test('its forecast has the stop button, and room for it', async ({page}) => {
    await demoWith(page, 'Os');
    await open(page);
    await top(page).click();
    const stop = page.locator('[role=dialog] ~ [data-remote-stop]').getByRole('button', {name: 'STOP', exact: true});
    await expect(stop).toBeVisible();
    await sheet(page).evaluate((e) => e.scrollTo(0, e.scrollHeight));
    // (once it has come up)
    const room = async () => {
      const source = (await sheet(page).getByRole('link').boundingBox())!;
      return (await stop.boundingBox())!.y - source.y - source.height;
    };
    await expect.poll(room).toBeGreaterThanOrEqual(0);
  });

  test("the open forecast keeps its last state while the service doesn't answer", async ({page}) => {
    let up = true;
    await open(page, () => (up ? JSON.stringify(forecast()) : 'busy'));
    await top(page).click();
    up = false;
    await page.clock.setFixedTime(new Date((DAY + 12 * H + 1200 + 25 * 60) * 1000));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.locator('main:visible [class*="_weather"]')).toHaveCount(0);
    await expect(sheet(page).getByText('as of 12:20')).toBeVisible();
    // again as soon as it does
    up = true;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(sheet(page).getByText('as of 12:45')).toBeVisible();
    await expect(page.locator('main:visible [class*="_weather"]')).toHaveCount(1);
  });

  test('its forecast goes with the page, also with the map that is kept', async ({page}) => {
    await open(page);
    await tab(page, '/map').click();
    await expect(page.getByRole('heading', {level: 1, name: 'Map'})).toBeVisible();
    await top(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', {level: 1, name: 'Settings'})).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    await tab(page, '/map').click();
    await expect(top(page)).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  });

  test('is only said while the mower is driven by hand', async ({page, isMobile}) => {
    await open(page);
    await demoDocked(page);
    await tab(page, '/map').click();
    await page.locator('main:visible').getByRole('link', {name: 'Record', exact: true}).click();
    await expect(page.getByRole('heading', {level: 1, name: 'Record', exact: true})).toBeVisible();
    if (!isMobile) await expect(top(page)).toBeVisible();
    await page.getByRole('button', {name: 'Start recording mode'}).click();
    await expect.poll(() => demoState(page)).toBe('AREA_RECORDING');
    await expect(page.locator('main:visible [aria-haspopup="dialog"]')).toHaveCount(0);
    // (a phone has no title there)
    if (!isMobile) await expect(page.locator('main:visible [class*="_weather"]')).toContainText('Rain from around 15:00');
  });
});
