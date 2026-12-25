import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';

const planner = vi.hoisted(() => ({settings: {} as Record<string, unknown>}));
vi.mock('next/navigation', () => ({useRouter: () => ({})}));
vi.mock('@/lib/mowerBody', async (orig) => ({...(await orig<typeof import('@/lib/mowerBody')>()), usePlannerSettings: () => planner}));
vi.mock('@/lib/mowerOs', async (orig) => ({...(await orig<typeof import('@/lib/mowerOs')>()), usePlatform: () => 'os'}));

const {PlannerSimple} = await import('./PlannerSimple');
type Area = NonNullable<Parameters<typeof PlannerSimple>[0]['area']>;
const html = (settings: Record<string, unknown>, area?: Area) => {
  planner.settings = settings;
  return renderToStaticMarkup(createElement(PlannerSimple, {area}));
};
const headings = (settings: Record<string, unknown>, area?: Area) => [...html(settings, area).matchAll(/<h4[^>]*>(.*?)<\/h4>/g)].map((m) => m[1]);

describe("the planner's settings", () => {
  it('have a heading only over fields the planner has', () => {
    expect(headings({})).toEqual([]);
    expect(headings({fill_pattern: {value: 'lanes', settable: true, choices: ['lanes', 'concentric']}})).toEqual(['Pattern']);
  });
});

describe('the switch for a narrow strip', () => {
  const settings = {drive: {value: 'forward', settable: true, choices: ['forward', 'slope', 'reverse', 'strip']}};
  const area = (own: Area['own'], strip: Area['strip']): Area => ({own, strip, set: () => {}});
  const box = (text: string) => text.match(/<input[^>]*aria-label="Narrow strip"[^>]*>/)?.[0];

  it('is there for an area, not for all areas', () => {
    expect(headings(settings, area({}, {offer: 'yes', problem: null}))).toEqual(['Turns and distance']);
    expect(headings(settings)).toEqual([]);
    expect(html(settings)).not.toContain('Narrow strip');
  });

  it('is only there where the mower offers it, locked without its dimensions', () => {
    for (const offer of ['no', null] as const) expect(box(html(settings, area({}, {offer, problem: null})))).toBeUndefined();
    const locked = html(settings, area({}, {offer: 'sizes', problem: null}));
    expect(box(locked)).toContain('disabled');
    expect(locked).toContain('The mower dimensions are missing.');
    expect(box(html(settings, area({}, {offer: 'yes', problem: null})))).not.toContain('disabled');
  });

  it('can be switched off on a mower that no longer has it', () => {
    for (const offer of ['no', 'sizes', null] as const) {
      const said = html(settings, area({drive: 'strip'}, {offer, problem: offer && "This mower can't do this right now."}));
      expect(box(said)).toContain('checked');
      expect(box(said)).not.toContain('disabled');
      if (offer) expect(said).toContain('Nothing will be mowed here while');
    }
  });

  it('comes with the warning while the mower has not said that it looks behind itself', () => {
    expect(html(settings, area({drive: 'strip'}, {offer: 'yes', problem: null}))).toContain('Careful: the mower can&#x27;t see what&#x27;s behind it.');
  });
});
