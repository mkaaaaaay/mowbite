import type {Locator, Page} from '@playwright/test';
import {brokers, demoDocked, demoFlag, demoHas, demoWith, expect, SIM, test} from './app';

// a line of the updates opened or closed
const fold = (line: Locator) => line.locator('summary').first().click();
const isOpen = (line: Locator, open = true) => expect(line.locator('details').first()).toHaveJSProperty('open', open);

// the updates on the mower (the demo mower has a made-up updater): how many there are, a line for each part with what
// runs, opened up its channel and updating it, OpenMower's release with the warning for the planner, only the log to select
test('the updates on the mower: the parts, no planner warning for edge or the release, the log', async ({page}) => {
  await page.goto('/settings/#update');
  const updates = page.locator('#update');
  await expect(updates.locator('[data-part]')).toHaveCount(4);
  for (const name of ['MowBite', 'OpenMower', 'MowBite Planner', 'MowBite Updater']) await expect(updates.locator('[data-part]').getByText(name, {exact: true})).toBeVisible();
  await expect(updates.getByText('2 updates available')).toBeVisible();
  await expect(updates.locator('[data-part="mowbite"]')).toContainText('Update available');
  await expect(updates.locator('[data-part="openmower"]')).toContainText('Up to date');
  await expect(updates.locator('iframe')).toHaveCount(0);
  // (more than one update: all lines closed, one button for all)
  for (const line of await updates.locator('[data-part]').all()) await isOpen(line, false);
  await expect(updates.getByRole('button', {name: 'Update', exact: true})).toHaveCount(0);
  await expect(updates.getByRole('button', {name: 'Update all'})).toBeEnabled();
  // (in the closed line of MowBite too)
  await expect(updates.getByText('The mower has to be ready in the dock for this.').filter({visible: true})).toHaveCount(1);

  await fold(updates.locator('[data-part="openmower"]'));
  const openmower = updates.locator('[data-part="openmower"]').getByRole('combobox', {name: 'Channel'});
  // both have what the planner needs since OpenMower 1.5.0 (older tags: lacksPlanner)
  await openmower.selectOption('latest');
  await expect(openmower).toHaveValue('latest');
  await expect(updates.getByText("With this version the MowBite Planner doesn't work", {exact: false})).toHaveCount(0);
  await openmower.selectOption('edge');
  await expect(updates.getByText("With this version the MowBite Planner doesn't work", {exact: false})).toHaveCount(0);

  const advanced = updates.locator('[data-row="advanced"]');
  await expect(advanced.locator('summary').first()).toContainText('GB free), Log');
  await expect(updates.getByText('Log', {exact: true})).toBeHidden();
  await fold(advanced);
  await updates.getByText('Log', {exact: true}).click();
  const log = updates.locator('pre', {hasText: 'tidied up'});
  await expect(log).toBeVisible();
  expect(await log.evaluate((e) => getComputedStyle(e).userSelect)).toBe('text');
  expect(await updates.getByText('MowBite', {exact: true}).evaluate((e) => getComputedStyle(e).userSelect)).toBe('none');
});

// a look for updates asked for: the button says so and stays locked from the tap until the updater has looked, also
// while it only noted the request (taken). an update can still be asked for, the look stops for it
test('checking for updates shows while the updater looks', async ({page}) => {
  await page.goto('/settings/#update');
  const updates = page.locator('#update');
  await updates.getByRole('button', {name: 'Check for updates'}).click();
  await expect(updates.getByRole('button', {name: 'Checking…'})).toBeDisabled();
  await expect(updates.getByText('Looking for updates', {exact: true})).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(updates.getByRole('button', {name: 'Checking…'})).toBeDisabled();
  await expect(updates.getByRole('button', {name: 'Update all'})).toBeEnabled();
  await fold(updates.locator('[data-part="mowbite"]'));
  await expect(updates.locator('[data-part="mowbite"]').getByRole('button', {name: 'Update', exact: true})).toBeEnabled();
  await expect(updates.getByRole('button', {name: 'Check for updates'})).toBeEnabled({timeout: 15000});
});

// pressed, a button that's only text gets a soft patch in its colour, one with a face goes down as before
test('a text button is pressed without the look of a button', async ({page}) => {
  test.skip(SIM, 'the same everywhere');
  await page.goto('/settings/#update');
  const look = page.locator('#update').getByRole('button', {name: 'Check for updates'});
  const patch = () => look.evaluate((e) => getComputedStyle(e, '::before').opacity);
  const press = async (button: Locator) => {
    await button.hover();
    await page.mouse.down();
    return button.evaluate(async (e) => {
      await new Promise((ok) => setTimeout(ok, 300));
      const {boxShadow, filter} = getComputedStyle(e);
      return {shadow: boxShadow.includes('inset'), dark: filter !== 'none'};
    });
  };
  // (let go elsewhere: nothing is tapped)
  const letGo = async () => {
    await page.mouse.move(1, 1);
    await page.mouse.up();
  };
  expect(await patch()).toBe('0');
  expect(await press(look)).toEqual({shadow: false, dark: false});
  await expect.poll(patch).toBe('1');
  await letGo();
  await expect.poll(patch).toBe('0');
  expect(await press(page.locator('#update').getByRole('button', {name: 'Update all'}))).toEqual({shadow: true, dark: true});
  await letGo();
});

// another channel picked: looked for at once, as on the updater's page
test('another channel looks for updates', async ({page}) => {
  await page.goto('/settings/#update');
  const updates = page.locator('#update');
  await fold(updates.locator('[data-part="mowbite"]'));
  await updates.locator('[data-part="mowbite"]').getByRole('combobox', {name: 'Channel'}).selectOption('stable');
  await expect(updates.getByRole('button', {name: 'Checking…'})).toBeDisabled();
});

// going back asks first, in the part's details. the question stays with its line closed
test('back to the version before, asked first', async ({page}) => {
  await page.goto('/settings/#update');
  const mowbite = page.locator('#update [data-part="mowbite"]');
  await fold(mowbite);
  await mowbite.getByRole('button', {name: 'Details and the previous version'}).click();
  await mowbite.getByRole('button', {name: 'Back to the previous version'}).click();
  await expect(mowbite.getByRole('heading')).toHaveText('Take MowBite back to the previous version?');
  await fold(mowbite);
  await isOpen(mowbite, false);
  await expect(mowbite.getByRole('heading')).toHaveText('Take MowBite back to the previous version?');
  await mowbite.getByRole('button', {name: 'Go back'}).click();
  const run = page.locator('#update [data-update="mowbite"]');
  await expect(run).toContainText('MowBite is going back');
  await expect(run.locator('[data-step="back"]')).toBeVisible();
});

