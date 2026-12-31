// Everything on the map that has a name of its own, in the groups the layer menu and the map settings list it in.

// colors: its name in the map settings where it holds more than in the menu
export const GROUPS = [
  {key: 'areas', label: 'Areas'},
  {key: 'plan', label: 'Plan'},
  {key: 'track', label: 'Track'},
  {key: 'mower', label: 'Mower', colors: 'Mower and dock'},
  {key: 'warnings', label: 'Warnings'},
  {key: 'ground', label: 'Background'},
] as const;
export type GroupKey = (typeof GROUPS)[number]['key'];

// the lawn of the garden style, about
export const GARDEN_LAWN = '#45923b';

// kind: how it's drawn. value: its color, from: a color picked for that one counts for this one too while it has none of
// its own. layer: switched off by that name in the menu, with: only there along with that one. needs: only on a map that
// has it.
// dash, width (px) and opacity: how it's drawn without a choice
export const THINGS = [
  {key: 'mow', group: 'areas', label: 'Mowing area', kind: 'area', value: '#67e087', opacity: 0.56},
  {key: 'unmowed', group: 'areas', label: 'Mowing area, not mowed', kind: 'area', value: '#ffb300', opacity: 0.15},
  {key: 'obstacle', group: 'areas', layer: 'obstacle', label: 'Obstacles', kind: 'area', value: '#ef5350', opacity: 0.55},
  {key: 'nav', group: 'areas', layer: 'nav', label: 'Navigation areas', kind: 'area', value: '#29b6f6', opacity: 0.2},
  {key: 'decor', group: 'areas', label: 'Decoration', kind: 'area', value: '#a1887f', opacity: 0.25},
  {key: 'draft', group: 'areas', label: 'Draft', kind: 'area', value: '#888888', opacity: 0.12},
  {key: 'selected', group: 'areas', label: 'Selected area', kind: 'line', value: '#ff1fa3', width: 2.5, opacity: 1},
  {key: 'vertex', group: 'areas', label: 'Outline points', kind: 'point', value: '#2196f3'},
  {key: 'order', group: 'areas', layer: 'order', label: 'Mowing order numbers', kind: 'point', value: '#67e087', from: 'mow'},
  {key: 'edge', group: 'areas', layer: 'edges', needs: 'body', label: 'Real edges', kind: 'line', value: '#c5e1a5', dash: '5 3', width: 1.25, opacity: 0.9},

  {key: 'stripes', group: 'plan', layer: 'stripes', label: 'Mowing plan', kind: 'line', value: '#f6ffe6', width: 1, opacity: 0.55},
  // what's still to mow of it while the mower mows
  {key: 'planTodo', group: 'plan', with: 'stripes', needs: 'planRest', label: 'Rest of the plan', kind: 'line', value: 'var(--foreground)', dash: '3 3', width: 1, opacity: 0.35},
  // the turns between the lanes and the drives between the parts in the plan, only when the planner tells them apart
  {key: 'planTurns', group: 'plan', layer: 'planTurns', with: 'stripes', needs: 'planParts', label: 'Turns in the plan', kind: 'line', value: '#f6ffe6', from: 'stripes', width: 1, opacity: 0.55},
  {key: 'planTransit', group: 'plan', layer: 'planTransit', with: 'stripes', needs: 'planParts', label: 'Drives in the plan', kind: 'line', value: '#f6ffe6', from: 'stripes', dash: '3 3', width: 1, opacity: 0.45},
  // its moves at the end over what it leaves unmowed, only in a plan that has some
  {key: 'planMopUp', group: 'plan', layer: 'planMopUp', with: 'stripes', needs: 'planMopUp', label: 'Mowing leftovers in the plan', kind: 'line', value: '#f6ffe6', from: 'stripes', width: 1, opacity: 0.55},

  {key: 'track', group: 'track', layer: 'track', label: 'Track', kind: 'line', value: '#f6ffe6', width: 1.5, opacity: 0.82},
  {key: 'trackBefore', group: 'track', label: 'Previous mow', kind: 'line', value: '#f6ffe6', from: 'track', width: 1.5, opacity: 0.22},
  {key: 'transit', group: 'track', layer: 'transit', with: 'track', label: 'Driving without the blade', kind: 'line', value: '#f6ffe6', dash: '4 4', width: 1.5, opacity: 0.6},
  {key: 'swath', group: 'track', layer: 'swath', needs: 'swath', label: 'Cut width', kind: 'area', value: '#e0ffb0', from: 'track', opacity: 0.42},

  {key: 'mower', group: 'mower', layer: 'mowerIcon', needs: 'body', label: 'Mower icon', kind: 'point', value: '#ff1fa3'},
  {key: 'body', group: 'mower', layer: 'body', needs: 'body', label: 'Mower outline', kind: 'line', value: '#ff1fa3', width: 1.25, opacity: 0.85},
  {key: 'bodySpace', group: 'mower', label: 'Space for the mower', kind: 'line', value: '#ff1fa3', from: 'body', dash: '2 3', width: 1, opacity: 0.4},
  {key: 'dock', group: 'mower', label: 'Docking station', kind: 'point', value: '#2196f3'},

  {key: 'margins', group: 'warnings', layer: 'margins', needs: 'planner', label: 'Too close', kind: 'warning', value: '#ef5350'},
  {key: 'checks', group: 'warnings', layer: 'checks', needs: 'planner', label: 'Collision check fixes', kind: 'warning', value: '#fbc02d'},
  {key: 'jumps', group: 'warnings', label: 'Jumps and navigation errors', kind: 'warning', value: '#ff3b3b'},
  {key: 'marker', group: 'warnings', label: 'Message marker', kind: 'warning', value: '#ff3b3b'},
  {key: 'seen', group: 'warnings', label: 'Seen obstacles', kind: 'point', value: '#ff8a00'},
  {key: 'keptOut', group: 'warnings', label: 'Keep-out circle around obstacles', kind: 'area', value: '#ffb300', from: 'unmowed', opacity: 0.25},

  {key: 'grid', group: 'ground', label: 'Grid', kind: 'line', value: '#ffffff', width: 1, opacity: 0.08},
  {key: 'coverGood', group: 'ground', label: 'Good coverage', kind: 'area', value: '#43a047', opacity: 1},
  {key: 'coverOk', group: 'ground', label: 'Fair coverage', kind: 'area', value: '#fdd835', opacity: 1},
  {key: 'coverBad', group: 'ground', label: 'Poor coverage', kind: 'area', value: '#e53935', opacity: 1},
] as const satisfies readonly MapThing[];

