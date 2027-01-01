import {normalizeKnown, type Kind, type KnownValues} from './redact';

// The last look over a finished package, written apart from the filters on purpose: it searches the parts as they
// would be saved for the known values and for addresses, e-mails and degrees. A hit means no package.

export interface Hit {
  part: string;
  kind: Kind;
}

const word = (c: string | undefined) => c !== undefined && /[a-z0-9]/i.test(c);

// the value as a whole (no letter or digit right before or after it), not as a json key ("max": 3); lower case
function standsIn(hay: string, needle: string): boolean {
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    const end = i + needle.length;
    if (word(hay[i - 1]) || word(hay[end])) continue;
    if (hay[i - 1] === '"' && /^"\s*:/.test(hay.slice(end, end + 8))) continue;
    return true;
  }
  return false;
}

// as written in json by python (ü, \", \\), by wpa_supplicant (\xc3\xbc) and in urls (also !'()* as python's quote)
function written(v: string): Set<string> {
  let json = '';
  for (const c of v) {
    const n = c.charCodeAt(0);
    json += c === '"' || c === '\\' ? '\\' + c : n < 32 || n > 126 ? '\\u' + ('000' + n.toString(16)).slice(-4) : c;
  }
  let hex = '';
  for (const b of new TextEncoder().encode(v)) hex += b < 32 || b > 126 ? '\\x' + ('0' + b.toString(16)).slice(-2) : String.fromCharCode(b);
  const url = encodeURIComponent(v);
  const quote = url.replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16));
  return new Set([v, json, hex, url, quote, url.split('%20').join('+'), quote.split('%20').join('+')].map((s) => s.toLowerCase()));
}

// degrees close to the datum: 5 decimals and more within 0.01, 4 within 0.0002, nmea ddmm.mmmm, times 1e7
function datumIn(text: string, datum: readonly number[]): boolean {
  const close = (v: number, d: number) => datum.some((x) => Math.abs(Math.abs(x) - Math.abs(v)) < d);
  for (const m of text.matchAll(/(?<![\d.])-?(\d+)(\.(\d+))?(?!\d|\.\d)/g)) {
    const [, int, , dec] = m;
    if (dec === undefined) {
      if (int.length > 7 && int.length < 11 && close(Number(int) * 1e-7, 1e-4)) return true;
      continue;
    }
    if (dec.length < 4) continue;
    const v = parseFloat(int + '.' + dec);
    if (close(v, dec.length > 4 ? 0.01 : 0.0002)) return true;
    if (int.length > 2 && close(Math.trunc(v / 100) + (v - Math.trunc(v / 100) * 100) / 60, 0.01)) return true;
  }
  for (const m of text.matchAll(/(?<![\d.,])(\d+),(\d{4,})(?!\d|[.,]\d)/g)) {
    if (close(parseFloat(m[1] + '.' + m[2]), m[2].length > 4 ? 0.01 : 0.0002)) return true;
  }
  return false;
}

function ipv4(text: string): boolean {
  for (const m of text.matchAll(/(^|[^\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?=$|[^\d.]|\.(?!\d))/g)) {
    if (m.slice(2, 6).every((o) => Number(o) <= 255)) return true;
  }
  return false;
}

function ipv6(text: string): boolean {
  for (const m of text.matchAll(/(?<![0-9a-z:.])[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){2,7}(?![0-9a-z:])/gi)) {
    const s = m[0];
    // a prefix ends with :: (2a02:810d:4b3f:1200::/56)
    if (!/\d/.test(s) || (s.endsWith(':') && !(s.endsWith('::') && s.split(':').length > 3))) continue;
    if (s.includes('::') ? s.indexOf('::') === s.lastIndexOf('::') : s.split(':').length === 8) return true;
  }
  return false;
}

// two numbers of degrees side by side without a word, far from the datum too: 6 decimals and more each, after a comma
// or spaces
function degreePair(text: string): boolean {
  for (const m of text.matchAll(/(?<![\d.])(-?\d{1,3}\.\d{6,})(?=( *, *| +)(-?\d{1,3}\.\d{6,})(?![\d.]))/g)) {
    const [a, b] = [Math.abs(Number(m[1])), Math.abs(Number(m[3]))];
    if ((a <= 90 && b <= 180) || (a <= 180 && b <= 90)) return true;
  }
  return false;
}

const SEARCHES: [Kind, (text: string) => boolean][] = [
  ['ip', (t) => ipv4(t) || ipv6(t)],
  ['mac', (t) => /(^|[^0-9a-f:.-])([0-9a-f]{2}([:-])[0-9a-f]{2}(\3[0-9a-f]{2}){4}|(?=[\d.]*[a-f])[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4})($|[^0-9a-f:.-])/i.test(t)],
  ['email', (t) => /(?<![\w.%+-])[\w.%+-]+(@|%40)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/i.test(t)],
  ['place', degreePair],
  // (not the path controller's gains and errors: kp_lat, ki_lon, lat_error)
  ['place', (t) => /(?<![a-z])(?<!k[pid]_)(lat|latitude|lon|lng|longitude|datum(_[a-z]+)?)(?!_error)(_[a-z]+)?["'\s:=]{0,4}-?\d{1,3}\.\d{3,}/i.test(t)],
];

export function finalCheck(parts: readonly {name: string; text: string}[], known: KnownValues): Hit[] {
  const k = normalizeKnown(known);
  const values = k.values.map((v) => ({kind: v.kind, ways: [...written(v.value)]}));
  const hits: Hit[] = [];
  for (const {name, text} of parts) {
    // the filters' placeholders say nothing
    const t = text.replace(/<[a-z]+(-\d+)?>/g, ' ');
    const hay = t.toLowerCase();
    const found = new Set<Kind>();
    for (const v of values) if (v.ways.some((w) => standsIn(hay, w))) found.add(v.kind);
    if (k.datum.length && datumIn(t, k.datum)) found.add('place');
    for (const [kind, search] of SEARCHES) if (search(t)) found.add(kind);
    for (const kind of found) hits.push({part: name, kind});
  }
  return hits;
}
