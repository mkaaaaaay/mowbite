import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';

const planner = vi.hoisted(() => ({settings: {} as Record<string, unknown>}));
vi.mock('next/navigation', () => ({useRouter: () => ({})}));
vi.mock('@/lib/mowerBody', async (orig) => ({...(await orig<typeof import('@/lib/mowerBody')>()), usePlannerSettings: () => planner}));
vi.mock('@/lib/mowerOs', async (orig) => ({...(await orig<typeof import('@/lib/mowerOs')>()), usePlatform: () => 'os'}));

const {PlannerSimple} = await import('./PlannerSimple');
const headings = (settings: Record<string, unknown>) => {
  planner.settings = settings;
  return [...renderToStaticMarkup(createElement(PlannerSimple, {})).matchAll(/<h4[^>]*>(.*?)<\/h4>/g)].map((m) => m[1]);
};

describe("the planner's settings", () => {
  it('have a heading only over fields the planner has', () => {
    expect(headings({})).toEqual([]);
    expect(headings({fill_pattern: {value: 'lanes', settable: true, choices: ['lanes', 'concentric']}})).toEqual(['Pattern']);
  });
});
