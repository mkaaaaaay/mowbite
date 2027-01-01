import type {Page} from '@playwright/test';
import type {MowerMap} from '../src/hooks/useMowerMap';
import {demoCall, demoDocked, demoFlagNow, demoHas, demoWith, expect, SIM, test} from './app';

test.skip(SIM, 'the demo mower only');

const rows = (page: Page) => page.locator('li:visible', {has: page.getByRole('button', {name: 'Preview', exact: true})});
// those made by hand and the automatic ones, each under its heading
const group = (page: Page, title: string) =>
  page.locator('h3:visible', {hasText: title}).locator('xpath=following-sibling::ul[1]').locator('li');
const own = (page: Page) => group(page, 'Created by you');
const auto = (page: Page) => group(page, 'Automatic');
const map = (page: Page) => demoHas<MowerMap>(page, 'map/json');
// folded in again after a preview, it takes the editor's place
const open = (page: Page) => page.locator('summary', {hasText: 'Backups'}).click();
const preview = (page: Page, row: ReturnType<typeof rows>) => row.getByRole('button', {name: 'Preview', exact: true}).click();
const putBack = (page: Page) => page.getByRole('button', {name: 'Restore', exact: true});
const restore = async (page: Page, row: ReturnType<typeof rows>) => {
  await preview(page, row);
  await putBack(page).click();
  await page.getByRole('button', {name: 'Really restore?'}).click();
};
// another phone saves the map without the first n areas
const changedElsewhere = (page: Page, now: MowerMap, n: number) => demoCall(page, 'map.replace', [{...now, areas: now.areas.slice(n)}]);
const start = async (page: Page, ...parts: Parameters<typeof demoWith>[1][]) => {
  await demoWith(page, ...parts);
  await page.goto('/map/');
  await demoDocked(page);
  await open(page);
};

