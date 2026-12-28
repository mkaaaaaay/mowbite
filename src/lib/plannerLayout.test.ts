import {describe, expect, it} from 'vitest';
import type {PlannerSetting} from './mowerBody';
import {expertKeys, fieldOf, FIELDS, noStyles, styleOf} from './plannerFields';
import {layoutOf} from './plannerLayout';
import {areasWith, ownSettings} from './plannerOwn';

const setting = (value: unknown, more: Partial<PlannerSetting> = {}): PlannerSetting => ({value, default: value, stored: false, type: typeof value, settable: true, ...more});
const PICKS = {ignored: 'auto_layout picks it'};
const WITHOUT = {ignored: 'the lines are planned without it'};
const COVERS = ['perimeter_passes', 'overlap'];
const before = {
  perimeter_passes: setting(2, {auto_value: -1}),
  overlap: setting(0.2),
  turn_on_spot: setting(false),
  lane_order: setting('skip'),
  headland_turns: setting(false),
};
// picked for every area, for some, for none (planned as set)
const everywhere = {
  ...before,
  auto_layout: setting(true, {covers: COVERS}),
  perimeter_passes: setting(2, {auto_value: -1, ...PICKS}),
  overlap: setting(0.2, PICKS),
  headland_turns: setting(false, WITHOUT),
};
const some = {...before, auto_layout: setting(true, {covers: COVERS})};
const none = {...before, auto_layout: setting(true, {covers: COVERS, ignored: 'planned as set: no body to check'})};
const seen = (l: ReturnType<typeof layoutOf>) => [l.works, l.any, l.everywhere, l.refused];

describe('what the planner picks itself', () => {
  it('is nothing with a planner without auto_layout, whatever it goes without', () => {
    const l = layoutOf({...before, overlap: setting(0.2, WITHOUT)}, false, ['overlap']);
    expect(seen(l)).toEqual([false, false, true, false]);
    expect([l.covers('overlap'), l.unused('overlap'), l.picks('overlap')]).toEqual([false, false, false]);
  });

  it('is what it says for all areas while the area has no plan', () => {
    expect(seen(layoutOf(everywhere, true))).toEqual([true, true, true, false]);
    expect(seen(layoutOf(some, true))).toEqual([true, false, false, false]);
    expect(seen(layoutOf(none, true))).toEqual([false, false, false, false]);
    // switched off, the answer still from before
    expect(layoutOf(everywhere, false).any).toBe(false);
  });

  it('goes by the plan of an area where there is one', () => {
    expect(layoutOf(some, true, COVERS).picks('perimeter_passes')).toBe(true);
    const asSet = layoutOf(everywhere, true, ['auto_layout']);
    expect([asSet.any, asSet.refused, asSet.unused('headland_turns')]).toEqual([false, true, false]);
    // not said while it's off or counts nowhere
    expect(layoutOf(everywhere, false, ['auto_layout']).refused).toBe(false);
    expect(layoutOf(none, true, ['auto_layout']).refused).toBe(false);
  });

  it('picks for every area too while a narrow strip alone goes by the overlap', () => {
    const covers = [...COVERS, 'lane_spacing_mode'];
    const strip = {...everywhere, auto_layout: setting(true, {covers}), lane_spacing_mode: setting('fixed', PICKS), overlap: setting(0.2)};
    expect(seen(layoutOf(strip, true))).toEqual([true, true, true, false]);
    expect(layoutOf(strip, true).unused('overlap')).toBe(false);
    expect(layoutOf({...strip, lane_spacing_mode: setting('fixed')}, true).everywhere).toBe(false);
  });

  it('picks nothing where the plan goes without it, and what that plan goes without besides is gone', () => {
    const strip = layoutOf(everywhere, true, ['auto_layout', 'perimeter_passes', 'lane_order']);
    expect(['perimeter_passes', 'overlap'].map(strip.picks)).toEqual([false, false]);
    expect(['perimeter_passes', 'lane_order', 'overlap'].map(strip.gone)).toEqual([true, true, false]);
    const picked = layoutOf(everywhere, true, [...COVERS, 'lane_order']);
    expect(['perimeter_passes', 'lane_order'].map(picked.gone)).toEqual([false, true]);
    expect(layoutOf(everywhere, true).gone('lane_order')).toBe(false);
  });

  it('takes the list from the planner, a setting it names counts too', () => {
    const more = {...everywhere, auto_layout: setting(true, {covers: [...COVERS, 'edge_margin']}), edge_margin: setting(0.1)};
    const l = layoutOf(more, true);
    expect([l.covers('edge_margin'), l.picks('edge_margin'), l.everywhere]).toEqual([true, false, false]);
  });
});

