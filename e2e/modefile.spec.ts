import {PARAM, RPC} from '@/lib/openmower';
import type {Page} from '@playwright/test';
import {demoCall, demoDocked, demoFlag, demoParams, expect, SIM, test} from './app';

const HAND = 'Manual: only when started';
const ALWAYS = 'Automatic: mows whenever it can';

// OpenMower starts in the mode its mower_params.yaml has: the demo mower has a made-up updater that writes it there,
// 4 seconds after it's asked
test.describe("OpenMower's mode in its file", () => {
  test.skip(SIM, 'the demo mower only');

  const open = async (page: Page) => {
    await page.goto('/settings/#auto');
    const group = page.locator('#auto');
    const mode = group.getByRole('combobox', {name: 'Starting by itself'});
    await expect(mode).toBeVisible();
    return {group, mode, says: (what: string) => group.locator(`[data-om-mode-file="${what}"]`)};
  };
  const runs = async (page: Page) => (await demoParams(page))[PARAM.automaticMode];

  test('a mode set in the app is written there too', async ({page}) => {
    const {group, mode, says} = await open(page);
    await mode.selectOption({label: ALWAYS});
    await group.getByRole('button', {name: 'Change'}).click();
    await expect(says('asked')).toHaveText('The updater will write the mode to mower_params.yaml within the next minute.');
    await expect(says('written')).toHaveText('Also saved in mower_params.yaml, so it stays that way after a restart.', {timeout: 15_000});
    expect(await runs(page)).toBe(2);
    // back to by hand, without a question
    await mode.selectOption({label: HAND});
    await expect(says('asked')).toBeVisible();
    await expect(says('written')).toBeVisible({timeout: 15_000});
    expect(await runs(page)).toBe(0);
  });

  test('another mode there is said, and written only with a tap', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoModeFile', '2');
    const {mode, says} = await open(page);
    await expect(says('differs')).toContainText('With the current mower_params.yaml, a different mode applies after a restart: automatic.');
    await expect(mode).toHaveValue('0');
    await says('differs').getByRole('button', {name: 'Write to file too'}).click();
    await expect(says('written')).toBeVisible({timeout: 15_000});
    expect(await runs(page)).toBe(0);
  });

  test('without an updater that writes it: where to change it, once one was set here', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoModeFile', '');
    const {group, mode, says} = await open(page);
    await expect(group.locator('[data-om-mode-file]')).toHaveCount(0);
    await mode.selectOption({label: ALWAYS});
    await group.getByRole('button', {name: 'Change'}).click();
    // (kept: set again soon after a restart, until that is switched off)
    const there = 'Change it there as well: automatic_mode: 2 under mower_logic.';
    await expect(says('byHand')).toHaveText(`Right after a restart, the mode from mower_params.yaml applies first. ${there}`);
    await group.getByRole('button', {name: 'no longer'}).click();
    await expect(says('byHand')).toHaveText(`After a restart, the mode from mower_params.yaml applies again. ${there}`);
    expect(await runs(page)).toBe(2);
  });

  test('turned down: why, and where to change it', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoModeRefused', 'no_params');
    const {group, mode, says} = await open(page);
    await mode.selectOption({label: ALWAYS});
    await group.getByRole('button', {name: 'Change'}).click();
    await expect(says('refused')).toContainText('The updater wrote nothing: no params', {timeout: 15_000});
    await expect(says('refused')).toContainText('automatic_mode: 2');
  });

  test('its pause is said under the start, only in a mode that starts by itself', async ({page}) => {
    await page.goto('/');
    await demoDocked(page);
    const line = page.locator('[data-auto-paused]');
    const set = (mode: number, pause: boolean) => demoCall(page, RPC.setParams, {params: {[PARAM.automaticMode]: mode, [PARAM.manualPause]: pause}});
    await set(2, true);
    await expect(line).toHaveText('Automatic mode is paused. The mower won\'t start again until you tap "Start" or a schedule begins.');
    await page.screenshot({path: test.info().outputPath('auto-paused.png'), fullPage: true});
    await set(0, true);
    await expect(line).toHaveCount(0);
    await set(2, true);
    await expect(line).toBeVisible();
    await set(2, false);
    await expect(line).toHaveCount(0);
  });
});
