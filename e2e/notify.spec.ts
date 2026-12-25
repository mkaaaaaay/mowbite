import type {Page} from '@playwright/test';
import {demoFlag, demoWith, expect, settings, SIM, tab, test} from './app';

// the push messages in the settings, on the demo's container: what it has as another phone reads and changes it, and
// the mower out of reach
type Demo = {mowbiteDemoFetch: (url: string, init?: RequestInit) => Promise<Response>; mowbiteDemoGone?: string};
const onMower = (page: Page) =>
  page.evaluate(async () => (await (await (window as unknown as Demo).mowbiteDemoFetch('/cgi-bin/notify')).text()).trim().split('\n'));
const otherPhone = (page: Page, lines: string[], query = '') =>
  page.evaluate(async ([q, body]) => void (await (window as unknown as Demo).mowbiteDemoFetch(`/cgi-bin/notify${q}`, {method: 'POST', body})), [query, lines.join('\n')]);
const outOfReach = (page: Page, gone: boolean) =>
  page.evaluate((g) => void ((window as unknown as Demo).mowbiteDemoGone = g ? '/cgi-bin/notify' : undefined), gone);
const anyTopic = async (page: Page) => (await onMower(page)).some((l) => l.startsWith('topic '));
const has = async (page: Page, line: string) => (await onMower(page)).includes(line);

const card = (page: Page) => page.locator('#notify');
const power = (page: Page) => card(page).getByRole('switch', {name: 'Send push messages'});
const topic = (page: Page) => card(page).locator('[data-topic]');
const fold = (page: Page, id: string) => page.locator(`#notify-${id}`);
const advanced = (page: Page, label: string) => fold(page, 'more').getByLabel(label, {exact: true});
const NEW_SERVER = 'New server: the saved token was removed. If the new server needs one, enter it here.';

async function open(page: Page) {
  await page.goto('/settings/#notify');
  await expect(power(page)).toBeVisible();
}
// switched on, with everything under Advanced in sight
async function opened(page: Page) {
  await open(page);
  await power(page).check();
  await expect(topic(page)).toBeVisible();
  await fold(page, 'more').locator('> summary').click();
}

