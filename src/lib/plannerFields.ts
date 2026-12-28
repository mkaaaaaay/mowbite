import {tr} from './i18n';
import {NO_SIZES, RECORDED_LOOP} from './recordedLoop';
// How the app shows the MowBite Planner's settings (planner.settings gives value, default, type, range and choices,
// this adds a name, what it does, a group and how a value is typed in). Settings the planner has but this doesn't
// know show up with their own name under "More", so a newer planner's settings can be set too. The groups are the
// sections of the planner menu, the same for all areas and for one area.

// the name of the first outline pass's distance, the planner's and OpenMower's alike
export const FIRST_PASS = 'Distance of the first pass from the line';

export type Group = 'pattern' | 'angle' | 'edge' | 'obstacles' | 'turns' | 'route' | 'fine';

export interface Field {
  label: string;
  help: string;
  // in place of help on MowBite OS, which has none of OpenMower's settings
  helpOs?: string;
  group: Group;
  // how it's typed in: degrees for an angle the planner takes in rad
  unit?: 'm' | 'deg';
  step?: number;
  // names for the choices of a setting that has them
  choices?: Record<string, string>;
  // names for off and on of a switch that is a choice of two ways
  ways?: [string, string];
  // offered per area too (the area's planner property)
  area?: boolean;
  // only under "More"
  advanced?: boolean;
}

// the help with OpenMower's names only on OpenMower
export const helpOf = (f: Field | undefined, om: boolean): string => (om ? f?.help : (f?.helpOs ?? f?.help)) ?? '';
// angle_strategy with none stored: on OpenMower mower_logic sends the angle, MowBite OS sends none and the planner picks
export const noOwnStrategy = (om: boolean) =>
  om
    ? {label: 'OpenMower', text: "from the outline's first point, for a recorded area the way you set off."}
    : {label: "Planner's default", text: 'the planner picks the direction.'};

// the settings that do something else with a planner that picks the outline passes and the lane spacing itself
// (auto_layout), in place of what FIELDS says
const LAYOUT_FIELDS: Record<string, Partial<Field>> = {
  lane_spacing_mode: {
    help: "How far apart the lanes are. The blade mows a little wider, so neighboring lanes overlap. Automatic: the widest spacing allowed, which means fewer lanes and turns.",
  },
  lane_spacing_min: {help: 'When the planner picks the lane spacing: lanes are never closer together than this. Empty: half the blade width.'},
  lane_spacing_max: {
    help: 'When the planner picks the lane spacing: it uses this spacing, but at most the blade width minus 4 cm. Empty: 85% of the blade width.',
  },
  turn_radius: {
    label: 'Tightest turn radius',
    help: "Tightest radius for turns, loops, and drives. Wider curves are possible. Where a curve this wide doesn't fit, the mower turns on the spot. Some curves may be tighter, especially with \"Lane by lane\" selected and in the corners of the outline passes. The tighter a curve, the slower the inner wheel turns. At the tightest it stands still or turns backward and tears up the lawn. At half the track width of the drive wheels the inner wheel just stands still, so take a little more.",
  },
  turn_on_spot: {
    label: 'Turn on the spot',
    help: 'How often the mower turns on the spot. The planner puts turns and drives on the outline passes where possible.',
    ways: ['Only where needed', 'More often'],
  },
  lane_order: {
    help: 'The order in which lanes are mowed. With "Lane by lane", the mower moves to the next lane over, often in a half-circle tighter than the turn radius you set. With "Skip lanes", there\'s room for wide turns. Either way, all lanes are mowed.',
    choices: {snake: 'Lane by lane', skip: 'Skip lanes'},
  },
  split_zones: {
    help: 'A part of the lawn that is better mowed another way gets lanes in its own direction, only where the whole plan then needs fewer lanes (not with crosshatch or rings).',
  },
};
type Known = Record<string, {ignored?: unknown; settable?: boolean}>;
// the planner can pick them for one area at least
export const layoutWorks = (all: Known) => !!all.auto_layout?.settable && !all.auto_layout.ignored;
// clean stripes change nothing with such a planner: no styles, what they set has rows of its own
export const noStyles = (all: Known) => layoutWorks(all) && (!all.headland_turns || !!all.headland_turns.ignored);
// with their other names and help only then
const WITHOUT_STYLES = ['turn_on_spot', 'lane_order', 'split_zones'];
export const layoutField = (key: string, all: Known): Partial<Field> | undefined =>
  all.auto_layout && (!WITHOUT_STYLES.includes(key) || noStyles(all)) ? LAYOUT_FIELDS[key] : undefined;
