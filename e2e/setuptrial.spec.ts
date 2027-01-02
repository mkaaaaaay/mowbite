import type {Page} from '@playwright/test';
import {demoAction, demoAhead, demoDocked, demoEmergency, demoFlag, demoState, demoWith, expect, test} from './app';

// what the setup opened another page for, done in its step or with the way back
const step = (page: Page, id: string) => page.locator(`[data-step="${id}"]`);
const rows = (page: Page) => page.locator('[data-drive] li').evaluateAll((l) => l.map((x) => x.getAttribute('data-state')));

test('an older MowBite OS says nothing about the blade: the docking test is on the dashboard', async ({page}) => {
  await demoFlag(page, 'mowbiteDemoOsApi', 152);
  await demoWith(page, 'Os', 'Setup', 'Trial', 'DockTest');
  await page.goto('/setup/?step=dock_test');
  await demoDocked(page);
  const s = step(page, 'dock_test');
  await expect(s.getByRole('link', {name: 'Test docking'})).toHaveAttribute('href', '/');
  await expect(s.locator('[data-command]')).toHaveCount(0);
});

test.describe('the drive out of the dock and back', () => {
  test.beforeEach(async ({page}) => {
    await demoWith(page, 'Os', 'Setup', 'Trial', 'DockTest');
    await page.goto('/setup/?step=dock_test');
    await demoDocked(page);
  });

  test('is started, sent home and ticked in the step, one drive for both', async ({page}) => {
    const s = step(page, 'dock_test');
    await expect(page.getByText(/^Step \d+ of \d+$/)).toBeVisible();
    // (the way home that put it there counted nothing)
    await expect.poll(() => rows(page)).toEqual(['open', 'open', 'open']);
    await expect(s.getByRole('button', {name: 'Skip'})).toBeVisible();
    await s.getByRole('button', {name: 'Start mowing'}).click();
    await expect.poll(() => demoState(page)).toBe('UNDOCKING');
    await expect.poll(() => rows(page)).toEqual(['waiting', 'open', 'open']);
    await expect(s.getByRole('button', {name: 'Stop undocking'})).toBeVisible();
    await expect(s.getByRole('button', {name: 'Skip'})).toHaveCount(0);
    await demoAhead(page, 60);
    await expect.poll(() => rows(page)).toEqual(['ok', 'open', 'open']);
    await s.getByRole('button', {name: 'Go home'}).click();
    await expect.poll(() => rows(page)).toEqual(['ok', 'waiting', 'open']);
    await expect(s.getByRole('button', {name: 'Stop docking'})).toBeVisible();
    await demoAhead(page, 1800);
    await expect.poll(() => rows(page)).toEqual(['ok', 'ok', 'ok']);
    await expect(s).toHaveAttribute('data-state', 'ok');
  });

  test('stopped on the way home, it asks before it drives home from there', async ({page}) => {
    const s = step(page, 'dock_test');
    await s.getByRole('button', {name: 'Start mowing'}).click();
    await demoAhead(page, 60);
    await s.getByRole('button', {name: 'Go home'}).click();
    await s.getByRole('button', {name: 'Stop docking'}).click();
    await expect.poll(() => demoState(page)).toBe('IDLE');
    await s.getByRole('button', {name: 'Go home'}).click();
    await expect(s).toContainText('Is the way clear and nobody close to it?');
    expect(await demoState(page)).toBe('IDLE');
    await s.getByRole('button', {name: 'Cancel'}).click();
    await expect(s).not.toContainText('Is the way clear');
    await s.getByRole('button', {name: 'Go home'}).click();
    await s.getByRole('button', {name: 'Drive home'}).click();
    await expect.poll(() => demoState(page)).toBe('DOCKING');
  });

  test('a second tap on the way home is no answer to its question, nor one on stop a start', async ({page}) => {
    const s = step(page, 'dock_test');
    await s.getByRole('button', {name: 'Start mowing'}).click();
    await demoAhead(page, 60);
    await s.getByRole('button', {name: 'Go home'}).click();
    await s.getByRole('button', {name: 'Stop docking'}).click();
    const home = s.getByRole('button', {name: 'Go home'});
    await expect(home).toBeEnabled();
    // both taps in one go, the question is there with the second
    const taps = await home.evaluate(async (b: HTMLButtonElement) => {
      b.click();
      await new Promise((r) => setTimeout(r, 100));
      const second = document.querySelector<HTMLButtonElement>('[data-command]')!;
      const held = second.disabled;
      second.click();
      return [second.textContent, held];
    });
    expect(taps).toEqual(['Drive home', true]);
    expect(await demoState(page)).toBe('IDLE');
    await s.getByRole('button', {name: 'Drive home'}).click();
    await expect(s.getByRole('button', {name: 'Stop docking'})).toBeVisible();
    // back in the dock without a tick: the start stands where the stop was, held for a moment
    const held = page.evaluate(
      () =>
        new Promise<boolean>((done) => {
          const look = () => {
            const b = document.querySelector<HTMLButtonElement>('[data-command]');
            if (b?.textContent === 'Start mowing') done(b.disabled);
            else requestAnimationFrame(look);
          };
          look();
        }),
    );
    await demoAhead(page, 1800);
    expect(await held).toBe(true);
    await expect(s.getByRole('button', {name: 'Start mowing'})).toBeEnabled();
  });

  test('has no button that sets it off during an emergency stop', async ({page}) => {
    const s = step(page, 'dock_test');
    await expect(s.getByRole('button', {name: 'Start mowing'})).toBeEnabled();
    await demoEmergency(page);
    await expect(s.getByRole('button', {name: 'Start mowing'})).toHaveCount(0);
  });
});