// making room: what nothing needs with the room it frees, a delete only with a second tap a moment later
test('making room asks before it deletes', async ({page}) => {
  await page.goto('/settings/#update');
  const room = page.locator('#update [data-row="advanced"]');
  await fold(room);
  await expect(room.getByText('mowbite_planner:before-0888dd0')).toBeVisible();
  await expect(room.getByText('an older version of the planner, kept to go back to')).toBeVisible();
  const item = room.locator('div', {has: page.getByText('an image without a name')}).last();
  // the first tap only asks, a double tap doesn't answer the question it brings up
  await item.getByRole('button', {name: 'Delete'}).dblclick();
  await expect(item.getByRole('button', {name: 'Really delete?'})).toBeVisible();
  await expect(room.getByText('an image without a name')).toBeVisible();
  await page.waitForTimeout(700);
  await item.getByRole('button', {name: 'Really delete?'}).click();
  // (where it was tapped, the buttons locked until it's done)
  await expect(item.getByRole('button', {name: 'Delete'})).toBeDisabled();
  await expect(item.getByText('Deleting…', {exact: true})).toBeVisible();
  await expect(item.getByRole('progressbar')).toBeVisible();
  // (that it's on it shows with the line closed too)
  await fold(room);
  await expect(room.getByText('Deleting…', {exact: true}).filter({visible: true})).toHaveCount(1);
  await fold(room);
  await expect(room.getByRole('button', {name: 'Look again'})).toBeDisabled();
  await expect(room.getByText('an image without a name')).toHaveCount(0, {timeout: 15_000});
  await expect(room.getByRole('button', {name: 'Look again'})).toBeEnabled();
});

// a look for room: on its line, locked until it's done
test('looking for room again shows where it was tapped', async ({page}) => {
  await page.goto('/settings/#update');
  const room = page.locator('#update [data-row="advanced"]');
  await fold(room);
  await room.getByRole('button', {name: 'Look again'}).click();
  await expect(room.getByRole('button', {name: 'Look again'})).toBeDisabled();
  await expect(room.getByText('Checking what can go…')).toBeVisible();
  await expect(room.getByRole('button', {name: 'Look again'})).toBeEnabled({timeout: 10_000});
});

// an update shows its steps and the one it's on (the demo mower plays one through in about 20 seconds), the other
// parts only show what runs meanwhile
test('an update shows how far it is', async ({page}) => {
  await page.goto('/settings/#update');
  const updates = page.locator('#update');
  await fold(updates.locator('[data-part="mowbite"]'));
  await updates.locator('[data-part="mowbite"]').getByRole('button', {name: 'Update', exact: true}).click();
  const run = updates.locator('[data-update="mowbite"]');
  // at once in the line's place, also while the updater only noted it, with a bar on the step it's on
  await expect(run).toContainText('MowBite is being updated');
  await expect(run.locator('[data-step="prepare"]')).toContainText('Getting ready');
  await expect(run.getByRole('progressbar')).toBeVisible();
  await expect(updates.locator('[data-part="mowbite"]')).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(updates.getByRole('button', {name: /^(Update|Update all)$/})).toHaveCount(0);
  // (what runs is said once, in its place: no line and no look for updates above it)
  await expect(updates.getByRole('button', {name: 'Check for updates'})).toHaveCount(0);
  await expect(updates).not.toContainText('Updating MowBite');
  await expect(updates.getByRole('button', {name: 'Update', exact: true})).toHaveCount(0);
  await expect(run.locator('[data-step="download"]')).toContainText('Downloading', {timeout: 10_000});
  await expect(run.locator('[data-step="download"]')).toContainText('Downloaded', {timeout: 15_000});
  await expect(run.locator('[data-step="extract"]')).toContainText('Unpacking');
  // (the updater's own one stays)
  await expect(updates.getByText('1 update available')).toBeVisible({timeout: 30_000});
  await expect(run).toHaveCount(0);
  await expect(updates.locator('[data-part="mowbite"]')).toContainText('Just updated');
  // (the only one left: no button for all, its line is open)
  await isOpen(updates.locator('[data-part="updater"]'));
  await isOpen(updates.locator('[data-part="mowbite"]'), false);
  await expect(updates.getByRole('button', {name: 'Update all'})).toHaveCount(0);
  await expect(updates.locator('[data-part="updater"]').getByRole('button', {name: 'Update', exact: true})).toBeEnabled();
});

// all of them: the run where the button was, above the lines, which can be opened but not changed
test('updating all shows the run in place of the button', async ({page}) => {
  await page.goto('/settings/#update');
  const updates = page.locator('#update');
  await updates.getByRole('button', {name: 'Update all'}).click();
  await expect(updates.locator('[data-update]')).toBeInViewport();
  await expect(updates.locator('[data-update]').getByRole('progressbar')).toBeVisible();
  await expect(updates.getByRole('button', {name: 'Update all'})).toHaveCount(0);
  const mowbite = updates.locator('[data-part="mowbite"]');
  await fold(mowbite);
  await expect(mowbite.getByRole('combobox', {name: 'Channel'})).toBeDisabled();
  await expect(mowbite.getByRole('switch')).toHaveCount(0);
  await expect(updates.locator('[data-count]').getByRole('switch', {name: 'Count this mower'})).toBeDisabled();
});

// what updates by itself: a switch in the part's line, then a line that says what's set and opens the time and the days
test('automatically at night: a switch for each part, the time and the days on a line of their own', async ({page}) => {
  await page.goto('/settings/#update');
  const updates = page.locator('#update');
  const night = updates.locator('[data-row="night"]');
  const openmower = updates.locator('[data-part="openmower"]');
  await expect(night.locator('summary')).toContainText('MowBite, at 03:00, every night');
  await fold(openmower);
  await openmower.getByRole('switch', {name: 'Automatically at night'}).check();
  await expect(night.locator('summary')).toContainText('MowBite, OpenMower, at 03:00, every night');
  await expect(night.getByLabel('At', {exact: true})).toBeHidden();
  await fold(night);
  await night.getByLabel('At', {exact: true}).fill('02:30');
  await night.getByRole('checkbox', {name: 'every night'}).uncheck();
  await night.getByRole('button', {name: 'Mon'}).click();
  await expect(night.locator('summary')).toContainText('MowBite, OpenMower, at 02:30, Mon, Sun');
});

// the count switch of an updater that has it: on from the start with its whole text in sight, off once tapped
test('the updater counts the mower until it is switched off', async ({page}) => {
  await page.goto('/settings/#update');
  const card = page.locator('#update [data-count]');
  const count = card.getByRole('switch', {name: 'Count this mower'});
  await expect(count).toBeVisible();
  await expect(count).toBeChecked();
  await expect(card.getByText('but no IP address.', {exact: false})).toBeVisible();
  await count.uncheck();
  await expect(count).not.toBeChecked();
  await expect(card).not.toContainText('Not saved');
});

// the updater itself: its own line, its download, then its restart on the new version
test('the updater updates itself', async ({page}) => {
  await page.goto('/settings/#update');
  const card = page.locator('#update [data-part="updater"]');
  await expect(card).toContainText('Update available');
  await expect(card).toContainText('commit 7cce417');
  await fold(card);
  await card.getByRole('button', {name: 'Update', exact: true}).click();
  const run = page.locator('#update [data-update="updater"]');
  // (in sight where it was tapped)
  await expect(run).toBeInViewport();
  await expect(run.locator('[data-step="download"]')).toContainText('Downloading', {timeout: 10_000});
  await expect(run).toContainText('Restarting the updater, this comes back by itself', {timeout: 15_000});
  await expect(card).toContainText('Just updated', {timeout: 20_000});
  await expect(card).toContainText('commit 70cb346');
  await expect(run).toHaveCount(0);
});