export function fieldOf(key: string, all: Known): Field | undefined {
  const other = layoutField(key, all);
  return other && FIELDS[key] ? {...FIELDS[key], ...other} : FIELDS[key];
}

export const GROUPS: {key: Group; label: string}[] = [
  {key: 'pattern', label: 'Pattern'},
  {key: 'angle', label: 'Direction'},
  {key: 'edge', label: 'Edge'},
  {key: 'obstacles', label: 'Obstacles'},
  {key: 'turns', label: 'Turns'},
  {key: 'route', label: 'Drives between the parts'},
  {key: 'fine', label: 'Fine-tuning'},
];

export const FIELDS: Record<string, Field> = {
  lane_spacing_mode: {
    label: 'Lane spacing',
    help: "Fixed: OpenMower's lane spacing (tool_width), or the overlap set here. Picked by the planner: the widest spacing between the two below that leaves nothing unmowed, which means fewer lanes and turns.",
    helpOs: 'Fixed: the blade width less the overlap. Picked by the planner: the widest spacing between the two below that leaves nothing unmowed, fewer lanes and turns.',
    group: 'pattern',
    choices: {fixed: 'Fixed', auto: 'Picked by the planner'},
    area: true,
  },
  lane_spacing_min: {
    label: 'Spacing from',
    help: 'With the lane spacing picked by the planner: the narrowest spacing it tries. Empty: half the blade width.',
    group: 'pattern',
    unit: 'm',
    step: 0.01,
    advanced: true,
  },
  lane_spacing_max: {
    label: 'Spacing up to',
    help: 'With the lane spacing picked by the planner: the widest spacing it tries, it starts there. Empty: 85 % of the blade width.',
    group: 'pattern',
    unit: 'm',
    step: 0.01,
    advanced: true,
  },
  overlap: {
    label: 'Overlap',
    help: "How much of the blade's width the lanes overlap (0.2 = 20 %), with a fixed spacing. Empty: from OpenMower's lane spacing (tool_width).",
    helpOs: "How much of the blade's width the lanes overlap (0.2 = 20 %), with a fixed spacing. Empty: the planner's default.",
    group: 'pattern',
    step: 0.05,
    advanced: true,
  },
  fill_pattern: {
    label: 'Pattern',
    help: 'Inside the outline passes: parallel lanes, lanes and then lanes across them, or rings further and further in.',
    group: 'pattern',
    choices: {lanes: 'Lanes', crosshatch: 'Crosshatch', concentric: 'Rings'},
    area: true,
  },
  narrow_parts: {
    label: 'Narrow parts',
    help: "Where the area is narrower than a U-turn (a path, a strip between beds): lanes anyway, or the outline passes go on further in until it's mowed.",
    group: 'pattern',
    choices: {lanes: 'Lanes anyway', loops: 'Passes further in'},
    area: true,
  },
  crosshatch_angle: {
    label: 'Crosshatch angle',
    help: 'Direction of the second lanes to the first.',
    group: 'pattern',
    unit: 'deg',
    step: 5,
  },
  angle_strategy: {
    label: 'Automatic direction',
    help: "For areas without their own mow angle: how the direction of the lanes is worked out. OpenMower: from the outline's first point, for a recorded area the way you set off.",
    helpOs: 'For areas without their own mow angle: how the direction of the lanes is worked out.',
    group: 'angle',
    choices: {longest_edge: 'Along the longest edge', min_width: 'Across the narrowest width', optimal: 'Fewest lanes and turns'},
    area: true,
  },
  angle_offset: {
    label: 'Turned by',
    help: 'Added to the direction of the lanes, also to a fixed one.',
    group: 'angle',
    unit: 'deg',
    step: 1,
    advanced: true,
  },
  angle_step: {
    label: 'Tries a direction every',
    help: 'With the automatic direction "Fewest lanes and turns": the directions tried are this far apart. Smaller takes longer.',
    group: 'angle',
    unit: 'deg',
    step: 1,
    advanced: true,
  },
  angle: {
    label: 'Fixed direction',
    help: "Lanes always run this way, instead of the areas' mow angle (except for areas with their own angle). Empty: worked out automatically.",
    group: 'angle',
    unit: 'deg',
    step: 1,
    advanced: true,
  },
  angle_increment: {
    label: 'Turn further by',
    help: "After finished mows the lanes turn this much further, so the wheels don't wear tracks into the lawn. Within an area's direction range they swing back and forth, without one they go through the full 180°. 0: off.",
    group: 'angle',
    unit: 'deg',
    step: 1,
  },
  angle_increment_every: {
    label: 'After every nth mow',
    help: 'How many finished mows it takes until the next turn.',
    group: 'angle',
    step: 1,
  },
  angle_min: {label: 'Direction from', help: 'The direction of the lanes stays between these two. Set both or neither.', group: 'angle', unit: 'deg', step: 1, advanced: true},
  angle_max: {label: 'Direction to', help: 'The direction of the lanes stays between these two. Set both or neither.', group: 'angle', unit: 'deg', step: 1, advanced: true},
  perimeter_passes: {
    label: 'Outline passes',
    help: "For all areas, an area's own outline passes take precedence. Automatic: as many as the lanes' turns leave unmowed along the edge. Empty: OpenMower's value (outline_count).",
    helpOs: "For all areas, an area's own outline passes take precedence. Automatic: as many as the lanes' turns leave unmowed along the edge. Empty: the planner's default.",
    group: 'edge',
    step: 1,
  },
  lane_overlap_passes: {
    label: 'Overlapping passes',
    help: "How many outline passes the lanes reach into. Empty: OpenMower's value (outline_overlap_count).",
    helpOs: "How many outline passes the lanes reach into. Empty: the planner's default.",
    group: 'edge',
    step: 1,
    area: true,
  },
  lane_overlap_limit: {
    label: 'Turns stay within the overlap',
    help: 'On: lanes and the turns between them go no further out than the overlapping passes say. Where no curve fits there the mower turns on the spot, and a lane starts later where the outline passes already mowed. Off: the turns take the room they need in the outline passes, which looks like more overlap than set. This means more turning on the spot, the least with 2 overlapping passes.',
    group: 'edge',
    area: true,
  },
  obstacle_passes: {
    label: 'Passes around obstacles',
    help: "How many passes go around each obstacle, independent of the outline passes. Automatic: as many as along the outline. 0: none, the lanes go around them.",
    group: 'edge',
    step: 1,
    area: true,
  },
  perimeter_offset: {
    label: FIRST_PASS,
    help: "How far the middle of the mower stays inside the lines of the map on the first outline pass. 0: the middle on the line, negative out beyond it. Empty: OpenMower's value for all areas (outline_offset). With the mower dimensions the first pass also keeps the safety distance to the edge, the larger of the two applies.",
    helpOs: 'How far the middle of the mower stays inside the lines of the map on the first outline pass. 0: the middle on the line, negative out beyond it. Empty: the edge of the blade on the line (half the blade width in). With the mower dimensions the first pass also keeps the safety distance to the edge, the larger of the two applies.',
    group: 'edge',
    unit: 'm',
    step: 0.05,
    advanced: true,
  },
  skip_lanes: {
    label: 'Lanes inside the area',
    help: 'Left out: only the outline passes and the passes around obstacles, no lanes inside the area.',
    group: 'pattern',
    ways: ['Mowed', 'Left out'],
    advanced: true,
  },
  recorded_loop: {
    label: 'Recorded outline pass',
    help: 'The outermost outline pass follows the very line you recorded the area on, in the same direction as when recording. The other outline passes and the ones around obstacles stay as set.',
    group: 'edge',
    advanced: true,
  },
  recorded_loop_margin: {
    label: 'Distance of the recorded outline pass',
    help: 'How far inside the recorded line the mower drives this pass. 0: right on the line, the blade then mows half its width beyond it.',
    group: 'edge',
    unit: 'm',
    step: 0.01,
    advanced: true,
  },
  // sent by mower_logic with every plan, here for their names
  skip_outline_loops: {label: 'No outline passes', help: '', group: 'edge'},
  skip_obstacle_loops: {label: 'No passes around obstacles', help: '', group: 'obstacles'},
  // in the planner menu, here for their names
  edges: {
    label: 'Lines of the map',
    help: 'What the lines of the map stand for: driven along the edge with the mower, or the wall itself.',
    group: 'edge',
    choices: {recorded: 'Driven along the edge', hard: 'The wall itself'},
  },
  perimeter_order: {
    label: 'Outline passes first or last',
    help: 'Before the lanes, or after them: if last, the outline passes mow over the marks the turns leave at the edge.',
    group: 'edge',
    choices: {first: 'First', last: 'Last'},
    area: true,
  },
  perimeter_direction: {
    label: 'Direction of the passes',
    help: "Which way the outline passes go around. Automatic: the way the mower already faces. Random: either way, chosen again after every finished mow (only with a planner that supports it). With the recorded outline pass on, such a planner drives the outermost pass in the recording direction in both cases.",
    group: 'edge',
    choices: {auto: 'Automatic', ccw: 'Counterclockwise', cw: 'Clockwise', random: 'Random'},
  },
  turn_radius: {
    label: 'Turn radius',
    help: "Radius of the turns at the ends of the lanes, and no curve anywhere is tighter. Larger is gentler on the lawn, but needs more room at the edge (more outline passes).",
    group: 'turns',
    unit: 'm',
    step: 0.05,
    area: true,
  },
  turn_radius_auto: {
    label: 'Turn radius automatic',
    help: 'The planner picks the radius of each turn itself: at least the turn radius, up to twice that where there is room. Only where no other turn fits does it drive a tighter half-circle as wide as the lane spacing, instead of turning on the spot.',
    group: 'turns',
    area: true,
  },
  lane_order: {
    label: 'Lane order',
    help: 'Neighbor after neighbor needs tight turns. Skipping lanes leaves room for a wide turn every time, the lanes in between follow on the way back.',
    group: 'turns',
    choices: {snake: 'Neighbor after neighbor', skip: 'Skip lanes'},
  },
  turn_types: {
    label: 'Turns allowed',
    help: 'The kinds of turns the planner may use, the first ones preferred. With "Turning" set to "On the spot", the bulb turn is left out.',
    group: 'turns',
    choices: {u_turn: 'U-turn', bulb: 'Bulb turn', detour: 'Detour along the edge', pivot: 'Turn on the spot'},
    advanced: true,
  },
  turn_on_spot: {
    label: 'Turning',
    help: 'Where a plain curve doesn’t fit, the mower drives a loop (gentle on the lawn) or turns on the spot (about 14 % quicker but harder on the lawn).',
    group: 'turns',
    ways: ['In a loop', 'On the spot'],
    area: true,
  },
  headland_turns: {
    label: 'Clean stripes',
    help: 'In the field of lanes only straight lanes, turns and drives along the outline passes. About a quarter longer.',
    group: 'pattern',
    area: true,
  },
  split_zones: {
    label: 'Parts with their own direction',
    help: 'A part of the lawn that is better mowed another way gets lanes in its own direction, only where the whole plan then needs fewer lanes. Not with crosshatch, rings or clean stripes.',
    group: 'pattern',
    area: true,
  },
  mop_up: {
    label: 'Fill gaps in the plan',
    help: 'At the end one more pass over the biggest pieces the plan leaves unmowed, with a short lane over each. Only with the mower dimensions.',
    group: 'pattern',
    area: true,
  },
  headland_corners: {
    label: 'Corners of the drives along the edge',
    help: 'With clean stripes: the drives along the outline passes take their corners in a curve, or sharp with a turn on the spot.',
    group: 'pattern',
    choices: {rounded: 'Rounded', sharp: 'Sharp'},
    area: true,
  },
  edge_margin: {
    label: 'Safety distance to the edge',
    help: "How far the mower's body stays from the real edge, everywhere.",
    group: 'edge',
    unit: 'm',
    step: 0.01,
    area: true,
  },
  obstacle_margin: {
    label: 'Safety distance to obstacles',
    help: "How far the mower's body stays from obstacles, areas not mowed and inactive areas. An obstacle's own distance takes precedence.",
    group: 'obstacles',
    unit: 'm',
    step: 0.01,
    area: true,
  },
  blade_over_navigation: {
    label: 'Blade over paths',
    help: 'On: When turning, driving around obstacles, or mowing leftovers, the spinning blade may reach over paths (navigation areas) next to the lawn. Edges along paths get cleaner. Off: The blade stays over the lawn. For all areas.',
    group: 'turns',
  },
  // only its choice strip is offered, as a switch of an area (lib/narrowStrip)
  drive: {
    label: 'Narrow strip',
    help: "For a narrow area where the mower can't turn around, such as between two flower beds. On each track, it drives in forward while mowing. Then it slowly backs out along the same track with the blade stopped. It needs room to turn around at one end of the area. The area can be up to 30 m long, with no obstacle in the middle. Pattern, direction, and outline passes don't apply here.",
    group: 'turns',
    choices: {strip: 'on'},
    area: true,
  },
  back_out: {
    label: 'Back out of dead ends',
    help: "Where the mower can't turn at the end of a lane, it backs up along its own way to where it can. The body is checked like for any drive. The blade keeps running. Off: it turns only where it has room for it; where not, the end of the lane stays unmowed. For all areas.",
    helpOs: "Where the mower can't turn at the end of a lane, it backs up along its own way to where it can. The body is checked like for any drive. Off: it turns only where it has room for it; where not, the end of the lane stays unmowed. For all areas.",
    group: 'turns',
  },
  body_fit: {
    label: 'Collision check',
    help: 'Where the body would stick out past a real edge or into an obstacle, the path goes another way, leaving a little out where nothing fits. Off: the path as planned.',
    group: 'turns',
    area: true,
  },
  spin_margin: {
    label: 'Extra distance when turning',
    help: 'When turning on the spot and all along the turns between the lanes, the body keeps this much more distance: the mower often drifts a little there.',
    group: 'turns',
    unit: 'm',
    step: 0.01,
    area: true,
  },
  route_order: {
    label: 'Order of the parts',
    help: 'Either the closest unmowed part comes next, or the order with the shortest drives between the parts (takes a little longer to plan).',
    group: 'route',
    choices: {nearest: 'Closest next', optimized: 'Shortest drives'},
    area: true,
  },
  bend_max_gap: {
    label: 'Lanes around obstacles',
    help: 'A lane split by an obstacle no longer than this (a tree, a small bed) goes on around it instead of the area being split there. 0 = off.',
    group: 'obstacles',
    unit: 'm',
    step: 0.5,
    area: true,
  },
  bend_max_offset: {
    label: 'How far around',
    help: 'How far a lane going around an obstacle may leave its line.',
    group: 'obstacles',
    unit: 'm',
    step: 0.1,
  },
  nested_areas: {
    label: 'Areas inside areas',
    help: 'A mowing area lying inside another (at least 90 % of it) is cut out of the bigger one and mowed around. It gets its own plan with its own settings (such as a different angle or no mowing). Off: the bigger one mows over it.',
    group: 'obstacles',
  },
  transit_edge_distance: {
    label: 'Distance of the drives to edges',
    help: "Drives between the parts keep this far from walls and beds where that doesn't cost much more. 0 = the shortest way.",
    group: 'route',
    unit: 'm',
    step: 0.1,
  },
  transit_edge_cost: {
    label: 'How much detour it is worth',
    help: 'Every meter closer to an edge counts this many meters more.',
    group: 'route',
    step: 0.5,
    advanced: true,
  },
  planner: {
    label: 'Planner',
    help: "Which planner works out the plans of all areas: the MowBite Planner with the settings here, or OpenMower's own Slic3r planner as without MowBite, with OpenMower's outline passes, lane spacing and mow angles and no collision check. It applies from the next plan.",
    group: 'fine',
    choices: {mowbite: 'MowBite', slic3r: 'Slic3r (OpenMower)'},
  },
};

