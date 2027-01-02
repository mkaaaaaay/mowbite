import type {Page} from '@playwright/test';
import {demoFlag, demoFlagNow, demoWith} from './app';

// the firmware of a Tron's boards among the updates, for its tests
export const PATH = '/settings/#update';
export const NOT_YET = "The mower won't drive again until the new firmware has been tested.";

export async function open(page: Page, flag: true | string, path = PATH) {
  await demoWith(page, 'Os', 'Updates');
  await demoFlag(page, 'mowbiteDemoPlatform', 'airseekers_tron');
  await demoFlag(page, 'mowbiteDemoBoardFirmware', flag);
  await page.goto(path);
}
export const card = (page: Page) => page.locator('#update [data-part="firmware"]');
export const run = (page: Page) => page.locator('[data-update="firmware"]');
export const lock = (page: Page) => page.locator('[data-firmware-lock]');
export const step = (page: Page, key: string) => run(page).locator(`[data-step="${key}"]`);
export const button = (page: Page, name: string) => page.locator('#update').getByRole('button', {name, exact: true});
export const stay = (page: Page, phase: string | null) => demoFlagNow(page, 'mowbiteDemoBoardFirmwareStay', phase);
// from the card through its question
export async function write(page: Page) {
  await card(page).getByRole('button', {name: 'Update', exact: true}).click();
  await card(page).getByRole('button', {name: 'Update', exact: true}).click();
}
