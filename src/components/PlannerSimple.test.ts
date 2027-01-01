import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {MapArea} from '@/hooks/useMowerMap';
import {demoPlanner} from '@/lib/demo/planner';
import {RPC} from '@/lib/openmower';

const planner = vi.hoisted(() => ({settings: {} as Record<string, unknown>}));
const mower = vi.hoisted(() => ({platform: 'os' as 'os' | 'om' | null}));
vi.mock('next/navigation', () => ({useRouter: () => ({})}));
vi.mock('@/lib/mowerBody', async (orig) => ({...(await orig<typeof import('@/lib/mowerBody')>()), usePlannerSettings: () => planner}));
vi.mock('@/lib/mowerOs', async (orig) => ({...(await orig<typeof import('@/lib/mowerOs')>()), usePlatform: () => mower.platform}));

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
  const area = (own: Area['own'], strip: Area['strip']): Area => ({id: 'a', own, strip, set: () => {}});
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

describe('backing out of dead ends', () => {
  const back = (value: boolean, ignored?: string) => html({back_out: {value, settable: true, ...(ignored && {ignored})}});
  const note = 'it backs out.';
  const runs = `${note} The blade keeps running.`;
  afterEach(() => void (mower.platform = 'os'));

  it('says that the blade keeps running, also before the mower is known', () => {
    for (const platform of ['om', null] as const) {
      mower.platform = platform;
      expect(back(true)).toContain(runs);
      expect(back(false)).not.toContain(note);
      expect(back(true, "OpenMower's FTC drives forwards only")).not.toContain(note);
    }
  });

  it('says nothing of the blade on MowBite OS', () => {
    expect(back(true)).toContain(note);
    expect(back(true)).not.toContain('The blade keeps running');
  });
});

