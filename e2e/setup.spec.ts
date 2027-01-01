import type {Page} from '@playwright/test';
import {demoDocked, demoDrop, demoFlag, demoFlagNow, demoHas, demoWith, expect, SIM, stepsStay, tab, test} from './app';

// the demo's emergency stop, as a press of a button on the mower
const press = (page: Page, reason: string) => page.evaluate((r) => (window as unknown as {mowbiteDemo: {emergency: (r: string[]) => void}}).mowbiteDemo.emergency([r]), reason);
const step = (page: Page, id: string) => page.locator(`[data-step="${id}"]`);
// within the app: a new load starts the demo over. the phone shows the overview on its own, the desktop beside the step
const overview = async (page: Page) => {
  const back = page.getByRole('link', {name: 'Overview', exact: true});
  if (!(await back.isVisible())) return;
  await back.click();
  // the stages open by the chosen step until the overview is there
  await expect(page.locator('main[data-view]')).toHaveAttribute('data-view', 'overview');
};
const openStage = async (page: Page, stage: string) => {
  await overview(page);
  const head = page.locator('button[aria-expanded]', {hasText: stage});
  if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
};
const to = async (page: Page, stage: string, name: string) => {
  await openStage(page, stage);
  await page.locator('button:not([aria-expanded])', {hasText: new RegExp(`^${name}`)}).click();
};
// the input steps passed, as the steps that turn wheels need them, then at the wheels without the emergency stop
const inputsPassed = async (page: Page) => {
  await to(page, 'Inputs', 'STOP button');
  await step(page, 'stop').getByRole('button', {name: 'Start'}).click();
  await press(page, 'STOP');
  await step(page, 'stop').getByRole('button', {name: 'Reset emergency stop'}).click();
  await press(page, 'STOP');
  await expect(step(page, 'stop')).toHaveAttribute('data-state', 'ok');
  await to(page, 'Inputs', 'Lifting');
  await step(page, 'lift').getByRole('button', {name: 'Start'}).click();
  await press(page, 'LIFT');
  await expect(step(page, 'lift')).toHaveAttribute('data-state', 'ok');
  await to(page, 'Wheels', 'Wheels');
  await step(page, 'wheels').getByRole('button', {name: 'Reset emergency stop'}).click();
};
// a step that moves: every point ticked, then the start that names what moves
const go = async (page: Page, id: string, says: string[], start: string) => {
  await step(page, id).getByRole('button', {name: /Start|Repeat/}).click();
  const sheet = page.getByRole('dialog');
  for (const text of [...says, 'Keep this page open']) await expect(sheet).toContainText(text);
  for (const box of await sheet.getByRole('checkbox').all()) await box.check();
  await sheet.getByRole('button', {name: start}).click();
};
const goWheels = (page: Page) => go(page, 'wheels', ['The wheels turn in the air'], 'Let the wheels turn');
const goGround = (page: Page) =>
  go(page, 'ground', ['The mower drives', "the map borders don't apply", 'clear the lawn of obstacles'], 'Let the mower drive');
// on the ground straight on and the turn by themselves, then STOP and the bumper pressed
const groundPassed = async (page: Page) => {
  const g = step(page, 'ground');
  await to(page, 'Driving on the ground', 'Driving on the ground');
  await expect(g.locator('[data-blocked]')).toHaveCount(0);
  await goGround(page);
  await expect(g.locator('li[data-state="waiting"]')).toContainText('Press STOP', {timeout: 10000});
  await press(page, 'STOP');
  await expect(g.locator('li[data-state="waiting"]')).toContainText('Bumper');
  await press(page, 'COLLISION');
  await expect(g).toHaveAttribute('data-state', 'ok');
};
// the wheels turned and the right one named
const wheelsPassed = async (page: Page) => {
  await goWheels(page);
  await step(page, 'wheels').getByRole('button', {name: 'Right wheel'}).click({timeout: 15000});
  await expect(step(page, 'wheels')).toHaveAttribute('data-state', 'ok');
};

// pressed while the blade or the wheels turn: the mower goes on only once told to
const pressAndGoOn = async (page: Page, id: string, reason: string) => {
  await press(page, reason);
  await expect(step(page, id).locator('li[data-state="waiting"]')).toContainText(reason === 'LIFT' ? 'now put it down' : 'now let go');
  const asks = step(page, id).locator('[data-question="go_on"]');
  await asks.getByRole('button', {name: 'Go on'}).click();
  await expect(asks).toHaveCount(0);
};
// the blade released by its first start and the restart, then three parts by themselves, STOP, lifting and the bumper
const bladePassed = async (page: Page) => {
  const b = step(page, 'blade');
  const waiting = b.locator('li[data-state="waiting"]');
  await to(page, 'Blade', 'Blade');
  await expect(b.locator('[data-releases]')).toContainText('the blade is released and MowBite OS restarts');
  await go(page, 'blade', ['The wheels stay still', 'The blade turns'], 'Release the blade');
  await expect(b.getByText('MowBite OS is restarting')).toBeVisible();
  await expect(b.getByText('Then tap Start again.')).toBeVisible();
  await expect(b.getByText('MowBite OS is restarting')).toHaveCount(0);
  await expect(b.locator('[data-releases]')).toHaveCount(0);
  await expect(b).toHaveAttribute('data-state', 'open');
  await go(page, 'blade', ['The blade turns'], 'Let the blade turn');
  await expect(waiting).toContainText('Press STOP', {timeout: 10000});
  await pressAndGoOn(page, 'blade', 'STOP');
  await expect(waiting).toContainText('Lift');
  await pressAndGoOn(page, 'blade', 'LIFT');
  await expect(waiting).toContainText('Bumper');
  await press(page, 'COLLISION');
  await expect(b).toHaveAttribute('data-state', 'ok');
  await expect(b.locator('[data-ok="true"]')).toHaveCount(7);
};

