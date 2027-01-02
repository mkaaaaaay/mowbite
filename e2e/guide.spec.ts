import {demoFlag, demoWith, expect, SIM, test} from './app';

// the editor guide from the first step to the last, the simulation among them
test('the editor guide goes through all its steps', async ({page}) => {
  await page.goto('/guide/editor/');
  const titles: string[] = [];
  for (let i = 0; i < 30; i++) {
    const title = (await page.getByRole('heading', {level: 1}).textContent())?.trim() ?? '';
    titles.push(title);
    // the last one leads to the map
    if (await page.getByRole('button', {name: 'To the map'}).isVisible()) break;
    await page.getByRole('button', {name: 'Next'}).last().click();
  }
  expect(titles).toContain('Simulate the drive');
  expect(titles).toContain('Decorate');
  expect(new Set(titles).size).toBe(titles.length);
});

for (const os of [true, false])
  test(`the editor guide ${os ? 'tells of the narrow strip where the mower has it' : 'leaves the narrow strip out on OpenMower'}`, async ({page}) => {
    await demoWith(page, 'Planner', ...(os ? (['Os'] as const) : []));
    await page.goto('/guide/editor/');
    await page.getByRole('button', {name: 'Next'}).last().click();
    await expect(page.getByRole('heading', {level: 1, name: 'Area types'})).toBeVisible();
    const strip = page.getByText('For these, turn on "Narrow strip" in the area\'s mowing settings.');
    if (os) return expect(strip).toBeVisible();
    // (once the planner's settings are there)
    await page.waitForTimeout(1500);
    await expect(strip).toHaveCount(0);
  });

test('the app guide tells of the list of mountpoints and the expert page on a mower that has them', async ({page}) => {
  await demoWith(page, 'Os', 'Ntrip', 'Expert');
  await page.goto('/guide/app/');
  const title = page.getByRole('heading', {level: 1});
  const titles: string[] = [];
  for (let i = 0; i < 40; i++) {
    titles.push((await title.textContent())!.trim());
    if (titles[i] === 'Correction data (NTRIP)') await expect(page.getByText('You can also choose the mountpoint from a list')).toBeVisible();
    if (titles[i] === 'Expert page') await expect(page.getByText('Settings › Mower › Expert shows what the mower reports in more detail.')).toBeVisible();
    if (await page.getByRole('button', {name: 'To the dashboard'}).isVisible()) break;
    await page.getByRole('button', {name: 'Next'}).last().click();
  }
  expect(titles).toContain('Correction data (NTRIP)');
  expect(titles.slice(-2)).toEqual(['Expert page', 'Support package']);
});

for (const tron of [true, false])
  test(`the app guide ${tron ? 'tells of the 3D view, the firmware and the restart on a Tron that has them' : 'leaves the last two out on another mower'}`, async ({page}) => {
    test.skip(SIM, 'the demo mower only');
    await demoWith(page, 'Os', 'Host', 'Updates', ...(tron ? (['BoardFirmware'] as const) : []));
    if (tron) await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
    await page.goto('/guide/app/');
    const title = page.getByRole('heading', {level: 1});
    const titles: string[] = [];
    for (let i = 0; i < 40; i++) {
      titles.push((await title.textContent())!.trim());
      if (titles[i] === 'Board firmware') {
        await expect(page.getByText('For the GPS board, the mower needs to receive positions.')).toBeVisible();
        await expect(page.getByRole('img', {name: 'Board firmware'})).toContainText('Test STOP on the mower');
      }
      if (titles[i] === '3D view') await expect(page.getByText('tap the cube on the status card')).toBeVisible();
      if (titles[i] === 'Restart') {
        await expect(page.getByText('The mower has to be idle, with no emergency stop active.')).toBeVisible();
        await expect(page.getByRole('img', {name: 'Restart'})).toContainText('Whole mower');
      }
      if (await page.getByRole('button', {name: 'To the dashboard'}).isVisible()) break;
      await page.getByRole('button', {name: 'Next'}).last().click();
    }
    expect(titles.filter((t) => ['3D view', 'Board firmware', 'Restart'].includes(t))).toEqual(tron ? ['3D view', 'Board firmware', 'Restart'] : ['3D view']);
  });

test('the app guide tells how to turn the push messages on, after the search', async ({page}) => {
  await page.goto('/guide/app/');
  for (let i = 0; i < 2; i++) await page.getByRole('button', {name: 'Next'}).last().click();
  await expect(page.getByRole('heading', {level: 1, name: 'Notifications'})).toBeVisible();
  await expect(page.getByText('In Settings › App › Notifications, turn on "Send push messages".')).toBeVisible();
  await expect(page.getByRole('img', {name: 'Notifications'})).toContainText('Subscribe to the topic');
});