// what there is to switch on a map
export interface MapOffers {
  // the mower's sizes set: its outline and icon and the real edges
  body: boolean;
  // the blade's size known: the strip it cuts
  swath: boolean;
  // the plan shown tells its turns and drives apart, and has moves over what it leaves unmowed
  planParts: boolean;
  planMopUp: boolean;
  // there's a plan being mowed: its rest
  planRest: boolean;
  // the MowBite Planner on the mower: where the mower came too close and what its collision check fixed, only it tells
  planner: boolean;
}

export interface MapThing {
  key: string;
  group: GroupKey;
  label: string;
  // a warning can't be made fainter than half
  kind: 'line' | 'area' | 'point' | 'warning';
  value: string;
  from?: string;
  layer?: string;
  with?: string;
  needs?: keyof MapOffers;
  dash?: string;
  width?: number;
  opacity?: number;
}
export type ThingKey = (typeof THINGS)[number]['key'];
export type Layer = Extract<(typeof THINGS)[number], {layer: string}>['layer'];

type PaletteThings = Partial<Record<ThingKey, Pick<MapThing, 'value' | 'opacity'>>>;
// worlds of colors for the whole map, each with its own in place of the usual ones. the red-green safe one keeps what
// matters apart for eyes that don't tell red from green: areas from obstacles, good from poor, warnings from the lawn
export const PALETTES = [
  {key: undefined, label: 'Default', things: {}},
  {
    key: 'vivid',
    label: 'Vivid',
    things: {
      mow: {value: '#2ea84a', opacity: 0.9},
      obstacle: {value: '#ff3d2e', opacity: 0.95},
      nav: {value: '#18a0ff'},
      unmowed: {value: '#ffc400'},
      coverGood: {value: '#2ea84a'},
      coverOk: {value: '#ffd600'},
      coverBad: {value: '#e8221a'},
    },
  },
  {
    key: 'safe',
    label: 'Red-green safe',
    things: {
      mow: {value: '#2f9c8c', opacity: 0.75},
      obstacle: {value: '#ff8a1f', opacity: 0.9},
      nav: {value: '#56b4e9'},
      unmowed: {value: '#ffe14d'},
      coverGood: {value: '#2f7fd6'},
      coverOk: {value: '#ffe14d'},
      coverBad: {value: '#d9480f'},
      margins: {value: '#ff9800'},
      jumps: {value: '#ff9800'},
      marker: {value: '#ff9800'},
      mower: {value: '#ff5fc0'},
    },
  },
] as const satisfies readonly {key?: string; label: string; things: PaletteThings}[];
export type Palette = (typeof PALETTES)[number]['key'];
export const paletteOf = (palette: Palette): PaletteThings => (PALETTES.find((p) => p.key === palette) ?? PALETTES[0]).things;
// one that takes over another one's color does so in a palette too
export function thingOf(key: ThingKey, palette?: Palette): MapThing & {key: ThingKey; from?: ThingKey} {
  const t: MapThing & {key: ThingKey; from?: ThingKey} = THINGS.find((x) => x.key === key)!;
  const its = paletteOf(palette);
  return {...t, value: (t.from && its[t.from]?.value) ?? t.value, ...its[key]};
}