// MowBite OS's setup program: only on a mower that lists it, its steps as the OS gives them
test.describe('setup', () => {
  test.skip(SIM, 'the demo mower only');

  test('not offered on a mower without it', async ({page}) => {
    await page.goto('/setup/');
    await expect(page.getByText('This mower has no setup program.')).toBeVisible();
    await page.goto('/');
    await expect(page.locator('[data-card="setup"]')).toHaveCount(0);
  });

  // other firmware than measured (api 90): a note under the measurement, the lock stays open, the steps marked
  test('says when the board reports other firmware than measured and marks its steps', async ({page}) => {
    await demoWith(page, 'Setup');
    await demoFlag(page, 'mowbiteDemoOtherFirmware', ['stop']);
    await page.goto('/setup/');
    const lock = page.locator('[data-open]').first();
    await expect(lock).toContainText('Safety measured');
    await expect(page.locator('[data-other-firmware]')).toContainText("The mower still drives and mows by itself, but this firmware isn't measured.");
    await openStage(page, 'Inputs');
    await expect(page.getByText('measured with other firmware', {exact: true})).toHaveCount(1);
  });

  test('the setup report: what it holds, the file as it goes out, downloaded on a tap', async ({page}) => {
    await demoWith(page, 'Setup');
    await page.goto('/setup/');
    await page.getByRole('button', {name: 'Setup report'}).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText("It also holds a code made from the ID of the mower's memory.");
    await expect(sheet).toContainText('The app uploads nothing.');
    const preview = sheet.locator('[data-preview]');
    await expect(preview).toContainText('"schema": 1');
    const saved = page.waitForEvent('download');
    await sheet.getByRole('button', {name: 'Download the report'}).click();
    const file = await saved;
    expect(file.suggestedFilename()).toMatch(/^mowbite-setup-[a-z0-9_-]+-\d{4}-\d{2}-\d{2}\.json$/);
    const report = JSON.parse(await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString()));
    expect(report).toMatchObject({schema: 1});
    expect(report.device_hash).toMatch(/^[0-9a-f]{64}$/);
    await sheet.getByRole('button', {name: 'Close'}).click();
    await expect(sheet).toHaveCount(0);
  });

  test('assigns the inputs line by line, waits out the restart, then their delays under advanced', async ({page}) => {
    await demoWith(page, 'Setup', 'Assign');
    await page.goto('/setup/?step=assign');
    const s = step(page, 'assign');
    await s.getByRole('button', {name: 'Start'}).click();
    await expect(s.locator('li[data-state="waiting"]')).toContainText('STOP button');
    await expect(s.getByText('Take this line?')).toHaveCount(0);
    await press(page, 'STOP');
    await expect(s.locator('[data-asked-line="IN1"]')).toContainText('STOP button: seen on line IN1');
    await s.getByRole('button', {name: 'Take it'}).click();
    await expect(s.locator('[data-line="IN1"]')).toContainText('STOP button');
    await press(page, 'LIFT');
    await expect(s.locator('[data-asked-line="IN2"]')).toBeVisible();
    await s.getByRole('button', {name: 'Take it'}).click();
    await expect(s.getByText('MowBite OS is restarting')).toBeVisible();
    await expect(s).toHaveAttribute('data-state', 'ok');
    await s.getByText('Advanced').click();
    const delay = s.getByRole('spinbutton').first();
    await expect(delay).toHaveValue('50');
    await delay.fill('30');
    await s.getByRole('button', {name: 'Save'}).click();
    await expect(s.getByText('MowBite OS is restarting')).toBeVisible();
    await expect(s.getByText('MowBite OS is restarting')).toHaveCount(0);
    await expect(s.locator('[data-line="IN1"]')).toContainText('STOP button');
  });

  test('from the dashboard through a measured step, an input with its emergency, a choice and a skip', async ({page}) => {
    await stepsStay(page);
    await demoWith(page, 'Setup', 'Geometry');
    await page.goto('/');
    const card = page.locator('[data-card="setup"]');
    await expect(card).toContainText('3 of 14 steps done');
    await card.getByRole('link', {name: 'Continue the setup'}).click();
    await expect(page).toHaveURL(/\/setup\/?\?step=board/);

    await step(page, 'board').getByRole('button', {name: 'Start'}).click();
    await expect(step(page, 'board')).toHaveAttribute('data-state', 'ok');
    await expect(step(page, 'board')).toContainText('87 %');

    // the points first, the start only once every one is ticked
    await page.goto('/setup/?step=outdoors');
    await step(page, 'outdoors').getByRole('button', {name: 'Start'}).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', {name: 'Start'})).toBeDisabled();
    for (const box of await sheet.getByRole('checkbox').all()) await box.check();
    await sheet.getByRole('button', {name: 'Start'}).click();
    await expect(step(page, 'outdoors')).toHaveAttribute('data-state', 'ok');

    // two presses, the emergency of the first released in between from the step itself
    await page.goto('/setup/?step=stop');
    await expect(step(page, 'stop').getByRole('button', {name: 'Skip'})).toHaveCount(0);
    await step(page, 'stop').getByRole('button', {name: 'Start'}).click();
    await expect(step(page, 'stop').locator('li[data-state="waiting"]')).toContainText('STOP button on top');
    await press(page, 'STOP');
    await expect(step(page, 'stop').locator('li[data-state="ok"]')).toContainText('STOP button on top');
    await expect(step(page, 'stop').locator('[data-line="stop1"]')).toContainText('Held until released');
    await expect(step(page, 'stop').getByRole('alert')).toContainText('The emergency stop is still on.');
    await step(page, 'stop').getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect(step(page, 'stop').getByRole('alert')).toHaveCount(0);
    await press(page, 'STOP');
    await expect(step(page, 'stop')).toHaveAttribute('data-state', 'ok');
    // a question the step didn't need stays away once it passed
    await expect(step(page, 'stop')).toContainText('Passed');
    await expect(step(page, 'stop').getByText('Did you do it?')).toHaveCount(0);
    await expect(step(page, 'stop').getByRole('button', {name: 'Save'})).toHaveCount(0);

    // locked until its choice is made
    await page.goto('/setup/?step=fix');
    await expect(step(page, 'fix')).toContainText('First: Source of corrections');
    await page.goto('/setup/?step=correction');
    await step(page, 'correction').getByLabel('Correction service over the network (NTRIP)').check();
    await step(page, 'correction').getByRole('button', {name: 'Save'}).click();
    await expect(step(page, 'correction')).toHaveAttribute('data-state', 'ok');
    // (saved, its button is only there for another choice)
    const save = step(page, 'correction').getByRole('button', {name: 'Save'});
    await expect(save).toHaveCount(0);
    await step(page, 'correction').getByRole('radio').last().check();
    await expect(save).toBeEnabled();
    await step(page, 'correction').getByRole('radio').first().check();
    await expect(save).toHaveCount(0);

    // skipped with a reason of the user's own, and the way to the screen it asks for
    await page.goto('/setup/?step=ntrip');
    await expect(step(page, 'ntrip').getByRole('link', {name: 'Enter the correction service'})).toHaveAttribute('href', /\/settings\/?#ntrip/);
    await step(page, 'ntrip').getByRole('button', {name: 'Skip'}).click();
    await page.getByRole('dialog').getByLabel('Other reason').check();
    await expect(page.getByRole('dialog').getByRole('button', {name: 'Skip'})).toBeDisabled();
    await page.getByRole('dialog').getByLabel('Why').fill('radio at the receiver');
    await page.getByRole('dialog').getByRole('button', {name: 'Skip'}).click();
    await expect(step(page, 'ntrip')).toContainText('Skipped: Other reason (radio at the receiver)');
  });

  test("with the mower's state old, neither a reset nor a step that moves goes out, the step says why", async ({page}) => {
    await page.clock.install();
    await demoWith(page, 'Setup');
    await page.goto('/setup/?step=stop');
    await step(page, 'stop').getByRole('button', {name: 'Start'}).click();
    await press(page, 'STOP');
    await expect(step(page, 'stop').getByRole('alert')).toContainText('The emergency stop is still on.');
    // the clock stands still past the last state's age: the mark that shows it old hasn't come yet
    // (a second ahead: a slow phone is past a closer one before pauseAt gets there)
    const now = (await page.evaluate(() => Date.now())) + 1000;
    await page.clock.pauseAt(now);
    await page.clock.setSystemTime(now + 10000);
    await step(page, 'stop').getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect(step(page, 'stop').getByRole('alert')).toContainText("Not sent, the mower hasn't reported for a while.");
    await page.clock.resume();
    await page.clock.setSystemTime(Date.now());
    await step(page, 'stop').getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect(step(page, 'stop').getByRole('alert')).toHaveCount(0);
    await press(page, 'STOP');
    await expect(step(page, 'stop')).toHaveAttribute('data-state', 'ok');
    await to(page, 'Inputs', 'Lifting');
    await step(page, 'lift').getByRole('button', {name: 'Start'}).click();
    await press(page, 'LIFT');
    await expect(step(page, 'lift')).toHaveAttribute('data-state', 'ok');
    await to(page, 'Wheels', 'Wheels');
    await step(page, 'wheels').getByRole('button', {name: 'Reset emergency stop'}).click();
    const later = (await page.evaluate(() => Date.now())) + 1000;
    await page.clock.pauseAt(later);
    await page.clock.setSystemTime(later + 10000);
    await goWheels(page);
    await expect(step(page, 'wheels')).toContainText("Not sent, the mower hasn't reported for a while.");
    await expect(step(page, 'wheels')).not.toHaveAttribute('data-state', 'running');
  });

  test("an emergency stop left standing is reset at any step, not only at those it holds back", async ({page}) => {
    await demoWith(page, 'Setup');
    await page.goto('/setup/?step=ntrip');
    const ntrip = step(page, 'ntrip');
    await expect(ntrip).toBeVisible();
    await expect(ntrip.getByRole('alert')).toHaveCount(0);
    await press(page, 'LIFT');
    await expect(ntrip.getByRole('alert')).toContainText('The emergency stop is still on.');
    await expect(ntrip.getByRole('link', {name: 'Enter the correction service'})).toBeVisible();
    await ntrip.getByRole('button', {name: 'Reset emergency stop'}).click();
    await expect(ntrip.getByRole('alert')).toHaveCount(0);
  });

  test('the buttons of a step stay at the bottom on a phone, over the whole width', async ({page, isMobile}) => {
    test.skip(!isMobile, 'the buttons lie in the card there');
    await demoWith(page, 'Os', 'Setup');
    await page.goto('/setup/?step=board');
    await step(page, 'board').getByRole('button', {name: 'Start'}).click();
    const cancel = (await step(page, 'board').getByRole('button', {name: 'Cancel'}).boundingBox())!;
    expect(page.viewportSize()!.width - cancel.x - cancel.width).toBeLessThanOrEqual(17);
    // a step with little to say
    await page.goto('/setup/?step=correction');
    const skip = (await step(page, 'correction').getByRole('button', {name: 'Skip'}).boundingBox())!;
    expect(Math.abs(skip.y - cancel.y)).toBeLessThanOrEqual(2);
  });

  test('starts over: asked before, every result goes back', async ({page}) => {
    await demoWith(page, 'Setup');
    await page.goto('/setup/?step=stop');
    await step(page, 'stop').getByRole('button', {name: 'Start'}).click();
    await press(page, 'STOP');
    await step(page, 'stop').getByRole('button', {name: 'Reset emergency stop'}).click();
    await press(page, 'STOP');
    await expect(step(page, 'stop')).toHaveAttribute('data-state', 'ok');
    await overview(page);
    await page.getByRole('button', {name: 'Start the setup over'}).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText('Everything checked in the setup so far is taken back.');
    await sheet.getByRole('button', {name: 'Cancel'}).click();
    await expect(sheet).toHaveCount(0);
    await page.getByRole('button', {name: 'Start the setup over'}).click();
    await sheet.getByRole('button', {name: 'Start over'}).click();
    await to(page, 'Inputs', 'STOP button');
    await expect(step(page, 'stop')).toHaveAttribute('data-state', 'open');
  });

  test('serial ports: one listened to after the note on DTR, none at a held one, a refusal in words', async ({page}) => {
    await demoWith(page, 'Setup');
    await page.goto('/setup/');
    const card = page.locator('[data-ports]');
    await card.getByRole('button', {name: /Serial ports/}).click();
    const usb = card.locator('[data-port="/dev/ttyUSB0"]');
    const held = card.locator('[data-port="/dev/ttyS3"]');
    await expect(held).toContainText('used by gnss');
    await expect(held.getByRole('button')).toHaveCount(0);
    await expect(usb).toContainText('QinHeng Electronics USB Serial');
    await usb.getByRole('button', {name: 'Listen in'}).click();
    await expect(usb).toContainText('can still switch its DTR line');
    await usb.getByRole('button', {name: 'Listen in'}).click();
    await expect(usb.locator('[data-listening]')).toBeVisible();
    await expect(usb.locator('[data-heard]')).toHaveText('GPS (NMEA), 115200 baud, 5 GGA/s, RTK fix');
    await demoFlagNow(page, 'mowbiteDemoPortsRefuse', 'LISTENING');
    await usb.getByRole('button', {name: 'Listen in'}).click();
    await usb.getByRole('button', {name: 'Listen in'}).click();
    await expect(usb.locator('[data-heard]')).toHaveText('Port not listened to: another port is being listened to, wait for its result');
  });

  test('a cancel the mower never got still lets the wheels stop: the page keeps the step alive no longer', async ({page}) => {
    await demoWith(page, 'Setup');
    await page.goto('/setup/?step=wheels');
    await expect(step(page, 'wheels').locator('[data-blocked="SAFETY_INPUTS"]')).toBeVisible();
    await inputsPassed(page);
    await goWheels(page);
    await expect(step(page, 'wheels')).toHaveAttribute('data-state', 'running');
    await demoFlagNow(page, 'mowbiteDemoAbortLost', true);
    await step(page, 'wheels').getByRole('button', {name: 'Cancel'}).click();
    await expect(step(page, 'wheels')).not.toHaveAttribute('data-state', 'running', {timeout: 4000});
  });

  test('the app keeps the screen on while the wheels turn, not before and not after', async ({page}) => {
    await demoWith(page, 'Setup');
    await page.goto('/setup/?step=wheels');
    await expect(step(page, 'wheels').locator('[data-blocked="SAFETY_INPUTS"]')).toBeVisible();
    // from here on the page takes itself for the app: its plugin for the screen counts what it's asked for
    await page.evaluate(() => {
      const w = window as unknown as {asked: number; androidBridge: object; Capacitor: object};
      w.asked = 0;
      w.androidBridge = {postMessage() {}};
      w.Capacitor = {
        isNativePlatform: () => true,
        PluginHeaders: [{name: 'MowbiteScreen', methods: [{name: 'stayOn', rtype: 'promise'}]}],
        nativePromise: async (plugin: string, method: string) => void (w.asked += Number(`${plugin}.${method}` === 'MowbiteScreen.stayOn')),
      };
    });
    const asked = () => page.evaluate(() => (window as unknown as {asked: number}).asked);
    // (longer than the time between two of them)
    const none = async () => {
      const before = await asked();
      await page.waitForTimeout(2500);
      return (await asked()) - before;
    };
    await inputsPassed(page);
    expect(await asked()).toBe(0);
    await goWheels(page);
    await expect.poll(asked, {timeout: 8000}).toBeGreaterThan(1);
    await step(page, 'wheels').getByRole('button', {name: 'Cancel'}).click();
    await expect(step(page, 'wheels')).not.toHaveAttribute('data-state', 'running');
    expect(await none()).toBe(0);
    // nor without the mower's answers, the step on the page still running
    await goWheels(page);
    await expect.poll(asked, {timeout: 8000}).toBeGreaterThan(3);
    await demoDrop(page);
    await expect.poll(none, {timeout: 9000}).toBe(0);
    await expect(step(page, 'wheels')).toHaveAttribute('data-state', 'running');
  });

  test('left by its tab or by the arrow at the title a running step is no longer kept alive, the wheels stop', async ({page, isMobile}) => {
    await demoWith(page, 'Setup');
    await page.goto('/setup/?step=wheels');
    await expect(step(page, 'wheels').locator('[data-blocked="SAFETY_INPUTS"]')).toBeVisible();
    await inputsPassed(page);
    const state = async () => (await demoHas<{steps: {id: string; state: string}[]}>(page, 'setup/json')).steps.find((s) => s.id === 'wheels')?.state;
    const arrow = page.getByRole('link', {name: 'Back', exact: true});
    // the phone shows the step without the title, its own arrow leads to the overview
    if (isMobile) await expect(arrow).toHaveCount(0);
    for (const way of isMobile ? [tab(page, '/settings')] : [tab(page, '/settings'), arrow]) {
      await goWheels(page);
      await expect.poll(state).toBe('running');
      await way.click();
      await expect(page).toHaveURL(/\/settings\/$/);
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await expect.poll(state, {timeout: 5000}).toBe('failed');
      await page.goBack();
      await expect(step(page, 'wheels')).toContainText('The app stopped following the step');
    }
  });

  test('turns the wheels propped up while the page follows, asks which wheel, a wrong one closes the lock', async ({page}) => {
    await demoWith(page, 'Setup');
    await page.goto('/setup/?step=wheels');
    await expect(step(page, 'wheels').locator('[data-blocked="SAFETY_INPUTS"]')).toContainText('STOP button, lifting and bumper');
    // no start while the inputs block it
    await expect(step(page, 'wheels').getByRole('button', {name: 'Start'})).toBeDisabled();
    await inputsPassed(page);
    await expect(step(page, 'wheels').getByText('Which wheel turns?')).toHaveCount(0);

    // an emergency stop while the points are ticked is said in the sheet and keeps its start off
    await step(page, 'wheels').getByRole('button', {name: 'Start'}).click();
    const sheet = page.getByRole('dialog');
    for (const box of await sheet.getByRole('checkbox').all()) await box.check();
    await expect(sheet.getByRole('button', {name: 'Let the wheels turn'})).toBeEnabled();
    await press(page, 'STOP');
    await expect(sheet.locator('[data-blocked="EMERGENCY"]')).toContainText(/emergency stop/i);
    await expect(sheet.getByRole('button', {name: 'Let the wheels turn'})).toBeDisabled();
    await sheet.getByRole('button', {name: 'Cancel'}).click();
    await step(page, 'wheels').getByRole('button', {name: 'Reset emergency stop'}).click();

    // what turns and the points to tick, then part by part until the question: on top with the time left, a tap answers
    await goWheels(page);
    await expect(step(page, 'wheels')).toHaveAttribute('data-state', 'running');
    const asks = step(page, 'wheels').locator('[data-question="wheel"]');
    await expect(asks).toContainText('Which wheel turns?', {timeout: 15000});
    await expect(asks).toBeInViewport();
    await expect(asks.getByRole('img', {name: /\d:\d\d left/})).toBeVisible();
    await expect(asks.getByRole('button')).toHaveText(['Left wheel', 'Right wheel', 'Both', 'None']);
    await expect(step(page, 'wheels').getByRole('button', {name: 'Save'})).toHaveCount(0);
    expect((await asks.boundingBox())!.y).toBeLessThan((await step(page, 'wheels').locator('h2').boundingBox())!.y);
    await asks.getByRole('button', {name: 'Left wheel'}).click();
    await expect(step(page, 'wheels')).toHaveAttribute('data-state', 'failed');
    await expect(asks).toHaveCount(0);
    await expect(step(page, 'wheels')).toContainText('A wheel other than the right one turned');
    await overview(page);
    await expect(page.locator('[data-cause="WRONG_WHEEL"]')).toContainText('Wheels: A wheel other than the right one turned');

    // passed again it no longer keeps the lock closed
    await to(page, 'Wheels', 'Wheels');
    await wheelsPassed(page);
    await overview(page);
    await expect(page.locator('[data-cause="WRONG_WHEEL"]')).toHaveCount(0);

    // a page no longer seen stops following the step, the mower ends it
    await to(page, 'Wheels', 'Wheels');
    await goWheels(page);
    await expect(step(page, 'wheels')).toHaveAttribute('data-state', 'running');
    await page.evaluate(() => Object.defineProperty(document, 'visibilityState', {get: () => 'hidden'}));
    await expect(step(page, 'wheels')).toContainText('The app stopped following the step', {timeout: 5000});
  });

  test('drives on the ground after the steps propped up, STOP and the bumper by hand, a yes to nothing seen fails it', async ({page}) => {
    await demoWith(page, 'Setup');
    const g = step(page, 'ground');
    await page.goto('/setup/?step=ground');
    await expect(g.locator('[data-blocked="SAFETY_AIR"]')).toContainText('Every other safety check has to pass first, including the blade check');
    // said above the parts, on the phone they reach down to the start
    await expect(g.locator('[data-blocked="SAFETY_AIR"]')).toBeInViewport();
    expect((await g.locator('[data-blocked="SAFETY_AIR"]').boundingBox())!.y).toBeLessThan((await g.locator('li[data-state]').first().boundingBox())!.y);
    await inputsPassed(page);
    await wheelsPassed(page);
    await to(page, 'Driving on the ground', 'Driving on the ground');
    await expect(g.locator('[data-blocked="SAFETY_AIR"]')).toContainText('Blade');
    await bladePassed(page);

    // every value within its bounds
    await groundPassed(page);
    await expect(g.locator('[data-ok="true"]')).toHaveCount(9);

    // STOP not seen in time asks, and a yes fails the step and keeps the lock closed
    await goGround(page);
    const asks = g.locator('[data-question="pressed"]');
    await expect(asks).toContainText('Did you do it?', {timeout: 20000});
    await expect(asks.getByRole('img', {name: /\d:\d\d left/})).toBeVisible();
    await asks.getByRole('button', {name: 'Yes, I did'}).click();
    await expect(g).toHaveAttribute('data-state', 'failed');
    await expect(asks).toHaveCount(0);
    await overview(page);
    await expect(page.locator('[data-cause="NOT_SEEN"]')).toContainText('Driving on the ground: The mower didn');
  });

  test('releases the blade with a restart, stops it six ways, and the release with the safety steps passed opens the lock', async ({page}) => {
    await demoWith(page, 'Setup');
    const b = step(page, 'blade');
    const sum = step(page, 'summary');
    // the release names the safety steps not passed yet, each a way to it
    await page.goto('/setup/?step=summary');
    const due = sum.locator('[data-blocked="SAFETY_STEPS"]');
    await expect(due).toContainText('Every safety check has to pass first');
    // nothing to tick or start until they passed, and the step doesn't say they did
    await expect(sum.locator('[data-due]')).toHaveText('Not all checks passed yet');
    await expect(sum).not.toContainText('one tap lets the mower drive');
    await expect(sum.getByRole('button', {name: 'Start'})).toBeDisabled();
    await expect(due.getByRole('link', {name: 'Wheels'})).toHaveAttribute('href', /\/setup\/?\?step=wheels/);
    await due.getByRole('link', {name: 'Blade'}).click();
    await expect(b.locator('[data-blocked="SAFETY_INPUTS"]')).toBeVisible();
    await expect(b.locator('[data-blocked="SAFETY_INPUTS"]').getByRole('link', {name: 'STOP button'})).toBeVisible();
    await inputsPassed(page);
    await wheelsPassed(page);
    await bladePassed(page);
    await groundPassed(page);
    await overview(page);
    await expect(page.getByText('Safety measurement missing')).toBeVisible();

    // the release: what it writes before the tick, the restart, then the lock open with the date and the firmware
    await to(page, 'Safety', 'Release safety');
    await expect(sum.locator('[data-blocked]')).toHaveCount(0);
    await expect(sum.locator('[data-due]')).toHaveCount(0);
    await expect(sum).toContainText('Once every safety check passed, one tap lets the mower drive');
    await sum.getByRole('button', {name: 'Start'}).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.locator('[data-summary]')).toContainText('Date');
    await expect(sheet.locator('[data-summary]')).toContainText('MowBite OS restarts once');
    await expect(sheet.getByRole('button', {name: 'Release the mower'})).toBeDisabled();
    await sheet.getByRole('checkbox').check();
    await sheet.getByRole('button', {name: 'Release the mower'}).click();
    await expect(sum.getByText('MowBite OS is restarting')).toBeVisible();
    await expect(sum.getByRole('button', {name: 'Cancel'})).toHaveCount(0);
    await expect(sum).toHaveAttribute('data-state', 'ok');
    await expect(sum).toContainText('0.600 s');
    await overview(page);
    await expect(page.getByText('With the setup program')).toBeVisible();
    await expect(page.getByText('Firmware 1.4.2')).toBeVisible();

    // a repeat says what failing it would do
    await to(page, 'Blade', 'Blade');
    await b.getByRole('button', {name: 'Repeat'}).click();
    await expect(page.getByRole('dialog').locator('[data-risky]')).toContainText('the mower stays locked until it passes again');
  });

  test('opens the next step by itself once one passes while shown, not one opened passed, repeated or touched', async ({page}) => {
    await demoWith(page, 'Setup');
    const board = step(page, 'board');
    await page.goto('/setup/?step=board');
    await board.getByRole('button', {name: 'Start'}).click();
    await expect(board.locator('[data-result="passed"]')).toContainText('Next: Place the mower');
    await expect(page).toHaveURL(/\?step=outdoors/);

    // opened again passed it stays, the way on a button; a repeat that passes stays too
    await to(page, 'Device', 'Board and sensors');
    await expect(board.locator('[data-result="passed"]')).toHaveCount(0);
    await board.getByRole('button', {name: 'Repeat'}).click();
    await expect(board).toHaveAttribute('data-state', 'running');
    await expect(board).toHaveAttribute('data-state', 'ok');
    await page.waitForTimeout(2000);
    await expect(page).toHaveURL(/\?step=board/);
    await page.getByRole('link', {name: 'Continue: Place the mower'}).click();

    // a touch while it shows the pass keeps the step open
    const outdoors = step(page, 'outdoors');
    await outdoors.getByRole('button', {name: 'Start'}).click();
    for (const box of await page.getByRole('dialog').getByRole('checkbox').all()) await box.check();
    await page.getByRole('dialog').getByRole('button', {name: 'Start'}).click();
    await expect(outdoors.locator('[data-result="passed"]')).toBeVisible();
    await outdoors.getByRole('heading', {level: 2}).click();
    await page.waitForTimeout(2000);
    await expect(page).toHaveURL(/\?step=outdoors/);
    await expect(page.getByRole('link', {name: /^Continue: /})).toBeVisible();
  });

  test('a mark moves when its state changes, not when it is shown', async ({page, isMobile}) => {
    test.skip(isMobile, 'the overview beside the step on a desktop');
    await demoWith(page, 'Setup');
    await page.goto('/setup/?step=board');
    const mark = page.locator('[aria-current] [data-state]');
    await expect(page.locator('[data-moved]')).toHaveCount(0);
    await expect(page.locator('button[aria-expanded]', {hasText: 'Wheels'})).toContainText(/1 step$/);
    await step(page, 'board').getByRole('button', {name: 'Start'}).click();
    await expect(mark).toHaveAttribute('data-state', 'ok');
    await expect(mark).toHaveAttribute('data-moved', 'true');

    // shown again already passed it stands still, passed again by a repeat it moves
    const stage = page.getByRole('button', {name: /^Device/});
    await stage.click();
    await stage.click();
    await expect(mark).toHaveAttribute('data-state', 'ok');
    await expect(mark).not.toHaveAttribute('data-moved');
    await step(page, 'board').getByRole('button', {name: 'Repeat'}).click();
    await expect(mark).toHaveAttribute('data-state', 'running');
    await expect(mark).toHaveAttribute('data-state', 'ok');
    await expect(mark).toHaveAttribute('data-moved', 'true');
  });

  test('the image of a step from the mower, as a mask', async ({page}) => {
    await demoWith(page, 'Setup');
    await page.goto('/setup/?step=stop');
    const layers = step(page, 'stop').locator('[style*="mask-image"]');
    await expect(layers).toHaveCount(2);
    await expect(layers.first()).toHaveAttribute('style', /data:image\/svg\+xml;base64,/);
    await expect(step(page, 'stop').locator('[data-symbol] svg')).toHaveCount(0);
  });

  test('the sizes confirmed as they are, for the step of the dimensions', async ({page}) => {
    await demoWith(page, 'Geometry');
    await page.goto('/settings/');
    await page.locator('#mower summary').click();
    const open = page.locator('[data-unconfirmed]');
    await expect(open).toContainText('Not confirmed yet: Width 47 cm');
    await expect(open).toContainText('Track width of the drive wheels 39.5 cm');
    await open.getByRole('button', {name: 'These dimensions are right'}).click();
    await expect(open).toHaveCount(0);
  });
});