// MowBite's own cards also with an updater that has a page for in here, its page behind a link. made up: MowBite at
// mowbite.test from the built app, its scripts and the updater stand-ins, no mower anywhere
test.describe("the updater's page", () => {
  test.skip(SIM, 'made up, not for a mower');
  const now = () => Math.round(Date.now() / 1000);
  const CONFIG = "window.__MOWER_CONFIG__ = {mqttUrl: 'ws://mowbite.test:9001'};";
  const conf = {at: '03:00', days: 'daily', mowbite: 'beta', mowbite_auto: 0, openmower: 'edge', openmower_auto: 0, planner_auto: 0};
  const OPENMOWER = [{id: 'openmower', name: 'OpenMower', kind: 'openmower', container: 'open_mower_ros', gate: 'mower'}];
  const MOWBITE = {id: 'mowbite', name: 'MowBite', kind: 'image', container: 'mowbite', gate: 'mower'};
  // (posts: the requests sent, each answered ok, but not while refuse; down: no answer then)
  async function madeUp(
    page: Page,
    app: string,
    where: string,
    status: Record<string, string>,
    {parts, posts, down, refuse, none, count, set, at = {}}: {
      parts?: object[];
      posts?: string[];
      down?: () => boolean;
      refuse?: () => boolean;
      none?: boolean;
      count?: number;
      set?: object;
      at?: Parameters<typeof brokers>[1];
    } = {},
  ) {
    await page.addInitScript(() => localStorage.removeItem('mower'));
    // (mqtt answers only at the brokers at has)
    await brokers(page, at);
    await page.route(/./, async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'mowbite.test') return route.fulfill({status: 404, body: ''});
      if (url.pathname === '/config.js') return route.fulfill({contentType: 'text/javascript', body: CONFIG});
      if (url.pathname === '/cgi-bin/update' && url.search === '?where') return route.fulfill({contentType: 'text/plain', body: where});
      if (url.pathname === '/cgi-bin/update' && route.request().method() === 'POST') {
        if (refuse?.()) return route.fulfill({status: 502, body: ''});
        posts?.push(url.search.slice(1));
        return route.fulfill({contentType: 'text/plain', body: 'ok\n'});
      }
      if (url.pathname === '/cgi-bin/update') {
        if (down?.()) return route.fulfill({status: 502, body: ''});
        // (no updater answers the container)
        if (none) return route.fulfill({json: {}});
        const all = {embed: '1', mowbite_running: '1.4.0 2026-10-24', mowbite_available: 'no ghcr.io/mkaaaaaay/mowbite:latest', ...status};
        return route.fulfill({json: {conf: {...conf, count, ...set}, parts, requested: !!posts?.length, status: all, log: []}});
      }
      if (url.pathname === '/cgi-bin/count') {
        const body = route.request().postData() ?? 'enabled 1';
        if (route.request().method() === 'POST') posts?.push(`count ${body}`);
        return route.fulfill({contentType: 'text/plain', body: body + '\n'});
      }
      if (url.pathname.startsWith('/cgi-bin/')) return route.fulfill({contentType: 'text/plain', body: ''});
      // the built app, as the container hands it out
      return route.fulfill({response: await route.fetch({url: new URL(url.pathname + url.search, app).href})});
    });
    await page.goto('http://mowbite.test:8082/settings/#update');
  }

  test("MowBite's own lines, its page behind a link", async ({page, baseURL}) => {
    await madeUp(page, baseURL!, 'http://openmower.test:8083', {alive: String(now()), updater_running: '70cb346 2026-10-26'});
    const updates = page.locator('#update');
    await expect(updates.getByRole('button', {name: 'Check for updates'})).toBeVisible();
    await expect(updates.locator('iframe')).toHaveCount(0);
    // (in the updater's own line)
    await fold(updates.locator('[data-part="updater"]'));
    const own = updates.locator('[data-part="updater"]').getByRole('link', {name: 'http://openmower.test:8083'});
    await expect(own).toHaveAttribute('href', /^http:\/\/openmower\.test:8083\/\?theme=/);
  });

  // exactly one update: its line open, no button for all. closed by hand it stays closed
  test('one update opens its line, no button for all', async ({page, baseURL}) => {
    const status = {alive: String(now()), openmower_running: 'edge 2026-11-03', openmower_available: 'yes ghcr.io/clemenselflein/open_mower_ros:edge', updater_running: '70cb346 2026-10-26'};
    await madeUp(page, baseURL!, '', status, {parts: OPENMOWER});
    const updates = page.locator('#update');
    const openmower = updates.locator('[data-part="openmower"]');
    await expect(updates.getByText('1 update available')).toBeVisible();
    await expect(updates.getByRole('button', {name: 'Update all'})).toHaveCount(0);
    await isOpen(openmower);
    await isOpen(updates.locator('[data-part="updater"]'), false);
    await fold(openmower);
    // (over the next status too)
    await page.waitForTimeout(6000);
    await isOpen(openmower, false);
    await fold(openmower);
    await expect(openmower.getByRole('button', {name: 'Update', exact: true})).toBeEnabled();
  });

  // before OpenMower restarts by hand: asked whether that ends its pause. said: what the updater writes then, null: an
  // older one that doesn't know the question
  const PAUSED = 'OpenMower is in automatic mode and paused, or may be waiting because of rain.';
  const NEWS = {openmower_running: 'edge 2026-11-03', openmower_available: 'yes ghcr.io/clemenselflein/open_mower_ros:edge'};
  async function heldPage(page: Page, app: string, status: Record<string, string>, said: string | null, parts: object[] = OPENMOWER) {
    const posts: string[] = [];
    const all: Record<string, string> = {alive: String(now()), ...(said && {held: '1'}), ...status};
    await madeUp(page, app, '', all, {parts});
    await page.route('**/cgi-bin/update?*', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const query = new URL(route.request().url()).search.slice(1);
      posts.push(query);
      if (query !== 'held') all.taken = `${now()} ${query.includes('=') ? query.replace('=', ':') : `${query}:all`}`;
      else if (said) all.openmower_held = `${said} ${now()}`;
      return route.fulfill({contentType: 'text/plain', body: 'ok\n'});
    });
    return posts;
  }

  test('OpenMower restarts at once when nothing of it is paused', async ({page, baseURL}) => {
    const posts = await heldPage(page, baseURL!, NEWS, 'none');
    const card = page.locator('#update [data-part="openmower"]');
    await card.getByRole('button', {name: 'Update', exact: true}).click();
    await expect(card.getByText('Checking whether OpenMower is paused…')).toBeVisible();
    await expect(card.getByRole('button', {name: 'Update', exact: true})).toHaveCount(0);
    await expect(page.locator('#update [data-update="openmower"]')).toBeVisible();
    expect(posts).toEqual(['held', 'now=openmower']);
  });

  test('OpenMower paused: asked where it was tapped before it restarts', async ({page, baseURL}) => {
    const posts = await heldPage(page, baseURL!, NEWS, 'paused');
    const card = page.locator('#update [data-part="openmower"]');
    const update = card.getByRole('button', {name: 'Update', exact: true});
    await update.click();
    await expect(card.getByText(PAUSED, {exact: false})).toBeVisible();
    await expect(update).toHaveCount(0);
    // (the question stays with the line closed)
    await fold(card);
    await expect(card.getByRole('button', {name: 'Restart anyway'})).toBeVisible();
    await card.getByRole('button', {name: 'Cancel'}).click();
    await expect(card.getByText(PAUSED, {exact: false})).toHaveCount(0);
    await fold(card);
    expect(posts).toEqual(['held']);
    await page.waitForTimeout(1100);
    await update.click();
    await page.waitForTimeout(3500);
    await card.getByRole('button', {name: 'Restart anyway'}).click();
    await expect(page.locator('#update [data-update="openmower"]')).toBeVisible();
    expect(posts).toEqual(['held', 'held', 'now=openmower']);
  });

  test('an updater that cannot look: asked too, before all are updated and before the old version is deleted', async ({page, baseURL}) => {
    const PARAMS = "Couldn't check whether OpenMower is paused.";
    const both = {...NEWS, mowbite_available: 'yes ghcr.io/mkaaaaaay/mowbite:beta'};
    const posts = await heldPage(page, baseURL!, both, null, [MOWBITE, ...OPENMOWER]);
    const updates = page.locator('#update');
    await updates.getByRole('button', {name: 'Update all'}).click();
    await expect(updates.getByText(PARAMS, {exact: false})).toBeVisible();
    await expect(updates.getByRole('button', {name: 'Update all'})).toHaveCount(0);
    await expect(updates.locator('[data-part="openmower"]').getByText(PARAMS, {exact: false})).toHaveCount(0);
    await updates.getByRole('button', {name: 'Cancel'}).click();
    await expect(updates.getByRole('button', {name: 'Update all'})).toBeEnabled();
    // (MowBite alone restarts nothing of OpenMower)
    const mowbite = updates.locator('[data-part="mowbite"]');
    await fold(mowbite);
    await mowbite.getByRole('button', {name: 'Update', exact: true}).click();
    await expect(updates.locator('[data-update="mowbite"]')).toBeVisible();
    expect(posts).toEqual(['now=mowbite']);
  });

  // OpenMower's new version needs other firmware: no update to install, the updater's page instead
  test('firmware update needed', async ({page, baseURL}) => {
    const status = {
      alive: String(now()),
      mowbite_running: '1.6.0 2026-12-24',
      mowbite_available: 'yes ghcr.io/mkaaaaaay/mowbite:latest',
      openmower_running: 'edge 2026-12-13',
      openmower_available: 'yes ghcr.io/clemenselflein/open_mower_ros:edge',
      openmower_needs: 'sha256:ab sha256:cd yes',
    };
    await madeUp(page, baseURL!, 'http://openmower.test:8083', status, {parts: [MOWBITE, ...OPENMOWER]});
    const updates = page.locator('#update');
    const openmower = updates.locator('[data-part="openmower"]');
    await expect(updates.getByText('1 update available')).toBeVisible();
    await expect(updates.getByRole('button', {name: 'Update all'})).toHaveCount(0);
    await expect(openmower.getByText('Firmware update needed')).toBeVisible();
    await expect(openmower.getByText("The new version won't be installed", {exact: false})).toBeVisible();
    await expect(openmower.getByRole('link', {name: "The updater's page"})).toHaveAttribute('href', /^http:\/\/openmower\.test:8083\/\?theme=/);
    await fold(openmower);
    await expect(openmower.getByRole('button', {name: 'Update', exact: true})).toHaveCount(0);
    // on a narrow phone the mark stands under the date
    await page.setViewportSize({width: 340, height: 800});
    const mark = (await openmower.getByText('Firmware update needed').boundingBox())!;
    const date = (await openmower.getByText('edge', {exact: false}).first().boundingBox())!;
    expect(mark.y).toBeGreaterThanOrEqual(date.y + date.height);
    // with nothing else new it's the heading too
    status.mowbite_available = 'no';
    await page.reload();
    await expect(updates.getByRole('heading', {name: 'Firmware update needed'})).toBeVisible();
    await expect(updates.getByText('Everything is up to date')).toHaveCount(0);
  });

  // OpenMower and the board's firmware in one go, on the updater's page: the offer, on its way, done, failed, and none on
  // the board
  const LOST = {openmower: 'error fw', openmower_fw_put: 'old v1.6.1 v1.5.0'};
  const RUNS = () => ({alive: String(now()), openmower_running: '1.5.0 2026-11-21'});
  test('openmower with its firmware', async ({page, baseURL}) => {
    const offer = {openmower_available: 'yes ghcr.io/clemenselflein/open_mower_ros:latest', openmower_needs: 'a b yes', openmower_line: '1.5 1.6', openmower_both: 'v1.6.1 v1.5.0'};
    const status: Record<string, string> = {...RUNS(), ...offer};
    await madeUp(page, baseURL!, 'http://openmower.test:8083', status, {parts: OPENMOWER});
    const updates = page.locator('#update');
    const openmower = updates.locator('[data-part="openmower"]');
    const link = openmower.getByRole('link', {name: "The updater's page"});
    const testStop = openmower.getByText('Test the emergency stop before you mow again.');
    const show = async (more: Record<string, string>) => {
      for (const k of Object.keys(status)) delete status[k];
      Object.assign(status, {...RUNS(), ...more});
      await page.reload();
    };
    await expect(openmower.getByText('OpenMower 1.6 needs firmware 1.6.1', {exact: false})).toBeVisible();
    await expect(openmower.getByText("won't be installed", {exact: false})).toHaveCount(0);
    await expect(link).toHaveAttribute('data-primary');
    await fold(openmower);
    await expect(openmower.getByText('1.6 with firmware 1.6.1', {exact: true})).toBeVisible();
    // the mark beside the name, on a narrow phone below the date
    const above = async (width: number) => {
      const size = page.viewportSize()!;
      await page.setViewportSize({width, height: size.height});
      const [mark, date] = [openmower.locator('summary small').last(), openmower.locator('summary small').first()];
      const higher = (await mark.boundingBox())!.y < (await date.boundingBox())!.y;
      await page.setViewportSize(size);
      return higher;
    };
    expect(await above(412)).toBe(true);
    expect(await above(390)).toBe(false);

    await show({...offer, result: 'running', run_parts: 'openmower', progress: `openmower firmware - ${now()}`, openmower_fw_put: 'new v1.6.1 v1.5.0', pending_openmower: 'x'});
    const step = updates.locator('[data-update="openmower"] [data-step="firmware"]');
    await expect(step.getByText('Installing the firmware')).toBeVisible();
    await expect(step.getByText("Don't turn the mower off now.")).toBeVisible();

    await show({openmower_available: 'no x', openmower: `updated ${now()} latest v1.6.1`, openmower_at: String(now())});
    await expect(openmower.getByText('updated to Release with firmware 1.6.1', {exact: false})).toBeVisible();
    await expect(testStop).toBeVisible();

    // (one box: what failed, with the emergency stop to test)
    await show({...offer, openmower: 'rolled_back both', openmower_at: String(now())});
    await expect(openmower.getByText("Updating OpenMower and the firmware didn't work.", {exact: false})).toContainText('Test the emergency stop');
    await expect(openmower.getByText('needs firmware', {exact: false})).toHaveCount(0);
    await expect(link).toBeVisible();

    await show({...offer, ...LOST});
    await expect(updates.getByRole('heading', {name: 'Firmware missing'})).toBeVisible();
    await expect(openmower.getByText("The mower's board has no working firmware right now.")).toBeVisible();
    await expect(openmower.getByText("install the firmware again on the updater's page", {exact: false})).toBeVisible();
    await expect(openmower.getByText('with firmware', {exact: false})).toHaveCount(0);
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('data-primary');
    expect(await above(412)).toBe(true);
    expect(await above(380)).toBe(false);
    await fold(openmower);
    await expect(openmower.getByRole('button', {name: 'Update', exact: true})).toHaveCount(0);
  });

  // no state comes from a mower without firmware or without OpenMower: the dashboard says which and leads to the updates
  const DASHBOARD = 'http://mowbite.test:8082/';
  test('the dashboard says that the firmware is missing', async ({page, baseURL}) => {
    test.slow();
    await madeUp(page, baseURL!, '', {...RUNS(), ...LOST}, {parts: OPENMOWER, at: {'mowbite.test:9001': {}}});
    await page.goto(DASHBOARD);
    const main = page.locator('main:visible');
    await expect(main.getByText('waiting for the mower…')).toBeVisible();
    const card = main.locator('[data-card="no-firmware"]');
    await expect(card).toContainText("The mower's board has no working firmware right now. The mower can't drive or mow until firmware is installed.", {timeout: 40_000});
    await expect(main.getByText('waiting for the mower…')).toHaveCount(0);
    await card.getByRole('link', {name: 'To the updates'}).click();
    await expect(page.locator('#update').getByRole('heading', {name: 'Firmware missing'})).toBeVisible();
  });

  test('the pages without anything of the mower say it too', async ({page, baseURL}) => {
    test.slow();
    await madeUp(page, baseURL!, '', {...RUNS(), ...LOST}, {parts: OPENMOWER, at: {'mowbite.test:9001': {}}});
    const main = page.locator('main:visible');
    await page.goto(DASHBOARD + 'map/');
    await expect(main.locator('[data-card="no-firmware"]')).toBeVisible({timeout: 40_000});
    await expect(main.getByText('waiting for map…')).toHaveCount(0);
    for (const tab of ['schedule', 'activity', 'sensors']) {
      await page.locator(`nav a[href^="/${tab}"]`).filter({visible: true}).first().click();
      await expect(main.locator('[data-card="no-firmware"]')).toHaveCount(1, {timeout: 40_000});
    }
  });

  test('the dashboard says that OpenMower is missing, also without a connection', async ({page, baseURL}) => {
    test.slow();
    const missing = '3 - new ghcr.io/x/om:edge ghcr.io/x/om@sha256:1 ghcr.io/x/om:edge /opt/stacks/openmower';
    const status: Record<string, string> = {alive: String(now()), openmower_missing: missing};
    await madeUp(page, baseURL!, '', status, {parts: OPENMOWER});
    await page.goto(DASHBOARD);
    const main = page.locator('main:visible');
    await expect(main.locator('[data-card="no-openmower"]')).toContainText("OpenMower isn't on the mower right now, the mower can't mow.", {timeout: 40_000});
    await expect(main.locator('[data-card="unreachable"]')).toHaveCount(0);
    // both there: what it says without a connection
    delete status.openmower_missing;
    await page.reload();
    await expect(main.locator('[data-card="unreachable"]')).toBeVisible({timeout: 40_000});
    await expect(main.locator('[data-card="no-openmower"]')).toHaveCount(0);
  });

  // the last of several in a run doesn't open by itself, one left over after it does
  test('no line opens by itself while an update runs', async ({page, baseURL}) => {
    const status: Record<string, string> = {
      alive: String(now()),
      result: 'running',
      run_parts: 'openmower updater',
      progress: `openmower restart - ${now()}`,
      openmower_running: 'edge 2026-11-03',
      updater_running: '70cb346 2026-10-26',
      updater_available: 'yes ghcr.io/mkaaaaaay/mowbite-updater:latest',
    };
    await madeUp(page, baseURL!, '', status, {parts: OPENMOWER});
    const updates = page.locator('#update');
    await expect(updates.locator('[data-update="openmower"]')).toBeVisible();
    await isOpen(updates.locator('[data-part="updater"]'), false);
    status.result = 'done';
    await expect(updates.locator('[data-update]')).toHaveCount(0);
    await isOpen(updates.locator('[data-part="updater"]'));
  });

  // what went wrong, what's to know and what's to do shows with every line closed
  test('nothing that matters is folded away', async ({page, baseURL}) => {
    const status = {
      alive: String(now()),
      // (another version than the page's)
      mowbite_running: '1.4.0 2026-10-24',
      mowbite: 'error registry',
      openmower_running: 'edge 2026-11-03',
      openmower_available: 'failed ghcr.io/clemenselflein/open_mower_ros:edge',
      updater_running: '70cb346 2026-10-26',
      updater: `rolled_back ${now()}`,
      os_switch: 'yes 230 keep import',
      os: 'rolled_back health',
      os_at: String(now()),
      unreachable: 'app2@/home/openmower/app2',
      reach: '/opt/stacks',
    };
    await madeUp(page, baseURL!, '', status, {parts: [MOWBITE, ...OPENMOWER]});
    const updates = page.locator('#update');
    await expect(updates.locator('[data-part]')).toHaveCount(4);
    for (const line of await updates.locator('[data-part]').all()) await isOpen(line, false);
    const says = (part: string, text: string) => expect(updates.locator(`[data-part="${part}"]`).getByText(text, {exact: false})).toBeVisible();
    await says('mowbite', 'Download not possible.');
    await expect(updates.locator('[data-part="mowbite"]').getByRole('button', {name: 'Reload'})).toBeVisible();
    await says('openmower', "This version didn't start, it's left out");
    await says('updater', "The new version didn't start");
    await says('os', "MowBite OS didn't run as it should");
    await expect(updates.getByText('Out of reach for the updater')).toBeVisible();
  });

  // a setting not saved and a request that didn't arrive: said where it was tapped, also with that line closed again
  test('a failed tap stays in sight with its line closed', async ({page, baseURL, errors}) => {
    const status = {alive: String(now()), updater_running: '70cb346 2026-10-26', openmower_running: 'edge 2026-11-03'};
    await madeUp(page, baseURL!, '', status, {parts: OPENMOWER, refuse: () => true, count: 1, set: {openmower_auto: 1}});
    const updates = page.locator('#update');
    const night = updates.locator('[data-row="night"]');
    await fold(night);
    await night.getByRole('checkbox', {name: 'every night'}).uncheck();
    await expect(night.getByText('Not saved, the mower did not answer.')).toBeVisible();
    await fold(night);
    await expect(night.getByText('Not saved, the mower did not answer.')).toBeVisible();

    const openmower = updates.locator('[data-part="openmower"]');
    await fold(openmower);
    await openmower.getByRole('switch', {name: 'Automatically at night'}).click();
    await fold(openmower);
    await isOpen(openmower, false);
    await expect(openmower.getByText('Not saved, the mower did not answer.')).toBeVisible();

    const room = updates.locator('[data-row="advanced"]');
    await fold(room);
    await room.getByRole('button', {name: 'Look again'}).click();
    await expect(room.getByText('The mower did not answer.')).toBeVisible();
    await fold(room);
    await expect(room.getByText('The mower did not answer.').filter({visible: true})).toHaveCount(1);

    await updates.locator('[data-count]').getByRole('switch').click();
    await expect(updates.locator('[data-count]').getByText('Not saved, the mower did not answer.')).toBeVisible();
    expect(errors.filter((e) => !e.includes('502'))).toEqual([]);
    errors.length = 0;
  });

  // OpenMower without room for both versions: deleting the one that runs first, offered on its line, two taps, one
  // request; the run then shows there at once
  test('OpenMower without a copy, asked on its line', async ({page, baseURL}) => {
    const status = {
      alive: String(now()),
      openmower_running: 'edge 2026-11-03',
      openmower_available: 'yes ghcr.io/clemenselflein/open_mower_ros:edge',
      openmower: 'nospace 7179 2942',
      openmower_nokeep: 'yes 5800 planner - -',
    };
    const parts = [...OPENMOWER, {id: 'planner', name: 'MowBite Planner', kind: 'build', container: 'mowbite_planner', gate: 'mower'}];
    const posts = await heldPage(page, baseURL!, status, null, parts);
    const card = page.locator('#update [data-part="openmower"]');
    // (closed too)
    await fold(card);
    await isOpen(card, false);
    await expect(card.getByText("Both versions don't fit side by side.", {exact: false})).toBeVisible();
    await expect(card).toContainText("What's built on OpenMower (MowBite Planner) is deleted with it");
    await card.getByRole('button', {name: 'Delete the old version and update'}).dblclick();
    await expect(card.getByRole('button', {name: 'Really delete it first?'})).toBeVisible();
    expect(posts).toEqual([]);
    await page.waitForTimeout(700);
    await card.getByRole('button', {name: 'Really delete it first?'}).click();
    // (this updater doesn't say whether OpenMower is paused)
    await expect(card.getByText("Couldn't check whether OpenMower is paused.", {exact: false})).toBeVisible();
    await expect(card.getByRole('button', {name: 'Delete the old version and update'})).toHaveCount(0);
    // (a tap right after the one before doesn't answer it)
    await page.waitForTimeout(700);
    await card.getByRole('button', {name: 'Delete and update anyway'}).click();
    const run = page.locator('#update [data-update="openmower"]');
    await expect(run).toContainText('OpenMower is being updated');
    expect(posts).toEqual(['nokeep=openmower']);
  });

  // OpenMower missing after it: the next try, the commands by hand, and its download again
  test('OpenMower missing after its update without a copy', async ({page, baseURL}) => {
    const posts: string[] = [];
    const status = {
      alive: String(now()),
      openmower_running: 'missing',
      openmower_available: 'unknown ghcr.io/clemenselflein/open_mower_ros:edge',
      openmower_missing: '3 - new ghcr.io/x/om:edge ghcr.io/x/om@sha256:1 ghcr.io/x/om:edge /opt/stacks/openmower',
    };
    await madeUp(page, baseURL!, '', status, {parts: OPENMOWER, posts});
    const card = page.locator('#update [data-part="openmower"]');
    await isOpen(card, false);
    await expect(card.getByText("OpenMower isn't on the mower right now, the mower can't mow.")).toBeVisible();
    await expect(card).toContainText('No more automatic tries: tap Try again.');
    await expect(card.locator('pre').first()).toHaveText('docker pull ghcr.io/x/om:edge && cd /opt/stacks/openmower && docker compose up -d');
    await card.getByRole('button', {name: 'Try again'}).dblclick();
    await expect(page.locator('#update [data-update="openmower"]')).toBeVisible();
    expect(posts).toEqual(['now=openmower']);
  });

  // an updater that stops answering for a while: said, the buttons locked, what came last stays
  test('no answer from the updater for a while', async ({page, baseURL, errors}) => {
    let quiet = false;
    const status = {alive: String(now()), updater_running: '70cb346 2026-10-26', updater_available: 'yes ghcr.io/mkaaaaaay/mowbite-updater:latest'};
    await madeUp(page, baseURL!, '', status, {down: () => quiet});
    const card = page.locator('#update [data-part="updater"]');
    await expect(card.getByRole('button', {name: 'Update', exact: true})).toBeEnabled();
    quiet = true;
    await expect(page.locator('#update').getByText('No connection to the updater', {exact: false})).toBeVisible({timeout: 20_000});
    await expect(card.getByRole('button', {name: 'Update', exact: true})).toBeDisabled();
    quiet = false;
    await expect(card.getByRole('button', {name: 'Update', exact: true})).toBeEnabled({timeout: 10_000});
    // (the answers it didn't get, nothing else)
    expect(errors.filter((e) => !e.includes('502'))).toEqual([]);
    errors.length = 0;
  });

  // MowBite OS in OpenMower's place: why not as the updater says it, else one request on two taps
  test("MowBite OS not offered, and why", async ({page, baseURL}) => {
    await madeUp(page, baseURL!, '', {alive: String(now()), os_switch: 'no room 2300 1400'}, {parts: OPENMOWER});
    const card = page.locator('#update [data-part="os"]');
    await fold(card);
    await expect(card.getByText("MowBite OS can't take OpenMower's place right now: there isn't enough room even without OpenMower's version", {exact: false})).toBeVisible();
    await expect(card.getByRole('button')).toHaveCount(0);
  });

  test('MowBite OS offered, one request on two taps', async ({page, baseURL}) => {
    const posts: string[] = [];
    await madeUp(page, baseURL!, '', {alive: String(now()), os_switch: 'yes 0 drop kept'}, {parts: OPENMOWER, posts});
    const card = page.locator('#update [data-part="os"]');
    await fold(card);
    await expect(card).toContainText('on the mower already');
    await card.getByRole('button', {name: 'Switch to MowBite OS'}).click();
    await expect(card).toContainText("OpenMower's version and what's built on it, like the planner, are deleted first");
    await expect(card).toContainText('MowBite OS keeps its own data from an earlier switch');
    expect(posts).toEqual([]);
    await card.getByRole('button', {name: 'Switch', exact: true}).click();
    await expect(page.locator('#update [data-update="os"]')).toContainText('Switching to MowBite OS…');
    expect(posts).toEqual(['switch=os']);
  });

  test('without an updater: not set up yet, the container counts the mower until it is switched off', async ({page, baseURL}) => {
    const posts: string[] = [];
    await madeUp(page, baseURL!, '', {}, {posts, none: true});
    const updates = page.locator('#update');
    await expect(updates.locator('summary').first()).toContainText('Not set up yet');
    await expect(updates.getByText('not set up yet, how to:')).toBeVisible();
    const box = updates.getByRole('switch', {name: 'Count this mower'});
    await expect(box).toBeChecked();
    await box.click();
    await expect(box).not.toBeChecked();
    expect(posts).toEqual(['count enabled 0']);
  });

  test("with an updater its count switch sets the container's too", async ({page, baseURL}) => {
    const posts: string[] = [];
    await madeUp(page, baseURL!, 'http://openmower.test:8083', {alive: String(now()), updater_running: '70cb346 2026-10-26'}, {posts, count: 1});
    const box = page.locator('#update [data-count]').getByRole('switch', {name: 'Count this mower'});
    await expect(box).toBeChecked();
    await box.click();
    await expect.poll(() => [...posts].sort()).toEqual(['conf', 'count enabled 0']);
  });

  test("one that's quiet for a while is still there, not one to set up", async ({page, baseURL}) => {
    await madeUp(page, baseURL!, '', {alive: String(now() - 900), updater_running: '70cb346 2026-10-26'});
    const updates = page.locator('#update');
    await expect(updates.getByText("The updater hasn't given a sign of life since", {exact: false})).toBeVisible();
    await expect(updates.locator('iframe')).toHaveCount(0);
    await expect(updates.getByText('not set up yet', {exact: false})).toHaveCount(0);
  });
});