// drawn as a picture in the garden style, its color is for the plain one
export const PICTURES = 'In the "Garden" style, areas, paths, and obstacles are images. Their colors only apply in the "Plain" style.';
export const isPicture = (t: Pick<MapThing, 'group' | 'kind'>) => t.group === 'areas' && t.kind === 'area';

// the things there are to switch or set on a map, and whether a layer is one of them
export const thingsFor = (offers: MapOffers) => THINGS.filter((t) => !('needs' in t) || offers[t.needs]);
export const offersLayer = (offers: MapOffers, l: Layer) => thingsFor(offers).some((t) => 'layer' in t && t.layer === l);

// the layers gone with these ones off, whatever's ticked for them
export const layersWith = (off: ReadonlySet<Layer>): Layer[] => THINGS.flatMap((t) => ('layer' in t && 'with' in t && off.has(t.with) ? [t.layer] : []));
export const layersOf = (group: GroupKey): Layer[] => THINGS.flatMap((t) => (t.group === group && 'layer' in t ? [t.layer] : []));
// ready-made choices of what the map shows, off: the layers off in it. the first one is how the map is until something's
// switched: the plan's drives without the blade and its moves over what it leaves unmowed are off
export const VIEWS: readonly {key: string; label: string; off: readonly Layer[]; grid: boolean}[] = [
  {key: 'usual', label: 'Default', off: ['planTransit', 'planMopUp'], grid: true},
  {key: 'mowing', label: 'view: Mowing', off: ['order', 'edges', 'planTurns', 'planTransit', 'planMopUp', 'transit', 'body', 'checks'], grid: false},
  {key: 'plan', label: 'Plan', off: layersOf('track'), grid: true},
  {key: 'map', label: 'Map only', off: [...layersOf('plan'), ...layersOf('track'), 'body', ...layersOf('warnings')], grid: true},
];
export type View = (typeof VIEWS)[number];
// the menu keeps the layers switched off
export const layerOn = (hidden: ReadonlySet<Layer>, l: Layer) => !hidden.has(l);
export function thingOn(key: ThingKey, {hidden, showGrid}: {hidden: ReadonlySet<Layer>; showGrid: boolean}) {
  const t = thingOf(key);
  const layer = (t.layer ?? t.with) as Layer | undefined;
  return layer ? layerOn(hidden, layer) : key !== 'grid' || showGrid;
}

// how the part of the plan still to mow is drawn: dots are pellets for the pac-man mower to eat
export const PLAN_STYLES = [
  {key: 'dashed', label: 'dashed'},
  {key: 'solid', label: 'solid'},
  {key: 'dotted', label: 'dotted'},
  {key: 'dots', label: 'pellets'},
] as const;
export type PlanStyle = (typeof PLAN_STYLES)[number]['key'];

// how a thing is drawn besides its color, only what the owner picked
export interface ThingLook {
  dash?: keyof typeof DASHES;
  width?: keyof typeof WIDTHS;
  size?: keyof typeof SIZES;
  opacity?: number;
}
export const WIDTHS = {thin: 0.6, thick: 2} as const;
export const SIZES = {small: 0.75, large: 1.35} as const;
// W: the line's width, the pattern gets longer with it
export const DASHES = {
  solid: {pattern: 'none', cap: 'butt'},
  dashed: {pattern: 'calc(3px + W) calc(3px + W)', cap: 'butt'},
  dotted: {pattern: '0 calc(3px + 1.6 * W)', cap: 'round'},
} as const;
// the pellets of PLAN_STYLES, for the pictures of them
export const PELLETS = '0 7';
export const leastOpacity = (t: Pick<MapThing, 'kind'>) => (t.kind === 'warning' ? 0.5 : 0.1);
export const seenAt = (t: Pick<MapThing, 'kind'>, opacity: number) => Math.min(1, Math.max(leastOpacity(t), opacity));

// The css variables of a look of its own by their first letter, '' without one (MapView.module.css has what's drawn then):
// w(idth), d(ashes), l(ine's ends), s(ize), o(pacity), the palette's without one
export function lookVars(t: Pick<MapThing, 'key' | 'kind' | 'width'>, own?: ThingLook | null, opacity?: number) {
  const look = own ?? {};
  const width = t.width ?? 1;
  const factor = look.width && WIDTHS[look.width];
  const dash = look.dash && DASHES[look.dash];
  const size = look.size && SIZES[look.size];
  const seen = Number.isFinite(look.opacity) ? look.opacity : opacity;
  return {
    w: factor ? `${factor * width}px` : '',
    d: dash ? dash.pattern.replaceAll('W', `var(--w-${t.key}, ${width}px)`) : '',
    l: dash ? dash.cap : '',
    s: size ? `scale(${size})` : '',
    o: seen === undefined ? '' : String(seenAt(t, seen)),
  };
}

// where gps or wifi were good or bad over the last 14 days, one of them at a time
export type Coverage = 'off' | 'gps' | 'wifi';