// MowBite OS's step that switches the drivers on, and the owner's measurement of firmware the driver doesn't list
test.describe('setup: hardware and firmware', () => {
  test.skip(SIM, 'the demo mower only');

  // the steps of the measurement by their place in its stage: two of them share a name
  const MEASURE = ['fw_link', 'fw_stop', 'fw_lift', 'fw_bumper', 'fw_latch', 'fw_wheels', 'fw_stop_moving', 'fw_no_command', 'fw_silence', 'fw_setpoint', 'fw_driver_end', 'fw_blade'];
  const toMeasure = async (page: Page, id: string) => {
    // a touch keeps the step that just passed open, the next one would open by itself on a slow machine meanwhile
    await page.locator('main[data-view]').dispatchEvent('pointerdown');
    await openStage(page, 'Measure firmware');
    await page.locator('li:has(> button[aria-expanded="true"]) ol button').nth([...MEASURE, 'fw_release'].indexOf(id)).click();
    await expect(step(page, id)).toBeVisible();
  };
  // the emergency of the step before reset, every point ticked, then the start; a step without points starts at once
  const start = async (page: Page, id: string, label?: string) => {
    const reset = step(page, id).getByRole('button', {name: 'Reset emergency stop'});
    if (await reset.isVisible()) await reset.click();
    await step(page, id).getByRole('button', {name: /^(Start|Repeat)$/}).click();
    if (!label) return;
    const sheet = page.getByRole('dialog');
    for (const box of await sheet.getByRole('checkbox').all()) await box.check();
    await sheet.getByRole('button', {name: label}).click();
  };
  // plays the owner through a running step: the input its waiting part asks for, the emergency reset after it, the
  // right wheel named, on after a press. The holding of the inputs runs by itself
  const through = async (page: Page, id: string) => {
    const s = step(page, id);
    const waiting = s.locator('li[data-state="waiting"]');
    const reset = s.getByRole('button', {name: 'Reset emergency stop'});
    const right = s.getByRole('button', {name: 'Right wheel'});
    const goOn = s.getByRole('button', {name: 'Go on'});
    await expect(s).toHaveAttribute('data-state', 'running');
    while ((await s.getAttribute('data-state')) === 'running') {
      if (await reset.isVisible()) await reset.click();
      else if (await right.isVisible()) await right.click();
      else if (await goOn.isVisible()) await goOn.click();
      else if (id !== 'fw_latch') {
        // (gone again any moment)
        const text = (await waiting.allInnerTexts()).join();
        const reason = /now (let go|put it down)/.test(text) ? null : /STOP/.test(text) ? 'STOP' : /Lift/.test(text) ? 'LIFT' : /Bumper/.test(text) ? 'COLLISION' : null;
        if (reason) await press(page, reason);
      }
      await page.waitForTimeout(250);
    }
    await expect(s).toHaveAttribute('data-state', 'ok');
  };
  // a whole run in order, the blade of the measurement allowed already
  const measureRun = async (page: Page) => {
    for (const id of MEASURE) {
      await toMeasure(page, id);
      const label = id === 'fw_link' ? 'Start' : id === 'fw_blade' ? 'Let the blade turn' : MEASURE.indexOf(id) > MEASURE.indexOf('fw_latch') ? 'Let the wheels turn' : undefined;
      await start(page, id, label);
      await through(page, id);
    }
  };
  // the first start allows the blade of the measurement and restarts MowBite OS, the next one begins the run
  const allowBlade = async (page: Page) => {
    const link = step(page, 'fw_link');
    await expect(link.locator('[data-releases]')).toContainText('At the first start the blade is released');
    await start(page, 'fw_link', 'Start');
    await expect(link.getByText('MowBite OS is restarting')).toBeVisible();
    await expect(link.getByText('MowBite OS is restarting')).toHaveCount(0);
    await expect(link.locator('[data-releases]')).toHaveCount(0);
  };

  test('switches the hardware on with a restart, the hint on the dashboard leads there', async ({page}) => {
    await demoWith(page, 'Setup', 'Host');
    await demoFlag(page, 'mowbiteDemoHardwareOff', true);
    await page.goto('/');
    // the step only in IDLE: the demo mower mows when it starts
    await demoDocked(page);
    const off = page.locator('[data-hardware-off]');
    await expect(off).toContainText("The hardware is still off: after the installation MowBite OS doesn't talk to the board yet.");
    // before any emergency the mower reports without its drivers
    await expect(page.getByRole('heading', {level: 2, name: 'Hardware off'})).toBeVisible();
    await expect(page.getByText('Turn the hardware on in the setup first.')).toBeVisible();
    await off.getByRole('link', {name: 'Turn it on in setup'}).click();
    await expect(page).toHaveURL(/\?step=hardware/);
    const h = step(page, 'hardware');
    await expect(h.locator('[data-restarts]')).toContainText('MowBite OS restarts for it.');
    await h.getByRole('button', {name: 'Start'}).click();
    await expect(h.getByText('MowBite OS is restarting')).toBeVisible();
    await expect(h.getByText('The setup continues by itself afterward')).toBeVisible();
    await expect(h.getByRole('button', {name: 'Cancel'})).toHaveCount(0);
    await expect(h).toHaveAttribute('data-state', 'ok');
    await expect(h.locator('[data-restarts]')).toHaveCount(0);
    await tab(page, '/').click();
    await expect(page.locator('[data-card="setup"]')).toBeVisible();
    await expect(off).toHaveCount(0);
    await expect(page.getByRole('heading', {level: 2, name: 'Hardware off'})).toHaveCount(0);
  });

  test('the measurement only while the driver does not let the firmware drive, older firmware to the vendor first', async ({page}) => {
    await demoWith(page, 'Setup');
    await page.goto('/setup/');
    await expect(page.locator('button[aria-expanded]', {hasText: 'Device'})).toBeVisible();
    await expect(page.locator('button[aria-expanded]', {hasText: 'Measure firmware'})).toHaveCount(0);

    await demoFlag(page, 'mowbiteDemoFirmware', 'older');
    await page.goto('/setup/?step=fw_link');
    const link = step(page, 'fw_link');
    await expect(link.locator('[data-firmware="older"]')).toContainText('The firmware is older than every known one. Update it through the manufacturer first.');
    await expect(link.locator('[data-blocked="FIRMWARE_OLDER"]')).toBeVisible();
    await expect(link.getByRole('button', {name: 'Start'})).toBeDisabled();
  });

  test("no second start while MowBite OS restarts, the firmware's own emergency isn't asked to be reset meanwhile", async ({page}) => {
    await demoWith(page, 'Setup', 'Os');
    await demoFlag(page, 'mowbiteDemoFirmware', 'none');
    await page.goto('/setup/?step=fw_link');
    const link = step(page, 'fw_link');
    const reset = link.getByRole('button', {name: 'Reset emergency stop'});
    const restarts = link.getByText('MowBite OS is restarting');
    const startAgain = async () => {
      await link.getByRole('button', {name: 'Start'}).click();
      const sheet = page.getByRole('dialog');
      for (const box of await sheet.getByRole('checkbox').all()) await box.check();
      await sheet.getByRole('button', {name: 'Start'}).click();
    };
    await page.waitForFunction(() => 'mowbiteDemo' in window);
    await press(page, 'FIRMWARE_INCOMPATIBLE');
    await expect(reset).toBeVisible();
    await startAgain();
    await expect(restarts).toBeVisible();
    await expect(link.getByRole('button', {name: 'Start'})).toBeDisabled({timeout: 500});
    await expect(reset).toHaveCount(0, {timeout: 500});
    await expect(link.getByText('Then tap Start again.')).toBeVisible();
    await expect(restarts).toHaveCount(0);
    await expect(link.getByRole('button', {name: 'Start'})).toBeEnabled();
  });

  test('a run that fails, the result shared as a file and a report without the device, then one more run in a row', async ({page}) => {
    test.setTimeout(240_000);
    await stepsStay(page);
    await demoWith(page, 'Setup');
    await demoFlag(page, 'mowbiteDemoFirmware', 'none');
    await demoFlag(page, 'mowbiteDemoSetupFail', 'fw_link');
    await page.goto('/setup/?step=fw_link');
    const link = step(page, 'fw_link');
    await expect(link.locator('[data-firmware-intro]')).toContainText('A run is every step of this stage in order.');
    await expect(link.locator('[data-firmware="none"]')).toContainText("MowBite OS doesn't know this firmware yet.");
    await expect(link.locator('[data-firmware="none"]')).toContainText('0 of 1 runs in a row passed');
    // the steps after it wait for it
    await toMeasure(page, 'fw_stop');
    await expect(step(page, 'fw_stop')).toContainText('Not passed yet: Link to the board');
    await toMeasure(page, 'fw_link');
    await allowBlade(page);

    // the link fails for real: the run ends, the next has to pass twice in a row
    await start(page, 'fw_link', 'Start');
    await expect(link.locator('[data-result="failed"]')).toBeVisible();
    await toMeasure(page, 'fw_release');
    const release = step(page, 'fw_release');
    await expect(release.locator('[data-firmware="none"] [data-runs]')).toHaveText('0 of 2 runs in a row passed · 1 run failed');
    // the open steps as their count and the first, the runs in the counter line and not as a value
    await expect(release.locator('[data-count]')).toContainText(/\d+ steps still open, next: Link to the board/);
    await expect(release.locator('dt', {hasText: 'Runs passed'})).toHaveCount(0);

    // the file as it is, the report names counts and firmware, never the device's checksum
    await release.locator('[data-share-result]').click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.locator('[data-share]')).toContainText('No places, no names, no passwords.');
    const report = (await sheet.locator('[data-report]').getAttribute('href'))!;
    expect(report).toMatch(/^https:\/\/github\.com\/mkaaaaaay\/mowbite-os\/issues\/new\?/);
    const words = new URL(report).searchParams.get('body')!;
    expect(words).toContain('Runs passed in a row: 0 of 2, failed: 1');
    expect(words).not.toMatch(/[0-9a-f]{32}/);
    const saved = page.waitForEvent('download');
    await sheet.getByRole('button', {name: 'Save the file'}).click();
    const file = await saved;
    expect(file.suggestedFilename()).toMatch(/^mowbite-firmware-[a-z0-9-]+-\d{4}-\d{2}-\d{2}\.json$/);
    const measured = JSON.parse(await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString()));
    expect(measured).toMatchObject({firmware_source: 'none', passed: 0, needed: 2, failed: 1, written: null});
    expect(measured.device_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(words).not.toContain(measured.device_hash);
    await sheet.getByRole('button', {name: 'Close'}).click();

    // a whole run passes: one more is needed, the way back to its first step
    await measureRun(page);
    await toMeasure(page, 'fw_release');
    // this release counts the run, it doesn't write yet: no restart
    await expect(release.locator('[data-restarts]')).toHaveCount(0);
    await release.getByRole('button', {name: 'Start'}).click();
    await expect(sheet.locator('[data-release]')).toHaveCount(0);
    await expect(sheet).toContainText('this one counts, the release comes with the last one');
    await sheet.getByRole('button', {name: 'Finish the run'}).click();
    await expect(release.locator('[data-result="again"]')).toContainText('1 of 2 runs in a row passed · 1 run failed');
    await release.locator('[data-again]').click();
    await expect(page).toHaveURL(/\?step=fw_link/);
  });

  test('a release of known firmware is named for the check it does', async ({page}) => {
    await demoWith(page, 'Setup');
    await demoFlag(page, 'mowbiteDemoFirmware', 'force');
    await page.goto('/setup/?step=fw_release');
    const release = step(page, 'fw_release');
    await expect(release.getByRole('heading', {name: 'Finish the check'})).toBeVisible();
    await expect(release.locator('[data-checks-only]')).toHaveText('Checks the run, the firmware is known already.');
  });

  test('a whole run releases the firmware after its own sheet and a restart, a start over takes it back', async ({page}) => {
    test.setTimeout(240_000);
    await stepsStay(page);
    await demoWith(page, 'Setup');
    await demoFlag(page, 'mowbiteDemoFirmware', 'none');
    await page.goto('/setup/?step=fw_link');
    await allowBlade(page);
    await measureRun(page);

    await toMeasure(page, 'fw_release');
    const release = step(page, 'fw_release');
    await expect(release.locator('[data-restarts]')).toBeVisible();
    await release.getByRole('button', {name: 'Start'}).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.locator('[data-release]')).toContainText('Releases exactly this firmware (cutter 0.6.36, chassis 0.6.34) on exactly this mower.');
    await expect(sheet.locator('[data-release]')).toContainText('It drives and mows by itself only after the safety measurement.');
    await sheet.getByRole('button', {name: 'Release the firmware'}).click();
    await expect(release.getByText('MowBite OS is restarting')).toBeVisible();
    await expect(release.getByRole('button', {name: 'Cancel'})).toHaveCount(0);
    // released: the stage is gone, the overview keeps the result to share
    const released = page.locator('[data-own="firmware"]');
    await expect(released).toContainText('Firmware released');
    await expect(released).toContainText('This firmware is measured and released on this mower.');
    await expect(page.locator('button[aria-expanded]', {hasText: 'Measure firmware'})).toHaveCount(0);
    await released.locator('[data-share-result]').click();
    const report = new URL((await page.getByRole('dialog').locator('[data-report]').getAttribute('href'))!);
    expect(report.searchParams.get('body')).toContain('- Result: released on this mower');
    await page.getByRole('dialog').getByRole('button', {name: 'Close'}).click();

    await page.getByRole('button', {name: 'Start the setup over'}).click();
    await expect(page.getByRole('dialog').locator('[data-drops-release]')).toBeVisible();
  });
});