// settings a planner may still report that the app leaves out: the planner of the next version drops them again (and
// everything stored with them)
export const DROPPED = ['mode'];
// settings of before the planner leaves out now (fixed, gone, or turn_radius for min_turn_radius), also where an area
// still has one
export const RETIRED = [
  'min_turn_radius',
  'smooth_spins',
  'allow_reverse',
  'waypoint_spacing',
  'simplify_tolerance',
  'min_lane_length',
  'transit_clearance',
  'body_tolerance',
  'perimeter_corner_radius',
];
// choices not offered any more, though a planner from before still has them
export const DROPPED_CHOICES: Record<string, string[]> = {fill_pattern: ['auto'], turn_types: ['k_turn']};
// counted by the planner itself, not in the lists: the angle turned further (shown with it in the simple menu), the
// finished mows the random way round goes by
export const COUNTED = ['angle_steps', 'finished_mows'];
// not offered on MowBite OS until it's cleared there (masterplan 3.4 F4)
const NOT_ON_OS = ['skip_lanes'];
// not a setting for all areas and in no list: the drive (slope and reverse drive backwards), an area's strip has a
// switch, and backing out of tight corners
export const HIDDEN = ['drive', 'back_out_corners'];
// a setting left out of every menu and list: one of HIDDEN, or one the planner says it goes without (ignored; the planner
// menu shows the recorded outline pass and backing out anyway, with why)
export const hidden = (key: string, s: {ignored?: unknown} | undefined) => HIDDEN.includes(key) || !!s?.ignored;
// the planner's reasons for going without backing out, by how they begin
const BACK_OUT_WHY: [string, string][] = [
  ["OpenMower's FTC drives forwards only", 'OpenMower on this mower drives a plan forward only.'],
  ['planner slic3r', 'Not with the planner "Slic3r (OpenMower)".'],
  ['no body set', NO_SIZES],
  ['MowBite OS: drives forwards only', 'MowBite OS drives forward only for now.'],
];
// how far the spinning blade may reach over a path with blade_over_navigation on: the planner's reach (m) in whole cm,
// rounded up; a planner without it (before interface 7) gets the warning without a number
export function bladeReachText(s: {reach?: number} | undefined): string {
  const reach = s?.reach;
  if (typeof reach !== 'number' || !(reach > 0))
    return tr('Careful: where a path borders the lawn, the spinning blade can reach over the path. Update the planner to see the exact distance here.');
  return tr('Careful: where a path borders the lawn, the spinning blade can reach up to {cm} cm over the path.', {cm: Math.ceil(reach * 100 - 1e-6)});
}
export const backOutNote = (reason: string) =>
  tr('Backing out not possible: {reason}', {reason: tr(BACK_OUT_WHY.find(([starts]) => reason.startsWith(starts))?.[1] ?? reason)});