test('it says like the dashboard that the obstacle detection sees nothing, before the start and on the way', async ({page}) => {
  await demoWith(page, 'Os', 'Setup', 'Trial', 'DockTest', 'Obstacles');
  await demoFlag(page, 'mowbiteDemoSight', 'TOO_DARK');
  await page.goto('/setup/?step=dock_test');
  await demoDocked(page);
  const s = step(page, 'dock_test');
  await expect(s.locator('[data-sight-start]')).toContainText("Starting works, but the mower won't see what's in its way.", {timeout: 10000});
  await s.getByRole('button', {name: 'Start mowing'}).click();
  await expect(s.locator('[data-sight-start]')).toHaveCount(0);
  await expect(s.locator('[data-sight-lost]')).toContainText('Keep an eye on it.', {timeout: 10000});
});

test('a map to confirm after an older backup is confirmed in the step, no start before', async ({page}) => {
  await demoWith(page, 'Os', 'Setup', 'Trial');
  await demoFlag(page, 'mowbiteDemoDataRollback', true);
  await page.goto('/setup/?step=dock_test');
  await demoDocked(page);
  const s = step(page, 'dock_test');
  await expect(s.getByRole('button', {name: 'Start mowing'})).toHaveCount(0);
  await s.getByRole('button', {name: 'Confirm the map'}).click();
  await expect(s.getByRole('button', {name: 'Start mowing'})).toBeVisible();
});

test('the access to the correction service is entered in the step', async ({page}) => {
  await demoWith(page, 'Os', 'Setup', 'Ntrip');
  await page.goto('/setup/?step=ntrip');
  const s = step(page, 'ntrip');
  await expect(s.getByRole('link', {name: 'Enter the correction service'})).toHaveCount(0);
  const change = s.getByRole('button', {name: 'Change'});
  await demoDocked(page);
  await change.click();
  await expect(s.getByLabel('Host of the caster')).toBeVisible();
  await expect(s.getByLabel('Password')).toHaveValue('');
});

test('recording the dock from the setup leads back to it by itself', async ({page}) => {
  await demoWith(page, 'Os', 'Setup', 'Trial');
  await page.goto('/setup/?step=station');
  await demoDocked(page);
  await step(page, 'station').getByRole('link', {name: 'Record the dock'}).click();
  const bar = page.locator('[data-setup-bar="station"]');
  await expect(bar).toContainText('Record the dock');
  await expect(bar).toContainText(/Setup, step \d+ of \d+/);
  await bar.getByRole('link', {name: 'Back'}).click();
  await expect(step(page, 'station')).toBeVisible();
  await step(page, 'station').getByRole('link', {name: 'Record the dock'}).click();
  await expect(bar).toBeVisible();
  await demoAction(page, 'mower_logic:idle/start_area_recording');
  await demoAction(page, 'mower_logic:area_recording/record_dock');
  await demoAction(page, 'mower_logic:area_recording/record_dock');
  // still in recording mode: it stays
  await expect(page).toHaveURL(/\/record/);
  await demoAction(page, 'mower_logic:area_recording/exit_recording_mode');
  await expect(page).toHaveURL(/\/setup\/?\?step=/);
});

test('the bar of the setup stays when the address opens the recording page itself', async ({page}) => {
  await demoWith(page, 'Setup', 'Trial');
  await page.goto('/record/?station=1&setup=station');
  await expect(page).not.toHaveURL(/station=1/);
  await expect(page.locator('[data-setup-bar="station"]')).toBeVisible();
});

test('the record page on its own has no bar of the setup', async ({page}) => {
  await demoWith(page, 'Os', 'Setup', 'Trial');
  await page.goto('/record/');
  await expect(page.getByRole('heading', {name: 'Record', exact: true})).toBeVisible();
  await expect(page.locator('[data-setup-bar]')).toHaveCount(0);
});