describe('the passes and the lane spacing picked by the planner', () => {
  const demo = (flags: string[], stored: Record<string, unknown> = {}, areas: Record<string, unknown>[] = [{}]) => {
    vi.stubGlobal('window', Object.fromEntries([...flags.map((f) => [`mowbiteDemo${f}`, true]), ['mowbiteDemoPlannerSet', stored]]));
    const map = areas.map((own, i) => ({id: String(i), outline: [], properties: {type: 'mow', name: `Area ${i}`, planner: own}})) as unknown as MapArea[];
    const {methods} = demoPlanner(() => false, () => ({paths: []}), () => map);
    const {settings} = (methods[RPC.plannerSettings] as () => {settings: Record<string, unknown>})();
    vi.unstubAllGlobals();
    return settings;
  };
  const text = (settings: Record<string, unknown>, area?: Partial<Area>) =>
    html(settings, area && {id: 'a', own: {}, set: () => {}, ...area})
      .replace(/<button[^>]*aria-label="More info"[^>]*>.*?<\/button>/g, '')
      .replace(/<(input|button)[^>]*>/g, (t) => (t.startsWith('<input') && t.includes('inputMode') ? '[field]' : ' '))
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .replaceAll('&#x27;', "'")
      .replaceAll('&quot;', '"');
  // a setting's row, up to the next one
  const row = (said: string, name: string, next: string) => said.slice(said.indexOf(` ${name} `), said.indexOf(` ${next} `, said.indexOf(` ${name} `)));
  const chosen = {lane_spacing: 0.153, perimeter_passes: 3, mode: 'fixed'};
  const COVERS = ['perimeter_passes', 'obstacle_passes', 'overlap', 'lane_spacing_mode'];
  // with an area that goes by what's set, next to those it's picked for
  const partly = (stored: Record<string, unknown>) => {
    const settings = demo(['Layout'], stored) as Record<string, {covers?: string[]}>;
    return {...settings, ...Object.fromEntries(settings.auto_layout.covers!.map((k) => [k, {...settings[k], ignored: undefined}]))};
  };

  it('changes nothing with a planner that has no auto_layout', () => {
    const said = text(demo(['PlannerFull']));
    expect(headings(demo(['PlannerFull']))[1]).toBe('Style');
    expect(said).toContain('2 outline passes');
    expect(said).not.toMatch(/Passes and lane spacing|Picked by the planner\.|Turn on the spot/);
    expect(said).toContain(' Turn radius ');
    expect(text(demo(['PlannerFull'], {lane_spacing_mode: 'auto'}))).toContain('As wide as possible without leaving grass standing.');
  });

  it('has them without a field, the values set are kept', () => {
    const settings = demo(['Layout'], {perimeter_passes: 2});
    const said = text(settings);
    expect(headings(settings)[1]).toBe('Passes and turns');
    expect(said).toContain('passes and spacing picked by the planner');
    expect(said).toContain("Your own values aren't currently used, but they stay saved.");
    expect(row(said, 'Outline passes', 'Passes around obstacles')).toContain('Picked by the planner. Your value 2 stays saved.');
    expect(row(said, 'Outline passes', 'Passes around obstacles')).not.toContain('[field]');
    expect(row(said, 'Passes around obstacles', 'Direction of the passes')).toMatch(/Picked by the planner\.$/);
    expect(said).not.toMatch(/Quick|Clean stripes| Turning /);
  });

  it('has the lane order beside them for all areas, and turning on the spot once, among the turns', () => {
    const settings = demo(['Layout']);
    const said = text(settings);
    expect(row(said, 'Lane order', 'Pattern')).toContain('Skips lanes at first and mows them later.');
    expect(text(demo(['Layout'], {lane_order: 'snake'}))).toContain('Usually gives even stripes.');
    expect(said.split(' Turn on the spot ')).toHaveLength(2);
    expect(said.indexOf(' Turn on the spot ')).toBeGreaterThan(said.indexOf(' Turns '));
    expect(text(settings, {})).not.toContain(' Lane order ');
    expect(text(settings, {})).toContain(' Turn on the spot ');
  });

  // what no lines of its own are laid for: a narrow strip in one area, slic3r everywhere
  const STRIP = {drive: 'strip'};
  const SLIC3R = {planner: 'slic3r'};

  it('has no lane order while every area is mowed in rings or a narrow strip, or next to the styles', () => {
    const rings = {fill_pattern: 'concentric'};
    expect(text(demo(['Layout'], rings))).not.toContain(' Lane order ');
    expect(text(demo(['Layout'], rings, [{}, {fill_pattern: 'lanes'}]))).toContain(' Lane order ');
    for (const settings of [demo(['PlannerFull']), demo(['Layout'], {}, [STRIP])]) expect(text(settings)).not.toContain(' Lane order ');
  });

  it('has parts with their own direction only with a planner that goes by them', () => {
    const parts = (settings: Record<string, unknown>) => row(text(settings), 'Parts with their own direction', 'Edge');
    expect(parts(demo(['PlannerFull'], {split_zones: true}))).toContain('gets lanes in its own direction');
    expect(parts(demo(['PlannerFull'], {split_zones: true, headland_turns: true}))).toContain('No effect with crosshatch, rings or clean stripes.');
    expect(text(demo(['Layout'], {split_zones: true}))).not.toContain('Parts with their own direction');
  });

  it("says that an area's own values take priority except for what it picks, only while it picks", () => {
    expect(text(demo(['Layout']))).toContain("An area's own values take priority, except for what the planner picks.");
    for (const settings of [demo(['PlannerFull']), demo(['Layout'], {auto_layout: false}), demo(['Layout'], {}, [STRIP])])
      expect(text(settings)).toContain("An area's own values take priority there.");
  });

  it('has the fields back once they are set by hand', () => {
    const said = text(demo(['Layout'], {perimeter_passes: 2, auto_layout: false}));
    expect(said).toContain("Your values below and each area's own values apply.");
    expect(row(said, 'Outline passes', 'Passes around obstacles')).toContain('[field]');
    expect(said).not.toContain('Picked by the planner.');
    expect(said).toContain(' Tightest turn radius ');
    expect(text(demo(['Layout'], {lane_spacing_mode: 'auto', auto_layout: false}))).toContain('The widest spacing allowed.');
  });

  it('keeps the fields where not every area goes, without styles', () => {
    const settings = partly({});
    const said = text(settings);
    expect(headings(settings)[1]).toBe('Passes and turns');
    expect(said).toContain('lane spacing where it can. Otherwise, your values apply.');
    const passes = row(said, 'Outline passes', 'Passes around obstacles');
    expect(passes).toContain('[field]');
    expect(passes).toContain('This setting applies to the other areas.');
  });

  it('says nothing of it where it counts for no area', () => {
    for (const settings of [demo(['Layout'], SLIC3R), demo(['Layout'], {}, [STRIP])]) {
      expect(text(settings)).not.toMatch(/ Passes and lane spacing | Picked by the planner\./);
      expect(text(settings)).not.toContain('Gentle on the lawn');
    }
  });

  it('picks with every pattern, without the sizes and without the body check too', () => {
    for (const stored of [{fill_pattern: 'concentric'}, {fill_pattern: 'crosshatch'}, {robot_width: null}, {body_fit: false}])
      expect(headings(demo(['Layout'], stored))[1]).toBe('Passes and turns');
  });

  it("shows an area what its plan was planned with, its own value isn't used", () => {
    const settings = demo(['Layout']);
    const said = text(settings, {own: {perimeter_passes: 4}, planned: chosen, noEffect: COVERS});
    expect(said).toContain('Outline passes: 4 (currently not used)');
    expect(said).toContain('You can change that under "Planner for all areas".');
    expect(said).toContain('Picked by the planner (3 here). Your value 4 is currently not used, but it stays saved.');
    expect(said).toContain('Picked by the planner (15.3 cm here).');
    // no plan yet
    const waiting = text(settings, {own: {perimeter_passes: 4}, planned: chosen});
    expect(waiting).toContain('Picked by the planner. Your value 4 stays saved.');
    expect(waiting).not.toContain('here)');
  });

  it('says of an area without a plan yet that it picks where it can, while others are planned as set', () => {
    const mixed = partly({perimeter_passes: 4});
    const said = text(mixed, {});
    expect(said).toContain('and lane spacing where it can. Otherwise, your values apply.');
    expect(said).not.toContain('Picked by the planner');
    const planned = text(mixed, {noEffect: COVERS});
    expect(planned).not.toContain('where it can');
    expect(planned).toContain('Picked by the planner.');
  });

  it('has only the overlap for a narrow strip', () => {
    const settings = demo(['Layout', 'Os'], {lane_spacing_mode: 'auto'}, [{}, STRIP]);
    expect(text(settings)).toContain("Your own values aren't currently used, but they stay saved.");
    const said = text(settings, {own: STRIP, noEffect: ['auto_layout', ...COVERS.filter((k) => k !== 'overlap')]});
    expect(said).not.toMatch(/Picked by the planner|The planner picks|can't pick|Outline passes (?!first)|Passes around obstacles/);
    expect(row(said, 'Lane spacing', 'Direction')).toMatch(/^ Lane spacing \[field\] ?cm Smaller overlaps more/);
  });

  it("shows OpenMower's passes of the area as not used, with the way to remove them", () => {
    const said = text(demo(['Layout']), {openmower: {outline_count: 5}, dropOpenMower: () => {}, planned: chosen, noEffect: COVERS});
    expect(said).toContain('Your value 5 is currently not used, but it stays saved. remove');
  });

  it("has an area's fields where the planner can't pick there", () => {
    const said = text(demo(['Layout']), {own: {perimeter_passes: 4}, planned: chosen, noEffect: ['auto_layout']});
    expect(said).toContain("The planner can't pick the passes and lane spacing here. The values below apply.");
    expect(row(said, 'Outline passes', 'Passes around obstacles')).toContain('[field]');
    expect(said).not.toContain('currently not used');
  });
});