test.describe('a mower that backs up its map itself', () => {
  test.beforeEach(async ({page}) => {
    await start(page, 'Os', 'Backups');
    // one made by hand on the mower and one in the container beside it, two of the mower's before a change
    await expect(own(page)).toHaveCount(2);
    await expect(auto(page)).toHaveCount(2);
  });

  test('puts one of its backups back itself, the map there was is one of them then', async ({page}) => {
    const before = await map(page);
    await restore(page, auto(page).first());
    await expect.poll(async () => (await map(page)).areas.map((a) => a.id)).toEqual(before.areas.map((a) => a.id).filter((id) => id !== 'demo-flower-bed'));
    await open(page);
    await expect(auto(page)).toHaveCount(3);
    await expect(auto(page).first()).toContainText('before restoring');
    // the one put back is the map now, both kept from before with the same map say so
    await expect(own(page).first()).toContainText('current map');
    await expect(auto(page).nth(1)).toContainText('current map');
    await restore(page, auto(page).first());
    await expect.poll(async () => (await map(page)).areas.length).toBe(before.areas.length);
  });

  test('one it turns down stays a backup, the map stays as it is', async ({page}) => {
    const before = await map(page);
    await demoFlagNow(page, 'mowbiteDemoBackupsFails', 'BACKUP_FAILED');
    await restore(page, auto(page).first());
    await expect(page.getByText("Map not changed: the current map couldn't be backed up", {exact: true})).toBeVisible();
    await expect(page.getByText("Check the mower's free storage, then try again.", {exact: true})).toBeVisible();
    await page.getByText('Close', {exact: true}).click();
    await open(page);
    await expect(rows(page)).toHaveCount(4);
    expect(await map(page)).toEqual(before);
  });

  test('one made by hand goes there with its name, it is the map of now then', async ({page}) => {
    const create = page.getByRole('button', {name: 'Create backup'});
    const name = page.getByPlaceholder('Backup name');
    await expect(create).toBeDisabled();
    await name.fill('  ');
    await expect(create).toBeDisabled();
    await name.fill('Before spring');
    await demoFlagNow(page, 'mowbiteDemoBackupsFails', 'BACKUPS_FULL');
    await create.click();
    await expect(page.getByText('Backup not created: no space left. Delete an old backup first.')).toBeInViewport();
    await create.click();
    await expect(own(page)).toHaveCount(3);
    await expect(own(page).first()).toContainText('Before spring');
    await expect(own(page).first()).toContainText('current map');
    await expect(page.getByText('Backup not created')).toHaveCount(0);
    // nothing to put back from it, until the map changes
    await expect(own(page).first()).toContainText('7 areas');
    await preview(page, own(page).first());
    await expect(page.getByText('This map is already on the mower.')).toBeVisible();
    // (the pictures on the map are no areas, neither here nor in the list)
    await expect(page.getByText('7 areas', {exact: true})).toBeVisible();
    await expect(putBack(page)).toHaveCount(0);
    await changedElsewhere(page, await map(page), 1);
    await expect(putBack(page)).toBeEnabled();
    await expect(page.getByText('This map is already on the mower.')).toHaveCount(0);
    await page.getByText('Close', {exact: true}).click();
    await open(page);
    await expect(own(page).first()).not.toContainText('current map');
    await own(page).first().getByRole('button', {name: 'Delete', exact: true}).click();
    await page.getByRole('button', {name: 'Really delete?'}).click();
    await expect(own(page)).toHaveCount(2);
    await expect(page.getByText('Before spring')).toHaveCount(0);
  });

  test('a change of the map from anywhere brings one more, five of them show at first', async ({page}) => {
    const now = await map(page);
    await changedElsewhere(page, now, 1);
    await expect(auto(page)).toHaveCount(3);
    await expect(auto(page).first()).toContainText('before saving the map');
    await expect(page.getByRole('button', {name: 'Show more'})).toHaveCount(0);
    for (const n of [2, 0, 1]) await changedElsewhere(page, now, n);
    const heading = page.locator('h3:visible', {hasText: 'Automatic'});
    await expect(heading).toHaveText('Automatic6');
    await expect(auto(page)).toHaveCount(5);
    await page.getByRole('button', {name: 'Show more'}).click();
    await expect(auto(page)).toHaveCount(6);
    await page.getByRole('button', {name: 'Show less'}).click();
    await expect(auto(page)).toHaveCount(5);
  });

  test("one from another place of the reference point can't come back", async ({page}) => {
    await expect(auto(page).last()).toContainText('no longer matches');
    await expect(auto(page).last()).toContainText('before a recording');
    await preview(page, auto(page).last());
    await expect(page.getByText('The backup belongs to a different reference point and would be in the wrong place. Choose a matching backup.')).toBeVisible();
    await expect(putBack(page)).toBeDisabled();
    await expect(page.getByText('This map was made with a different reference point')).toHaveCount(0);
  });

  test("one deleted from another phone leaves the list once it's asked for here", async ({page}) => {
    const gone = () => demoFlagNow(page, 'mowbiteDemoBackupsFails', 'UNKNOWN_BACKUP');
    await gone();
    await preview(page, auto(page).first());
    await expect(page.getByText('This backup no longer exists. Choose a different one from the list.')).toBeInViewport();
    await expect(rows(page)).toHaveCount(3);
    await gone();
    await auto(page).first().getByRole('button', {name: 'Delete', exact: true}).click();
    await page.getByRole('button', {name: 'Really delete?'}).click();
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByText("The backup couldn't be deleted.")).toHaveCount(0);
  });

  test("a change it couldn't make one for is said, until the next one goes", async ({page}) => {
    const now = await map(page);
    const said = page.getByText(/^The mower couldn't back up the map before the last change \(Today, \d\d:\d\d\)\. Check its free storage\.$/);
    await demoFlagNow(page, 'mowbiteDemoBackupsFails', 'LOST');
    await changedElsewhere(page, now, 1);
    await expect(said).toBeVisible();
    await expect(auto(page)).toHaveCount(2);
    await changedElsewhere(page, now, 0);
    await expect(auto(page)).toHaveCount(3);
    await expect(said).toHaveCount(0);
  });
});

