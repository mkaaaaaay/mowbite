import {demoFlag, demoState, demoWith, expect, test} from './app';

test('another mower at the address: nothing but the stop until the owner says it is this one', async ({page}) => {
  await demoWith(page, 'Os');
  await demoFlag(page, 'mowbiteDemoOtherMower', true);
  await page.goto('/');
  const card = page.locator('[data-other-mower]');
  await expect(card).toContainText('A different mower is now responding at this address.');
  const pause = page.getByRole('button', {name: 'Pause'});
  await expect(pause).toBeDisabled();
  await expect(page.getByRole('button', {name: /^STOP/})).toBeEnabled();
  expect(await demoState(page)).toBe('MOWING');
  await card.getByRole('button', {name: 'Yes, this is my mower'}).click();
  await expect(card).toHaveCount(0);
  await pause.click();
  await expect.poll(() => demoState(page)).toBe('PAUSED');
});
