import {demoFlag, demoWith, expect, SIM, test} from './app';

// an icon before each group of settings, and the search over both tabs
test.describe('settings search', () => {
  test.skip(SIM, 'the demo mower only');

  test('an icon before a group', async ({page}) => {
    await page.goto('/settings/');
    await page.getByRole('tab', {name: 'App'}).click();
    await expect(page.locator('#look > summary [data-icon] svg')).toBeVisible();
    await expect(page.locator('#guides > summary [data-icon] svg')).toBeVisible();
  });

  test('a setting in the other tab: the hit opens its group there', async ({page}) => {
    await page.goto('/settings/');
    await expect(page.getByRole('tab', {name: 'Mower'})).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('searchbox', {name: 'Search settings'}).fill('GRASS along');
    await expect(page.getByRole('tab')).toHaveCount(0);
    const hit = page.getByRole('list', {name: 'Search settings'}).getByRole('button', {name: /Appearance › Grass along the bottom/});
    await expect(hit.locator('svg')).toBeVisible();
    await hit.click();
    await expect(page.getByRole('tab', {name: 'App'})).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#look')).toHaveAttribute('open', '');
    await expect(page.getByRole('switch', {name: 'Grass along the bottom of the screen'})).toBeInViewport();
    await expect(page.getByRole('searchbox')).toHaveValue('');
  });

  test('a group by its title and its line, and one the mower does not offer is no hit', async ({page}) => {
    await demoWith(page, 'Host');
    await page.goto('/settings/');
    const box = page.getByRole('searchbox', {name: 'Search settings'});
    await box.fill('root');
    await expect(page.getByRole('list', {name: 'Search settings'}).getByRole('button', {name: /^SSH access/})).toBeVisible();
    await box.fill('Wi-Fi extender');
    await expect(page.getByRole('list', {name: 'Search settings'}).getByRole('button', {name: /Wi-Fi extender/}).first()).toHaveCount(0);
  });

  test('a part of a word finds the setting inside a group', async ({page}) => {
    await demoWith(page, 'Sounds', 'Host', 'Os', 'Talk');
    await page.goto('/settings/');
    await page.getByRole('searchbox', {name: 'Search settings'}).fill('volume');
    const list = page.getByRole('list', {name: 'Search settings'});
    await expect(list.getByRole('button', {name: /Sounds › Talk volume/})).toBeVisible();
  });

  test('the same hit again opens its group again after it was folded by hand', async ({page}) => {
    await page.goto('/settings/');
    const box = page.getByRole('searchbox', {name: 'Search settings'});
    const hit = page.getByRole('list', {name: 'Search settings'}).getByRole('button', {name: /Appearance › Grass along the bottom/});
    await box.fill('grass along');
    await hit.click();
    await expect(page.locator('#look')).toHaveAttribute('open', '');
    // (it opens once more with the mark on the hit)
    await expect(page.locator('#look [data-found]')).toBeVisible();
    await page.locator('#look > summary').click();
    await expect(page.locator('#look')).not.toHaveAttribute('open', '');
    await box.fill('grass along');
    await hit.click();
    await expect(page.locator('#look')).toHaveAttribute('open', '');
    await expect(page.getByRole('switch', {name: 'Grass along the bottom of the screen'})).toBeInViewport();
  });

  test('what a button does is found too, a hit leads to the button', async ({page}) => {
    await page.goto('/settings/');
    const box = page.getByRole('searchbox', {name: 'Search settings'});
    const list = page.getByRole('list', {name: 'Search settings'});
    await box.fill('create a support');
    await list.getByRole('button', {name: 'Support package › Create a support package'}).click();
    await expect(page.locator('#support')).toHaveAttribute('open', '');
    await expect(page.getByRole('button', {name: 'Create a support package'})).toBeInViewport();
    await box.fill('aurora');
    await expect(list.getByRole('button', {name: 'Appearance › Aurora'})).toBeVisible();
  });

  test('a hit in a line of the updates opens that line', async ({page}) => {
    await page.goto('/settings/');
    await page.getByRole('searchbox', {name: 'Search settings'}).fill('look again');
    await page.getByRole('list', {name: 'Search settings'}).getByRole('button', {name: 'Updates › Look again'}).click();
    await expect(page.locator('#update')).toHaveAttribute('open', '');
    await expect(page.locator('#update').getByRole('button', {name: 'Look again'})).toBeInViewport();
  });

  test('the app guide shows the search in its second step', async ({page}) => {
    await page.goto('/guide/app/');
    await page.getByRole('button', {name: 'Next'}).last().click();
    await expect(page.getByRole('heading', {level: 1, name: 'Find a setting'})).toBeVisible();
    await expect(page.getByText('use Search settings to find an option by name')).toBeVisible();
    await expect(page.getByRole('img', {name: 'Find a setting'})).toContainText('Sounds › Talk volume');
  });

  test('a group named like the search comes before a setting elsewhere that mentions it', async ({page}) => {
    await demoWith(page, 'Host', 'Os');
    await demoFlag(page, 'mowbiteDemoCellular', true);
    await page.goto('/settings/');
    await page.getByRole('searchbox', {name: 'Search settings'}).fill('update');
    const list = page.getByRole('list', {name: 'Search settings'});
    await expect(list.getByRole('button', {name: /Mobile data › Download updates/})).toBeVisible();
    await expect(list.getByRole('button').first()).toHaveText('Updates');
  });

  test('the keys: the arrows walk the hits, enter opens the first, escape empties the field', async ({page}) => {
    await page.goto('/settings/');
    const box = page.getByRole('searchbox', {name: 'Search settings'});
    const first = page.getByRole('list', {name: 'Search settings'}).getByRole('button').first();
    await box.fill('grass along');
    await expect(first).toBeVisible();
    await box.press('ArrowDown');
    await expect(first).toBeFocused();
    await first.press('ArrowUp');
    await expect(box).toBeFocused();
    await box.press('Enter');
    await expect(page.locator('#look')).toHaveAttribute('open', '');
    await expect(box).toHaveValue('');
    await box.fill('zzqx');
    await box.press('Escape');
    await expect(box).toHaveValue('');
    await expect(page.getByRole('tab', {name: 'Mower'})).toBeVisible();
    await box.fill('grass along');
    await box.press('ArrowDown');
    await first.press('Escape');
    await expect(box).toHaveValue('');
    await expect(box).toBeFocused();
  });

  test('the word searched is marked in the hit, the setting found shows for a moment', async ({page}) => {
    await demoWith(page, 'Sounds', 'Host', 'Os', 'Talk');
    await page.goto('/settings/');
    await page.getByRole('searchbox', {name: 'Search settings'}).fill('VOLUME talk');
    const hit = page.getByRole('list', {name: 'Search settings'}).getByRole('button', {name: /Sounds › Talk volume/});
    await expect(hit.locator('mark')).toHaveText(['Talk', 'volume']);
    await hit.click();
    await expect(page.locator('#sounds [data-found]')).toContainText('Talk volume');
    await expect(page.locator('[data-found]')).toHaveCount(0);
  });

  test('a group found by its line alone shows the line with the word marked, one found by its title does not', async ({page}) => {
    await demoWith(page, 'Sounds', 'Host', 'Os', 'Talk');
    await page.goto('/settings/');
    const box = page.getByRole('searchbox', {name: 'Search settings'});
    const group = page.getByRole('list', {name: 'Search settings'}).getByRole('button').filter({hasNotText: '›'});
    await box.fill('volume');
    await expect(group.locator('small')).toHaveText('Volume, listen to each sound');
    await expect(group.locator('small mark')).toHaveText('Volume');
    await box.fill('sounds');
    await expect(group.first()).toHaveText('Sounds');
    await expect(group.locator('small')).toHaveCount(0);
  });

  test('a group found by a keyword alone shows that word marked, in the language set', async ({page}) => {
    await demoWith(page, 'Sounds', 'Host', 'Os', 'Talk');
    await page.goto('/settings/');
    const box = page.getByRole('searchbox', {name: 'Search settings'});
    const group = page.getByRole('list', {name: 'Search settings'}).getByRole('button').filter({hasNotText: '›'});
    await box.fill('speaker');
    await expect(group).toHaveCount(1);
    await expect(group.first()).toContainText('Sounds');
    await expect(group.locator('small')).toHaveText('speaker');
    await expect(group.locator('small mark')).toHaveText('speaker');
    // a setting in the group found by the same word: that one alone
    await box.fill('root');
    await expect(page.getByRole('list', {name: 'Search settings'}).getByRole('button', {name: /^SSH access/})).toHaveText(['SSH access › Sign in as root over SSH']);
    await page.evaluate(() => localStorage.setItem('lang', 'de'));
    await page.reload();
    await page.getByRole('searchbox').fill('lautsprecher');
    const gruppe = page.getByRole('list', {name: 'Einstellungen durchsuchen'}).getByRole('button').filter({hasNotText: '›'});
    await expect(gruppe.first()).toContainText('Töne');
    await expect(gruppe.locator('small')).toHaveText('Lautsprecher');
  });

  test('nothing found says so with the text, an empty field shows the page again', async ({page}) => {
    await page.goto('/settings/');
    const box = page.getByRole('searchbox', {name: 'Search settings'});
    await box.fill('zzqx');
    await expect(page.getByText('No settings found for “zzqx”.')).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    await box.fill('');
    await expect(page.getByText('No settings found')).toHaveCount(0);
    await expect(page.getByRole('tab', {name: 'Mower'})).toBeVisible();
  });
});