// in the planner menu at the map (PlannerSimple), the lists for experts leave them out
export const SIMPLE = [
  'planner',
  'auto_layout',
  'back_out',
  'blade_over_navigation',
  'fill_pattern',
  'crosshatch_angle',
  'lane_spacing_mode',
  'overlap',
  'headland_turns',
  'headland_corners',
  'narrow_parts',
  'split_zones',
  'mop_up',
  'angle_strategy',
  'angle_increment',
  'angle_increment_every',
  'edges',
  'perimeter_passes',
  'obstacle_passes',
  RECORDED_LOOP,
  'lane_overlap_passes',
  'lane_overlap_limit',
  'perimeter_order',
  'edge_margin',
  'obstacle_margin',
  'perimeter_direction',
  'leftovers_auto',
  'bend_max_gap',
  'nested_areas',
  'turn_on_spot',
  'turn_radius',
  'turn_radius_auto',
  'spin_margin',
  'body_fit',
  'route_order',
  'transit_edge_distance',
];

// a direction for all areas: each area has its own angle, range and further turning for that. Not offered any more,
// one still stored shows with a button to take it away (PlannerSimple)
export const ANGLE_FOR_ALL = ['angle', 'angle_offset', 'angle_min', 'angle_max'];

// shown in their own card (Mower sizes)
export const BODY_KEYS = [
  'robot_width',
  'robot_front',
  'robot_rear',
  'mower_width',
  'blade_ahead',
  'blade_offset',
  'edges',
  // a list of points (type "points"), set from a model in the same card
  'robot_outline',
];

