import {readFileSync} from 'node:fs';
import {demoEmergency, demoFlag, demoWith, expect, SIM, tab, test} from './app';

// the blackbox of a mower with MowBite OS on the activity page: the demo is an OpenMower and keeps no incidents until
// a test switches them on. with them it has a crash from yesterday and opens one for each problem
test.describe('incidents', () => {
  test.skip(SIM, 'the demo mower only');

  test('not on a mower without them', async ({page}) => {
    await page.goto('/activity/');
    await expect(page.getByRole('heading', {level: 1, name: 'Activity'})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Problems'})).toBeVisible();
    await expect(page.locator('#blackbox')).toHaveCount(0);
    await expect(page.locator('#stops')).toHaveCount(0);
  });

  test('a journal that does not answer is said instead of loading on', async ({page}) => {
    await demoWith(page, 'Incidents');
    await demoFlag(page, 'mowbiteDemoJournalDown', true);
    await page.goto('/activity/');
    const box = page.locator('#blackbox');
    await expect(box).toContainText('the journal is not running');
    await expect(box).not.toContainText('loading…');
  });

  test('one looked into, downloaded and deleted', async ({page}) => {
    await demoWith(page, 'Incidents');
    await page.goto('/activity/');
    await page.locator('#blackbox summary').click();
    const box = page.locator('#blackbox');
    await expect(box).toContainText('1 kept');
    await expect(box).toContainText('Journal: 412 MB of 2.0 GB, the last 14 days.');
    await expect(box).toContainText('Not saved because they came too often: Position jumped (3×)');

    const crash = box.locator('[data-incident]').filter({hasText: 'A process of MowBite OS ended by itself'});
    await expect(crash).toContainText('Safety');
    await crash.getByRole('button', {expanded: false}).click();
    await expect(crash).toContainText('mowbite_planner ended by itself (signal 11)');
    await expect(crash).toContainText('ERROR mowbite_planner: lane 14: no way around the obstacle');
    await crash.getByRole('button', {name: 'What the processes did'}).click();
    await expect(crash).toContainText('mowbite_planner rpc mowing.plan()');
    await expect(crash).toContainText('The mower left out 12 lines');

    const saved = page.waitForEvent('download');
    await crash.getByRole('button', {name: 'Download'}).click();
    const file = await saved;
    expect(file.suggestedFilename()).toMatch(/^mowbite-incident-demo\w+\.tar$/);
    expect(readFileSync(await file.path()).length).toBe(300000);

    await crash.getByRole('button', {name: 'Delete'}).click();
    await page.waitForTimeout(700);
    await crash.getByRole('button', {name: 'Sure? Delete'}).click();
    await expect(box).toContainText('No incidents saved.');
  });

  test('open, its parts stand as far apart as those of any card', async ({page}) => {
    await demoWith(page, 'Incidents');
    await page.goto('/activity/');
    const box = page.locator('#blackbox');
    await box.locator('summary').click();
    const gap = await box.evaluate((el) => getComputedStyle(el).rowGap);
    expect(gap).not.toBe('normal');
    await expect(box.locator(':scope > div')).toHaveCSS('row-gap', gap);
  });

  test('the whole runs downloaded where MowBite OS offers them, off at first', async ({page}) => {
    await demoWith(page, 'Os', 'Incidents');
    await page.goto('/activity/');
    await page.locator('#blackbox summary').click();
    const crash = page.locator('#blackbox [data-incident]').filter({hasText: 'A process of MowBite OS ended by itself'});
    await crash.getByRole('button', {expanded: false}).click();
    const whole = crash.getByRole('checkbox', {name: 'Whole runs'});
    await expect(whole).not.toBeChecked();
    await expect(crash).not.toContainText('the file gets larger');
    await whole.check();
    await expect(crash).toContainText('With whole runs from their start instead of only the time around it, the file gets larger.');
    const saved = page.waitForEvent('download');
    await crash.getByRole('button', {name: 'Download'}).click();
    expect(readFileSync(await (await saved).path()).length).toBe(600000);
  });

  test('no whole runs before api 79', async ({page}) => {
    await demoWith(page, 'Os', 'Incidents');
    await demoFlag(page, 'mowbiteDemoOsApi', 78);
    await page.goto('/activity/');
    await page.locator('#blackbox summary').click();
    const crash = page.locator('#blackbox [data-incident]').filter({hasText: 'A process of MowBite OS ended by itself'});
    await crash.getByRole('button', {expanded: false}).click();
    await expect(crash.getByRole('checkbox', {name: 'With position and date'})).toBeVisible();
    await expect(crash.getByRole('checkbox', {name: 'Whole runs'})).toHaveCount(0);
  });

  test('a moment marked, and all deleted after asking', async ({page}) => {
    await demoWith(page, 'Incidents');
    await page.goto('/activity/');
    await page.locator('#blackbox summary').click();
    const box = page.locator('#blackbox');
    await box.getByRole('textbox').fill('it turned round twice');
    await box.getByRole('button', {name: 'Save the last 5 minutes'}).click();
    await expect(box).toContainText("Saved. It shows up here once it's collected.");
    const mark = box.locator('[data-incident]').filter({hasText: 'Marked by you: „it turned round twice“'});
    await expect(mark).toContainText('collecting…');

    await box.getByRole('button', {name: 'Delete all'}).click();
    await page.waitForTimeout(700);
    await box.getByRole('button', {name: 'Sure? Delete all 2'}).click();
    await expect(box).toContainText('No incidents saved.');
  });

  test('next to the problem that set it off', async ({page}) => {
    await demoWith(page, 'Incidents');
    await page.goto('/');
    await page.waitForFunction(() => 'mowbiteDemo' in window);
    // one mower_logic writes an event for
    await demoEmergency(page, ['MOWER_RPM_TIMEOUT']);
    await tab(page, '/activity').click();
    const problem = page.locator('li').filter({hasText: "Emergency stop: mow motor didn't reach its speed"});
    await problem.getByRole('button', {expanded: false}).click();
    await problem.getByRole('button', {name: 'Blackbox'}).click();
    await expect(problem.locator('ul li')).toHaveText(/^\d\d:\d\d:\d\dMOWER_RPM_TIMEOUT$/);
    await expect(problem).toContainText('Still being collected');
  });

  test('the stop book: by week, why, and the stop no event explained with its incident', async ({page}) => {
    await demoWith(page, 'Incidents', 'Stops');
    await page.goto('/activity/');
    const book = page.locator('#stops');
    await expect(book.getByRole('heading', {name: 'Stop book'})).toBeVisible();
    // folded to the newest week
    await expect(book.locator('summary small')).toHaveText(/^Week of .+ · 2 stops · 1 unexplained$/);
    await expect(book.locator('[data-stop-reasons]')).toBeHidden();
    await book.locator('summary').click();
    await expect(book.locator('summary small')).toHaveCount(0);
    await expect(book.locator('li').first()).toContainText('2 stops0.8 per blade hour1 unexplained');
    await expect(book).toContainText('4 stops0.6 per blade hourstood still 2×');
    const why = book.locator('[data-stop-reasons] > li');
    await expect(why.first()).toHaveText('3×rain');
    await expect(why.filter({hasText: 'no event gave the reason'})).toContainText('says what ended, not why');
    await expect(why.filter({hasText: 'emergency stop: bumper'})).toHaveCount(1);

    const open = book.locator('[data-stop-open] > li');
    await expect(open).toHaveCount(1);
    await expect(open).toContainText('while mowingno event gave the reason');
    await open.getByRole('button', {name: 'Blackbox'}).click();
    await expect(open).toContainText('Saved from');
    await expect(page.locator('#blackbox [data-incident]').filter({hasText: 'Stopped without a command, no event gave the reason'})).toHaveCount(1);
  });

  test('the stop book deleted whole, asked first, the incidents stay', async ({page}) => {
    await demoWith(page, 'Incidents', 'Stops');
    await page.goto('/activity/');
    const book = page.locator('#stops');
    await book.locator('summary').click();
    await book.getByRole('button', {name: 'Delete all'}).click();
    await page.waitForTimeout(700);
    await book.getByRole('button', {name: 'Sure? Delete all 8'}).click();
    await expect(book).toContainText('No stops counted yet.');
    await expect(book.getByRole('button', {name: 'Delete all'})).toHaveCount(0);
    await expect(page.locator('#blackbox [data-incident]')).not.toHaveCount(0);
  });
});