test('the editor guide ends with the backups the mower makes itself', async ({page}) => {
  await demoWith(page, 'Os', 'Backups');
  await page.goto('/guide/editor/');
  const last = page.getByRole('button', {name: 'To the map'});
  for (let n = 0; n < 30 && !(await last.isVisible()); n++) await page.getByRole('button', {name: 'Next'}).last().click();
  await expect(page.getByRole('heading', {level: 1, name: 'Save and backups'})).toBeVisible();
  await expect(page.getByText('It keeps up to 30 of the newest backups.')).toBeVisible();
});

test("the container's backup without the map's frame can't come back to a mower that has it", async ({page}) => {
  await start(page, 'Os', 'Backups', 'Frame');
  await expect(own(page)).toHaveCount(2);
  await preview(page, own(page).last());
  await expect(page.getByText('The map is from a different version or another program.')).toBeVisible();
  await expect(putBack(page)).toBeDisabled();
});

// MowBite OS without map.backup.* and OpenMower: the container keeps them
for (const parts of [['Os'], []] as const) {
  test(`${parts.length ? 'an older MowBite OS' : 'OpenMower'} has the container's list as it was`, async ({page}) => {
    await start(page, ...parts);
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first()).toContainText(/ · before the flower bed/);
    await expect(page.locator('h3:visible', {hasText: /Created by you|Automatic/})).toHaveCount(0);
    await expect(page.getByText(/^Before every save the current map is backed up automatically/)).toBeVisible();
    for (const tag of ['current map', 'no longer matches']) await expect(page.getByText(tag, {exact: true})).toHaveCount(0);
    await expect(page.getByPlaceholder('Name (optional)')).toBeVisible();
    await page.getByRole('button', {name: 'Create backup'}).click();
    await expect(rows(page)).toHaveCount(3);
    const before = await map(page);
    await changedElsewhere(page, before, 1);
    await restore(page, rows(page).nth(1));
    await expect.poll(async () => (await map(page)).areas.length).toBe(before.areas.length);
  });
}

for (const lang of ['de', 'en']) {
  test(`nothing sticks out at 340 px (${lang})`, async ({page}) => {
    const de = lang === 'de';
    await page.addInitScript((l) => localStorage.setItem('lang', l), lang);
    await page.setViewportSize({width: 340, height: 740});
    await demoWith(page, 'Os', 'Backups');
    await page.goto('/map/');
    await demoDocked(page);
    await page.locator('summary', {hasText: de ? 'Sicherungen' : 'Backups'}).click();
    await demoFlagNow(page, 'mowbiteDemoBackupsFails', 'LOST');
    await changedElsewhere(page, await map(page), 1);
    await expect(page.getByText(de ? /^Vor der letzten Änderung/ : /^The mower couldn't back up/)).toBeVisible();
    await page.getByPlaceholder(de ? 'Name der Sicherung' : 'Backup name').fill('Eine-Karte-mit-einem-sehr-langen-Namen-ohne-Leerzeichen-60-Z');
    await page.getByRole('button', {name: de ? 'Sicherung anlegen' : 'Create backup'}).click();
    await expect(page.getByText(de ? 'aktuelle Karte' : 'current map', {exact: true})).toBeVisible();
    const out = await page.evaluate(() => {
      const box = document.querySelector('h3:is([class*="group"])')!.closest('details')!;
      const edge = box.getBoundingClientRect();
      const off = [...box.querySelectorAll('*')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && (r.right > edge.right + 0.5 || r.left < edge.left - 0.5 || (getComputedStyle(e).overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1));
      });
      return [document.documentElement.scrollWidth - window.innerWidth, off.map((e) => `${e.tagName} ${e.textContent?.slice(0, 40)}`)];
    });
    expect(out).toEqual([0, []]);
  });
}