// MowBite OS in OpenMower's place (the demo's updater offers it with window.mowbiteDemoOsSwitch): the model chosen
// first, two taps there, its steps, the way to the setup afterwards, and two taps back with the map
test.describe("MowBite OS in OpenMower's place", () => {
  test.skip(SIM, 'the demo mower');

  // (the switch is offered once a model that fits is chosen, in the sheet of the card's line)
  const chooseModel = async (card: Locator, key: string) => {
    await card.getByRole('button', {name: 'Choose the mower'}).click();
    const sheet = card.page().getByRole('dialog');
    await sheet.locator(`[data-model="${key}"]`).click();
    await sheet.getByRole('button', {name: 'Choose this mower'}).click();
    await expect(sheet).toHaveCount(0);
  };

  test('the model chosen first, one with a warning only once that is confirmed', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoOsSwitch', true);
    await page.goto('/settings/#update');
    const card = page.locator('#update [data-part="os"]');
    await fold(card);
    await expect(card).toContainText('Which mower is this?Not chosen yet');
    await expect(card).not.toContainText("MowBite OS can't take OpenMower's place right now");
    const go = card.getByRole('button', {name: 'Switch to MowBite OS'});
    await expect(go).toBeDisabled();

    await card.getByRole('button', {name: 'Choose the mower'}).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.locator('[data-model]')).toHaveCount(2);
    await expect(sheet.locator('[data-model="nx60i"] img')).toHaveAttribute('src', /^blob:/);
    await expect(sheet.locator('[data-model="nx60i"]')).toContainText('The NX60i with the OpenMower board.');
    await expect(sheet).not.toContainText('Expects the xCore board');
    await sheet.locator('[data-model="openmower-v2"]').click();
    await expect(sheet).toContainText('Only the xCore board is supported.');
    const choose = sheet.getByRole('button', {name: 'Choose this mower'});
    await expect(choose).toBeDisabled();
    await sheet.getByRole('checkbox', {name: 'I have checked this'}).check();
    await choose.click();
    await expect(sheet).toHaveCount(0);
    await expect(card).toContainText('This mowerOpenMower v2');

    await card.getByRole('button', {name: 'Change'}).click();
    await expect(sheet.locator('[data-model="openmower-v2"]')).toContainText('Chosen');
    await expect(sheet).not.toContainText('Only the xCore board is supported.');
    await expect(sheet.getByRole('button', {name: 'Choose this mower'})).toBeDisabled();
    await sheet.getByRole('button', {name: 'Cancel'}).click();
    await expect(sheet).toHaveCount(0);
    await expect(go).toBeEnabled();
    await go.click();
    await expect(card.getByRole('heading')).toHaveText('Switch to MowBite OS?');
    await expect(card).toContainText('MowBite OS starts as OpenMower v2.');
  });

  test("the models' pictures are loaded once the line is open, and kept", async ({page}) => {
    await demoFlag(page, 'mowbiteDemoOsSwitch', true);
    await page.addInitScript(() => {
      const create = URL.createObjectURL.bind(URL);
      const made: string[] = ((window as unknown as {pictures: string[]}).pictures = []);
      URL.createObjectURL = (b: Blob) => (b.type.startsWith('image/') && made.push(b.type), create(b));
    });
    const pictures = () => page.evaluate(() => (window as unknown as {pictures: string[]}).pictures.length);
    await page.goto('/settings/#update');
    const card = page.locator('#update [data-part="os"]');
    await expect(card).toContainText('Which mower is this?Not chosen yet');
    await page.waitForTimeout(500);
    expect(await pictures()).toBe(0);
    await fold(card);
    await expect.poll(pictures).toBe(2);
    await fold(card);
    await fold(card);
    await card.getByRole('button', {name: 'Choose the mower'}).click();
    await expect(page.getByRole('dialog').locator('[data-model] img')).toHaveCount(2);
    expect(await pictures()).toBe(2);
  });

  test('no model fits: no switch, and why', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoOsSwitch', true);
    await demoFlag(page, 'mowbiteDemoOsNoModels', true);
    await page.goto('/settings/#update');
    const card = page.locator('#update [data-part="os"]');
    await fold(card);
    await expect(card.getByText("MowBite OS can't take OpenMower's place right now: none of its models fits this mower yet.")).toBeVisible();
    await expect(card.locator('[data-model]')).toHaveCount(0);
    await expect(card.getByRole('button', {name: 'Switch to MowBite OS'})).toHaveCount(0);
  });

  test('there and back, each on two taps', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoOsSwitch', true);
    await page.goto('/settings/#update');
    const card = page.locator('#update [data-part="os"]');
    await fold(card);
    await chooseModel(card, 'nx60i');
    await expect(card).toContainText('stays on the mower, stopped');
    await card.getByRole('button', {name: 'Switch to MowBite OS'}).click();
    // (asked with the line closed too)
    await fold(card);
    await isOpen(card, false);
    await expect(card.getByRole('heading')).toHaveText('Switch to MowBite OS?');
    await expect(card).toContainText('make a full image of the eMMC by hand');
    await expect(card).toContainText("from there the switch goes on on the updater's own page");
    await card.getByRole('button', {name: 'Switch', exact: true}).click();
    const run = page.locator('#update [data-update="os"]');
    await expect(run).toContainText('Switching to MowBite OS…');
    await expect(run.locator('[data-step="stop"]')).toContainText('Stopping OpenMower');
    // (from OpenMower's stop on: the updater's page instead of the steps)
    await expect(run.getByRole('link', {name: "The updater's page"})).toHaveAttribute('href', /:8083\/\?theme=/, {timeout: 15_000});
    await expect(run.locator('[data-step]')).toHaveCount(0);
    // (afterwards the line is closed, the way to its setup in sight)
    await expect(card.getByRole('link', {name: 'To the setup'})).toHaveAttribute('href', /\/setup\/?$/, {timeout: 30_000});
    await isOpen(card, false);
    await expect(card).toContainText("It took over OpenMower's map and mower_params.yaml.");

    await fold(card);
    await card.getByRole('button', {name: 'Back to OpenMower'}).click();
    await expect(card.getByRole('heading')).toHaveText('Back to OpenMower?');
    await expect(card.getByText('A safety step failed', {exact: false})).toHaveCount(0);
    await expect(card.locator('p', {hasText: 'OpenMower uses its schedule from before the switch again'})).toHaveClass(/warn/);
    await card.getByRole('button', {name: 'Back to OpenMower'}).click();
    await expect(run).toContainText('Back to OpenMower…');
    await expect(run.locator('[data-step="export"]')).toBeVisible();
    await expect(card.getByText('with the map from MowBite OS.', {exact: false})).toBeVisible({timeout: 30_000});
    await isOpen(card, false);
    await fold(card);
    await expect(card.getByRole('button', {name: 'Switch to MowBite OS'})).toBeVisible();
  });

  test("back to OpenMower by itself when MowBite OS doesn't run, with the reason", async ({page}) => {
    await demoFlag(page, 'mowbiteDemoOsSwitch', true);
    await demoFlag(page, 'mowbiteDemoOsFails', 'health');
    await page.goto('/settings/#update');
    const card = page.locator('#update [data-part="os"]');
    await fold(card);
    await chooseModel(card, 'nx60i');
    await card.getByRole('button', {name: 'Switch to MowBite OS'}).click();
    await card.getByRole('button', {name: 'Switch', exact: true}).click();
    await expect(page.locator('#update [data-update="os"]')).toContainText("MowBite OS didn't run as it should, going back to OpenMower…", {timeout: 30_000});
    await expect(card.getByText("MowBite OS didn't run as it should (its health check failed), OpenMower is running again as before.", {exact: false})).toBeVisible({timeout: 15_000});
    await fold(card);
    await expect(card.getByRole('button', {name: 'Switch to MowBite OS'})).toBeVisible();
  });

  // a safety step failed on MowBite OS: OpenMower doesn't know its lock, said before going back, the tap stays possible
  test('the way back warns while a safety step failed', async ({page}) => {
    await demoWith(page, 'Setup');
    await demoFlag(page, 'mowbiteDemoSafetyFailed', true);
    await demoFlag(page, 'mowbiteDemoOsSwitch', 'on');
    await page.goto('/settings/#update');
    const card = page.locator('#update [data-part="os"]');
    await fold(card);
    await card.getByRole('button', {name: 'Back to OpenMower'}).click();
    const unlocked = card.getByText("A safety step failed. OpenMower doesn't know MowBite OS's lock", {exact: false});
    await expect(unlocked).toBeVisible();
    // (red like what went wrong, not yellow)
    await expect(unlocked).toHaveClass(/error/);
    await card.getByRole('button', {name: 'Back to OpenMower'}).click();
    await expect(page.locator('#update [data-update="os"]')).toContainText('Back to OpenMower…');
  });

  // MowBite OS without the updater's status: the way back on the updater's page, only on the NX60i where it can be
  for (const [platform, there] of [
    ['yardforce_nx60i', true],
    ['airseekers_tron', false],
  ] as const)
    test(`on MowBite OS (${platform}) the way back ${there ? 'on the updater\'s page' : 'is not offered'}`, async ({page}) => {
      await demoWith(page, 'Os', 'Setup');
      await demoFlag(page, 'mowbiteDemoPlatform', platform);
      await demoFlag(page, 'mowbiteDemoNoUpdater', true);
      await demoFlag(page, 'mowbiteDemoSafetyFailed', true);
      await page.goto('/settings/#update');
      const card = page.locator('#update [data-part="os"]');
      if (!there) {
        await expect(page.locator('#update h2', {hasText: 'On the mower'})).toBeVisible();
        await page.waitForTimeout(1500);
        return expect(card).toHaveCount(0);
      }
      await expect(card.getByRole('link', {name: 'Back to OpenMower'})).toHaveAttribute('href', /:8083\/\?theme=/);
      await expect(card.getByText("A safety step failed. OpenMower doesn't know MowBite OS's lock", {exact: false})).toBeVisible();
    });
});

