import {join} from 'node:path';
import {demoFlag, demoWith, expect, SIM, test} from './app';

const BEEP = join(__dirname, 'fixtures', 'beep.mp3');

// the sounds of a mower with MowBite OS and a speaker: the demo is an OpenMower and has none until a test switches them on
test.describe('sounds', () => {
  test.skip(SIM, 'the demo mower only');

  test("not on a mower without them, OpenMower's own in their place", async ({page}) => {
    await page.goto('/settings/');
    await expect(page.locator('#update')).toBeVisible();
    await expect(page.locator('#sounds [data-om-sounds]')).toHaveCount(1);
    await expect(page.locator('#sounds [data-sound]')).toHaveCount(0);
  });

  test('a quiet time of its own, quieter or silent, the warnings as loud as usual or not, the hours of the lights taken over', async ({page}) => {
    await demoWith(page, 'Sounds', 'Lights');
    await page.goto('/settings/');
    const group = page.locator('#sounds');
    const title = group.locator('summary').first();
    await expect(title).toContainText('Volume, listen to each sound');
    await title.click();
    const quiet = group.locator('#sounds-quiet');
    await expect(quiet).toContainText('It plays around the clock at the volume above.');
    // the lights have none yet
    const same = quiet.getByRole('button', {name: 'Same times as the lights'});
    await expect(same).toHaveCount(0);

    const lights = page.locator('#lights');
    await lights.locator('summary').first().click();
    const lightQuiet = lights.locator('#lights-quiet');
    await lightQuiet.getByRole('group', {name: 'When'}).getByRole('button', {name: 'At night'}).click();
    await lightQuiet.getByRole('button', {name: 'Save', exact: true}).click();
    await expect(lightQuiet).toContainText('Saved on the mower.');

    // taken over into the draft, not saved yet
    await same.click();
    const when = quiet.getByRole('group', {name: 'When'});
    await expect(when.getByRole('button', {name: 'At night'})).toHaveAttribute('aria-pressed', 'true');
    await expect(same).toHaveCount(0);
    await expect(quiet.getByRole('button', {name: 'Save', exact: true})).toBeEnabled();

    await expect(quiet.getByLabel('30 % of the usual volume')).toHaveCount(1);
    await quiet.getByRole('group', {name: 'Sound then'}).getByRole('button', {name: 'Silent'}).click();
    await expect(quiet.getByLabel(/of the usual volume/)).toHaveCount(0);
    await expect(quiet).toContainText('stay as loud as usual');
    const warnings = quiet.getByRole('group', {name: 'Warnings'});
    await warnings.getByRole('button', {name: 'Like the other sounds'}).click();
    await expect(quiet).toContainText("Then you won't hear the emergency stop sound and the start announcement either.");
    await quiet.getByRole('group', {name: 'Sound then'}).getByRole('button', {name: 'Quieter'}).click();
    await expect(quiet).toContainText('Then the emergency stop sound and the start announcement are quieter too.');
    await quiet.getByRole('group', {name: 'Applies'}).getByRole('button', {name: 'Always'}).click();
    await expect(quiet).toContainText("It's harder to hear it coming then.");
    await quiet.getByRole('button', {name: 'Save', exact: true}).click();
    await expect(quiet).toContainText('Saved on the mower.');
    await expect(warnings.getByRole('button', {name: 'Like the other sounds'})).toHaveAttribute('aria-pressed', 'true');
    await expect(quiet.getByText(/^(Now · until|From) .*\d\d:\d\d$/)).toBeVisible();
    await expect(title).toContainText(/Quiet time (now, until|from) /);
  });

  test('each situation to listen to, one without a sound, the volume', async ({page}) => {
    await demoWith(page, 'Sounds');
    await page.goto('/settings/');
    const group = page.locator('#sounds');
    await group.locator('summary').first().click();
    await expect(group.locator('[data-sound]')).toHaveCount(5);
    await expect(page.locator('[data-om-sounds]')).toHaveCount(0);

    const start = group.locator('[data-sound="MOWING_START"]');
    await expect(start).toContainText('Mowing starts');
    await expect(start).toContainText('from the manufacturer');
    await expect(start).not.toContainText('STATE MOWING');
    await start.getByRole('button', {name: 'Listen'}).click();
    await expect(start).toContainText('Plays on the mower (2 s).');

    const backwards = group.locator('[data-sound="BACKWARDS_START"]');
    await expect(backwards).toContainText('Driving backward');
    await expect(backwards).toContainText('from MowBite OS');

    const home = group.locator('[data-sound="DOCKING_START"]');
    await expect(home).toContainText('No sound');
    await expect(home.getByRole('button', {name: 'Listen'})).toHaveCount(0);

    const slider = group.getByRole('slider', {name: /^Volume/});
    await slider.fill('0');
    await expect(group).toContainText('Volume 0 %');
    await expect(group).toContainText('not even for an emergency stop');

    // talking through the mower has a volume of its own (api 108)
    const talk = group.getByRole('slider', {name: /^Talk volume/});
    await expect(talk).toHaveValue('80');
    await talk.fill('30');
    await talk.blur();
    await expect(group).toContainText('Talk volume 30 %');
    await expect(group).toContainText('Volume 0 %');
  });

  test('an own sound uploaded and the manufacturer\'s back, one too large and one the mower turns down', async ({page}) => {
    await demoWith(page, 'Sounds');
    await page.goto('/settings/');
    const group = page.locator('#sounds');
    await group.locator('summary').first().click();
    const start = group.locator('[data-sound="MOWING_START"]');
    const choose = async (file: string | {name: string; mimeType: string; buffer: Buffer}) => {
      const picked = page.waitForEvent('filechooser');
      await start.getByRole('button', {name: 'Choose your own sound'}).click();
      await (await picked).setFiles(file);
    };

    // larger than 2 MB: turned down before anything is sent
    await choose({name: 'big.mp3', mimeType: 'audio/mpeg', buffer: Buffer.alloc(2 * 1024 * 1024 + 1)});
    await expect(start).toContainText('Sound not uploaded: the file is larger than 2 MB');
    await expect(start).toContainText('from the manufacturer');

    await page.evaluate(() => ((window as {mowbiteDemoSoundRefuse?: string}).mowbiteDemoSoundRefuse = 'NO_SPACE'));
    await choose(BEEP);
    await expect(start).toContainText('Sound not uploaded: no space left on the mower');
    await expect(start).toContainText('from the manufacturer');

    await page.evaluate(() => delete (window as {mowbiteDemoSoundRefuse?: string}).mowbiteDemoSoundRefuse);
    await choose(BEEP);
    await expect(start).toContainText('Uploaded');
    await expect(start).toContainText('your own');

    await start.getByRole('button', {name: 'Original sound'}).click();
    await page.waitForTimeout(700);
    await start.getByRole('button', {name: 'Really delete your own sound?'}).click();
    await expect(start).toContainText('from the manufacturer');
    await expect(start.getByRole('button', {name: 'Original sound'})).toHaveCount(0);
  });
  test('a speaker the owner fits: asked first, no saves at once, yes through a step with the warning and the test tone', async ({page}) => {
    await demoWith(page, 'Sounds');
    await demoFlag(page, 'mowbiteDemoSpeaker', 'unset');
    await page.goto('/settings/');
    const group = page.locator('#sounds');
    const title = group.locator('summary').first();
    await title.click();
    const card = group.locator('[data-speaker]');
    await expect(card).toContainText('Have you fitted a speaker?');
    await expect(title).toContainText('Speaker: not answered yet');
    // nothing to listen to while MowBite OS plays nothing, the quiet time stays
    await expect(group.locator('[data-sound]')).toHaveCount(0);
    await expect(group.locator('#sounds-quiet')).toBeVisible();

    await card.getByRole('button', {name: 'No', exact: true}).click();
    await expect(card).toContainText('No speaker fitted, so MowBite OS plays no sounds.');
    await expect(title).toContainText('No speaker fitted');

    await card.getByRole('button', {name: 'I fitted a speaker'}).click();
    await expect(card).toHaveAttribute('data-speaker', 'yes');
    await expect(card).toContainText('They stay off, and you can only change this answer after a later update of MowBite OS.');
    await card.getByRole('button', {name: 'Cancel'}).click();
    await expect(card).toHaveAttribute('data-speaker', 'absent');

    await card.getByRole('button', {name: 'I fitted a speaker'}).click();
    await card.getByRole('button', {name: 'Play the test tone'}).click();
    await expect(card).toContainText(/The test tone played at \d+ % volume\./);
    await card.getByRole('button', {name: 'Save: speaker fitted'}).click();
    await expect(card).toHaveAttribute('data-speaker', 'present');
    await expect(card).toContainText('Saved. The mower now copies the sounds to the speaker');
    await expect(group.locator('[data-sound]').first()).toBeVisible();
    await expect(title).toContainText('Volume, listen to each sound');
    // no way back to no speaker before MowBite OS gives the board's own sounds back
    await expect(card.getByRole('button', {name: 'The mower no longer has a speaker'})).toHaveCount(0);
  });

  test('from api 92 the answer can be taken back: the board gets its own sounds again, no quiet time without a speaker', async ({page}) => {
    await demoWith(page, 'Sounds');
    await demoFlag(page, 'mowbiteDemoSpeaker', 'absent');
    await demoFlag(page, 'mowbiteDemoBoardSounds', 'own');
    await page.goto('/settings/');
    const group = page.locator('#sounds');
    await group.locator('summary').first().click();
    const card = group.locator('[data-speaker]');
    await expect(card).toHaveAttribute('data-speaker', 'absent');
    // MowBite OS plays nothing and the login doesn't wait for the quiet time any more
    await expect(group.locator('#sounds-quiet')).toHaveCount(0);
    await expect(card).not.toContainText("The board's own sounds come back");

    await card.getByRole('button', {name: 'I fitted a speaker'}).click();
    await expect(card).toContainText("With a speaker, MowBite OS plays all sounds and turns off the board's own sounds. They come back if you say later that there is no speaker.");
    await card.getByRole('button', {name: 'Save: speaker fitted'}).click();
    await expect(card).toHaveAttribute('data-speaker', 'present');
    await expect(group.locator('#sounds-quiet')).toBeVisible();

    // two taps, a slip of the finger doesn't turn every sound of MowBite OS off
    const off = card.locator('[data-speaker-off]');
    await expect(off).toHaveText('The mower no longer has a speaker');
    await off.click();
    await expect(off).toHaveText('Really save: no speaker?');
    await expect(card).toHaveAttribute('data-speaker', 'present');
    await page.waitForTimeout(700);
    await off.click();
    await expect(card).toHaveAttribute('data-speaker', 'absent');
    await expect(card).toContainText("The board's own sounds come back as soon as the mower stands still with the blade off.");
    await expect(group.locator('[data-sound]')).toHaveCount(0);
  });

  test('no question where MowBite OS knows its speaker', async ({page}) => {
    await demoWith(page, 'Sounds');
    await page.goto('/settings/');
    const group = page.locator('#sounds');
    await group.locator('summary').first().click();
    await expect(group.locator('[data-sound]').first()).toBeVisible();
    await expect(group.locator('[data-speaker]')).toHaveCount(0);
  });
});
