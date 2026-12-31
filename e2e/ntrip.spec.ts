import type {Page} from '@playwright/test';
import {cutOff, demoBack, demoDocked, demoDrop, demoFlag, demoFlagNow, demoWith, expect, SIM, test} from './app';

const PASSWORD = 'geheim-4711';

const open = async (page: Page) => {
  await page.goto('/settings/');
  const group = page.locator('#ntrip');
  await group.locator('summary').click();
  return group;
};

// the access to the caster of a mower with MowBite OS: the demo is an OpenMower and has none until a test switches it on
test.describe('ntrip', () => {
  test.skip(SIM, 'the demo mower only');

  test('not on a mower without it', async ({page}) => {
    await page.goto('/settings/');
    await expect(page.locator('#update')).toBeVisible();
    await expect(page.locator('#ntrip')).toHaveCount(0);
  });

  test('the stored access without its login, nothing to change while it mows', async ({page}) => {
    await demoWith(page, 'Ntrip');
    const group = await open(page);
    const stored = group.locator('[data-ntrip="stored"]');
    await expect(stored).toContainText('Caster: caster.example, port 2101');
    await expect(stored).toContainText('Mountpoint: VRS_3_4G');
    await expect(stored).toContainText('NTRIP version 2');
    await expect(stored).toContainText('Login: user and password are set');
    await expect(group).toContainText('Only possible while the mower is idle.');
    await expect(group.getByRole('button', {name: 'Change'})).toBeDisabled();
    await expect(group.getByRole('button', {name: 'Delete'})).toBeDisabled();
  });

  test('only shown on a mower that takes no access from the app', async ({page}) => {
    await demoWith(page, 'Ntrip');
    await demoFlag(page, 'mowbiteDemoNtripReadOnly', true);
    const group = await open(page);
    await expect(group.locator('[data-ntrip="stored"]')).toContainText('caster.example');
    await expect(group).toContainText('The access is set on the mower itself');
    await expect(group.getByRole('button')).toHaveCount(0);
  });

  test('saved with a new login, the password nowhere on the page afterwards', async ({page}) => {
    await demoWith(page, 'Ntrip');
    const group = await open(page);
    await demoDocked(page);
    await group.getByRole('button', {name: 'Change'}).click();
    const user = group.getByLabel('User');
    const password = group.getByLabel('Password');
    await expect(group.getByLabel('Host of the caster')).toHaveValue('caster.example');
    await expect(group.getByLabel('Port')).toHaveValue('2101');
    await expect(user).toHaveValue('');
    await expect(password).toHaveValue('');
    await expect(password).toHaveAttribute('type', 'password');
    await expect(password).toHaveAttribute('autocomplete', 'new-password');
    await expect(password).toHaveAttribute('placeholder', 'set, stays if left empty');

    await group.getByLabel('Host of the caster').fill('http://other.example');
    await group.getByRole('button', {name: 'Save'}).click();
    await expect(group).toContainText('Only the name of the host');

    await group.getByLabel('Host of the caster').fill('other.example');
    await expect(group).toContainText('enter user and password again');
    await group.getByLabel('Mountpoint').fill('NEAR');
    await group.getByRole('button', {name: '1', exact: true}).click();
    await user.fill('gartenfreund');
    await password.fill(PASSWORD);
    await expect(group).not.toContainText('enter user and password again');
    await group.getByRole('button', {name: 'Save'}).click();

    await expect(group).toContainText('Saved on the mower.');
    const stored = group.locator('[data-ntrip="stored"]');
    await expect(stored).toContainText('Caster: other.example, port 2101');
    await expect(stored).toContainText('Mountpoint: NEAR');
    await expect(stored).toContainText('NTRIP version 1');
    await expect(stored).toContainText('Login: user and password are set');
    await expect(group.locator('input')).toHaveCount(0);
    expect(await page.content()).not.toContain(PASSWORD);
    expect(await page.evaluate(() => JSON.stringify([{...localStorage}, {...sessionStorage}, location.href]))).not.toContain(PASSWORD);

    // opened again the login is empty, another port without one drops it
    await group.getByRole('button', {name: 'Change'}).click();
    await expect(group.getByLabel('Password')).toHaveValue('');
    await group.getByLabel('Port').fill('2102');
    await group.getByRole('button', {name: 'Save'}).click();
    await expect(stored).toContainText('Login: no user, no password');
  });

  test('deleted after asking once more, then set up anew', async ({page}) => {
    await demoWith(page, 'Ntrip');
    const group = await open(page);
    await demoDocked(page);
    await group.getByRole('button', {name: 'Delete'}).click();
    const sure = group.getByRole('button', {name: 'Really delete the access?'});
    await expect(sure).toBeVisible();
    await expect(group.locator('[data-ntrip="stored"]')).toBeVisible();
    await page.waitForTimeout(700);
    await sure.click();
    await expect(group.locator('[data-ntrip="none"]')).toContainText('No access stored');
    await expect(group.getByRole('button', {name: 'Delete'})).toHaveCount(0);
    await group.getByRole('button', {name: 'Set up'}).click();
    await expect(group.getByLabel('Port')).toHaveValue('2101');
    await expect(group.getByLabel('Password')).toHaveAttribute('placeholder', '');
  });

  test.describe('how the connection is, under the title', () => {
    const PLAIN = 'Access to the service for RTK';
    const REJECTED = 'The provider is rejecting the login.';
    const says = (page: Page, state: unknown) => demoFlagNow(page, 'mowbiteDemoSensors', {os_ntrip_state: state});

    test('each state folded and open, why a login is rejected in the card', async ({page}) => {
      await demoWith(page, 'Ntrip');
      await page.goto('/settings/');
      const group = page.locator('#ntrip');
      const hint = group.locator('summary small');
      const state = hint.locator('span');
      await expect(hint).toHaveText('Connected');
      await expect(state).toHaveAttribute('data-tone', 'good');
      for (const [value, word, tone] of [
        ['connecting', 'Connecting', 'warn'],
        ['waiting', 'Waiting', null],
        ['off', 'Off', null],
        ['rejected', 'Rejected', 'bad'],
      ] as const) {
        await says(page, value);
        await expect(hint).toHaveText(word);
        await expect.poll(() => state.getAttribute('data-tone')).toBe(tone);
      }
      await group.locator('summary').click();
      await expect(hint).toHaveText('Rejected');
      await expect(group.getByText(REJECTED)).toBeVisible();
      await says(page, 'connected');
      await expect(hint).toHaveText('Connected');
      await expect(group.getByText(REJECTED)).toHaveCount(0);
    });

    test('the reason stays while the form is open, though the mower tries again', async ({page}) => {
      await demoWith(page, 'Ntrip');
      const group = await open(page);
      await demoDocked(page);
      await says(page, 'rejected');
      await expect(group.getByText(REJECTED)).toBeVisible();
      await group.getByRole('button', {name: 'Change'}).click();
      await says(page, 'connecting');
      await expect(group.locator('summary small')).toHaveText('Connecting');
      await expect(group.getByText(REJECTED)).toBeVisible();
      await group.getByRole('button', {name: 'Cancel'}).click();
      await expect(group.getByText(REJECTED)).toHaveCount(0);
    });

    test('nothing without a connection, an access or a state the app knows', async ({page}) => {
      await demoWith(page, 'Ntrip');
      await demoFlag(page, 'mowbiteDemoSensors', {os_ntrip_state: null});
      const group = await open(page);
      const hint = group.locator('summary small');
      await expect(group.locator('[data-ntrip="stored"]')).toBeVisible();
      await expect(hint).toHaveText(PLAIN);
      await says(page, 'rejected');
      await expect(hint).toHaveText('Rejected');
      await says(page, 'something');
      await expect(hint).toHaveText(PLAIN);
      await says(page, 'rejected');
      await expect(hint).toHaveText('Rejected');
      await demoDrop(page);
      await expect(hint).toHaveText(PLAIN);
      await expect(group.getByText(REJECTED)).toHaveCount(0);
      await demoBack(page);
      await expect(hint).toHaveText('Rejected');
      await demoDocked(page);
      await group.getByRole('button', {name: 'Delete'}).click();
      await page.waitForTimeout(700);
      await group.getByRole('button', {name: 'Really delete the access?'}).click();
      await expect(group.locator('[data-ntrip="none"]')).toBeVisible();
      await expect(hint).toHaveText(PLAIN);
      await expect(group.getByText(REJECTED)).toHaveCount(0);
    });
  });

  // api 129
  test.describe('the mountpoint from the list of the service', () => {
    const change = async (page: Page) => {
      await demoWith(page, 'Ntrip');
      const group = await open(page);
      await demoDocked(page);
      await group.getByRole('button', {name: 'Change'}).click();
      const choose = group.getByRole('button', {name: 'Choose from a list'});
      return {group, choose, list: group.locator('[data-mountpoints]'), field: group.getByLabel('Mountpoint', {exact: true})};
    };

    test('five first, then all; a tap puts one in the field, only saving sends it, nothing of the list is kept', async ({page}) => {
      const {group, choose, list, field} = await change(page);
      await choose.click();
      const rows = list.getByRole('listitem');
      await expect(rows).toHaveCount(5);
      await expect(choose).toHaveCount(0);
      await expect(rows.nth(0)).toContainText('VRS_3_4G');
      await expect(rows.nth(0)).toContainText('for your location');
      await expect(rows.nth(0)).toContainText('paid');
      await expect(rows.nth(0)).toContainText('Demo state · GPS+GLO+GAL+BDS · login needed');
      // (the one in the field)
      await expect(rows.nth(0).getByRole('button')).toHaveAttribute('aria-pressed', 'true');
      await expect(rows.nth(2)).toHaveText('DEMO00Molehill · 4.2 km · GPS+GLO+GAL+BDS');
      await expect(rows.nth(3)).toContainText('Clover Valley · 10 km');
      await list.getByRole('button', {name: 'Show more'}).click();
      await expect(rows).toHaveCount(7);
      await expect(rows.nth(6)).toHaveText('DEMO05login needed');
      await expect(list.getByRole('button', {name: 'Show more'})).toHaveCount(0);
      await expect(list).not.toContainText('These are the first');

      await rows.nth(2).getByRole('button').click();
      await expect(list).toHaveCount(0);
      await expect(field).toHaveValue('DEMO00');
      await expect(field).toBeInViewport();
      await expect(choose).toBeFocused();
      const stored = group.locator('[data-ntrip="stored"]');
      await expect(stored).toContainText('Mountpoint: VRS_3_4G');
      expect(await page.content()).not.toContain('Molehill');
      expect(await page.evaluate(() => JSON.stringify([{...localStorage}, {...sessionStorage}, location.href]))).not.toMatch(/Molehill|DEMO0/);

      // closed without a choice, the field stays as it is
      await choose.click();
      await expect(rows).toHaveCount(5);
      await list.getByRole('button', {name: 'Close'}).click();
      await expect(list).toHaveCount(0);
      await expect(field).toHaveValue('DEMO00');
      await group.getByRole('button', {name: 'Save'}).click();
      await expect(stored).toContainText('Mountpoint: DEMO00');
    });

    test('asked with the host and port typed, another one or the form closed drops the list and an answer to come', async ({page}) => {
      await page.clock.install();
      const {group, choose, list} = await change(page);
      const host = group.getByLabel('Host of the caster');
      const port = group.getByLabel('Port');
      const waits = group.getByRole('status');
      await host.fill('');
      await expect(choose).toBeDisabled();
      await host.fill('other.example');
      await port.fill('0');
      await expect(choose).toBeDisabled();
      await port.fill('2102');
      await choose.click();
      await expect(list.getByRole('listitem')).toHaveCount(5);
      await port.fill('2103');
      await expect(list).toHaveCount(0);
      await expect(choose).toBeEnabled();

      // the page's clock standing still: the answer doesn't come
      await page.clock.pauseAt(Date.now() + 60_000);
      await choose.click();
      await expect(waits).toHaveText('The mower is getting the list. This can take up to 20 seconds.');
      await expect(choose).toBeDisabled();
      await host.fill('another.example');
      await expect(waits).toHaveCount(0);
      await expect(choose).toBeEnabled();
      await page.clock.runFor(1000);
      await expect(list).toHaveCount(0);

      await choose.click();
      await expect(waits).toBeVisible();
      await group.getByRole('button', {name: 'Cancel'}).click();
      await group.getByRole('button', {name: 'Change'}).click();
      await page.clock.runFor(1000);
      await expect(choose).toBeEnabled();
      await expect(list).toHaveCount(0);
    });

    test('why there is none and what to do instead, and how many came of a very long one', async ({page}) => {
      const {choose, list, group} = await change(page);
      const note = group.getByRole('alert');
      for (const [flag, text] of [
        ['LOGIN', "This service only shows its list with a login. Enter the mountpoint yourself. You'll find it in the login details from your provider."],
        ['UNREACHABLE', "The correction service didn't respond in time. Check the host and port, and whether the mower has internet."],
        ['misfit', "None of this service's 14 mountpoints work with the mower."],
        ['empty', "This service's list is empty. Enter the mountpoint yourself in the field above."],
      ]) {
        await demoFlagNow(page, 'mowbiteDemoNtripList', flag);
        await choose.click();
        await expect(note).toHaveText(text);
        await expect(list).toHaveCount(0);
        await expect(choose).toBeEnabled();
      }
      await demoFlagNow(page, 'mowbiteDemoNtripList', 'many');
      await choose.click();
      await expect(note).toHaveCount(0);
      await expect(list.getByRole('listitem')).toHaveCount(5);
      await expect(list).not.toContainText('These are the first');
      await list.getByRole('button', {name: 'Show more'}).click();
      await expect(list.getByRole('listitem')).toHaveCount(199);
      await expect(list).toContainText('These are the first 199 entries. If yours is missing, enter the mountpoint yourself in the field above.');
      // the last one of a long list: the field is in view again
      await list.getByRole('listitem').last().getByRole('button').click();
      const field = group.getByLabel('Mountpoint', {exact: true});
      await expect(field).toHaveValue('FAR191');
      await expect(field).toBeInViewport();
    });

    test('not on a mower that cannot ask for one, the rest of the form as before', async ({page}) => {
      await demoFlag(page, 'mowbiteDemoNtripList', 'none');
      const {group, choose, field} = await change(page);
      await expect(field).toHaveValue('VRS_3_4G');
      await expect(choose).toHaveCount(0);
      await expect(group.getByRole('button')).toHaveText(['2', '1', 'Save', 'Cancel']);
      await field.fill('NEAR');
      await group.getByRole('button', {name: 'Save'}).click();
      await expect(group.locator('[data-ntrip="stored"]')).toContainText('Mountpoint: NEAR');
    });

    for (const lang of ['en', 'de'])
      test(`fits on a small phone (${lang})`, async ({page, isMobile}) => {
        test.skip(!isMobile, 'on a phone');
        await page.setViewportSize({width: 340, height: 740});
        await page.addInitScript((l) => localStorage.setItem('lang', l), lang);
        const say = (en: string, de: string) => (lang === 'de' ? de : en);
        await demoWith(page, 'Ntrip');
        await demoFlag(page, 'mowbiteDemoNtripList', 'many');
        const group = await open(page);
        await demoDocked(page);
        await group.getByRole('button', {name: say('Change', 'Ändern')}).click();
        const choose = group.getByRole('button', {name: say('Choose from a list', 'Aus einer Liste wählen')});
        expect(await cutOff(group)).toEqual([]);
        await choose.click();
        await group.getByRole('button', {name: say('Show more', 'Mehr anzeigen')}).click();
        expect(await cutOff(group)).toEqual([]);
        await group.getByRole('button', {name: say('Close', 'Schließen')}).click();
        await demoFlagNow(page, 'mowbiteDemoNtripList', 'LOGIN');
        await choose.click();
        await expect(group.getByRole('alert')).toBeVisible();
        expect(await cutOff(group)).toEqual([]);
      });
  });
});
