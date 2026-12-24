import type {MowerMap} from '../src/hooks/useMowerMap';
import {demoFlag, demoHas, demoWith, expect, handles, lawnPoint, openMap, pickedOutline, SIM, test} from './app';
import {unfoldAll} from './texts';

// the demo's planner holds the plans of the mow it's out on (job_open): a change for all areas asks first
test.describe('planner settings during a mow', () => {
  test.skip(SIM, 'the demo mower only');
  test.beforeEach(({page}) => demoWith(page, 'Planner'));

  test('mowing the leftovers is a switch in the settings, it applies right away', async ({page}) => {
    await page.goto('/settings/#leftovers');
    const auto = page.locator('#leftovers').getByRole('switch', {name: /^Mow the leftovers/});
    const was = await auto.isChecked();
    await auto.click();
    await expect(auto).toBeChecked({checked: !was});
  });

  test('a change asks first, cancel keeps it as it was', async ({page}) => {
    await openMap(page);
    await expect(page.locator('#fold-plannerAll')).toBeAttached();
    await unfoldAll(page);
    const check = page.getByRole('switch', {name: 'Collision check'});
    const fit = page.getByRole('alertdialog', {name: 'Turn the collision check off?'});
    const job = page.getByRole('alertdialog', {name: 'Save during a mow?'});
    await expect(check).toBeChecked();

    await check.click();
    await fit.getByRole('button', {name: 'Turn off'}).click();
    await expect(job).toContainText('starts again from its beginning');
    await job.getByRole('button', {name: 'Cancel'}).click();
    await expect(job).toHaveCount(0);
    await expect(check).toBeChecked();

    await check.click();
    await fit.getByRole('button', {name: 'Turn off'}).click();
    await job.getByRole('button', {name: 'Save anyway'}).click();
    await expect(check).not.toBeChecked();
  });

  test('the blade over paths: asked before it goes on with its cm, not before it goes off, no warning under the switch', async ({page}) => {
    await openMap(page);
    await unfoldAll(page);
    const check = page.getByRole('switch', {name: 'Blade over paths'});
    const sheet = page.getByRole('alertdialog', {name: 'Let the blade reach over paths?'});
    const job = page.getByRole('alertdialog', {name: 'Save during a mow?'});
    const note = page.getByText('the spinning blade can reach up to 29 cm over the path.');
    await expect(check).not.toBeChecked();
    await expect(note).toHaveCount(0);

    await check.click();
    // (the planner's reach 0.287 m, rounded up)
    await expect(sheet).toContainText('up to 29 cm over the path');
    await sheet.getByRole('button', {name: 'Cancel'}).click();
    await expect(sheet).toHaveCount(0);
    await expect(job).toHaveCount(0);
    await expect(check).not.toBeChecked();

    await check.click();
    await sheet.getByRole('button', {name: 'Turn on'}).click();
    await job.getByRole('button', {name: 'Save anyway'}).click();
    await expect(check).toBeChecked();
    await expect(note).toHaveCount(0);

    await check.click();
    await job.getByRole('button', {name: 'Save anyway'}).click();
    await expect(sheet).toHaveCount(0);
    await expect(check).not.toBeChecked();
    await expect(note).toHaveCount(0);
  });

  test('the blade over paths: an older planner warns without a number, MowBite OS has no switch', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoNoReach', true);
    await openMap(page);
    await unfoldAll(page);
    await page.getByRole('switch', {name: 'Blade over paths'}).click();
    await expect(page.getByRole('alertdialog', {name: 'Let the blade reach over paths?'})).toContainText('Update the planner to see the exact distance here.');
    await demoWith(page, 'Os');
    await openMap(page);
    await unfoldAll(page);
    await expect(page.getByRole('switch', {name: 'Collision check'})).toBeVisible();
    await expect(page.getByRole('switch', {name: 'Blade over paths'})).toHaveCount(0);
  });

  test("switching to OpenMower's slic3r planner asks first, back to MowBite doesn't", async ({page}) => {
    await openMap(page);
    await unfoldAll(page);
    const sheet = page.getByRole('alertdialog', {name: "Plan with OpenMower's Slic3r planner?"});
    const job = page.getByRole('alertdialog', {name: 'Save during a mow?'});
    const mowbite = page.getByText('The MowBite Planner, with the settings below.');
    await expect(mowbite).toBeVisible();

    await page.getByRole('button', {name: 'Slic3r (OpenMower)'}).click();
    await expect(sheet).toContainText('without the collision check');
    await sheet.getByRole('button', {name: 'Cancel'}).click();
    await expect(sheet).toHaveCount(0);
    await expect(job).toHaveCount(0);
    await expect(mowbite).toBeVisible();

    await page.getByRole('button', {name: 'Slic3r (OpenMower)'}).click();
    await sheet.getByRole('button', {name: 'Switch'}).click();
    await job.getByRole('button', {name: 'Save anyway'}).click();
    await expect(page.getByText("OpenMower's Slic3r planner, as without MowBite", {exact: false})).toBeVisible();

    await page.getByRole('button', {name: 'MowBite', exact: true}).click();
    await job.getByRole('button', {name: 'Save anyway'}).click();
    await expect(sheet).toHaveCount(0);
    await expect(mowbite).toBeVisible();
  });

  test('the safety distance for all areas turns down what is no number and keeps its value when emptied', async ({page}) => {
    await openMap(page);
    await unfoldAll(page);
    // (the row's label carries its info button)
    const label = page.locator('span[class*="label"]').filter({hasText: /^Safety distance(More info|i)?$/});
    const field = page.locator('div[class*="row"]').filter({has: label}).locator('input');
    const job = page.getByRole('alertdialog', {name: 'Save during a mow?'});
    await expect(field).toHaveValue('10');

    await field.fill('20 cm');
    await field.blur();
    await expect(page.getByText('Not a number, it stays as it was.')).toBeVisible();
    await expect(field).toHaveValue('10');
    await expect(job).toHaveCount(0);

    await field.fill('');
    await field.blur();
    await expect(field).toHaveValue('10');
    await expect(job).toHaveCount(0);

    await field.fill('25');
    await field.blur();
    await job.getByRole('button', {name: 'Save anyway'}).click();
    await expect(field).toHaveValue('25');
  });

  test('backing out of dead ends: on by default, for all areas', async ({page}) => {
    await openMap(page);
    await unfoldAll(page);
    const back = page.getByRole('switch', {name: 'Back out of dead ends'});
    await expect(back).toBeChecked();
    await back.click();
    await page.getByRole('alertdialog', {name: 'Save during a mow?'}).getByRole('button', {name: 'Save anyway'}).click();
    await expect(back).not.toBeChecked();
    await expect(page.getByText('It turns only where it has room for it; where not, the end of the lane stays unmowed.')).toBeVisible();
  });

  test('backing out the planner goes without: greyed out, with why', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoBackOutIgnored', "OpenMower's FTC drives forwards only (no back_up_with_plan)");
    await openMap(page);
    await unfoldAll(page);
    const back = page.getByRole('switch', {name: 'Back out of dead ends'});
    await expect(back).toBeChecked();
    await expect(back).toBeDisabled();
    await expect(page.getByText('Backing out not possible: OpenMower on this mower drives a plan forward only.')).toBeVisible();
  });

  test('a map save asks first only when it changes what the planner plans from', async ({page, isMobile}) => {
    test.skip(isMobile, 'a point dragged with the mouse');
    await openMap(page);
    const at = await lawnPoint(page);
    await page.mouse.click(at.x, at.y);
    const name = page.getByRole('textbox').first();
    await expect(name).not.toHaveValue('');
    const save = page.locator('[class*="changesBar"] [class*="saveButton"]');
    const job = page.getByRole('alertdialog', {name: 'Save during a mow?'});
    const mower = () => demoHas<MowerMap>(page, 'map/json');
    // the demo is out mowing: the first tap only says so. a save ends its job, the last one here
    const saveAnyway = async () => {
      await save.click();
      await expect(save).toHaveText('Save anyway');
      await save.click();
    };

    await expect.poll(async () => (await handles(page)).length).toBeGreaterThan(2);
    const before = await pickedOutline(page);
    const [p] = await handles(page);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 25, p.y + 20, {steps: 8});
    await page.mouse.up();
    await expect.poll(() => pickedOutline(page)).not.toBe(before);
    const saved = JSON.stringify((await mower()).areas);
    await saveAnyway();
    await expect(job).toContainText('starts again from its beginning');
    await job.getByRole('button', {name: 'Cancel'}).click();
    await expect(job).toHaveCount(0);
    expect(JSON.stringify((await mower()).areas)).toBe(saved);

    // the outline back as it was, only the name changed: saved without the question
    await page.getByRole('button', {name: 'Undo'}).first().click();
    await expect.poll(() => pickedOutline(page)).toBe(before);
    await name.fill('Renamed during the mow');
    await saveAnyway();
    await expect.poll(async () => (await mower()).areas.map((a) => a.properties.name)).toContain('Renamed during the mow');
    await expect(job).toHaveCount(0);
  });
});

