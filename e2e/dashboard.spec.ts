import type {Locator, Page} from '@playwright/test';
import {demoDocked, demoFlag, demoFlagNow, demoWith, expect, SIM, tab, test} from './app';

// what the dashboard's status card shows is set in the settings, one switched off is gone from it. the demo keeps its
// settings until it's left, so the pages change through the tabs
test.describe('dashboard', () => {
  test.skip(SIM, 'the demo mower only');

  test('a value switched off in the settings is gone from the status card', async ({page}) => {
    await page.goto('/');
    const status = page.locator('main section').first();
    await expect(status).toContainText('Mow motor');

    await tab(page, '/settings').click();
    await page.getByRole('tab', {name: 'App'}).click();
    await page.locator('#look summary').click();
    const item = page.getByRole('checkbox', {name: 'Mow motor', exact: true});
    await expect(item).toBeChecked();
    await item.uncheck();

    await tab(page, '/').click();
    await expect(status).toContainText('Mow ESC');
    await expect(status).not.toContainText('Mow motor');
  });

  // api 116
  test('a job waiting for its lanes says so, then what it mows', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoPlanning', true);
    await page.goto('/');
    const status = page.locator('main section').first();
    await expect(status.getByRole('heading')).toHaveText('The planner is working out the lanes');
    await demoFlagNow(page, 'mowbiteDemoPlanning', false);
    await expect(status.getByRole('heading')).toHaveText(/^Mowing/);
  });

  test('a start MowBite OS does not take right now stays there, greyed out with why', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoNoStart', 'NO_POSITION');
    await page.goto('/');
    await demoDocked(page);
    const start = page.getByRole('button', {name: 'Start', exact: true});
    await expect(start).toBeDisabled();
    await expect(page.locator('[data-no-start]')).toHaveText("Can't start right now: no position.");
    // taken again: the button as ever
    await demoFlagNow(page, 'mowbiteDemoNoStart', false);
    await demoDocked(page);
    await expect(page.locator('[data-no-start]')).toHaveCount(0);
    await expect(start).toBeEnabled();
  });

  // (planner interface 8)
  test('the leftovers of the last mow say how much of each area was mowed', async ({page}) => {
    await demoWith(page, 'Planner');
    await demoFlag(page, 'mowbiteDemoLeftovers', {
      'demo-front-lawn': {paths: [{}, {}], left_m2: 0.62, mowed_pct: 98.4},
      'demo-back-lawn': {paths: [], left_m2: 48.2, mowed_pct: 3.1, reason: 'most_left', message: 'most of the area is left'},
    });
    await page.goto('/');
    await demoDocked(page);
    // (the card starts over once the mow that just ended is in the history, a tap before that is gone)
    const check = page.getByRole('button', {name: 'Check the last mow for leftovers'});
    await expect(async () => {
      if (await check.isVisible()) await check.click({timeout: 2000});
      await expect(page.getByText('0.62 m² left in 2 lanes: Front lawn (0.62 m²).')).toBeVisible({timeout: 3000});
      await expect(page.locator('[data-mowed]')).toHaveText('Mowed: Front lawn 98.4 %, Back lawn 3.1 %.', {timeout: 1000});
    }).toPass({timeout: 15_000});
  });
});

test.describe('a notice over the state', () => {
  test.skip(SIM, 'the demo mower only');
  const at = async (page: Page, what: Locator) => {
    await expect(what).toBeVisible();
    return (await what.boundingBox())!;
  };
  const status = (page: Page) => page.locator('main section').first();
  const today = (page: Page) => page.locator('main section', {has: page.getByRole('heading', {name: 'Today', exact: true})});

  test('on a wide screen in one column with it, today stays beside', async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await demoWith(page, 'Os', 'Host');
    await demoFlag(page, 'mowbiteDemoHostOs', 'stopped');
    await page.goto('/');
    await demoDocked(page);
    const [n, s, t] = [await at(page, page.locator('[data-os]')), await at(page, status(page)), await at(page, today(page))];
    expect(s.x).toBeCloseTo(n.x, 0);
    expect(s.width).toBeCloseTo(n.width, 0);
    expect(s.y - (n.y + n.height)).toBeCloseTo(16, 0);
    expect(t.x).toBeGreaterThan(n.x + n.width);
    expect(t.y).toBeCloseTo(n.y, 0);
  });

  test('on a phone one under the other, the map between', async ({page}) => {
    await page.setViewportSize({width: 412, height: 915});
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoAlarm', 'taken');
    await page.goto('/');
    const all = [page.locator('[data-alarm]'), status(page), page.locator('main section[class*="_map"]'), today(page)];
    let end = 0;
    for (const one of all) {
      const box = await at(page, one);
      expect(box.x).toBeCloseTo(16, 0);
      expect(box.y).toBeGreaterThanOrEqual(end);
      end = box.y + box.height;
    }
  });
});

// api 94: the theft alarm of MowBite OS on the dashboard while it's on, cleared with a second tap; its push in the
// notifications, with a line once it's off
test.describe('theft alarm', () => {
  test.skip(SIM, 'the demo mower only');

  test('taken: where it was, the map link, cleared with a second tap', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoAlarm', 'taken');
    await page.goto('/');
    const card = page.locator('[data-alarm="taken"]');
    await expect(card).toContainText('Alarm: mower no longer in its place');
    // (the reason and its limit as the mower says them)
    await expect(card).toContainText('More than 30 m from the dock, maybe carried off.');
    await expect(card).toContainText(/Position accurate to 6\.4 m, as of \d\d:\d\d/);
    await expect(card.getByRole('img', {name: /^\d+ m from the dock$/})).toBeVisible();
    await expect(card.getByRole('link', {name: 'Google Maps'})).toHaveAttribute('href', /google\.com\/maps.*52\.474520,13\.405120/);
    const clear = card.locator('[data-alarm-clear]');
    await clear.click();
    await expect(clear).toHaveText('Tap again to clear the alarm');
    await expect(card).toContainText('Only clear the alarm once the mower is back where it belongs.');
    // (a second tap right away counts as one)
    await page.waitForTimeout(700);
    await clear.click();
    await expect(page.locator('[data-alarm]')).toHaveCount(0);
  });

  test('moved: said so; none on a mower without one', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoAlarm', 'moved');
    await page.goto('/');
    await expect(page.locator('[data-alarm="moved"]')).toContainText('It was lifted in the dock or left its charging contacts without a command.');
  });

  test('its push is picked from the start, a line says what is left without it', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/settings/#notify');
    await page.getByRole('tab', {name: 'App'}).click();
    await page.locator('#notify').getByRole('switch', {name: 'Send push messages'}).check();
    await page.locator('#notify-events > summary').click();
    const box = page.locator('#notify').getByRole('checkbox', {name: 'Alarm: mower moved or carried away'});
    await expect(box).toBeChecked();
    const line = page.locator('#notify').getByText('Without it, only the app shows an alarm');
    await expect(line).toHaveCount(0);
    await box.uncheck();
    await expect(line).toBeVisible();
  });

  test('no card while there is none, and none on OpenMower', async ({page}) => {
    await page.goto('/');
    await expect(page.locator('main section').first()).toContainText('Mow motor');
    await expect(page.locator('[data-alarm]')).toHaveCount(0);
  });
});
