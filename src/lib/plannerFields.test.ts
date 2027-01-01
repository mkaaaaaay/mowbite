import {describe, expect, it} from 'vitest';
import {bladeReachText, expertKeys, FIELDS, fromInput, helpOf, hidden, roundsOf, SIMPLE, toInput, STYLES, styleOf} from './plannerFields';
import {OM_WORDS, OS_WORDS} from './platformWords';

describe('planner fields', () => {
  it('shows angles in degrees and meters as they are', () => {
    expect(toInput(FIELDS.crosshatch_angle, Math.PI / 2)).toBe('90');
    expect(toInput(FIELDS.turn_radius, 0.25)).toBe('0.25');
    expect(toInput(FIELDS.angle, null)).toBe('');
    expect(toInput(undefined, 1.23456)).toBe('1.235');
  });

  it('reads what is typed in back for the planner', () => {
    expect(fromInput(FIELDS.crosshatch_angle, '45')).toBeCloseTo(Math.PI / 4);
    expect(fromInput(FIELDS.turn_radius, '0,3')).toBe(0.3);
    expect(fromInput(FIELDS.turn_radius, '  ')).toBeNull();
    expect(fromInput(FIELDS.turn_radius, 'abc')).toBe('invalid');
  });

  it('offers the main settings per area too', () => {
    expect(Object.keys(FIELDS).filter((k) => FIELDS[k].area)).toEqual([
      'lane_spacing_mode',
      'fill_pattern',
      'narrow_parts',
      'angle_strategy',
      'lane_overlap_passes',
      'lane_overlap_limit',
      'obstacle_passes',
      'perimeter_order',
      'turn_radius',
      'turn_radius_auto',
      'turn_on_spot',
      'headland_turns',
      'split_zones',
      'mop_up',
      'headland_corners',
      'edge_margin',
      'obstacle_margin',
      'drive',
      'body_fit',
      'spin_margin',
      'route_order',
      'bend_max_gap',
    ]);
  });
});

describe('help per platform', () => {
  const named = ['angle_strategy', 'perimeter_offset', 'lane_spacing_mode', 'overlap', 'perimeter_passes', 'lane_overlap_passes'];

  it("has a help without OpenMower's names for MowBite OS", () => {
    for (const k of named) expect(FIELDS[k].helpOs, k).toBeTruthy();
    // the choice of planner is ignored on MowBite OS
    for (const [k, f] of Object.entries(FIELDS)) if (k !== 'planner') expect(helpOf(f, false), k).not.toMatch(OM_WORDS);
  });

  it('keeps MowBite OS out of the help on OpenMower', () => {
    for (const [k, f] of Object.entries(FIELDS)) expect(helpOf(f, true), k).not.toMatch(OS_WORDS);
    expect(helpOf(FIELDS.perimeter_offset, true)).toContain('outline_offset');
  });

  it('takes the help where there is no other', () => {
    expect(helpOf(FIELDS.turn_radius, false)).toBe(FIELDS.turn_radius.help);
    expect(helpOf(undefined, true)).toBe('');
  });
});

describe('settings left out', () => {
  it('leaves out the drive and what the planner says it goes without', () => {
    expect(hidden('drive', {})).toBe(true);
    expect(hidden('bend_max_gap', {ignored: 'rows split by an obstacle are cells of their own'})).toBe(true);
    expect(hidden('bend_max_gap', {})).toBe(false);
    expect(hidden('overlap', undefined)).toBe(false);
  });
});

describe('style of the planner settings', () => {
  const settings = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v).map(([k, value]) => [k, {value}]));

  it("takes a planner without changes as gentle on the lawn", () => {
    expect(styleOf(settings({turn_on_spot: false, lane_order: 'skip', headland_turns: false, turn_radius_auto: false}))).toBe('gentle');
  });

  it('knows each style by what choosing it sets', () => {
    for (const k of Object.keys(STYLES)) {
      const base = {turn_on_spot: false, lane_order: 'skip', headland_turns: false, turn_radius_auto: true};
      expect(styleOf(settings({...base, ...STYLES[k].set}))).toBe(k);
    }
  });

  it('calls a mix of its own none of them', () => {
    expect(styleOf(settings({turn_on_spot: true, lane_order: 'skip', headland_turns: false}))).toBeNull();
  });

  it('leaves out what an older planner does not have', () => {
    expect(styleOf(settings({turn_on_spot: true}))).toBe('quick');
  });

  it('lists for experts by platform: fill not on MowBite OS, nothing set by mower_logic there, sizes in their own card', () => {
    const all = {
      skip_lanes: {settable: true},
      recorded_loop: {settable: true},
      skip_outline_loops: {settable: false},
      skip_obstacle_loops: {settable: false},
      mower_width: {settable: false},
      robot_outline: {settable: false},
      angle_steps: {settable: false},
    };
    expect(expertKeys(all, true)).toEqual({keys: ['skip_lanes'], fixed: ['skip_outline_loops', 'skip_obstacle_loops']});
    expect(expertKeys(all, false)).toEqual({keys: [], fixed: []});
  });

  it('names every setting it lists for experts', () => {
    for (const k of ['skip_lanes', 'recorded_loop', 'recorded_loop_margin', 'skip_outline_loops', 'skip_obstacle_loops']) {
      expect(FIELDS[k]?.label, k).toBeTruthy();
    }
  });
});

describe('rounds typed in', () => {
  it('are whole and taken up to what the planner takes', () => {
    expect(roundsOf('3', {max: 255})).toEqual({n: 3});
    expect(roundsOf('2,6', {max: 255})).toEqual({n: 3});
    expect(roundsOf(' ', {max: 255})).toEqual({});
    expect(roundsOf('1000', undefined)).toEqual({n: 1000});
  });

  it('are turned down with why above its max, below 0 or not a number', () => {
    expect(roundsOf('300', {max: 255}).error).toBe('Only 0 to 255 passes, it stays as it was.');
    expect(roundsOf('-1', {max: 255}).error).toBe('Only 0 to 255 passes, it stays as it was.');
    expect(roundsOf('-1', undefined).error).toBe('At least 0 passes, it stays as it was.');
    expect(roundsOf('x', {max: 255}).error).toBe('Not a number, it stays as it was.');
  });
});

describe('the blade over paths', () => {
  it('is in the planner menu where the planner offers it, not on MowBite OS (ignored there)', () => {
    expect(hidden('blade_over_navigation', {})).toBe(false);
    expect(hidden('blade_over_navigation', {ignored: 'MowBite OS: always off, the blade stays off the navigation areas'})).toBe(true);
    expect(SIMPLE).toContain('blade_over_navigation');
    expect(expertKeys({blade_over_navigation: {settable: true}}, true).keys).toEqual([]);
    expect(FIELDS.blade_over_navigation?.label).toBeTruthy();
  });

  it("warns with the planner's reach in whole cm, rounded up", () => {
    expect(bladeReachText({reach: 0.29})).toBe('Careful: where a path borders the lawn, the spinning blade can reach up to 29 cm over the path.');
    expect(bladeReachText({reach: 0.291})).toContain('up to 30 cm');
    expect(bladeReachText({reach: 0.001})).toContain('up to 1 cm');
  });

  it('warns without a number where the planner gives none', () => {
    const older = 'Careful: where a path borders the lawn, the spinning blade can reach over the path. Update the planner to see the exact distance here.';
    expect(bladeReachText({})).toBe(older);
    expect(bladeReachText(undefined)).toBe(older);
    expect(bladeReachText({reach: 0})).toBe(older);
  });
});