// for the list for experts: keys, the ones the planner menu doesn't have (a direction for all areas: each area has its
// own), NOT_ON_OS only once it's known to be OpenMower; fixed, the ones mower_logic sends with every plan
export function expertKeys(all: Record<string, {settable: boolean; ignored?: unknown}>, om: boolean): {keys: string[]; fixed: string[]} {
  const shown = (k: string) => !hidden(k, all[k]) && !BODY_KEYS.includes(k);
  const keys = Object.keys(all).filter(
    (k) =>
      shown(k) &&
      all[k].settable &&
      !DROPPED.includes(k) &&
      !RETIRED.includes(k) &&
      !SIMPLE.includes(k) &&
      !(k === 'lane_order' && noStyles(all)) &&
      !ANGLE_FOR_ALL.includes(k) &&
      (om || !NOT_ON_OS.includes(k)),
  );
  const fixed = !om ? [] : Object.keys(all).filter((k) => shown(k) && !all[k].settable && !COUNTED.includes(k));
  return {keys, fixed};
}

const DEG = 180 / Math.PI;

// the value as typed in: degrees for angles, rounded so a stored rad value doesn't show 15 decimals
export function toInput(field: Field | undefined, value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const v = field?.unit === 'deg' ? value * DEG : value;
  return String(Math.round(v * 1000) / 1000);
}

