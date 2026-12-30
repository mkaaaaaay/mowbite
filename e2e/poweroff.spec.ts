import type {Page} from '@playwright/test';
import type {DemoPart} from '@/lib/demo/flags';
import {demoDocked, demoEmergency, demoFlag, demoFlagNow, demoPlatform, expect, settings, SIM, tab, test} from './app';

const mower = async (page: Page, how: unknown = true, ...parts: DemoPart[]) => {
  await demoFlag(page, 'mowbiteDemoPowerOff', how);
  await demoPlatform(page, 'airseekers_tron', '/settings/#update', ...parts);
  await demoDocked(page);
};
const box = (page: Page) => page.locator('[data-os]:visible');
const button = (page: Page, name: string) => box(page).getByRole('button', {name, exact: true});
const note = (page: Page, stage?: string) => page.locator(stage ? `[data-power-off="${stage}"]:visible` : '[data-power-off]:visible');

test.describe('the mower switched off', () => {
  test.skip(SIM, 'the demo mower only');

  test('in its dock it drives out first, then it is off until its button is pressed', async ({page}) => {
    await mower(page);
    await expect(button(page, 'Restart')).toBeEnabled();
    await button(page, 'Turn off').click();
    await expect(box(page)).toContainText('The mower will drive about 20 cm out of the dock and turn off there.');
    await expect(box(page)).toContainText("Afterward, only the On/OK button on the mower will turn it back on. While it's off, it won't charge, even in the dock.");
    await expect(box(page)).not.toContainText('If the mower is in the dock right now');
    await button(page, 'Leave dock and turn off').click();
    await expect(note(page, 'off')).toContainText('The mower is off.');
    await expect(note(page, 'off')).toContainText('Press the On/OK button on the mower to turn it on. Only put it in the dock after that.');
    await expect(box(page)).toHaveCount(0);
    await tab(page, '/').click();
    await expect(note(page, 'off')).toContainText('The mower is off.');
    await demoFlagNow(page, 'mowbiteDemoPowerOff', 'on');
    await expect(note(page)).toHaveCount(0);
  });

  test('on its way out the USB mode is not offered, an open question goes', async ({page}) => {
    await mower(page, 'waits');
    const usb = page.getByRole('button', {name: 'Restart into USB mode', exact: true});
    await usb.click();
    await expect(page.getByRole('button', {name: 'Restart into USB mode now'})).toBeVisible();
    await button(page, 'Turn off').click();
    await button(page, 'Leave dock and turn off').click();
    await expect(note(page, 'leaving')).toBeVisible();
    await expect(page.getByRole('button', {name: /^Restart into USB mode/})).toHaveCount(0);
    await note(page, 'leaving').getByRole('button', {name: 'Cancel'}).click();
    await expect(usb).toBeVisible();
    await expect(page.getByRole('button', {name: 'Restart into USB mode now'})).toHaveCount(0);
  });

  for (const [whose, name, parts] of [
    ['the updater', 'Update all', []],
    ['MowBite OS', 'Check for updates', ['Updates']],
  ] as [string, string, DemoPart[]][])
    test(`on its way out no update of ${whose} is started`, async ({page}) => {
      await mower(page, 'waits', ...parts);
      const update = page.locator('#update').getByRole('button', {name, exact: true});
      await expect(update).toBeEnabled();
      await button(page, 'Turn off').click();
      await button(page, 'Leave dock and turn off').click();
      await expect(note(page, 'leaving')).toBeVisible();
      await expect(update).toBeDisabled();
      await expect(page.getByText('asked, within a minute…')).toHaveCount(0);
      await note(page, 'leaving').getByRole('button', {name: 'Cancel'}).click();
      await expect(update).toBeEnabled();
    });

  test('called off on its way out it stays on, nothing else starts meanwhile', async ({page}) => {
    await mower(page, 'waits');
    await button(page, 'Turn off').click();
    await button(page, 'Leave dock and turn off').click();
    await expect(note(page, 'leaving')).toContainText('The mower is leaving the dock.');
    await tab(page, '/').click();
    await expect(note(page, 'leaving')).toContainText('The mower is leaving the dock.');
    await expect(page.getByRole('button', {name: 'Start', exact: true}).and(page.locator(':enabled:visible'))).toHaveCount(0);
    await settings(page, 'update');
    await note(page, 'leaving').getByRole('button', {name: 'Cancel'}).click();
    await expect(note(page)).toHaveCount(0);
    await expect(box(page)).toContainText('Canceled. The mower stays on.');
    await expect(box(page).getByRole('alert')).toHaveCount(0);
    await tab(page, '/').click();
    await settings(page, 'update');
    await expect(button(page, 'Turn off')).toBeEnabled();
    await expect(box(page)).not.toContainText('Canceled.');
  });

  test('announced from away it says so on the dashboard, Cancel stops the way out and no mowing', async ({page}) => {
    await mower(page);
    await tab(page, '/').click();
    await demoFlagNow(page, 'mowbiteDemoAnnounced', {by: 'remote', command: 'undocking.start', seconds_left: 8});
    const drive = page.locator('[data-announced="undocking.start"]:visible');
    await expect(drive).toContainText(/The mower will leave the dock in \d s\./);
    await expect(drive).not.toContainText('Mowing starts');
    await drive.getByRole('button', {name: 'Cancel'}).click();
    await expect(drive).toHaveCount(0);
  });

  test('in a dock without power it warns, and once the power is back a tap waits', async ({page}) => {
    await mower(page);
    await demoFlagNow(page, 'mowbiteDemoDockDead', true);
    await button(page, 'Turn off').click();
    await expect(box(page)).toContainText('If the mower is in the dock right now, drive it out first. Otherwise, it might not start up once the dock has power again.');
    await expect(button(page, 'Turn off mower')).toBeEnabled();
    const locked = page.waitForFunction(() => [...document.querySelectorAll<HTMLButtonElement>('[data-os] button')].some((b) => b.textContent === 'Leave dock and turn off' && b.disabled));
    await demoFlagNow(page, 'mowbiteDemoDockDead', false);
    await locked;
    await expect(button(page, 'Leave dock and turn off')).toBeEnabled();
    await expect(box(page)).not.toContainText('If the mower is in the dock right now');
  });

  test('says why it stays on', async ({page}) => {
    await mower(page, {reason: 'BUSY', state: 'BASE_TRIAL'});
    await button(page, 'Turn off').click();
    await button(page, 'Leave dock and turn off').click();
    await expect(box(page).getByRole('alert')).toContainText("Couldn't turn off: the mower is still testing a new system. Wait until it's done.");
    await demoFlagNow(page, 'mowbiteDemoPowerOff', 'fails');
    await button(page, 'Leave dock and turn off').click();
    await expect(box(page).getByRole('alert')).toContainText(/The mower didn't turn off at \d\d:\d\d\. Try again\./);
    await expect(box(page).getByRole('alert')).toContainText("The mower is out of the dock and isn't charging.");
  });

  test('locked in the dock where it does not drive out, and in an emergency stop', async ({page}) => {
    await mower(page, 'old');
    await expect(button(page, 'Turn off')).toBeDisabled();
    await expect(box(page)).toContainText("The mower can't turn off in the dock. Drive it out first.");
    await demoEmergency(page);
    await expect(button(page, 'Restart')).toBeDisabled();
    await expect(button(page, 'Turn off')).toBeDisabled();
  });

  test('without the host offering it there is no button', async ({page}) => {
    await demoPlatform(page, 'airseekers_tron', '/settings/#update');
    await demoDocked(page);
    await expect(button(page, 'Restart')).toBeEnabled();
    await expect(button(page, 'Turn off')).toHaveCount(0);
  });
});