// a newer build on the server reloads the page, not while the mower is out or something unsaved would be lost: then
// the next time the page is shown
test('a newer build reloads the page only while the mower waits', async ({page}) => {
  test.skip(SIM, 'the demo mower');
  let newer = false;
  await page.route('**/version.json', async (route) =>
    newer ? route.fulfill({json: {version: '99.0.0', level: 99}}) : route.fulfill({response: await route.fetch()}),
  );
  await page.goto('/');
  await expect.poll(async () => (await demoHas<{current_state: string}>(page, 'robot_state/json')).current_state).toBe('MOWING');
  await page.evaluate(() => ((window as unknown as {kept: boolean}).kept = true));
  newer = true;
  const shown = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  // (a page that's just reloading has lost it)
  const kept = () => page.evaluate(() => !!(window as unknown as {kept?: boolean}).kept).catch(() => false);
  await shown();
  await page.waitForTimeout(1500);
  expect(await kept()).toBe(true);
  await demoDocked(page);
  await shown();
  await expect.poll(kept).toBe(false);
});

// made up like above, out of the demo on a page of its own: requests that find nothing fail in the console there
test.describe('MowBite on another mower or without a container', () => {
  test.skip(SIM, 'made up, not for a mower');
  const CONFIG = "window.__MOWER_CONFIG__ = {mqttUrl: 'ws://mowbite.test:9001'};";
  const CORS = {'access-control-allow-origin': '*'};

  test('without a container: no steps in dockge for a stack that isn\'t there', async ({context, baseURL}) => {
    await context.routeWebSocket(/.*/, () => {});
    const page = await context.newPage();
    await page.route(/./, async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'mowbite.test' || url.pathname.startsWith('/cgi-bin/')) return route.fulfill({status: 404, body: ''});
      if (url.pathname === '/config.js') return route.fulfill({contentType: 'text/javascript', body: CONFIG});
      // the built app on a web server of its own
      return route.fulfill({response: await route.fetch({url: new URL(url.pathname + url.search, baseURL).href})});
    });
    // an OpenMower seen before: the note on the container waits for the platform, and without mqtt nothing tells it
    await page.addInitScript(() => localStorage.setItem('mowbiteOs', 'false'));
    await page.goto('http://mowbite.test:8082/settings/#update');
    const updates = page.locator('#update');
    await expect(updates.getByText('Only when MowBite runs as a container on the mower.')).toBeVisible();
    await expect(updates.getByText('Update MowBite in Dockge')).toHaveCount(0);
    await expect(updates.getByText('not set up yet', {exact: false})).toHaveCount(0);
    // a 404 from the server the page came from is no container for good: what asks every few seconds stops
    const asked: string[] = [];
    page.on('request', (r) => r.url().includes('/cgi-bin/') && asked.push(r.url()));
    await page.waitForTimeout(6000);
    expect(asked).toEqual([]);
    await page.close();
  });

  test("another mower picked: its older container is told, not the page's version", async ({context, baseURL}) => {
    await context.routeWebSocket(/.*/, () => {});
    const page = await context.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('appSettings', JSON.stringify({mowers: [{id: 'b', name: 'B', host: 'mower2.test'}]}));
      localStorage.setItem('mower', 'b');
    });
    await page.route(/./, async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === 'mower2.test' && url.pathname === '/cgi-bin/version') return route.fulfill({headers: CORS, json: {version: '1.0.0', level: 0}});
      if (url.hostname !== 'mowbite.test' || url.pathname.startsWith('/cgi-bin/')) return route.fulfill({status: 404, headers: CORS, body: ''});
      if (url.pathname === '/config.js') return route.fulfill({contentType: 'text/javascript', body: CONFIG});
      return route.fulfill({response: await route.fetch({url: new URL(url.pathname + url.search, baseURL).href})});
    });
    await page.goto('http://mowbite.test:8082/settings/#updates');
    await expect(page.locator('#updates').getByText('MowBite on the mower (1.0.0) is older than this app.', {exact: false})).toBeVisible();
    await page.close();
  });
});
