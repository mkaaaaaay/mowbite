import {tr} from './i18n';

// the rows of the overview's values: two to a row, one over the whole row where it's wide or left without a partner

export interface Fact {
  key: string;
  label: string;
  // "main · what's plainer after it"
  value: string;
  warn?: boolean;
  wide?: boolean;
  extra?: React.ReactNode;
  // several short values in one row, each with its own name
  parts?: {key: string; label: string; value: string; warn?: boolean}[];
}

// tight: the values without what follows them in half a row, narrow: one to a row
export type FactFit = 'full' | 'tight' | 'narrow';
// what the edges and gaps of two fields take (px), and how many digits have to fit beside them
const EDGES = 62;
const FULL = 31.807;
const TIGHT = 24.256;
// width: the card's inside, digit: one as it's drawn (px). bigger text needs more room, the edges don't
export function factFit(width: number, digit: number): FactFit {
  const digits = (width - EDGES) / digit;
  return digits >= FULL ? 'full' : digits >= TIGHT ? 'tight' : 'narrow';
}

export const mainOf = (value: string) => value.split(' · ')[0];

// half a row of a tight card has room for about this many characters
const HALF_ROW = 16;

export const LEFT_ESC = 'om_left_esc_temp';
export const RIGHT_ESC = 'om_right_esc_temp';

// both drive controllers in one row
export function joinEscs(temps: Fact[]): Fact[] {
  const left = temps.find((t) => t.key === LEFT_ESC);
  const right = temps.find((t) => t.key === RIGHT_ESC);
  if (!left || !right) return temps;
  const both: Fact = {key: 'escs', label: tr('ESCs'), value: '', wide: true, parts: [{...left, label: tr('left')}, {...right, label: tr('right')}]};
  return temps.flatMap((t) => (t === left ? [both] : t === right ? [] : [t]));
}

// which ones get a whole row, so every row is filled
export function wholeRows(items: Fact[], fit: FactFit): boolean[] {
  if (fit === 'narrow') return items.map(() => true);
  const whole = items.map((f) => !!f.wide || (fit === 'tight' && f.label.length + mainOf(f.value).length > HALF_ROW));
  let single = -1;
  whole.forEach((w, i) => {
    if (w && single >= 0) whole[single] = true;
    single = w || single >= 0 ? -1 : i;
  });
  if (single >= 0) whole[single] = true;
  return whole;
}