// what the planner takes: null for an empty field (back to the default), rad for degrees
export function fromInput(field: Field | undefined, text: string): number | null | 'invalid' {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const v = Number(t);
  if (!Number.isFinite(v)) return 'invalid';
  return field?.unit === 'deg' ? v / DEG : v;
}

// a number of rounds typed in, whole: none for an empty field. error: why it's turned down, below 0 or above the most the
// planner takes (its max)
export function roundsOf(text: string, setting: {max?: number} | undefined): {n?: number; error?: string} {
  const typed = fromInput(undefined, text);
  if (typed === null) return {};
  if (typed === 'invalid') return {error: tr('Not a number, it stays as it was.')};
  const v = Math.round(typed);
  const max = setting?.max;
  if (v < 0 || (max !== undefined && v > max))
    return {error: max !== undefined ? tr('Only 0 to {max} passes, it stays as it was.', {max}) : tr('At least 0 passes, it stays as it was.')};
  return {n: v};
}

// a few settings together, how the mower turns and covers an area (the planner menu's style). set: what choosing it
// sets, by: the settings that tell which one is on (a planner without changes is gentle)
export const STYLES: Record<string, {set: Record<string, unknown>; by: Record<string, unknown>}> = {
  gentle: {
    set: {turn_on_spot: false, lane_order: 'skip', headland_turns: false, turn_radius_auto: true},
    by: {turn_on_spot: false, lane_order: 'skip', headland_turns: false},
  },
  quick: {
    set: {turn_on_spot: true, lane_order: 'snake', headland_turns: false, turn_radius_auto: false},
    by: {turn_on_spot: true, lane_order: 'snake', headland_turns: false},
  },
  clean: {set: {headland_turns: true, turn_on_spot: false}, by: {headland_turns: true}},
};
export const STYLE_LABELS: Record<string, string> = {gentle: 'Gentle on the lawn', quick: 'Quick', clean: 'Clean stripes'};
export const STYLE_NOTES: Record<string, string> = {
  gentle: 'Loops instead of turning on the spot, wide turns, lanes skipped for room: kind to the lawn, a little more driving.',
  quick: 'Turns on the spot, lane after lane: the shortest, the wheels may scuff the lawn where it turns.',
  clean: 'Only straight lanes, it turns along the outline passes: clean stripes, about a quarter longer.',
};

// the style the settings for all areas make up, null for a mix of their own. A setting the planner doesn't have counts as
// fitting, one it goes without (ignored) too when it picks the lanes itself
export function styleOf(all: Record<string, {value: unknown; ignored?: unknown}>): string | null {
  const counts = (k: string) => !!all[k] && !(all.auto_layout && all[k].ignored);
  const fits = (by: Record<string, unknown>) => Object.entries(by).every(([k, v]) => !counts(k) || all[k].value === v);
  return Object.keys(STYLES).find((k) => fits(STYLES[k].by)) ?? null;
}
