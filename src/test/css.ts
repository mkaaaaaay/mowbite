import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

// The stylesheets for the tests: their rules, and their colours worked out in each theme
export const src = fileURLToPath(new URL('..', import.meta.url));
export const files = (ending: RegExp, dir = src): string[] =>
  readdirSync(dir, {withFileTypes: true}).flatMap((e) => (e.isDirectory() ? files(ending, join(dir, e.name)) : ending.test(e.name) ? [join(dir, e.name)] : []));

export type Rule = {selectors: string[]; values: [string, string][]};
const read = new Map<string, Rule[]>();
export function rules(file: string): Rule[] {
  const known = read.get(file);
  if (known) return known;
  const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const all = [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, of, body]): Rule => ({
    selectors: of.split(/[;,]/).map((s) => s.trim()),
    values: [...body.matchAll(/([\w-]+):\s*([^;]+?)\s*(?:;|$)/g)].map((m) => [m[1], m[2]]),
  }));
  read.set(file, all);
  return all;
}
export type Values = Record<string, string>;
export const declared = (file: string, selector: string): Values =>
  Object.fromEntries(rules(file).flatMap((r) => (r.selectors.includes(selector) ? r.values : [])));

export const globals = join(src, 'app/globals.css');
export const THEMES = ['light', 'dark', 'frost', 'aurora', 'sunny', 'openmower'] as const;
export type Theme = (typeof THEMES)[number];
export const at = (theme: Theme) => (theme === 'light' ? ':root' : `:root[data-theme='${theme}']`);
export const tokens = (theme: Theme): Values => ({...declared(globals, ':root'), ...declared(globals, at(theme))});

export type Colour = {rgb: number[]; a: number};
export const WHITE: Colour = {rgb: [255, 255, 255], a: 1};
export const over = (top: Colour, under: Colour): Colour => ({rgb: top.rgb.map((v, i) => v * top.a + under.rgb[i] * (1 - top.a)), a: 1});
// a colour as it's written: a token, hex, rgba or a mix of them
export function colour(value: string, t: Values): Colour {
  const v = value.trim();
  if (v === 'transparent') return {rgb: [0, 0, 0], a: 0};
  const name = v.match(/^var\((--[\w-]+)\)$/)?.[1];
  if (name) return colour(t[name], t);
  const hex = v.match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (hex) return {rgb: (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map((h) => parseInt(h, 16)), a: 1};
  const mix = v.match(/^color-mix\(in srgb, (.+) (\d+)%, ([^,]+)\)$/);
  if (mix) {
    const [top, share, under] = [colour(mix[1], t), Number(mix[2]) / 100, colour(mix[3], t)];
    return under.a ? over({...top, a: share}, under) : {...top, a: share};
  }
  const rgba = v.match(/^rgba\(([^)]+)\)$/)?.[1].split(',').map(Number);
  if (rgba) return {rgb: rgba.slice(0, 3), a: rgba[3]};
  throw new Error(`no colour: ${value}`);
}

const luminance = ({rgb}: Colour) => {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: Colour, b: Colour) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// how well a rule's words read on its own background, which lies on under
export function wordsOn({color, background}: Values, t: Values, under = WHITE) {
  const ground = over(colour(background, t), under);
  return contrast(over(colour(color, t), ground), ground);
}
