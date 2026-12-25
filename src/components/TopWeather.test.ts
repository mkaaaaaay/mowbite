import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';

const now = vi.hoisted(() => ({path: '/'}));
vi.mock('next/navigation', () => ({usePathname: () => now.path}));
vi.mock('next/link', () => ({default: ({href, 'aria-label': label}: Record<string, string>) => createElement('a', {href, 'aria-label': label})}));
vi.mock('./StatusBadge', () => ({default: () => null}));
vi.mock('@/hooks/useWeather', () => ({useWeather: () => null}));

const {TitleRow} = await import('./TopWeather');
const {parentTab} = await import('@/lib/tabs');
const html = (path: string, back?: boolean) => {
  now.path = path;
  return renderToStaticMarkup(createElement(TitleRow, {back} as Parameters<typeof TitleRow>[0], createElement('h1', null, 'Title')));
};

it.each([
  ['/record/', '/map'],
  ['/hand/', '/'],
  ['/setup/', '/settings'],
  ['/calibration/', '/settings'],
  ['/expert/', '/settings'],
])('the arrow by the title of %s leads to %s', (path, tab) => {
  expect(html(path, true)).toContain(`<a href="${tab}" aria-label="Back">`);
  expect(html(path)).not.toContain('<a');
});

it('each page with an app title and no tab of its own belongs to one', () => {
  const app = new URL('../app/', import.meta.url);
  const titled = readdirSync(app).filter((d) => {
    const page = new URL(`${d}/page.tsx`, app);
    return existsSync(page) && /<TitleRow back/.test(readFileSync(page, 'utf8'));
  });
  expect(titled.sort()).toEqual(['calibration', 'expert', 'hand', 'record', 'setup']);
  for (const d of titled) expect(parentTab(`/${d}`)).toBeDefined();
});