describe('names with such a planner', () => {
  it('has turning on the spot and the lane order in place of the styles, only while clean stripes change nothing', () => {
    expect([before, everywhere, some, none].map((all) => noStyles(all))).toEqual([false, true, false, false]);
    expect(fieldOf('turn_on_spot', everywhere)?.label).toBe('Turn on the spot');
    expect(fieldOf('lane_order', everywhere)?.choices).toEqual({snake: 'Lane by lane', skip: 'Skip lanes'});
    expect(fieldOf('split_zones', everywhere)?.help).toContain('(not with crosshatch or rings)');
    for (const all of [before, some, none]) {
      expect(fieldOf('turn_on_spot', all)?.label).toBe('Turning');
      expect(fieldOf('lane_order', all)).toBe(FIELDS.lane_order);
      expect(fieldOf('split_zones', all)).toBe(FIELDS.split_zones);
    }
  });

  it('has the tightest turn radius, and what it takes when it picks the spacing', () => {
    for (const all of [everywhere, some, none]) {
      expect(fieldOf('turn_radius', all)?.label).toBe('Tightest turn radius');
      expect(fieldOf('lane_spacing_min', all)?.help).toContain('never closer together');
      expect(fieldOf('lane_spacing_max', all)?.help).toContain('it uses this spacing');
      expect(fieldOf('lane_spacing_max', all)?.label).toBe('Spacing up to');
    }
    for (const k of ['turn_radius', 'lane_spacing_min', 'lane_spacing_max']) expect(fieldOf(k, before)).toBe(FIELDS[k]);
  });

  it('tells the styles apart by what counts', () => {
    const split = {...everywhere, headland_turns: setting(false), turn_on_spot: setting(true), lane_order: setting('skip', WITHOUT)};
    expect(styleOf(split)).toBe('quick');
    expect(styleOf({...before, turn_on_spot: setting(true)})).toBeNull();
  });

  it('has neither its switch nor backing out of tight corners in the list for experts', () => {
    const all = {...everywhere, back_out_corners: setting(false), lane_spacing_max: setting(0.15)};
    expect(expertKeys(all, true).keys).toEqual(['lane_spacing_max']);
  });

  it('has the lane order in the list for experts only where the menu has no row for it', () => {
    for (const all of [before, some, none]) expect(expertKeys(all, true).keys).toEqual(['lane_order']);
    expect(expertKeys(everywhere, true).keys).toEqual([]);
  });
});

describe("an area's own values with it", () => {
  const own = {perimeter_passes: 4, turn_on_spot: true, lane_order: 'snake'};
  const said = (all: Record<string, PlannerSetting>, noEffect?: string[]) =>
    ownSettings(own, {}, all, true, layoutOf(all, all.auto_layout?.value === true, noEffect)).map((o) => `${o.label}: ${o.value}${o.idle ? ` (${o.idle})` : ''}`);

  it("are listed as not used where the planner picks", () => {
    expect(said(before)).toEqual(['Outline passes: 4', 'Turning: On the spot', 'Lane order: Neighbor after neighbor']);
    expect(said(everywhere)).toEqual(['Outline passes: 4 (currently not used)', 'Turn on the spot: More often', 'Lane order: Lane by lane']);
    expect(said(everywhere, ['auto_layout'])).toEqual(['Outline passes: 4', 'Turn on the spot: More often', 'Lane order: Lane by lane']);
    expect(said(some, [...COVERS, 'lane_order'])).toEqual([
      'Outline passes: 4 (currently not used)',
      'Turning: On the spot',
      'Lane order: Neighbor after neighbor (currently not used)',
    ]);
  });

  it("are OpenMower's of the area too", () => {
    const idle = (all: Record<string, PlannerSetting>) => ownSettings({}, {outline_count: 3}, all, true, layoutOf(all, true)).map((o) => o.idle);
    expect(idle(everywhere)).toEqual(['currently not used']);
    expect(idle(some)).toEqual([null]);
  });

  it('are named under the setting for all areas like its choices', () => {
    const map = {docking_stations: [], areas: [{id: 'a', outline: [], properties: {name: 'Front', type: 'mow', planner: {turn_on_spot: true}}}]} as unknown as Parameters<typeof areasWith>[0];
    expect(areasWith(map, 'turn_on_spot', everywhere).map((a) => a.value)).toEqual(['More often']);
    expect(areasWith(map, 'turn_on_spot', before).map((a) => a.value)).toEqual(['On the spot']);
  });
});
