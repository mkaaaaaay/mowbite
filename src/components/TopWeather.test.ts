import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {Weather} from '@/hooks/useWeather';
import {clock} from '@/lib/dates';

const now = vi.hoisted(() => ({path: '/', weather: null as Weather | null}));
vi.mock('next/navigation', () => ({usePathname: () => now.path}));
vi.mock('next/link', () => ({default: ({href, 'aria-label': label}: Record<string, string>) => createElement('a', {href, 'aria-label': label})}));
vi.mock('./StatusBadge', () => ({default: () => null}));
vi.mock('@/hooks/useWeather', () => ({useWeather: () => now.weather}));

const {default: TopWeather, TitleRow} = await import('./TopWeather');
const {parentTab} = await import('@/lib/tabs');
const html = (path: string, props: {back?: boolean; still?: boolean} = {}) => {
  now.path = path;
  return renderToStaticMarkup(createElement(TitleRow, props as Parameters<typeof TitleRow>[0], createElement('h1', null, 'Title')));
};

it.each([
  ['/record/', '/map'],
  ['/hand/', '/'],
  ['/setup/', '/settings'],
  ['/calibration/', '/settings'],
  ['/expert/', '/settings'],
])('the arrow by the title of %s leads to %s', (path, tab) => {
  expect(html(path, {back: true})).toContain(`<a href="${tab}" aria-label="Back">`);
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

describe('the weather by the title', () => {
  const at = 1798200000;
  const weather = {at, temp: 9, code: 3, day: true, max: 9, min: 5, raining: false, snowing: false, next: {at: at + 3 * 3600, snow: false, soon: false}} as Weather;
  beforeEach(() => void (now.weather = weather));
  afterEach(() => void (now.weather = null));

  it.each([true, false])('opens the forecast (with the arrow: %s)', (back) => {
    const row = html('/record/', {back});
    expect(row).toMatch(/<button[^>]* aria-haspopup="dialog"/);
    expect(row).toContain(`Rain from around ${clock(at + 3 * 3600)}`);
  });

  it.each([true, false])('is only said while the mower is driven by hand (with the arrow: %s)', (back) => {
    const row = html('/record/', {back, still: true});
    expect(row).not.toContain('<button');
    expect(row).toContain(`Rain from around ${clock(at + 3 * 3600)}`);
  });

  it('takes no tap while it is faded out', () => {
    expect(renderToStaticMarkup(createElement(TopWeather, {away: true}))).toMatch(/<button[^>]* inert=""/);
    expect(renderToStaticMarkup(createElement(TopWeather, {away: false}))).not.toContain('inert');
  });
});