// the path of the demo is drawn by hand: its line is a hard edge until the area says the path of the mower's middle
test.describe('what a drawn line stands for', () => {
  test.skip(SIM, 'the demo mower only');
  test.beforeEach(({page}) => demoWith(page, 'Planner'));

  test('a drawn area chooses hard edge or the path of the middle, an obstacle and a recorded one have no choice', async ({page}) => {
    await openMap(page);
    await page.getByText('Paths, obstacles and more').click();
    await page.getByRole('button', {name: /^Path/}).click();
    const edge = page.locator('[data-drawn-edge]');
    await expect(edge).toHaveAttribute('data-drawn-edge', 'hard');
    await expect(edge.locator('[data-edge-note]')).toHaveText('No part of the mower goes past the line.');
    await edge.getByRole('button', {name: 'Mower center'}).click();
    await expect(edge).toHaveAttribute('data-drawn-edge', 'centre');
    await expect(edge.locator('[data-edge-note]')).toHaveText('Like a recorded area: the mower drives with its middle on the line.');
    // as an obstacle its line is always hard: the choice goes, and its value with it
    await page.getByRole('combobox', {name: 'Area type'}).selectOption('obstacle');
    await expect(edge).toHaveCount(0);
    await page.getByRole('combobox', {name: 'Area type'}).selectOption('nav');
    await page.getByRole('button', {name: 'Change type'}).click();
    await expect(edge).toHaveAttribute('data-drawn-edge', 'hard');
    // recorded by driving: no choice
    await page.getByRole('button', {name: 'All areas'}).click();
    await page.getByRole('button', {name: /Back lawn/}).click();
    await expect(page.getByRole('combobox', {name: 'Area type'})).toBeVisible();
    await expect(edge).toHaveCount(0);
  });

  // MowBite OS from api 75 on: its planner takes the choice for a drawn obstacle too, without one as its default says
  test('on MowBite OS a drawn obstacle chooses too, without a value as what the planner takes it for', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoDrawnDefault', 'centre');
    await openMap(page);
    await page.getByText('Paths, obstacles and more').click();
    await page.getByRole('button', {name: /^Path/}).click();
    const edge = page.locator('[data-drawn-edge]');
    await expect(edge).toHaveAttribute('data-drawn-edge', 'centre');
    await page.getByRole('combobox', {name: 'Area type'}).selectOption('obstacle');
    // asked once, its row comes with the answer
    const ask = page.locator('[data-edge-ask]');
    await expect(ask).toContainText('How close can the mower get?');
    await expect(edge).toHaveCount(0);
    await page.screenshot({path: test.info().outputPath('drawn-ask.png'), fullPage: true});
    await ask.getByRole('button', {name: 'Mower center'}).click();
    await expect(ask).toHaveCount(0);
    await expect(edge).toHaveAttribute('data-drawn-edge', 'centre');
    await expect(edge.locator('[data-edge-note]')).toHaveText('Like a recorded obstacle: the mower keeps its middle outside the line.');
    await page.screenshot({path: test.info().outputPath('drawn-obstacle.png'), fullPage: true});
    await edge.getByRole('button', {name: 'Hard edge'}).click();
    await expect(edge).toHaveAttribute('data-drawn-edge', 'hard');
    await expect(edge.locator('[data-edge-note]')).toHaveText('No part of the mower goes past the line.');
    // its value stays with it as a navigation area again, and as an obstacle once more it isn't asked
    await page.getByRole('combobox', {name: 'Area type'}).selectOption('nav');
    await page.getByRole('button', {name: 'Change type'}).click();
    await expect(edge).toHaveAttribute('data-drawn-edge', 'hard');
    await page.getByRole('combobox', {name: 'Area type'}).selectOption('obstacle');
    await expect(edge).toHaveAttribute('data-drawn-edge', 'hard');
    await expect(ask).toHaveCount(0);
  });

  test('an OS before api 75 keeps a drawn obstacle hard without a choice', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoOsApi', 74);
    await openMap(page);
    await page.getByText('Paths, obstacles and more').click();
    await page.getByRole('button', {name: /^Path/}).click();
    const edge = page.locator('[data-drawn-edge]');
    await expect(edge).toHaveAttribute('data-drawn-edge', 'hard');
    await page.getByRole('combobox', {name: 'Area type'}).selectOption('obstacle');
    await expect(edge).toHaveCount(0);
    await expect(page.locator('[data-edge-ask]')).toHaveCount(0);
  });

  test('a drawn area without a value is shown as what the planner takes it for', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoDrawnDefault', 'centre');
    await openMap(page);
    await page.getByText('Paths, obstacles and more').click();
    await page.getByRole('button', {name: /^Path/}).click();
    const edge = page.locator('[data-drawn-edge]');
    await expect(edge).toHaveAttribute('data-drawn-edge', 'centre');
    await edge.getByRole('button', {name: 'Hard edge'}).click();
    await expect(edge).toHaveAttribute('data-drawn-edge', 'hard');
  });
});
