import type {Page} from '@playwright/test';
import {cutOff, demoFlag, demoFlagNow, demoWith, expect, SIM, tab, test} from './app';

// MowBite OS's own updates in the settings: the demo is an OpenMower and has none until a test switches them on
test.describe('updates of MowBite OS', () => {
  test.skip(SIM, 'the demo mower only');

  test('not on a mower without them', async ({page}) => {
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await expect(group.locator('summary').first()).toContainText('MowBite Updater');
    // the updater's parts, none of MowBite OS
    await expect(group.locator('[data-part="mowbite"]')).toBeVisible();
    await expect(group.locator('[data-part="os"]')).toHaveCount(0);
    // the app's own version and update in the other tab
    await page.getByRole('tab', {name: 'App'}).click();
    await expect(page.locator('#updates')).toBeVisible();
  });

  test('MowBite OS without updates of its own here: said with how it is updated, the app has no card of its own', async ({page}) => {
    await demoWith(page, 'Os');
    await demoFlag(page, 'mowbiteDemoUpdatePath', 'compose');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await expect(group.locator('summary').first()).toContainText('MowBite OS');
    await expect(group.locator('summary').first()).not.toContainText('MowBite Updater');
    const note = group.locator('[data-os-by-hand]');
    await expect(note).toContainText('MowBite OS can’t be updated from the app here yet.');
    await expect(note).toContainText('On this mower MowBite OS is updated by hand, as a whole image.');
    // the page is the mower's app there too
    await page.getByRole('tab', {name: 'App'}).click();
    await expect(page.locator('#notify')).toBeVisible();
    await expect(page.locator('#updates')).toHaveCount(0);
  });

  // api 93: on MowBite OS the OS counts the mower, one switch for it and none in the updater's card
  test('the count of MowBite OS: on from the start, off once tapped, the updater has no switch then', async ({page}) => {
    await demoWith(page, 'Os', 'Count');
    await demoFlag(page, 'mowbiteDemoUpdatePath', 'compose');
    await page.goto('/settings/#update');
    const count = page.locator('#update [data-count]');
    const box = count.getByRole('switch', {name: 'Count this mower'});
    await expect(box).toBeChecked();
    await expect(count).toContainText('but no IP address.');
    await expect(page.locator('#update [data-part="updater"]')).toBeVisible();
    await expect(page.locator('#update').getByRole('switch', {name: 'Count this mower'})).toHaveCount(1);
    await box.click();
    await expect(box).not.toBeChecked();
    await expect(count).not.toContainText('Not saved');
  });

  test('MowBite OS that says no way or bundles: the same note with that', async ({page}) => {
    await demoWith(page, 'Os');
    await page.goto('/settings/#update');
    const note = page.locator('#update [data-os-by-hand]');
    await expect(note).toContainText('On this mower MowBite OS is updated by hand.');
    await demoFlag(page, 'mowbiteDemoUpdatePath', 'native');
    await page.reload();
    await expect(note).toContainText('On this mower MowBite OS is updated by hand, with a bundle.');
  });

  test('each part with what runs, an update waiting for the mower, cancelled, then installed', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateGate', 'BUSY');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await expect(group.locator('summary').first()).toContainText('MowBite OS');
    await expect(group.locator('[data-part]')).toHaveCount(3);
    // the planner comes with MowBite OS
    await expect(group).not.toContainText('MowBite Planner');
    await expect(group).toContainText('1 update available');
    const os = group.locator('[data-part="os"]');
    await expect(os).toContainText('Update available');
    await expect(group.locator('[data-part="app"]')).toContainText('Up to date');

    await group.getByRole('switch', {name: 'Update automatically at night'}).click();
    await expect(group.getByLabel('From')).toHaveValue('02:00');
    await expect(group).toContainText('Next in line: MowBite OS.');

    await os.getByRole('button', {name: 'Update', exact: true}).click();
    const run = group.locator('[data-update="os"]');
    await expect(run).toContainText('MowBite OS is being updated');
    await expect(run.locator('[data-step="verifying"]')).toContainText('Source and signature are correct.');
    await expect(run.locator('[data-step="waiting_gate"]')).toContainText('The mower is working right now.');
    await expect(run.locator('[data-step="waiting_gate"]')).toContainText('The update waits 30 minutes at most.');
    // the others only show what runs meanwhile
    await expect(group.locator('[data-part]')).toHaveCount(2);
    await expect(group.getByRole('button', {name: 'Details and the previous version'})).toHaveCount(0);
    await run.getByRole('button', {name: 'Cancel'}).click();
    await expect(group).toContainText('update of MowBite OS canceled.');

    await demoFlagNow(page, 'mowbiteDemoUpdateGate', null);
    await os.getByRole('button', {name: 'Update', exact: true}).click();
    await expect(os).toContainText('Just updated');
    await expect(group).toContainText('MowBite OS updated.');
    await expect(group).toContainText('Everything is up to date');
    // the page is the mower's app there, its updates are that part's
    await page.getByRole('tab', {name: 'App'}).click();
    await expect(page.locator('#notify')).toBeVisible();
    await expect(page.locator('#updates')).toHaveCount(0);
  });

  // api 138: how much of the check is over
  test('the check of a new version has a bar', async ({page}) => {
    await demoWith(page, 'Updates');
    await page.clock.install();
    await page.goto('/settings/#update');
    const update = page.locator('#update [data-part="os"]').getByRole('button', {name: 'Update', exact: true});
    await expect(update).toBeEnabled();
    await page.clock.pauseAt(new Date(Date.now() + 60000));
    await update.click();
    const step = page.locator('[data-update="os"] [data-step="checking"]');
    const bar = step.getByRole('progressbar');
    for (let i = 0; i < 10 && !(await bar.count()); i++) await page.clock.runFor(150);
    await expect(bar).toHaveAttribute('aria-valuenow', '40');
    await expect(step).toContainText('40 %');
    await expect(step).toContainText('The mower checks whether the new version runs properly.');
  });

  // (a host from before api 141)
  test('an own planner left aside: said, but not when the one of MowBite OS is as new', async ({page}) => {
    await demoWith(page, 'Updates', 'OwnPlanner');
    await demoFlag(page, 'mowbiteDemoOwnSkipped', 'APP_TOO_OLD');
    await page.goto('/settings/#update');
    const planner = page.locator('#update [data-part="planner"]');
    await expect(planner).toContainText("Your own version (5a2e8c1) isn't used.");
    await demoFlag(page, 'mowbiteDemoOwnSkipped', 'OLD_SERIAL');
    await page.reload();
    await expect(planner).toContainText('1.4.0');
    await expect(planner).not.toContainText("isn't used");
  });

  test('an update waiting for a start of the schedule says when it is', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateGate', 'SCHEDULED_START');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await group.locator('[data-part="os"]').getByRole('button', {name: 'Update', exact: true}).click();
    const gate = group.locator('[data-update="os"] [data-step="waiting_gate"]');
    await expect(gate).toContainText(/The schedule starts mowing at \d\d:\d\d\./);
    await expect(gate).toContainText('The update waits 30 minutes at most.');
  });

  test('updates from the net: stable only or previews too, how the last look went', async ({page}) => {
    await demoWith(page, 'Updates');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    const net = group.locator('[data-net]');
    await expect(net).toContainText('Checked online for updates.');
    await expect(group.locator('[data-part="os"]')).toContainText('from the net');
    await expect(group.locator('[data-part="app"]')).not.toContainText('from the net');

    await demoFlagNow(page, 'mowbiteDemoUpdateNet', 'unreachable');
    const channel = net.getByRole('combobox', {name: 'Channel'});
    await channel.selectOption('preview');
    await expect(group.getByText("Couldn't reach the release list online.")).toBeVisible();
    await expect(channel).toHaveValue('preview');
    // gone while an update runs, like the automatic one
    await group.locator('[data-part="os"]').getByRole('button', {name: 'Update', exact: true}).click();
    await expect(net).toHaveCount(0);
  });

  test('one tap looks for updates: until the mower is done with the look and its download', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateLoads', 43);
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    // (the updater's own view stands there until the mower's methods are known)
    await expect(group.locator('[data-part="os"]')).toBeVisible();
    const sum = group.getByRole('status');
    await expect(group.getByText('Everything is up to date')).toBeVisible();
    await group.getByRole('button', {name: 'Check for updates'}).click();
    await expect(sum).toContainText('Checking for updates');
    await expect(sum).toContainText('This may take a moment');
    await expect(group.getByRole('button', {name: 'Checking…'})).toBeDisabled();
    await expect(sum).toContainText('Downloading MowBite OS');
    await expect(group.getByRole('progressbar', {name: 'Downloading MowBite OS'})).toHaveAttribute('aria-valuenow', '43');
    await expect(group.getByRole('button', {name: 'Downloading…'})).toBeDisabled();
    await expect(group.getByText(/^Checked: /)).toHaveCount(0);
    // from another page it still shows how far it is
    await page.getByRole('link', {name: 'Map', exact: true}).first().click();
    await expect(page).toHaveURL(/\/map/);
    await page.goBack();
    await expect(sum).toContainText('43 %');
    await demoFlagNow(page, 'mowbiteDemoUpdateLoads', true);
    await expect(group.getByText('1 update available')).toBeVisible();
    await expect(group.getByText(/^Checked: /)).toBeVisible();
    await expect(group.getByRole('button', {name: 'Check for updates'})).toBeEnabled();
  });

  test('a mower without a release index on the net is done with its answer', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateNet', 'none');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await expect(group.locator('[data-part="os"]')).toBeVisible();
    await group.getByRole('button', {name: 'Check for updates'}).click();
    await expect(group.getByText(/^Checked: /)).toBeVisible({timeout: 3000});
    await expect(group.getByRole('button', {name: 'Check for updates'})).toBeEnabled();
    await expect(group.getByText('Checking online failed.')).toHaveCount(0);
  });

  test('an update that waits for Wi-Fi is not called up to date', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateLoads', true);
    await demoFlag(page, 'mowbiteDemoUpdateNet', 'wifi_wait');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await expect(group.getByText('Everything is up to date')).toBeVisible();
    await group.locator('[data-net]').getByRole('combobox', {name: 'Channel'}).selectOption('preview');
    await expect(group.getByText('An update is there. It downloads once the mower is on Wi-Fi again.')).toBeVisible();
    await expect(group.getByText('Everything is up to date')).toHaveCount(0);
  });

  test('a look that fails or never ends says so and can be asked for again', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateLoads', 'never');
    await page.clock.install();
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    await expect(group.locator('[data-part="os"]')).toBeVisible();
    const button = group.getByRole('button', {name: 'Check for updates'});
    await button.click();
    await expect(group.getByRole('status')).toContainText('Checking for updates');
    // the page left and opened again meanwhile
    await page.getByRole('link', {name: 'Map', exact: true}).first().click();
    await expect(page).toHaveURL(/\/map/);
    await page.goBack();
    await expect(group.getByRole('status')).toContainText('Checking for updates');
    await page.clock.fastForward(21_000);
    await expect(group.getByText('Checking online failed.')).toBeVisible();
    await expect(group.getByText(/^Checked: /)).toHaveCount(0);
    await expect(button).toBeEnabled();
    // the mower's own word for it once it has one
    await demoFlagNow(page, 'mowbiteDemoUpdateLoads', true);
    await button.click();
    await page.clock.runFor(5000);
    await expect(group.getByText('1 update available')).toBeVisible();
    await demoFlagNow(page, 'mowbiteDemoUpdateNet', 'unreachable');
    await button.click();
    await page.clock.runFor(1000);
    await expect(group.getByText("Couldn't reach the release list online.")).toBeVisible();
    await expect(group.getByText(/^Checked: /)).toHaveCount(0);
    await expect(button).toBeEnabled();
  });

  test('the planner back to the version before, without waiting for an open mowing job', async ({page}) => {
    await demoWith(page, 'Updates', 'OwnPlanner');
    await demoFlag(page, 'mowbiteDemoUpdateGate', 'JOB_OPEN');
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    const planner = group.locator('[data-part="planner"]');
    await planner.getByRole('button', {name: 'Details and the previous version'}).click();
    await planner.getByRole('button', {name: 'Back to the previous version'}).click();
    await expect(planner).toContainText('Back to MowBite Planner 1.3.2?');
    await planner.getByRole('button', {name: 'Back to 1.3.2'}).click();
    const run = group.locator('[data-update="planner"]');
    await expect(run).toContainText('MowBite Planner is going back');
    await expect(run).toContainText('A mow is still open.');
    await run.getByRole('button', {name: "Don't wait for the mow"}).click();
    await expect(planner).toContainText('Rolled back');
    await expect(planner).toContainText("Rolled back by hand, it isn't installed again by itself. A newer one is.");
    await expect(group).toContainText('MowBite Planner went back to the previous version.');
  });

  test('an update the mower took back is held back, and asked about before it is tried again', async ({page}) => {
    await demoWith(page, 'Updates');
    await demoFlag(page, 'mowbiteDemoUpdateFails', true);
    await page.goto('/settings/#update');
    const group = page.locator('#update');
    const os = group.locator('[data-part="os"]');
    await os.getByRole('button', {name: 'Update', exact: true}).click();
    await expect(group).toContainText('MowBite OS: update rolled back');
    await expect(os).toContainText('Rolled back');
    await expect(os).toContainText("This version is no longer installed automatically, a newer one is.");
    // held back, it isn't counted as an update. why is in the box above, not on the part again
    await expect(group).toContainText('1 update held back');
    await expect(os).not.toContainText('the mower went back');
    await os.getByRole('button', {name: 'Install anyway'}).click();
    await expect(os.getByRole('heading')).toContainText('anyway?');
    await os.getByRole('button', {name: "What's new"}).click();
    await expect(os.locator('[data-news]')).toContainText('Rain is detected faster.');
    await os.getByRole('button', {name: 'Cancel'}).click();
    await expect(os.getByRole('button', {name: 'Install anyway'})).toBeVisible();
  });

  // api 120
  test.describe('what is new in an update', () => {
    const open = async (page: Page, flag?: string) => {
      await demoWith(page, 'Updates');
      if (flag) await demoFlag(page, 'mowbiteDemoUpdateNews', flag);
      await page.goto('/settings/#update');
      const os = page.locator('#update [data-part="os"]');
      await expect(os).toContainText('Update available');
      return {os, row: os.getByRole('button', {name: "What's new"}), news: os.locator('[data-news]')};
    };

    test('folded over the button, release by release with one point a line, only where there is something to tell', async ({page}) => {
      const {os, row, news} = await open(page);
      await expect(os.getByRole('button')).toHaveText(["What's new", 'Update', 'Details and the previous version']);
      await expect(row).toHaveAttribute('aria-expanded', 'false');
      await expect(news).toHaveCount(0);
      await expect(page.getByRole('button', {name: "What's new"})).toHaveCount(1);
      await row.click();
      await expect(row).toHaveAttribute('aria-expanded', 'true');
      await expect(news.getByRole('listitem')).toHaveText(['The mower leaves the dock more smoothly.', 'Rain is detected faster.', 'The camera drops out less often.']);
      await expect(news.locator('b')).toHaveText([/^Version from /, /^Version from /]);
      // it has what came: folded and opened again it isn't asked anew
      await demoFlagNow(page, 'mowbiteDemoUpdateNews', 'silent');
      await row.click();
      await expect(news).toHaveCount(0);
      await row.click();
      await expect(news.getByRole('listitem')).toHaveCount(3);
    });

    test('asked for only once it is opened, and gone when nothing came', async ({page}) => {
      const {os, row, news} = await open(page);
      await demoFlagNow(page, 'mowbiteDemoUpdateNews', 'empty');
      await row.click();
      await expect(row).toHaveCount(0);
      await expect(news).toHaveCount(0);
      await expect(os.getByRole('button', {name: 'Update', exact: true})).toBeEnabled();
    });

    test('no answer: said, and asked again the next time it is opened', async ({page}) => {
      await page.clock.install();
      const {row, news} = await open(page, 'silent');
      await row.click();
      await expect(news).toHaveText('loading…');
      await page.clock.fastForward(11_000);
      await expect(news).toHaveText('The mower did not answer.');
      await demoFlagNow(page, 'mowbiteDemoUpdateNews', null);
      await row.click();
      await row.click();
      await expect(news).toContainText('Rain is detected faster.');
    });

    test('another release found while it is open: asked again', async ({page}) => {
      const {row, news} = await open(page, 'newer');
      await row.click();
      await expect(news.getByRole('listitem')).toHaveCount(3);
      await page.locator('#update').getByRole('button', {name: 'Check for updates'}).click();
      await expect(news.getByRole('listitem').first()).toHaveText('The mower stops less often in narrow spots.');
      await expect(news.getByRole('listitem')).toHaveCount(4);
    });

    test('not on a mower that cannot tell, the update as before', async ({page}) => {
      const {os} = await open(page, 'none');
      await expect(os.getByRole('button')).toHaveText(['Update', 'Details and the previous version']);
    });

    for (const lang of ['en', 'de'])
      test(`fits on a small phone (${lang})`, async ({page, isMobile}) => {
        test.skip(!isMobile, 'on a phone');
        await page.setViewportSize({width: 340, height: 740});
        await page.addInitScript((l) => localStorage.setItem('lang', l), lang);
        await demoWith(page, 'Updates');
        await page.goto('/settings/#update');
        const os = page.locator('#update [data-part="os"]');
        await os.getByRole('button', {name: lang === 'de' ? 'Was ist neu' : "What's new"}).click();
        await expect(os.locator('[data-news]')).toContainText(lang === 'de' ? 'Regen wird schneller erkannt.' : 'Rain is detected faster.');
        expect(await cutOff(os)).toEqual([]);
      });
  });

  // api 115
  test.describe('the kernel of a Tron', () => {
    const open = async (page: Page, flag: true | 'fellback' | 'new' = true) => {
      await demoWith(page, 'Updates');
      await demoFlag(page, 'mowbiteDemoKernel', flag);
      await page.goto('/settings/#update');
      return page.locator('#update [data-part="kernel"]');
    };

    test('asked before it is installed, a countdown while the mower is gone, also on the dashboard, then back by hand', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoKernelGone', true);
      const card = await open(page);
      await expect(card).toContainText('6.12.69-12-mowbite');
      await expect(page.locator('#update')).toContainText('2 updates available');
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      await expect(card.getByRole('heading')).toHaveText('Install MowBite Kernel 6.12.71-14-mowbite?');
      await expect(card).toContainText('is back in about 60 s');
      await expect(card).toContainText("This removes the manufacturer's kernel as a fallback.");
      // nothing begins before the answer
      await expect(page.locator('[data-update]')).toHaveCount(0);
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      const gone = page.locator('[data-system-restart="soon"]:visible');
      await expect(gone).toContainText('The mower is restarting with the new kernel.');
      await expect(gone).toContainText(/Back in about \d+ s/);
      await tab(page, '/').click();
      await expect(gone).toContainText('The mower is restarting with the new kernel.');
      await expect(page.locator('[data-system-hold="kernel"]')).toHaveCount(0);
      await demoFlagNow(page, 'mowbiteDemoKernelGone', false);
      await expect(page.locator('[data-system-restart]')).toHaveCount(0);

      await tab(page, '/settings').click();
      await page.locator('#update summary').first().click();
      await expect(card).toContainText('Just updated');
      await expect(card).toContainText('6.12.71-14-mowbite');
      await card.getByRole('button', {name: 'Details and the previous version'}).click();
      await card.getByRole('button', {name: 'Back to the previous version'}).click();
      await expect(card.getByRole('heading')).toHaveText('Back to MowBite Kernel 6.12.69-12-mowbite?');
      await expect(card).not.toContainText("manufacturer's kernel");
      await card.getByRole('button', {name: 'Back to 6.12.69-12-mowbite'}).click();
      await expect(page.locator('#update')).toContainText('MowBite Kernel went back to the previous version.');
    });

    // the maker's kernel before the one that runs. off: what the mower goes without there, all of it without
    const back = async (page: Page, off?: Record<string, string> | null) => {
      await demoFlag(page, 'mowbiteDemoKernelFirst', '5.10.209');
      if (off !== undefined) await demoFlag(page, 'mowbiteDemoKernelOff', off);
      const card = await open(page, 'new');
      await card.getByRole('button', {name: 'Details and the previous version'}).click();
      await expect(card).toContainText("Something wrong since the last update? Go back to the manufacturer's kernel.");
      await expect(card).toContainText('5.10.209 from the manufacturer');
      await card.getByRole('button', {name: 'Back to the previous version'}).click();
      await expect(card.getByRole('heading')).toHaveText("Back to the manufacturer's kernel?");
      await expect(card).toContainText('is back in about 60 s');
      return card;
    };
    const LOST = 'will no longer work';
    const FROZEN = "If the system freezes, the mower stops and won't restart on its own anymore.";
    const FROM_AWAY = "You're connected remotely right now. After this, you can only reach the mower at home.";

    test("back to the maker's: what no longer works there, then it runs", async ({page}) => {
      const card = await back(page);
      await expect(card).toContainText('The following will no longer work: Remote access, Wi-Fi extender, Mobile data and SMS.');
      await expect(card).toContainText(FROZEN);
      await expect(card).not.toContainText(FROM_AWAY);
      await card.getByRole('button', {name: "Back to the manufacturer's kernel", exact: true}).click();
      await expect(page.locator('#update')).toContainText('MowBite Kernel went back to the previous version.');
      await expect(card).toContainText('5.10.209 from the manufacturer');
      await expect(card.getByRole('button', {name: 'Back to the previous version'})).toHaveCount(0);
    });

    test("back to the maker's from away: only at home afterwards", async ({page}) => {
      await demoFlag(page, 'mowbiteDemoAway', true);
      await expect(await back(page)).toContainText(FROM_AWAY);
    });

    const V = 'KERNEL_VENDOR';
    for (const [what, off, lost, frozen] of [
      ['only the watchdog', {watchdog_reboot: V}, null, true],
      ['one thing', {repeater: V}, 'The following will no longer work: Wi-Fi extender.', false],
      ["one the app doesn't know", {new_one: V}, null, false],
      ["a host that doesn't say", null, null, false],
    ] as const)
      test(`back to the maker's: ${what}`, async ({page}) => {
        await demoFlag(page, 'mowbiteDemoAway', true);
        const card = await back(page, off);
        if (lost) await expect(card).toContainText(lost);
        else await expect(card).not.toContainText(LOST);
        await expect(card.getByText(FROZEN)).toHaveCount(frozen ? 1 : 0);
        await expect(card).not.toContainText(FROM_AWAY);
      });

    test('one that did not stay: said with why, and asked about before it is tried again', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoUpdateFails', true);
      const card = await open(page);
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      await expect(page.locator('#update')).toContainText('MowBite Kernel: update rolled back');
      await expect(card).toContainText('Kernel went back');
      await expect(card).toContainText("The mower didn't run properly with the new kernel, so it went back to the previous kernel.");
      await expect(card).toContainText('The mower has already rolled back from this version once.');
      await card.getByRole('button', {name: 'Install anyway'}).click();
      await expect(card.getByRole('heading')).toHaveText('Install MowBite Kernel 6.12.71-14-mowbite anyway?');
    });

    test('one that did not stay outside of an update is held back the same', async ({page}) => {
      const card = await open(page, 'fellback');
      await expect(card).toContainText('Kernel went back');
      await expect(card).toContainText('Rolled back');
      await expect(page.locator('#update')).toContainText('1 update available');
      await expect(card.getByRole('button', {name: 'Install anyway'})).toBeVisible();
      await expect(card.getByRole('button', {name: 'Update', exact: true})).toHaveCount(0);
    });

    test('held for one that is not confirmed: said without an update, and in its check on the dashboard with how long', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoKernelHold', true);
      const card = await open(page);
      const hold = page.locator('[data-system-hold="kernel"]:visible');
      await expect(hold).toContainText('The new kernel is still being checked.');
      await expect(hold).not.toContainText('This takes up to');
      await expect(hold).toContainText('If this notice is still shown after 10 minutes, turn the mower off and on again.');
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      // the steps of the update say it there
      await expect(page.locator('[data-update="kernel"]')).toContainText('That takes up to 10 minutes.');
      await expect(hold).toHaveCount(0);
      await tab(page, '/').click();
      await expect(hold).toContainText('This takes up to 10 minutes.');
      await expect(hold).not.toContainText('turn the mower off');
      await expect(hold).toContainText("it won't drive or mow");
      await demoFlagNow(page, 'mowbiteDemoKernelHold', false);
      await expect(page.locator('[data-system-hold="kernel"]')).toHaveCount(0);
    });

    test('held after its update failed: said that it goes back and restarts by itself, on the dashboard too', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoKernelHold', 'failed');
      const card = await open(page);
      const hold = page.locator('[data-system-hold="kernel"]:visible');
      await expect(page.locator('#update')).toContainText('MowBite Kernel: update failed');
      await expect(card).toBeVisible();
      for (const at of ['/settings', '/']) {
        await tab(page, at).click();
        await expect(hold).toContainText('The mower is going back to the previous kernel.');
        await expect(hold).toContainText("The kernel update failed. Until the previous kernel is running again, the mower won't drive or mow. It will restart on its own to do that.");
        await expect(hold).not.toContainText('still being checked');
      }
    });

    test('waits for the battery and for an open mow, without a way around it', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoUpdateGate', 'BATTERY_LOW');
      const card = await open(page);
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      const run = page.locator('[data-update="kernel"]');
      await expect(run).toContainText('Battery at 34 %, the update needs 50 %.');
      await expect(run).toContainText('The update waits until the battery has charged enough.');
      await demoFlagNow(page, 'mowbiteDemoUpdateGate', 'JOB_OPEN');
      await expect(run).toContainText('The update continues once the mow is finished or discarded.');
      await expect(run.getByRole('button', {name: "Don't wait for the mow"})).toHaveCount(0);
      await run.getByRole('button', {name: 'Cancel'}).click();
      await expect(page.locator('#update')).toContainText('update of MowBite Kernel canceled.');
    });

    test('no card on a mower that takes none', async ({page}) => {
      await demoWith(page, 'Updates');
      await page.goto('/settings/#update');
      await expect(page.locator('#update [data-part="os"]')).toBeVisible();
      await expect(page.locator('#update [data-part="kernel"]')).toHaveCount(0);
      await expect(page.locator('#update [data-part="base"]')).toHaveCount(0);
    });
  });

  test.describe('the crashes since an update', () => {
    const open = async (page: Page, id: string, crashes: object) => {
      await demoWith(page, 'Updates', 'Incidents');
      await demoFlag(page, 'mowbiteDemoKernel', true);
      await demoFlag(page, 'mowbiteDemoCrashes', crashes);
      await page.goto('/settings/#update');
      const card = page.locator(`#update [data-part="${id}"]`);
      await card.getByRole('button', {name: 'Details and the previous version'}).click();
      return card;
    };

    test('tapped they show when, what it did and what the kernel said, with the blackbox', async ({page}) => {
      const card = await open(page, 'kernel', {counted: {kernel: 2}});
      const box = card.locator('[data-crashes]');
      const head = box.getByRole('button', {name: 'Crashes since this update: 2.'});
      await expect(head).toHaveAttribute('aria-expanded', 'false');
      await expect(box.getByRole('listitem')).toHaveCount(0);
      await head.click();
      await expect(box.getByRole('listitem')).toHaveCount(2);
      const first = box.getByRole('listitem').first();
      await expect(first).toContainText('while mowing');
      await expect(first.locator('code')).toHaveText('Unable to handle kernel NULL pointer dereference at virtual address 0000000000000018');
      await expect(box).not.toContainText('under Activity');
      await first.getByRole('button', {name: 'Blackbox'}).click();
      await expect(first.getByRole('button', {name: 'Hide Blackbox'})).toBeVisible();
      await head.click();
      await expect(box.getByRole('listitem')).toHaveCount(0);
    });

    test('those of MowBite OS in words, more than three behind a button, the ones not found said last', async ({page}) => {
      const card = await open(page, 'os', {counted: {os: 6}, told: 4});
      const box = card.locator('[data-crashes]');
      await box.getByRole('button', {name: 'Crashes since this update: 6.'}).click();
      await expect(box.getByRole('listitem')).toHaveCount(3);
      await expect(box.getByRole('listitem').first()).toContainText('mowbite_planner stopped responding');
      await expect(box.getByRole('listitem').nth(1)).toContainText('MowBite OS crashed');
      await expect(box).not.toContainText('own stop');
      await expect(box).not.toContainText('under Activity');
      await box.getByRole('button', {name: 'Show more'}).click();
      await expect(box.getByRole('listitem')).toHaveCount(4);
      await expect(box).toContainText("There's nothing else about this under Activity.");
    });

    test('nothing found, no answer, and a part whose crashes the mower does not tell', async ({page}) => {
      const card = await open(page, 'kernel', {counted: {kernel: 2, host: 1}, told: 0});
      const box = card.locator('[data-crashes]');
      await box.getByRole('button').click();
      await expect(box).toContainText("There's nothing about this under Activity.");
      const host = page.locator('#update [data-part="host"]');
      await host.getByRole('button', {name: 'Details and the previous version'}).click();
      await expect(host).toContainText('Crashes since this update: 1.');
      await expect(host.locator('[data-crashes]')).toHaveCount(0);

      await demoFlagNow(page, 'mowbiteDemoCrashes', {counted: {kernel: 2}, answer: 'fails'});
      await box.getByRole('button').click();
      await box.getByRole('button').click();
      await expect(box).toContainText('The mower did not answer.');
      await demoFlagNow(page, 'mowbiteDemoCrashes', {counted: {kernel: 2}});
      await box.getByRole('button').click();
      await box.getByRole('button').click();
      await expect(box).toContainText("There's nothing about this under Activity.");
    });
  });

  // api 126
  test.describe('the base system of a Tron', () => {
    const open = async (page: Page, flag: true | 'fellback' = true) => {
      await demoWith(page, 'Updates');
      await demoFlag(page, 'mowbiteDemoBase', flag);
      await page.goto('/settings/#update');
      return page.locator('#update [data-part="base"]');
    };

    test('asked before it is installed, a countdown while the mower is gone, also on the dashboard, then back by hand', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoBaseGone', true);
      const card = await open(page);
      await expect(card).toContainText("The mower's base system, which MowBite OS runs on.");
      await expect(card).not.toContainText('installer');
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      await expect(card.getByRole('heading')).toHaveText('Install MowBite Base 2?');
      await expect(card).toContainText('is back in about 90 s');
      await expect(card).toContainText("don't turn it off until the update is finished. Preparing it takes a few minutes, and the check after the restart takes up to 15 minutes.");
      await expect(card).toContainText('The map, settings, Wi-Fi, and login stay as they are.');
      // nothing begins before the answer
      await expect(page.locator('[data-update]')).toHaveCount(0);
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      const gone = page.locator('[data-system-restart="soon"]:visible');
      await expect(gone).toContainText('The mower is restarting with the new base system.');
      await expect(gone).toContainText(/Back in about \d+ s/);
      await tab(page, '/').click();
      await expect(gone).toContainText('The mower is restarting with the new base system.');
      await demoFlagNow(page, 'mowbiteDemoBaseGone', false);
      await expect(page.locator('[data-system-restart]')).toHaveCount(0);

      await tab(page, '/settings').click();
      await page.locator('#update summary').first().click();
      await expect(card).toContainText('Just updated');
      await card.getByRole('button', {name: 'Details and the previous version'}).click();
      await card.getByRole('button', {name: 'Back to the previous version'}).click();
      await expect(card).toContainText('The map, settings, Wi-Fi, and login stay as they are.');
      await expect(card).not.toContainText("If the new base system doesn't run properly");
      await card.getByRole('button', {name: 'Back to 1', exact: true}).click();
      await expect(page.locator('#update')).toContainText('MowBite Base went back to the previous version.');
    });

    test('one that did not stay: said with why, and asked about before it is tried again', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoUpdateFails', true);
      const card = await open(page);
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      await expect(page.locator('#update')).toContainText('MowBite Base: update rolled back');
      await expect(card).toContainText('Base system rolled back');
      await expect(card).toContainText("The mower didn't run properly with the new base system, so it went back to the previous one.");
      await expect(card).toContainText('The mower has already rolled back from this version once.');
      await expect(card.getByRole('button', {name: 'Install anyway'})).toBeVisible();
    });

    test('held for one that is not confirmed: never told to turn the mower off before its way back is over', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoBaseHold', true);
      const card = await open(page);
      const hold = page.locator('[data-system-hold="base"]:visible');
      await expect(hold).toContainText('The new base system is still being checked.');
      await expect(hold).toContainText('If this notice is still shown after 25 minutes, turn the mower off and on again.');
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      await card.getByRole('button', {name: 'Update', exact: true}).click();
      await expect(page.locator('[data-update="base"]')).toContainText('That takes up to 15 minutes.');
      await expect(hold).toHaveCount(0);
      await tab(page, '/').click();
      await expect(hold).toContainText('This takes up to 15 minutes.');
      await expect(hold).not.toContainText('turn the mower off');
      await demoFlagNow(page, 'mowbiteDemoBaseHold', false);
      await expect(page.locator('[data-system-hold]')).toHaveCount(0);
    });

    test('held after its update failed: said that it goes back and restarts by itself', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoBaseHold', 'failed');
      await open(page);
      await expect(page.locator('#update')).toContainText('MowBite Base: update failed');
      const hold = page.locator('[data-system-hold="base"]:visible');
      await expect(hold).toContainText('The mower is going back to the previous base system.');
      await expect(hold).toContainText("Until the previous base system is running again, the mower won't drive or mow.");
    });
  });
});
