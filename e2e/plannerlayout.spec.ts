import type {Page} from '@playwright/test';
import type {MowerMap} from '../src/hooks/useMowerMap';
import {demoCall, demoFlag, demoHas, demoWith, expect, openMap, SIM, tab, test} from './app';
import {unfoldAll} from './texts';

// a planner that picks the outline passes, the passes around obstacles and the lane spacing itself (auto_layout)
test.describe('passes and lane spacing picked by the planner', () => {
  test.skip(SIM, 'the demo mower only');
  test.beforeEach(({page}) => demoWith(page, 'Planner', 'Layout'));

  const all = (page: Page) => page.locator('#fold-plannerAll');
  const row = (page: Page, name: string) =>
    page.locator('[class*="_row"]:visible').filter({has: page.locator('[class*="_label"]').filter({hasText: new RegExp(`^${name}i?$`)})});
  const choose = async (page: Page, setting: string, name: string) => {
    await row(page, setting).getByRole('button', {name}).click();
    await page.getByRole('alertdialog', {name: 'Save during a mow?'}).getByRole('button', {name: 'Save anyway'}).click();
  };
  // the planner property of the mowing areas of the saved map (of the first one alone), as another device would set it
  const setAreas = async (page: Page, planner: Record<string, unknown>, first = false) => {
    const map = await demoHas<MowerMap>(page, 'map/json');
    const mow = map.areas.filter((a) => a.properties.type === 'mow').slice(0, first ? 1 : undefined);
    await demoCall(page, 'map.replace', [{...map, areas: map.areas.map((a) => (mow.includes(a) ? {...a, properties: {...a.properties, planner}} : a))}]);
  };

  test('set by hand and back: the value stays and counts again', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoPlannerSet', {perimeter_passes: 4});
    await openMap(page);
    await unfoldAll(page);
    const passes = row(page, 'Outline passes');
    await expect(passes).toContainText('Picked by the planner. Your value 4 stays saved.');
    await expect(passes.getByRole('textbox')).toHaveCount(0);
    await expect(all(page)).toContainText('passes and spacing picked by the planner');

    await choose(page, 'Passes and lane spacing', 'Set manually');
    await expect(passes.getByRole('textbox')).toHaveValue('4');
    await expect(all(page)).toContainText('4 outline passes');

    await choose(page, 'Passes and lane spacing', 'Picked by the planner');
    await expect(passes).toContainText('Your value 4 stays saved.');
    await expect(passes.getByRole('textbox')).toHaveCount(0);
  });

  test("an area with values of its own: they aren't used, its plan says what is", async ({page}) => {
    await openMap(page);
    await setAreas(page, {perimeter_passes: 4}, true);
    await unfoldAll(page);
    await expect(row(page, 'Outline passes')).toContainText('Currently not used:');
    await row(page, 'Outline passes').getByRole('button').last().click();
    await unfoldAll(page);
    await expect(row(page, 'Outline passes')).toContainText('Picked by the planner (3 here). Your value 4 is currently not used, but it stays saved.');
    await expect(row(page, 'Lane spacing')).toContainText('Picked by the planner (13.5 cm here).');
    await expect(page.getByText('Outline passes: 4 (currently not used)')).toBeVisible();
    // the plan put away: what it said still holds
    await page.getByRole('checkbox', {name: /^show mowing plan/}).uncheck();
    await expect(row(page, 'Outline passes')).toContainText('Your value 4 stays saved.');
    await expect(row(page, 'Outline passes').getByRole('textbox')).toHaveCount(0);
  });

  test('read again after the map changed: nothing to pick while every area is a narrow strip', async ({page}) => {
    await openMap(page);
    await unfoldAll(page);
    await expect(row(page, 'Lane spacing')).toContainText('Picked by the planner.');
    await setAreas(page, {drive: 'strip'});
    await expect(row(page, 'Passes and lane spacing')).toHaveCount(0);
    await expect(row(page, 'Lane spacing').getByRole('textbox').first()).toBeVisible();
    await setAreas(page, {});
    await expect(row(page, 'Lane spacing')).toContainText('Picked by the planner.');
  });

  test('the lane order: gone with rings, back with lanes as it was set', async ({page}) => {
    await openMap(page);
    await unfoldAll(page);
    const order = row(page, 'Lane order');
    await expect(order).toContainText('Skips lanes at first and mows them later.');
    await choose(page, 'Lane order', 'Lane by lane');
    await expect(order).toContainText('Usually gives even stripes.');
    await choose(page, 'Pattern', 'Rings');
    await expect(order).toHaveCount(0);
    await choose(page, 'Pattern', 'Lanes');
    await expect(order).toContainText('Usually gives even stripes.');
    await expect(row(page, 'Turn on the spot')).toHaveCount(1);
  });

  const news = (page: Page) => page.locator('[data-card="planner-news"]');
  // this device knew the mower's planner before the update
  const knewBefore = (page: Page) => page.addInitScript(() => localStorage.setItem('plannerSeen', JSON.stringify({'': 1})));

  test('after the update it says so once, and leads to the setting', async ({page}) => {
    await knewBefore(page);
    await page.goto('/');
    await expect(news(page)).toContainText('The planner now picks passes and lane spacing');
    await news(page).getByRole('link', {name: 'Open setting'}).click();
    await expect(row(page, 'Passes and lane spacing')).toBeInViewport();
    await expect(all(page)).toHaveAttribute('open', '');
    await tab(page, '/').click();
    await expect(page.locator('h2:visible').first()).toBeVisible();
    await expect(news(page)).toHaveCount(0);
  });

  test('read with a tap it is gone', async ({page}) => {
    await knewBefore(page);
    await page.goto('/');
    await news(page).getByRole('button', {name: 'Got it'}).click();
    await expect(news(page)).toHaveCount(0);
  });

  test('a new mower has nothing to say of an update', async ({page}) => {
    await openMap(page);
    await expect(all(page)).toBeVisible();
    await tab(page, '/').click();
    await expect(page.locator('h2:visible').first()).toBeVisible();
    await expect(news(page)).toHaveCount(0);
  });
});
