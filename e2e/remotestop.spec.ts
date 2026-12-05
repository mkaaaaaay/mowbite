import {demoAction, demoAhead, demoDocked, demoDrop, demoEmergency, demoFlag, demoHas, demoWith, expect, SIM, test} from './app';

// MowBite OS's stop without a login (api 77): the red STOP on every page and what came of a press
test.describe('the STOP button', () => {
  test.skip(SIM, 'the demo mower only');
  const stop = (page: import('@playwright/test').Page) => page.getByRole('button', {name: 'STOP', exact: true});
  const emergency = async (page: import('@playwright/test').Page) => (await demoHas<{emergency: number}>(page, 'robot_state/json')).emergency;

  test('stops the mowing mower with one press, on any page', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/schedule/');
    await stop(page).click();
    await expect(page.getByText('Mower stopped, the emergency stop is on.')).toBeVisible();
    await expect(page.getByText("This button doesn't replace STOP at the mower.")).toBeVisible();
    expect(await emergency(page)).toBe(1);
  });

  // the choice of the mower in the setup stands still, but isn't plain idle: the button is there
  test('leaves a mower that stands as it is', async ({page}) => {
    await demoWith(page, 'Os', 'Setup');
    await demoFlag(page, 'mowbiteDemoSetupPlatform', 'choice');
    await page.goto('/');
    await expect(page.getByRole('heading', {name: 'Choose the mower'})).toBeVisible();
    await demoAction(page, 'mower_logic:mowing/abort_mowing');
    await demoAhead(page, 1800);
    await stop(page).click();
    await expect(page.getByText('The mower stands still, nothing was stopped.')).toBeVisible();
    expect(await emergency(page)).toBe(0);
  });

  test('is gone while the mower stands calmly, back once it drives, in an emergency and without the connection', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/');
    await expect(stop(page)).toBeVisible();
    await demoDocked(page);
    await expect(stop(page)).toHaveCount(0);
    await demoAction(page, 'mower_logic:idle/start_mowing');
    await expect(stop(page)).toBeVisible();
    await demoDocked(page);
    await expect(stop(page)).toHaveCount(0);
    await demoEmergency(page);
    await expect(stop(page)).toBeVisible();
  });

  test('stays when the connection to a resting mower is lost', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/');
    await demoDocked(page);
    await expect(stop(page)).toHaveCount(0);
    await demoDrop(page);
    await expect(stop(page)).toBeVisible({timeout: 10000});
  });

  test('says to press STOP at the mower without an answer', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoStopSilent', true);
    await page.goto('/');
    await stop(page).click();
    await expect(page.getByText('Stop sent, waiting for the mower…')).toBeVisible();
    await expect(page.getByText('The stop is not confirmed. Press STOP at the mower.')).toBeVisible({timeout: 4000});
  });

  test('is only there from api 77 on', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoOsApi', 76);
    await page.goto('/');
    await expect(page.getByText('Mowing').first()).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
  });

  test('is never there on OpenMower', async ({page}) => {
    await page.goto('/');
    await expect(page.getByText('Mowing').first()).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
  });

  test('in german', async ({page}) => {
    await demoWith(page, 'Os');
    await page.addInitScript(() => localStorage.setItem('lang', 'de'));
    await page.goto('/');
    await stop(page).click();
    await expect(page.getByText('Mäher angehalten, der Notaus ist an.')).toBeVisible();
    await expect(page.getByText('Der Knopf ersetzt nicht STOP am Mäher.')).toBeVisible();
  });
});
