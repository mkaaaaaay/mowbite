import type {MowerMap, Point} from '@/hooks/useMowerMap';

// The map is drawn into a square of WIDTH by HEIGHT svg units, fitted with PADDING round it
export const WIDTH = 400;
export const HEIGHT = 400;
export const PADDING = 20;
// m, the mower's icon at real size without its sizes known
export const MOWER_SIZE = 0.4;
// px, half of what's drawn at its real size at least
export const LEAST_REAL = 7;

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

// the bounds of the areas' outlines and the points of a line being drawn, null for none
export function boundsOf(map: MowerMap): Bounds | null {
  const points = map.areas.flatMap((a) => a.outline);
  if (!points.length) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys)};
}

// square viewBox window, in svg units
export interface View {
  x: number;
  y: number;
  size: number;
}

// all of the map, in the middle of the square. tall: how much of the square's height is seen (0..1), what's drawn that high
// has to fit in it
export function wholeView(height: number, tall: number): View {
  const size = Math.max(WIDTH, (height + 2 * PADDING) / tall);
  return {x: (WIDTH - size) / 2, y: (HEIGHT - size) / 2, size};
}

export type Fit = {scale: number; padX: number; padY: number; minX: number; minY: number};
// the same as the garden's drawing takes it, m its units per meter
export const gardenFit = ({scale, padX, padY, minX, minY}: Fit) => ({minX, minY, m: scale, padX, padY});
// bounds in the square: svg units per meter and the margins round them, whatever doesn't fill the square centered
export function fitIn({minX, maxX, minY, maxY}: Bounds) {
  const scaleX = (WIDTH - 2 * PADDING) / (maxX - minX || 1);
  const scaleY = (HEIGHT - 2 * PADDING) / (maxY - minY || 1);
  const scale = Math.min(scaleX, scaleY);
  return {scale, padX: PADDING + (WIDTH - 2 * PADDING - (maxX - minX) * scale) / 2, padY: PADDING + (HEIGHT - 2 * PADDING - (maxY - minY) * scale) / 2};
}

// a point of the map on the svg: map y points north, svg y points down
export type ToScreen = (x: number, y: number) => [number, number];
export const toScreenOf = ({scale, padX, padY, minX, minY}: Fit): ToScreen => (x, y) => [(x - minX) * scale + padX, HEIGHT - ((y - minY) * scale + padY)];
// and back
export const toMapOf = ({scale, padX, padY, minX, minY}: Fit) => (sx: number, sy: number): [number, number] => [(sx - padX) / scale + minX, (HEIGHT - sy - padY) / scale + minY];
// what a part of the map is drawn with: units per meter, and k one unit at the zoom shown
export interface At {
  toScreen: ToScreen;
  scale: number;
  k: number;
}

// lines in meters as an svg path in the units of the fit
export const pathOf = (lines: readonly (readonly Point[])[], f: Fit, close = false) => {
  const toScreen = toScreenOf(f);
  return lines.map((o) => o.map((p, i) => (i ? 'L' : 'M') + toScreen(p.x, p.y).join(' ')).join('') + (close ? 'Z' : '')).join('');
};

// a line in meters as an svg polyline's points
export const pointsAt = (line: readonly Point[], toScreen: ToScreen) => line.map((p) => toScreen(p.x, p.y).join(',')).join(' ');
export const pointsOf = (line: readonly Point[], f: Fit) => pointsAt(line, toScreenOf(f));

export type Meters = {x: number; y: number; span: number};

// a view (center and width in meters) in svg units and back, for the map fitted as given
export function viewFromMeters(m: Meters, f: Fit): View {
  const size = m.span * f.scale;
  return {x: (m.x - f.minX) * f.scale + f.padX - size / 2, y: HEIGHT - ((m.y - f.minY) * f.scale + f.padY) - size / 2, size};
}

export function viewToMeters(v: View, f: Fit): Meters {
  return {x: (v.x + v.size / 2 - f.padX) / f.scale + f.minX, y: (HEIGHT - v.y - v.size / 2 - f.padY) / f.scale + f.minY, span: v.size / f.scale};
}

// the svg of a map that can be moved: SPAN frames wide with the view in its middle, a pan or pinch slides it under the
// frame and finds the map already drawn round the edges
export const SPAN = 3;
