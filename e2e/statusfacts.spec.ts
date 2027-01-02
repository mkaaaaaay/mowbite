import type {Page} from '@playwright/test';
import {demoAction, demoDocked, demoEmergency, expect, test} from './app';

// the values of the overview's status card: what's cut short in them, by its text
const cut = (page: Page) =>
  page.locator('[data-fit]').evaluate((block) =>
    [...block.querySelectorAll('span:not([aria-hidden]), strong')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
  );
const rows = (page: Page) => page.locator('[data-fit]').evaluate((block) => new Set([...block.querySelectorAll(':scope div > div > span:first-child')].map((e) => Math.round(e.getBoundingClientRect().top))).size);

// a phone's own text size: the text drawn bigger than its styles say
const bigger = (page: Page, by: number) =>
  page.evaluate((by) => {
    const all = [...document.querySelectorAll<HTMLElement>('[data-fit], [data-fit] *')];
    const sizes = all.map((e) => parseFloat(getComputedStyle(e).fontSize));
    all.forEach((e, i) => (e.style.fontSize = `${sizes[i] * by}px`));
  }, by);

for (const locale of ['en-US', 'de-DE'])
  test.describe(locale, () => {
    test.use({locale});

    test('a small phone keeps two columns, nothing in them cut short', async ({page, isMobile}) => {
      test.skip(!isMobile, 'a phone');
      await page.setViewportSize({width: 360, height: 740});
      await page.goto('/');
      const block = page.locator('[data-fit]');
      await expect(block).toHaveAttribute('data-fit', 'tight');
      await expect(block.locator('small')).toHaveCount(1);
      expect(await cut(page)).toEqual([]);
      expect(await rows(page)).toBeLessThanOrEqual(5);
      await demoEmergency(page);
      await expect(page.locator('[data-fit]')).toHaveAttribute('data-fit', 'tight');
      expect(await cut(page)).toEqual([]);
      await demoAction(page, 'mower_logic/reset_emergency');
      await demoDocked(page);
      expect(await cut(page)).toEqual([]);
    });

    test('text a phone draws bigger lays the values out tight, the usual size as before', async ({page, isMobile}) => {
      test.skip(!isMobile, 'a phone');
      // (a browser that draws whole pixels only has wider digits, 412 is too close to the edge there)
      await page.setViewportSize({width: 430, height: 839});
      await page.goto('/');
      const block = page.locator('[data-fit]');
      await expect(block).toHaveAttribute('data-fit', 'full');
      const usual = await rows(page);
      await bigger(page, 1.3);
      await expect(block).toHaveAttribute('data-fit', 'tight');
      // what came with the other layout too
      await page.locator('[data-fit]').evaluate((b) => b.querySelectorAll<HTMLElement>('span, strong, small').forEach((e) => (e.style.fontSize = e.tagName === 'SPAN' ? '15.6px' : '16.9px')));
      expect(await cut(page)).toEqual([]);
      expect(await rows(page)).toBeLessThanOrEqual(usual);
    });

    test('a very small phone has one to a row', async ({page, isMobile}) => {
      test.skip(!isMobile, 'a phone');
      await page.setViewportSize({width: 280, height: 653});
      await page.goto('/');
      await expect(page.locator('[data-fit]')).toHaveAttribute('data-fit', 'narrow');
      expect(await cut(page)).toEqual([]);
    });
  });
