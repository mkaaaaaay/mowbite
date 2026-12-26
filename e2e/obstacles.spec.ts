import {readFileSync} from 'node:fs';
import {demoDocked, demoEmergency, demoFlag, demoParams, demoState, demoWith, expect, SIM, tab, test, type DemoMower} from './app';

// what the obstacle sensors of a mower with MowBite OS saw: the demo is an OpenMower and has none until a test switches
// them on. four entries, the hedgehog and the ball with a photo, the person without, all of the job under way; the cat of
// yesterday only in the list, so is a bird seen once the job is over
test.describe('obstacles', () => {
  test.skip(SIM, 'the demo mower only');

  test('on the maps: a tap shows the photo with its box, delete takes it off', async ({page}) => {
    await demoWith(page, 'Os', 'Obstacles');
    await page.goto('/');
    // the dashboard's while it mows, the map page's (the editor's is kept hidden by the layout)
    const signs = page.locator('[data-obstacle]:visible');
    await expect(signs).toHaveCount(3);
    // home: still the job's three, not the bird it saw after
    await demoDocked(page);
    await tab(page, '/map').click();
    await expect(signs).toHaveCount(3);
    // (its round to hit, a little larger than the sign)
    await page.locator('[data-obstacle="3"]:visible circle').nth(1).click();
    const card = page.locator('[data-obstacle-card="3"]');
    await expect(card).toContainText('Hedgehog');
    await expect(card).toContainText('2 times');
    await expect(card.locator('img')).toBeVisible();
    await expect(card.locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
    await expect(card.locator('rect')).toHaveAttribute('width', '52');
    const saved = page.waitForEvent('download');
    await card.getByRole('button', {name: 'Download'}).click();
    const file = await saved;
    expect(file.suggestedFilename()).toBe('mowbite-obstacle-3.jpg');
    expect(readFileSync(await file.path()).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    // (two taps, the first asks)
    await card.getByRole('button', {name: 'Delete'}).click();
    await page.waitForTimeout(700);
    await card.getByRole('button', {name: 'Sure? Delete'}).click();
    await expect(card).toHaveCount(0);
    await expect(signs).toHaveCount(2);

    // the person was seen with photos off
    await page.locator('[data-obstacle="1"]:visible circle').nth(1).click();
    await expect(page.locator('[data-obstacle-card="1"]')).toContainText('No photo of it.');

    // the ball was driven around: the circle it keeps out of shows as unmowed, without the meters left out
    await expect(page.locator('[data-obstacle="2"]:visible [data-kept-out]')).toBeVisible();
    await page.locator('[data-obstacle="2"]:visible circle').nth(2).click();
    const ball = page.locator('[data-obstacle-card="2"]');
    await expect(ball).toContainText('Drove around it');
    await expect(ball).toContainText('the circle around it stays unmowed');
    await expect(ball).not.toContainText(/6[.,]7/);

    // the bird seen at home after the job is in the list, only not on the job's map
    await expect(page.locator('[data-obstacle="5"]')).toHaveCount(0);
    await tab(page, '/settings').click();
    await page.locator('#obstacles summary').click();
    await expect(page.locator('#obstacles')).toContainText('4 entries on the mower');
  });

  test('an emergency stop keeps a photo, shown at its entry in the activity; turned off after asking, it is gone', async ({page}) => {
    await demoWith(page, 'Os', 'Obstacles');
    await page.goto('/');
    await page.waitForFunction(() => 'mowbiteDemo' in window);
    await demoEmergency(page, ['MOWER_RPM_TIMEOUT']);
    await tab(page, '/activity').click();
    const problem = page.locator('li').filter({hasText: "Emergency stop: mow motor didn't reach its speed"});
    await problem.getByRole('button', {expanded: false}).click();
    const photo = problem.locator('[data-emergency-photo]');
    await expect(photo.getByRole('img', {name: 'Photo from just before the emergency stop'})).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
    await expect(photo).toContainText('Kept on the mower only.');

    await tab(page, '/settings').click();
    await page.locator('#obstacles summary').click();
    const group = page.locator('#obstacles');
    const keep = group.getByRole('switch', {name: 'Photo at each emergency stop'});
    await expect(keep).toBeChecked();
    await keep.click();
    await expect(group).toContainText('All emergency stop photos on the mower are deleted right away.');
    // on until the answer
    await expect(keep).toBeChecked();
    await group.getByRole('button', {name: 'Turn off'}).click();
    await expect(keep).not.toBeChecked();

    await tab(page, '/activity').click();
    await problem.getByRole('button', {expanded: false}).click();
    await expect(photo).toContainText('Photo gone: the mower no longer has this photo.');
  });

  test('an emergency stop between mows opens in the list, with its photo', async ({page}) => {
    await page.clock.install();
    await demoWith(page, 'Os', 'Obstacles');
    await page.goto('/settings/');
    await page.waitForFunction(() => 'mowbiteDemo' in window);
    // home and stopped at once, events asked for in between are kept for a while
    await page.evaluate(() => {
      const demo = (window as unknown as {mowbiteDemo: DemoMower}).mowbiteDemo;
      demo.published('action', 'mower_logic:mowing/abort_mowing');
      demo.ahead(1800);
      demo.emergency(['MOWER_RPM_TIMEOUT']);
    });
    await tab(page, '/activity').click();
    const entry = page.locator('li').filter({hasText: "Emergency stop: mow motor didn't reach its speed"});
    const head = entry.getByRole('button', {name: 'with photo'});
    await expect(head).toHaveAttribute('aria-expanded', 'false');
    // between mows the time comes without seconds
    await expect(head).toHaveText(/^\d+:\d\d( [AP]M)?Emergency/);

    await head.focus();
    await page.keyboard.press('Enter');
    await expect(head).toHaveAttribute('aria-expanded', 'true');
    await expect(entry.locator('p').first()).toContainText('mow motor');
    const photo = entry.locator('[data-emergency-photo]');
    await expect(photo.getByRole('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
    await expect(entry.getByRole('link', {name: 'Show on map'})).toHaveAttribute('href', /^\/map\/?\?at=[-\d.,]+&msg=/);
    // the page asks again: one more comes on top, this one stays open
    await demoEmergency(page, ['HIGH_LEVEL']);
    await page.clock.fastForward(31000);
    await expect(page.locator('[class*=looseGroup] li')).toHaveCount(2);
    await expect(head).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press(' ');
    await expect(photo).toHaveCount(0);

    // gone on the mower: said once opened, the sign keeps it after closing
    await tab(page, '/settings').click();
    await page.locator('#obstacles summary').click();
    await page.locator('#obstacles').getByRole('switch', {name: 'Photo at each emergency stop'}).click();
    await page.locator('#obstacles').getByRole('button', {name: 'Turn off'}).click();
    await tab(page, '/activity').click();
    await head.click();
    await expect(photo).toContainText(/^Photo gone: the mower no longer has this photo\..*deletes them all\.$/);
    await expect(photo).not.toContainText('Kept on the mower only.');
    const gone = entry.getByRole('button', {name: 'Photo gone'});
    await gone.click();
    await expect(gone).toHaveAttribute('aria-expanded', 'false');
  });

  test('in the settings: only the modes the mower can do, the photos, how often it would have stopped, deleting all', async ({page}) => {
    await demoWith(page, 'Os', 'Obstacles');
    await page.goto('/');
    await expect(page.locator('[data-obstacle]:visible')).toHaveCount(3);
    await tab(page, '/settings').click();
    await page.locator('#obstacles summary').click();
    const group = page.locator('#obstacles');
    const mode = group.getByRole('combobox', {name: 'Obstacles the sensors see'});
    await expect(mode.locator('option')).toHaveText(['Off', 'Show on the map', 'Stop for them', 'Drive around them']);
    await expect(group.getByRole('switch', {name: 'Keep a photo of each'})).toBeChecked();
    await expect(group).toContainText('at most 200 entries and 20 MB, each for 14 days');
    // the cat of yesterday's job is in the list, not on the map
    await expect(group).toContainText('4 entries on the mower · it would have stopped for 1');
    await mode.selectOption('2');
    await expect(page.locator('#obstacles summary')).toContainText('stops for them, with photos');
    await group.getByRole('button', {name: 'Delete all'}).click();
    await page.waitForTimeout(700);
    await group.getByRole('button', {name: 'Sure? Delete all 4'}).click();
    await expect(group).not.toContainText('entries on the mower');
    // taking the stop away asks first
    const ask = group.getByText('The mower then no longer stops for what the camera sees');
    await mode.selectOption('1');
    await expect(ask).toBeVisible();
    await group.getByRole('button', {name: 'Keep it'}).click();
    await expect(ask).toBeHidden();
    await expect(mode).toHaveValue('2');
    await mode.selectOption('0');
    await group.getByRole('button', {name: 'Change', exact: true}).click();
    await expect(page.locator('#obstacles summary')).toContainText('off');
    await tab(page, '/map').click();
    await expect(page.locator('polygon[data-area]:visible').first()).toBeVisible();
    await expect(page.locator('[data-obstacle]')).toHaveCount(0);
  });

  test('sensitivity: only the levels the mower offers, relaxed only after a question, the summary names it', async ({page}) => {
    await demoWith(page, 'Os', 'Obstacles');
    await page.goto('/settings/');
    await page.locator('#obstacles summary').click();
    const group = page.locator('#obstacles');
    const level = group.getByRole('combobox', {name: 'Sensitivity'});
    await expect(level.locator('option')).toHaveText(['Careful', 'Normal', 'Relaxed']);
    await expect(level).toHaveValue('1');
    const ask = group.getByText('The mower then reports fewer obstacles and can miss something in its way.');
    await level.selectOption('2');
    await expect(ask).toBeVisible();
    await group.getByRole('button', {name: 'Change', exact: true}).click();
    await expect(page.locator('#obstacles summary')).toContainText('on the map, relaxed, with photos');
    await level.selectOption('0');
    await expect(page.locator('#obstacles summary')).toContainText('on the map, careful, with photos');

    // one level only: no choice to make
    await demoFlag(page, 'mowbiteDemoSensitivities', ['normal']);
    await page.reload();
    await page.locator('#obstacles summary').click();
    await expect(page.locator('#obstacles')).toContainText('Keep a photo of each');
    await expect(page.locator('#obstacles').getByRole('combobox', {name: 'Sensitivity'})).toHaveCount(0);
  });

  test('the app guide tells the sensitivity where levels are offered, and what a deleted one does', async ({page}) => {
    await demoWith(page, 'Os', 'Obstacles');
    await page.goto('/guide/app/');
    const title = page.getByRole('heading', {level: 1, name: 'Obstacles'});
    for (let i = 0; i < 12 && !(await title.isVisible()); i++) await page.getByRole('button', {name: 'Next'}).last().click();
    const text = page.getByText(/It never drives around people and animals/);
    await expect(text).toContainText('Sensitivity sets how early and how often it reports obstacles');
    await expect(text).toContainText('only comes back once it was out of sight for a while');
    await expect(text).not.toContainText('{');
  });

  test("without sight: a banner while it's out, a few seconds late, a note before the start, which still goes", async ({page}) => {
    await demoWith(page, 'Os', 'Obstacles');
    await demoFlag(page, 'mowbiteDemoSight', 'TOO_DARK');
    await page.goto('/');
    await expect(page.locator('[data-obstacle]:visible')).toHaveCount(3);
    const banner = page.locator('[data-sight-lost]');
    // not at once: at a job's start the sight may be gone for a moment
    await expect(banner).toHaveCount(0);
    await expect(banner).toContainText("Obstacle detection can't see: too dark to see", {timeout: 10000});
    await expect(banner).toContainText('Keep an eye on it.');
    await demoDocked(page);
    await expect(banner).toHaveCount(0);
    await expect(page.locator('[data-sight-start]')).toContainText("too dark to see. Starting works, but the mower won't see what's in its way.");
    await page.getByRole('button', {name: 'Start', exact: true}).click();
    await expect.poll(() => demoState(page)).not.toBe('IDLE');
    await expect(page.locator('[data-sight-start]')).toHaveCount(0);
    await expect(banner).toBeVisible();
  });

  test('without a heading yet: a note before the start, no banner on the way out of the dock, one once it mows', async ({page}) => {
    await demoWith(page, 'Os', 'Obstacles');
    await demoFlag(page, 'mowbiteDemoSight', 'NO_POSE');
    await page.goto('/');
    await demoDocked(page);
    const note = page.locator('[data-sight-start]');
    await expect(note).toContainText('Heading not known yet.', {timeout: 10000});
    await expect(note).toHaveAttribute('data-sight-start', 'note');
    await expect(note).not.toContainText("won't see");
    const banner = page.locator('[data-sight-lost]');
    await page.getByRole('button', {name: 'Start', exact: true}).click();
    await expect.poll(() => demoState(page)).toBe('UNDOCKING');
    await expect(banner).toHaveCount(0);
    await expect.poll(() => demoState(page), {timeout: 60000}).toBe('MOWING');
    await expect(banner).toContainText("Obstacle detection can't see: the mower doesn't know its position or heading yet");
  });

  test('photos of people: a switch under the photos, off at first, locked with its value while no photo is kept', async ({page}) => {
    await demoWith(page, 'Os', 'Obstacles');
    await page.goto('/');
    await tab(page, '/settings').click();
    await page.locator('#obstacles summary').click();
    const group = page.locator('#obstacles');
    const photos = group.getByRole('switch', {name: 'Keep a photo of each'});
    const people = group.getByRole('switch', {name: 'Keep photos of people'});
    const kept = async () => (await demoParams(page))['/mower_logic/obstacle_photos_people'];
    await expect(people).not.toBeChecked();
    expect(await kept()).toBeFalsy();
    // (a switch turns once the mower has answered, check() wants it to right after the tap)
    await people.click();
    await expect(people).toBeChecked();
    expect(await kept()).toBeTruthy();
    await photos.click();
    await expect(photos).not.toBeChecked();
    await expect(people).toBeDisabled();
    await expect(people).toBeChecked();
    await photos.click();
    await expect(photos).toBeChecked();
    await expect(people).toBeEnabled();
  });

  test('in the activity: the day\'s sightings, newest first, a tap opens the card', async ({page}) => {
    await demoWith(page, 'Os', 'Obstacles');
    await page.goto('/activity/');
    const filter = page.getByRole('button', {name: /^Obstacles/});
    // the three of today, the cat was yesterday
    await expect(filter.locator('span')).toHaveText('3');
    await filter.click();
    const rows = page.locator('[data-obstacle-row]');
    await expect(page.getByText('3 sightings')).toBeVisible();
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('Hedgehog');
    await expect(rows.nth(0)).toContainText(/2 times, last \d\d:\d\d · Would have stopped/);
    await expect(rows.nth(1)).toContainText(/^Sports ball\d\d:\d\d · Drove around it/);
    await expect(rows.nth(1)).not.toContainText('Today');
    // the thumbnail is the part round the box, the person has no photo and shows its sign
    await expect(rows.nth(0).locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
    await expect(rows.nth(2).locator('img')).toHaveCount(0);
    await expect(rows.nth(2).locator('svg circle').first()).toBeVisible();
    await expect(page.getByText('The mower keeps each sighting for 14 days after it was last seen, at most 200.')).toBeVisible();

    const card = rows.nth(0);
    await card.getByRole('button', {expanded: false}).click();
    await expect(card.getByRole('img', {name: 'Hedgehog'})).toBeVisible();
    await expect(card).toContainText('82 % sure');
    await card.getByRole('button', {name: 'Delete'}).click();
    await page.waitForTimeout(700);
    await card.getByRole('button', {name: 'Sure? Delete'}).click();
    await expect(rows).toHaveCount(2);
    await expect(filter.locator('span')).toHaveText('2');
  });

  test('without an obstacle sensor nothing of it shows', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/');
    await expect(page.locator('section svg').first()).toBeVisible();
    await expect(page.locator('[data-obstacle]')).toHaveCount(0);
    await tab(page, '/settings').click();
    await expect(page.locator('#obstacles')).toHaveCount(0);
    await tab(page, '/activity').click();
    await expect(page.getByRole('button', {name: 'Timeline'})).toBeVisible();
    await expect(page.getByRole('button', {name: /^Obstacles/})).toHaveCount(0);
  });
});