test.describe('push messages', () => {
  test.skip(SIM, 'the demo mower only');

  test('a topic is made by switching them on by hand, not by opening the page, and stays', async ({page}) => {
    await open(page);
    await expect(power(page)).not.toBeChecked();
    await expect(card(page)).not.toContainText('Install the ntfy app');
    expect(await anyTopic(page)).toBe(false);
    await power(page).check();
    await expect(topic(page)).toHaveText(/^mowbite-[a-z0-9]{18}$/);
    const made = await topic(page).innerText();
    expect(await has(page, `topic ${made}`)).toBe(true);
    // off and on again it's the same
    await power(page).uncheck();
    await expect(topic(page)).toHaveCount(0);
    await expect.poll(() => has(page, 'enabled 0')).toBe(true);
    await power(page).check();
    await expect(topic(page)).toHaveText(made);
  });

  test('without an answer of the mower they stay off, without a topic', async ({page}) => {
    await open(page);
    await outOfReach(page, true);
    await power(page).click();
    await expect(card(page).getByRole('alert')).toHaveText('The mower did not answer.');
    await expect(power(page)).not.toBeChecked();
    await outOfReach(page, false);
    expect(await anyTopic(page)).toBe(false);
  });

  test('a topic another phone saved meanwhile is taken, not replaced', async ({page}) => {
    await open(page);
    await otherPhone(page, ['enabled 0', 'server https://ntfy.sh', 'topic made-up-elsewhere', 'events emergency']);
    await power(page).check();
    await expect(topic(page)).toHaveText('made-up-elsewhere');
    expect(await has(page, 'topic made-up-elsewhere')).toBe(true);
  });

  test('a phone signed up without a topic: on, and the topic said to be missing', async ({page}) => {
    await open(page);
    await otherPhone(page, ['https://up.example/made-up'], '?push-add');
    await tab(page, '/schedule').click();
    await settings(page, 'notify');
    await expect(power(page)).toBeChecked();
    await expect(card(page)).toContainText('Topic · not set');
    expect(await anyTopic(page)).toBe(false);
  });

  test("the steps: the stores, the topic in ntfy's app or the browser and to copy, a test", async ({page, context}, info) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await open(page);
    await power(page).check();
    const steps = card(page).getByRole('listitem');
    await expect(steps.nth(0).getByRole('link', {name: 'Android'})).toHaveAttribute('href', 'https://play.google.com/store/apps/details?id=io.heckel.ntfy');
    await expect(steps.nth(0).getByRole('link', {name: 'iPhone'})).toHaveAttribute('href', 'https://apps.apple.com/us/app/ntfy/id1625396347');
    const name = await topic(page).innerText();
    const app = steps.nth(1).getByRole('link', {name: 'Open in ntfy'});
    if (info.project.name === 'phone') await expect(app).toHaveAttribute('href', `ntfy://ntfy.sh/${name}`);
    else {
      await expect(app).toHaveCount(0);
      await expect(steps.nth(1).getByRole('link')).toHaveAttribute('href', `https://ntfy.sh/${name}`);
    }
    await steps.nth(1).getByRole('button', {name: 'Copy'}).click();
    await expect(steps.nth(1).getByRole('button', {name: 'copied'})).toBeVisible();
    expect((await page.evaluate(() => navigator.clipboard.readText())) === name).toBe(true);
    // an own server to copy too
    await expect(card(page)).not.toContainText('Also enter your server there:');
    await fold(page, 'more').locator('> summary').click();
    await advanced(page, 'ntfy server').fill('https://push.example');
    await advanced(page, 'ntfy server').press('Enter');
    await expect(steps.nth(1)).toContainText('Also enter your server there:');
    await steps.nth(1).getByRole('button', {name: 'Copy'}).last().click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://push.example');
    await steps.nth(2).getByRole('button', {name: 'Send a test'}).click();
    await expect(steps.nth(2)).toContainText('The demo sends nothing, with your mower it comes to the phone.');
  });

  test('server and token are saved together once both fields are left, not when the window loses the focus', async ({page}) => {
    await opened(page);
    const server = advanced(page, 'ntfy server');
    const token = advanced(page, 'Access token (optional)');
    await server.fill('https://push.example');
    await token.click();
    await token.pressSequentially('made-up-token');
    // another window in front: the field stays the active one
    await token.evaluate((e) => e.dispatchEvent(new FocusEvent('focusout', {bubbles: true})));
    await page.waitForTimeout(500);
    expect(await has(page, 'server https://ntfy.sh')).toBe(true);
    expect(await has(page, 'token set')).toBe(false);
    await token.press('Enter');
    await expect.poll(() => has(page, 'server https://push.example')).toBe(true);
    expect(await has(page, 'token set')).toBe(true);
    await expect(token).toHaveValue('');
    await expect(token).toHaveAttribute('placeholder', 'saved, leave empty to keep it');
    await expect(card(page)).not.toContainText(NEW_SERVER);
  });

  test('a field typed in is saved as the page or its fold goes, not what does not fit', async ({page}) => {
    await opened(page);
    // the settings again, with what's folded open still
    const again = async () => {
      await settings(page, 'notify');
      await expect(advanced(page, 'Name in the messages')).toBeVisible();
    };
    await advanced(page, 'Name in the messages').fill('Bob');
    await fold(page, 'more').locator('> summary').click();
    await expect.poll(() => has(page, 'name Bob')).toBe(true);
    await fold(page, 'more').locator('> summary').click();
    await advanced(page, 'Name in the messages').fill('Eve');
    await tab(page, '/schedule').click();
    await expect.poll(() => has(page, 'name Eve')).toBe(true);
    // back, the focus never leaves the field by hand
    await again();
    await advanced(page, 'Name in the messages').fill('Ann');
    await page.evaluate(() => window.history.go(-2));
    await expect(card(page)).toHaveCount(0);
    await expect.poll(() => has(page, 'name Ann')).toBe(true);
    await again();
    await advanced(page, 'ntfy server').fill('https://push.example');
    await advanced(page, 'Access token (optional)').fill('made-up-token');
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(() => has(page, 'server https://push.example')).toBe(true);
    expect(await has(page, 'token set')).toBe(true);
    const before = await onMower(page);
    for (const [label, typed] of [
      ['Topic', 'not a topic'],
      ['Topic', ''],
      ['ntfy server', 'push.example'],
    ]) {
      await again();
      await advanced(page, label).fill(typed);
      await page.evaluate(() => window.history.go(-2));
      await expect(card(page)).toHaveCount(0);
      await page.waitForTimeout(500);
      expect((await onMower(page)).join() === before.join(), `${label}: ${typed}`).toBe(true);
    }
  });

  test('what does not fit is said at its field and stays typed, also folded away', async ({page}) => {
    await opened(page);
    const server = advanced(page, 'ntfy server');
    const token = advanced(page, 'Access token (optional)');
    await server.fill('push.example');
    await token.fill('made-up-token');
    await token.blur();
    const error = 'The server needs to be an address starting with http:// or https://.';
    await expect(fold(page, 'more').getByRole('alert')).toHaveText(error);
    await expect(server).toHaveAttribute('aria-invalid', 'true');
    await expect(server).toHaveValue('push.example');
    await expect(token).toHaveValue('made-up-token');
    expect(await has(page, 'token set')).toBe(false);
    await fold(page, 'more').locator('> summary').click();
    await expect(fold(page, 'more').locator('> summary')).toContainText(error);
    await fold(page, 'more').locator('> summary').click();
    await server.fill('https://push.example');
    await server.blur();
    await expect(fold(page, 'more').getByRole('alert')).toHaveCount(0);
    await expect.poll(() => has(page, 'token set')).toBe(true);
    // the topic too
    await advanced(page, 'Topic').fill('not a topic');
    await advanced(page, 'Topic').blur();
    await expect(fold(page, 'more').getByRole('alert')).toHaveText('The topic can only contain letters, digits, - and _.');
    await expect(advanced(page, 'Topic')).toHaveValue('not a topic');
  });

  test('a new server without its token is said under the token until one is entered', async ({page}) => {
    await opened(page);
    const server = advanced(page, 'ntfy server');
    const token = advanced(page, 'Access token (optional)');
    await token.fill('made-up-token');
    await token.blur();
    await expect.poll(() => has(page, 'token set')).toBe(true);
    await server.fill('https://push.example');
    await server.blur();
    const note = fold(page, 'more').getByText(NEW_SERVER);
    await expect(note).toBeVisible();
    await expect(fold(page, 'more')).toHaveAttribute('open', '');
    const [above, below] = [(await token.boundingBox())!, (await note.boundingBox())!];
    expect(below.y - (above.y + above.height)).toBeLessThan(30);
    expect(await has(page, 'token set')).toBe(false);
    // it stays through other changes
    await advanced(page, 'Name in the messages').fill('Bob');
    await advanced(page, 'Name in the messages').press('Enter');
    await expect.poll(() => has(page, 'name Bob')).toBe(true);
    await expect(note).toBeVisible();
    await token.fill('another-made-up-token');
    await token.blur();
    await expect(note).toHaveCount(0);
    // the saved one goes with a second tap
    await fold(page, 'more').getByRole('button', {name: 'Remove the saved token'}).click();
    await fold(page, 'more').getByRole('button', {name: 'Tap again to remove'}).click({delay: 700});
    await expect.poll(() => has(page, 'token set')).toBe(false);
    await expect(note).toHaveCount(0);
  });

  test('on by SMS numbers alone: no topic comes by itself, the switch stops them too and brings them back', async ({page}) => {
    await demoWith(page, 'Os', 'Login', 'Host');
    await demoFlag(page, 'mowbiteDemoCellular', true);
    await page.goto('/settings/#notify');
    await page.getByRole('button', {name: 'Later'}).click();
    await page.getByRole('tab', {name: 'App'}).click();
    const numbers = page.locator('[data-sms="1"]');
    await expect(numbers).toBeVisible();
    await fold(page, 'more').locator('> summary').click();
    await advanced(page, 'Topic').fill('');
    await advanced(page, 'Topic').press('Enter');
    await expect(card(page)).toContainText('Topic · not set');
    await expect(power(page)).toBeChecked();
    // read anew
    await tab(page, '/schedule').click();
    await settings(page, 'notify');
    await expect(card(page)).toContainText('Topic · not set');
    await expect(power(page)).toBeChecked();
    await power(page).uncheck();
    await expect(card(page)).not.toContainText('Install the ntfy app');
    await expect(numbers).toBeVisible();
    await power(page).check();
    await expect(topic(page)).toHaveText(/^mowbite-[a-z0-9]{18}$/);
    await expect(numbers).toBeVisible();
    await expect(card(page)).not.toContainText('To get a topic');
  });

  test('a change here leaves what another phone changed since', async ({page}) => {
    await opened(page);
    await otherPhone(page, ['enabled 1', 'server https://ntfy.sh', 'topic made-up-elsewhere', 'lang de', 'name Bob', 'events emergency,done', 'remind 60', 'emergency_wait 30']);
    await fold(page, 'events').locator('> summary').click();
    await fold(page, 'events').getByRole('checkbox', {name: 'Going home because of rain'}).check();
    await expect.poll(() => has(page, 'events emergency,done,rain')).toBe(true);
    for (const line of ['topic made-up-elsewhere', 'lang de', 'name Bob', 'remind 60', 'emergency_wait 30']) expect(await has(page, line), line).toBe(true);
    await expect(fold(page, 'events').getByRole('checkbox', {name: 'Done mowing'})).toBeChecked();
    await expect(fold(page, 'remind').locator('> summary')).toContainText('every 60 min');
  });

  test('the snooze and a message that failed show with everything folded', async ({page}) => {
    await demoFlag(page, 'mowbiteDemoNotifyLog', '1700000000 sent Done mowing\n1700000100 failed Emergency stop');
    await open(page);
    await expect(card(page).getByText(/failed · Emergency stop/)).toBeVisible();
    await expect(card(page).getByText(/sent · Done mowing/)).toHaveCount(0);
    await power(page).check();
    await fold(page, 'more').locator('> summary').click();
    await expect(fold(page, 'more').getByText(/sent · Done mowing/)).toBeVisible();
    await fold(page, 'remind').locator('> summary').click();
    await fold(page, 'remind').getByRole('button', {name: 'Snooze 1 h'}).click();
    await fold(page, 'remind').locator('> summary').click();
    const wake = card(page).getByRole('button', {name: /^Snoozed until .*, wake up$/});
    await expect(wake).toBeVisible();
    await wake.click();
    await expect(wake).toHaveCount(0);
  });

  test('its lines are a finger high, a search opens the fold a setting is in', async ({page}) => {
    await open(page);
    await power(page).check();
    expect((await card(page).locator('label', {has: page.getByRole('switch')}).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const search = page.getByRole('searchbox', {name: 'Search settings'});
    const hits = page.getByRole('list', {name: 'Search settings'}).getByRole('button');
    await search.fill('name in the mess');
    await expect(hits).toHaveText(['Notifications › Name in the messages']);
    await hits.click();
    await expect(advanced(page, 'Name in the messages')).toBeInViewport();
    // each field apart from the one above
    const [above, below] = [(await advanced(page, 'Name in the messages').boundingBox())!, (await fold(page, 'more').getByText('Language of the messages').boundingBox())!];
    expect(below.y - (above.y + above.height)).toBeGreaterThanOrEqual(8);
  });
});
