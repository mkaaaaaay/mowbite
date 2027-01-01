import {demoAction, demoDocked, demoFlag, demoWith, expect, SIM, tab, test} from './app';

// every tab from the tab bar, each with its title and nothing broken on the way
test('the tabs open their pages', async ({page}) => {
  await page.goto('/');
  // the overview: the mower's state and the buttons to steer it
  await expect(page.getByRole('button', {name: /home|pause|start|continue/i}).first()).toBeVisible();
  for (const [href, title] of [
    ['/map', 'Map'],
    ['/sensors', 'Sensors'],
    ['/schedule', 'Schedule'],
    ['/activity', 'Activity'],
    ['/settings', 'Settings'],
  ]) {
    await tab(page, href).click();
    await expect(page).toHaveURL(new RegExp(`${href}/?$`));
    await expect(page.getByRole('heading', {level: 1, name: title})).toBeVisible();
  }
  await tab(page, '/').click();
  await expect(page).toHaveURL(/\/$/);
});

test('a page loaded on its own works too', async ({page}) => {
  await page.goto('/schedule/');
  await expect(page.getByRole('heading', {level: 1, name: 'Schedule'})).toBeVisible();
  await page.goto('/map/');
  await expect(page.locator('polygon[data-area]:visible').first()).toBeVisible();
});

test('snow falls behind the pages in winter, not on the map', async ({page}) => {
  await page.clock.setFixedTime(new Date('2027-01-15T12:00:00Z'));
  await page.goto('/sensors/');
  const flakes = page.locator('[class*="snowFall"]');
  await expect(flakes).not.toHaveCount(0);
  await tab(page, '/map').click();
  await expect(page.locator('polygon[data-area]:visible').first()).toBeVisible();
  await expect(flakes).toHaveCount(0);
  await tab(page, '/sensors').click();
  await expect(flakes).not.toHaveCount(0);
});

test('no snow on the overview while the mower mows', async ({page}) => {
  test.skip(SIM, 'the demo mower is out mowing');
  await page.clock.setFixedTime(new Date('2027-01-15T12:00:00Z'));
  await page.goto('/sensors/');
  const flakes = page.locator('[class*="snowFall"]');
  await expect(flakes).not.toHaveCount(0);
  await tab(page, '/').click();
  await expect(page.locator('polygon[data-area]:visible').first()).toBeVisible();
  await expect(flakes).toHaveCount(0);
  await demoDocked(page);
  await expect(flakes).not.toHaveCount(0);
});

// MowBite OS says how busy the cpu is from api 142 on and records it from 143 on, none of the machine's other values.
// the container measures and records them itself
test('how busy the cpu is, with the history only where one is recorded', async ({page}) => {
  test.skip(SIM, "the demo mower's values");
  const card = page.getByText('CPU usage', {exact: true}).locator('..');
  const open = async () => {
    await page.goto('/sensors/');
    await page.getByRole('button', {name: 'System', exact: true}).click();
    await expect(page.getByText('CPU temperature', {exact: true})).toBeVisible();
  };
  await open();
  await expect(card).toContainText('11 %');
  await expect(card).toContainText('across all 4 cores');
  await expect(card.locator('svg')).toHaveCount(1);

  await demoWith(page, 'Os', 'Expert');
  await demoFlag(page, 'mowbiteDemoOsApi', 143);
  await open();
  await expect(card).toContainText('11 %');
  await expect(card.locator('svg')).toHaveCount(1);
  await expect(card).toContainText('48 h');
  await expect(page.getByText('Collecting history…')).toHaveCount(0);
  await page.getByRole('button', {name: 'Mower', exact: true}).click();
  await expect(page.getByText('Battery').first()).toBeVisible();
  await expect(page.getByText('CPU Usage')).toHaveCount(0);

  await demoFlag(page, 'mowbiteDemoOsApi', 142);
  await open();
  await expect(card).toContainText('11 %');
  await expect(card).toContainText('across all 4 cores');
  await expect(card.locator('svg')).toHaveCount(0);
  await expect(page.getByText('Collecting history…')).toHaveCount(0);

  await demoFlag(page, 'mowbiteDemoOsApi', 141);
  await open();
  await expect(card).toHaveCount(0);
});

// a mower whose IMU says how hard it's shaken (MowBite OS from api 147 on)
test('how hard the mower is shaken, with the strongest jolt of the mow', async ({page}) => {
  test.skip(SIM, "the demo mower's values");
  // (its title has an (i) beside the words)
  const titled = (title: RegExp) => page.locator('[class*="cardLabel"]', {hasText: title});
  const card = titled(/^G-force/).locator('..');
  await page.goto('/sensors/');
  await expect(titled(/^GPS accuracy/)).toBeVisible();
  await expect(card).toHaveCount(0);

  await demoWith(page, 'Os', 'Expert');
  await demoFlag(page, 'mowbiteDemoSensors', {accel: '1.060000', accel_peak: '1.830000'});
  await page.goto('/sensors/');
  await expect(card).toContainText('1.06 g');
  await expect(card).toContainText('Strongest jolt of this mow1.83 g');
  await expect(card).toContainText('48 h');
  // not among the others by the mower's own names
  await expect(page.getByText(/Acceleration|Strongest Shock/)).toHaveCount(0);
  // (without the mouse: its coming near opens it already)
  await card.getByRole('button').evaluate((b: HTMLElement) => b.click());
  await expect(page.getByText("While standing still, it's about 1 g because of gravity.")).toBeVisible();

  // called off it can still go on, dropped it was the last one
  await demoDocked(page);
  await expect(card).toContainText('Strongest jolt of this mow');
  await demoAction(page, 'mower_logic:idle/reset_job');
  await expect(card).toContainText('Strongest jolt of the last mow1.83 g');

  // none yet since the mower came up
  await demoFlag(page, 'mowbiteDemoSensors', {accel: '1.000000'});
  await page.reload();
  await expect(card).toContainText('1.00 g');
  await expect(card).not.toContainText('Strongest jolt');
});

// the settings in two tabs: a link opens the one its part is in, the one picked stays on this device
test('the settings open the tab a link leads to and keep the one picked', async ({page}) => {
  await page.goto('/settings/');
  const mower = page.getByRole('tab', {name: 'Mower'});
  const app = page.getByRole('tab', {name: 'App'});
  await expect(mower).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#update')).toBeVisible();
  await expect(page.locator('#notify')).toBeHidden();
  await app.click();
  await expect(page.locator('#notify')).toBeVisible();
  await expect(page.locator('#updates')).toBeVisible();
  await expect(page.locator('#update')).toBeHidden();
  await page.reload();
  await expect(app).toHaveAttribute('aria-selected', 'true');

  // a link to a part of the other tab opens that tab and the part
  await page.goto('/settings/#auto');
  await expect(mower).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#auto')).toHaveAttribute('open', '');
  await page.goto('/settings/#mowers');
  await expect(app).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#mowers')).toHaveAttribute('open', '');
  await mower.click();
  await expect(page.locator('#update')).toBeVisible();
  await expect(page.getByRole('link', {name: /Start times and conditions/})).toHaveAttribute('href', /\/schedule\/?$/);
});
