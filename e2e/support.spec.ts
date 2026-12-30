import {readFileSync} from 'node:fs';
import {strFromU8, unzipSync} from 'fflate';
import type {Page} from '@playwright/test';
import {demoFlag, demoWith, expect, SIM, test} from './app';

// the support package from the demo mower: a run's from the activity, the last days' from the settings
test.describe('support package', () => {
  test.skip(SIM, 'the demo mower only');

  const saved = async (page: Page) => {
    const download = page.waitForEvent('download');
    await page.locator('[data-save]').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^mowbite-support-\d{4}-\d\d-\d\d-\d{4}\.zip$/);
    return Object.fromEntries(Object.entries(unzipSync(readFileSync(await file.path()))).map(([name, d]) => [name, strFromU8(d)]));
  };

  test("a run's package: the parts, a preview the same as the file, one left out", async ({page}) => {
    const asked: string[] = [];
    page.on('request', (r) => asked.push(r.url()));
    await page.goto('/activity/');
    await page.getByRole('button', {name: 'Support package'}).first().click();
    const sheet = page.getByRole('dialog', {name: 'Support package'});
    await expect(sheet.locator('[data-save]')).toBeEnabled();
    const since = asked.length;

    for (const part of ['manifest.json', 'summary.txt', 'events.json', 'settings.json', 'garden.json']) await expect(sheet.locator(`[data-part="${part}"]`)).toBeVisible();
    await sheet.locator('[data-part="summary.txt"] button').click();
    const summary = await sheet.locator('[data-preview="summary.txt"] pre').textContent();
    expect(summary).toContain('MowBite diagnosis');
    // longer than the screen now, its handle is still there
    expect(await sheet.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
    expect(await sheet.locator('[class*="_grip"]').evaluate((el) => el.clientHeight)).toBe(5);

    let files = await saved(page);
    expect(files['summary.txt']).toBe(summary);
    expect(Object.keys(files)).toContain('garden.json');

    await sheet.getByRole('checkbox', {name: 'Shape of the garden, without its location and without names'}).uncheck();
    await expect(sheet.locator('[data-left-out]')).toContainText('Shape of the garden, without its location and without names: not chosen');
    await expect(sheet.locator('[data-save]')).toBeEnabled();
    files = await saved(page);
    expect(Object.keys(files)).not.toContain('garden.json');
    expect(JSON.parse(files['manifest.json']).left_out).toContainEqual({name: 'garden.json', why: 'not chosen'});
    // the manifest in the preview is the one in the file
    await sheet.locator('[data-part="manifest.json"] button').click();
    await expect(sheet.locator('[data-preview="manifest.json"] pre')).toHaveText(files['manifest.json']);

    // the note goes through the filter and into the file
    await sheet.locator('[data-note]').fill('it stopped at 192.168.1.20');
    await expect(sheet.locator('[data-part="note.txt"]')).toBeVisible();
    await expect(sheet.locator('[data-save]')).toBeEnabled();
    files = await saved(page);
    expect(files['note.txt']).toMatch(/^it stopped at <ip-\d+>\n$/);

    // the demo mower answers in the page, nothing went out while it was made and saved
    const origin = new URL(page.url()).origin;
    expect(asked.slice(since).filter((u) => !u.startsWith(origin) && !u.startsWith('blob:'))).toEqual([]);
  });

  test('the last days from the settings, a source that hangs ends as left out', async ({page}) => {
    test.setTimeout(120_000);
    await demoFlag(page, 'mowbiteDemoHang', '/cgi-bin/sensors');
    await page.goto('/settings/#support');
    await page.getByRole('button', {name: 'Create a support package'}).click();
    const sheet = page.getByRole('dialog', {name: 'Support package'});
    await expect(sheet.getByRole('radio', {name: 'The last 24 hours'})).toBeChecked();
    await expect(sheet.locator('[data-source="events"]')).toContainText('Events: done');
    // collecting waits for it until its time is up, then it's left out with its reason
    await expect(sheet.getByText('Collecting…')).toBeVisible();
    await expect(sheet.locator('[data-left-out]')).toContainText('Sensors: left out: the mower did not answer', {timeout: 30_000});
    await expect(sheet.locator('[data-part="machine.tsv"]')).toHaveCount(0);
    await expect(sheet.locator('[data-save]')).toBeEnabled();
    const files = await saved(page);
    expect(JSON.parse(files['manifest.json']).left_out).toContainEqual({name: 'sensors', why: 'no answer'});
  });

  test("on MowBite OS: its own parts, one it hasn't left out with the reason", async ({page}) => {
    test.setTimeout(120_000);
    await demoWith(page, 'Os', 'Geometry', 'Updates', 'Incidents', 'Stops', 'Obstacles', 'Cameras');
    await page.goto('/settings/#support');
    await page.getByRole('button', {name: 'Create a support package'}).click();
    const sheet = page.getByRole('dialog', {name: 'Support package'});
    await expect(sheet.locator('[data-save]')).toBeEnabled({timeout: 60_000});
    for (const part of ['versions.json', 'settings.json', 'stops.json', 'obstacles.json']) await expect(sheet.locator(`[data-part="${part}"]`)).toBeVisible();
    await expect(sheet.locator('[data-left-out]')).toContainText('Statistics: left out: not on this mower');
    await expect(sheet.locator('[data-left-out]')).not.toContainText("Mower's computer");
    await sheet.getByRole('checkbox', {name: 'Obstacles seen, without photos'}).uncheck();
    await expect(sheet.locator('[data-save]')).toBeEnabled();
    const files = await saved(page);
    expect(JSON.parse(files['manifest.json'])).toMatchObject({mower: 'mowbite-os'});
    expect(JSON.parse(files['versions.json']).os).toMatchObject({name: 'mowbite-os'});
    expect(JSON.parse(files['state.json']).system).toMatchObject({cpu_percent: 11.3, cpu_temp: 48.7});
    expect(JSON.stringify(files)).not.toContain('192.168.178.42');
    expect(JSON.parse(files['settings.json']).geometry.settings).toHaveProperty('track');
    expect(Object.keys(files)).not.toContain('obstacles.json');
  });
});
