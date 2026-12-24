import type {Datum} from '../imagery';
import type {OtherMower} from '../settings';

// Free text for a support package: the known values of this mower and patterns for what else may stand in a log are
// replaced by placeholders. The known values are only held in memory, nothing here writes them anywhere.

export type Kind = 'ip' | 'mac' | 'host' | 'email' | 'ssid' | 'user' | 'area' | 'mower' | 'ntrip' | 'push' | 'secret' | 'place';

export interface Known {
  kind: Kind;
  value: string;
}

export interface KnownValues {
  values: Known[];
  // lat and lon of the map's datum
  datum: number[];
}

// a password, user or login as a whole part of a name (ntrip_password, mqtt_pass), not perimeter_passes or relogin_window
const PASS = '(?<![a-z])(?:pass(?:word|wd|phrase|wort)?|kennwort|pwd|psk)(?![a-z])';
const USER = '(?<![a-z])(?:user(?:name|id)?|login)(?![a-z])';
// a secret also as a number; key and mqtt only as text (a sort key, a port)
const SECRET = `${PASS}|token|secret`;
// parameters never to give out, whatever OpenMower calls them, and what their value is when it's a string (first match)
const PRIVATE_PARAMS: [RegExp, Kind | 'address'][] = [
  [/host|uri|url|bind_ip/i, 'address'],
  [new RegExp(USER, 'i'), 'user'],
  [new RegExp(`${SECRET}|key|mqtt`, 'i'), 'secret'],
  [/datum/i, 'place'],
  [/ntrip/i, 'ntrip'],
];
const NUMBER_SECRET = new RegExp(SECRET, 'i');
// the parts of a name in camelCase apart too: ntripUser, casterPassword
const nameParts = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
const privateKind = (parts: string) => PRIVATE_PARAMS.find(([r]) => r.test(parts))?.[1];
export const privateParam = (key: string) => privateKind(nameParts(key)) !== undefined;

// names that say nothing about anyone: defaults of OpenMower, MowBite and the usual images, words a host starts with
const GENERIC = new Set(
  'openmower mowbite localhost root pi ubuntu debian admin user none null default guest public anonymous mower ntrip caster api push server host robot www'.split(
    ' ',
  ),
);
const isGeneric = (v: string) => GENERIC.has(v.toLowerCase());
// an area named by one ordinary word says nothing either, and the word is everywhere (path, dock); in fields it's replaced
const AREA_WORDS = new Set(
  'path dock tree lawn garden front back side left right north south east west area zone bed beds pond pool house terrace patio hedge drive way nav mow obstacle station weg rasen garten vorgarten hinten vorne seite links rechts haus terrasse beet teich hecke baum einfahrt hof'.split(
    ' ',
  ),
);

// shorter values would hit ordinary words; they are still replaced where a field holds them (area names)
const MIN_KNOWN = 3;
// a short value without a letter is a number of the package itself too (a port, seconds), true and false its words;
// addresses and logins of digits still count (an ntrip user 4711)
const DIGITS_KEPT = new Set<Kind>(['ip', 'mac', 'user', 'secret', 'ntrip', 'push']);
const telling = (kind: Kind, v: string) => (/\p{L}/u.test(v) ? !/^(true|false)$/i.test(v) : DIGITS_KEPT.has(kind) || v.length >= 6);

// trimmed, each value once (the first kind wins), without short and generic ones, in the order given
export function normalizeKnown(k: KnownValues): KnownValues {
  const seen = new Set<string>();
  const values: Known[] = [];
  for (const {kind, value} of k.values) {
    const v = value.trim();
    if (v.length < MIN_KNOWN || isGeneric(v) || !telling(kind, v) || (kind === 'area' && AREA_WORDS.has(v.toLowerCase())) || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    values.push({kind, value: v});
  }
  return {values, datum: k.datum.filter((d) => Number.isFinite(d) && Math.abs(d) >= 0.001)};
}

// how a value may be written in a json answer (python's json.dumps escapes all but ascii), by wpa_supplicant (\\xNN for
// each byte outside ascii) or in a url (python's quote also escapes !'()*)
function spellings(v: string): string[] {
  const json = JSON.stringify(v)
    .slice(1, -1)
    .replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const bytes = [...new TextEncoder().encode(v)].map((b) => (b < 0x20 || b > 0x7e ? `\\x${b.toString(16).padStart(2, '0')}` : String.fromCharCode(b))).join('');
  const url = encodeURIComponent(v);
  const quoted = url.replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return [...new Set([v, json, bytes, url, quoted, url.replace(/%20/g, '+'), quoted.replace(/%20/g, '+')])];
}

// a number written as degrees near one of the datum's: decimal (5 digits and more within about a kilometre, 4 digits
// within 20 m), nmea's ddmm.mmmm, or degrees times 1e7. local metres with 3 decimals never count
export function nearDatum(datum: readonly number[], int: string, dec: string): boolean {
  const near = (v: number, within: number) => datum.some((d) => Math.abs(Math.abs(v) - Math.abs(d)) < within);
  if (dec.length >= 4) {
    const v = Number(`${int}.${dec}`);
    if (near(v, dec.length >= 5 ? 0.01 : 2e-4)) return true;
    return int.length >= 3 && near(Math.floor(v / 100) + (v % 100) / 60, 0.01);
  }
  return !dec && int.length >= 8 && int.length <= 10 && near(Number(int) / 1e7, 1e-4);
}

// two numbers side by side that read as degrees, lat and lon either way round, each with 6 decimals and more (a few
// cm): "48.1371234, 11.5753456" or "48.1371234 11.5753456", wherever the datum is. not across a tab or a line (tsv, json)
const DEGREES = /(?<![\d.])-?\d{1,3}\.\d{6,}(?![\d.])/g;
const PAIR_GAP = /^ *, *$|^ +$/;
const isPair = (a: number, b: number) => (Math.abs(a) <= 90 && Math.abs(b) <= 180) || (Math.abs(a) <= 180 && Math.abs(b) <= 90);

// the spans of such pairs, a number in two of them once
function degreePairs(text: string): [number, number][] {
  const found = [...text.matchAll(DEGREES)].map((m) => ({at: m.index, end: m.index + m[0].length, v: Number(m[0])}));
  const spans: [number, number][] = [];
  for (let i = 0; i + 1 < found.length; i++) {
    const [a, b] = [found[i], found[i + 1]];
    if (!PAIR_GAP.test(text.slice(a.end, b.at)) || !isPair(a.v, b.v)) continue;
    if (spans.length && spans[spans.length - 1][1] >= a.at) spans[spans.length - 1][1] = b.end;
    else spans.push([a.at, b.end]);
  }
  return spans;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const OCTET = '(?:25[0-5]|2[0-4]\\d|[01]?\\d?\\d)';
const HEX4 = '[0-9A-Fa-f]{1,4}';
const LOCAL_SUFFIX =
  '(?:local|lan|home|internal|localdomain|fritz\\.box|speedport\\.ip|home\\.arpa|duckdns\\.org|myfritz\\.net|dyndns\\.org|ddns\\.net|no-ip\\.\\w+)';
const SECRET_KEYS =
  'password|passwd|passphrase|passwort|kennwort|pass|pwd|secret|token|api_?key|key|auth|user(?:name)?|benutzer(?:name)?|login|psk|mountpoint|e?mail|host(?:name)?|server|caster';
// a value: quoted as a whole, else up to a space or the end of a list
const VALUE = `("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\n]|'')*'|[^\\s,;&})\\]]+)`;

const PATTERN = {
  url: /\b([a-z][a-z0-9+.-]{1,15}:\/\/)(?:([^\s/?#@<>]*)@)?(\[[0-9A-Fa-f:.]+\]|[^\s/?#:<>"'\])}]+)/gi,
  // user:password@host without a scheme
  login: /(?<![\w.%+-])[\w.-]+:[^\s@/:<>]+@([\w-]+(?:\.[\w-]+)+)/g,
  email: /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
  mac: /(?<![0-9A-Fa-f:.-])(?:(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}|(?=[0-9.]*[A-Fa-f])[0-9A-Fa-f]{4}\.[0-9A-Fa-f]{4}\.[0-9A-Fa-f]{4})(?![0-9A-Fa-f:.-])/g,
  ipv4: new RegExp(`(?<![\\d.])(?:${OCTET}\\.){3}${OCTET}(?!\\d|\\.\\d)`, 'g'),
  ipv6: new RegExp(
    `(?<![0-9A-Za-z:.])(?=[0-9A-Fa-f:]*\\d)(?:(?:${HEX4}:){7}${HEX4}|(?:${HEX4}:){1,6}(?::${HEX4}){1,6}|(?:${HEX4}:){2,7}:)(?![0-9A-Za-z:])`,
    'g',
  ),
  localHost: new RegExp(`(?<![\\w.-])([A-Za-z0-9-]+)((?:\\.[A-Za-z0-9-]+)*\\.${LOCAL_SUFFIX})(?![\\w-]|\\.[A-Za-z0-9])`, 'gi'),
  // a name with a dot and a port: rtk2go.com:2101, caster.example.de:2101, not a file and its line (app.module.ts:42)
  hostPort: /(?<![\w.-])[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?!(?:[cm]?js|tsx?|jsx|py|c|cc|cpp|h|hpp|json|ya?ml|launch|xml|sh|go|rs|java|kt|map|log|txt|html|css)\b)[A-Za-z]{2,}(?=:\d{2,5}\b)/g,
  // a caster's mountpoint after its address and port: host:2101/MOUNT as the ntrip client logs it, in a url only on the
  // caster ports 21xx (a web address keeps its path)
  mountpoint: /(:\/\/)?(<(?:host|ip)-\d+>):(\d{2,5})\/([A-Za-z0-9_.-]+)/g,
  userPath: /(\/home\/|\/Users\/|[A-Za-z]:(?:\\{1,2})Users(?:\\{1,2}))([^/\\\s"'<>]+)/g,
  // a quoted wifi name or password after its word, a wifi name up to the end of the line
  quoted: /(?<![A-Za-z])(e?ssid|password|passphrase|psk)(\s+)("[^"\n]*"|'[^'\n]*')/gi,
  ssid: /(?<![A-Za-z])(e?ssid)(["']?\s*[:=]\s*)("(?:[^"\\\n]|\\.)*"|'(?:[^'\n]|'')*'|[^\s"'<][^\n,;]*)/gi,
  // a password or a name may have spaces and commas: up to the next key or the end of the line (not in json, its
  // strings are quoted)
  passphrase:
    /(?<![A-Za-z])(password|passwd|passphrase|passwort|kennwort|pwd|psk|user(?:name)?|benutzer(?:name)?|login)(\s*[:=]\s*)([^\s"'<](?:(?![ \t]{1,8}[\w-]{1,40}[ \t]{0,8}[:=])[^\n&])*)/gi,
  keyed: new RegExp(`(?<![A-Za-z])(${SECRET_KEYS})(["']?\\s*[:=]\\s*)${VALUE}`, 'gi'),
  // --password x, <param name="ntrip_password" value="x"/>
  flag: new RegExp(`(?<![\\w-])(--?(?:${SECRET_KEYS}))(\\s+|=)([^\\s-][^\\s]*)`, 'gi'),
  xml: new RegExp(`(name=["'][^"']*(?:${SECRET_KEYS})[^"']*["']\\s+value=["'])([^"']*)`, 'gi'),
  bearer: /\b(bearer)(\s+)[A-Za-z0-9._~+/=-]{6,}|(?<=authorization["']?\s*[:=]\s*["']?)(basic)(\s+)[A-Za-z0-9._~+/=-]{6,}/gi,
  // up to three numbers after the word: "Datum: 52.273, 9.781, 85.1"; a date (Datum: 04.12.2026) isn't one, nor the path
  // controller's gains and errors (kp_lat, ki_lon, lat_error)
  degrees:
    /(?<![A-Za-z])(?<!k[pid]_)(lat(?:itude)?|lon(?:gitude)?|lng|datum(?:_[a-z]+)?)(?!_error)((?:_[a-z]+)?["']?\s*[:=]?\s*["']?)-?\d+\.\d+(?!\d|\.\d)(?:\s*,\s*-?\d+\.\d+(?!\d|\.\d)){0,2}/gi,
  // long strings of mixed case and digits, the way tokens and keys look; plain hex (hashes, ids) stays. ntfy's tokens
  token: /(?<![A-Za-z0-9+/_=-])(?:(?=[A-Za-z0-9+/_=-]*[a-z])(?=[A-Za-z0-9+/_=-]*[A-Z])(?=[A-Za-z0-9+/_=-]*\d)[A-Za-z0-9+/_=-]{24,}|tk_[a-z0-9]{20,})/g,
  // also next to letters: 52.2734561N, map_52.2734561.json
  number: /(?<![\d.])-?(\d+)(?:\.(\d+))?(?!\d|\.\d)/g,
  // 52,2734561 the way some locales write it
  comma: /(?<![\d.,])(\d+),(\d{4,})(?!\d|[.,]\d)/g,
};

const IPV4_ONLY = new RegExp(`^(?:${OCTET}\\.){3}${OCTET}$`);
const isPlaceholder = (v: string) => /^["']?<[a-z]+(?:-\d+)?>["']?$/.test(v);
// what a key's value is that tells nothing: null, true and false, a number where the word means something else (a mow
// pass, a sort key), a generic host
function keepValue(key: string, value: string): boolean {
  if (/^(null|true|false)$/i.test(value)) return true;
  const k = key.toLowerCase().replace(/^-+/, '');
  if (/^-?\d+(\.\d+)?$/.test(value)) return /^(key|auth|pass|host(name)?|server|caster)$/.test(k);
  return /^(host(name)?|server)$/.test(k) && isGeneric(value.replace(/^["']|["']$/g, ''));
}

// one per package: the same value gets the same placeholder in every part, counted by kind
export class Redactor {
  counts: Partial<Record<Kind, number>> = {};
  private names = new Map<string, string>();
  private numbers: Partial<Record<Kind, number>> = {};
  // every spelling of a known value (lower case) -> the value
  private known = new Map<string, Known>();
  // the spellings as given: the pattern is built from them, as lower case can change a letter's length (İ)
  private spelled = new Set<string>();
  private knownRe: RegExp | null = null;
  private knownAny: RegExp | null = null;
  private datum: number[];

  constructor(known: KnownValues = {values: [], datum: []}) {
    const k = normalizeKnown(known);
    // numbered in the order given (areas in map order, also those named by an ordinary word), matched longest first
    for (const v of known.values) if (v.kind === 'area' && v.value.trim()) this.name('area', v.value.trim());
    for (const v of k.values) {
      this.name(v.kind, v.value);
      for (const s of spellings(v.value)) {
        this.spelled.add(s);
        if (!this.known.has(s.toLowerCase())) this.known.set(s.toLowerCase(), v);
      }
    }
    const all = [...this.spelled].sort((a, b) => b.length - a.length);
    if (all.length) this.knownRe = new RegExp(`(?<![A-Za-z0-9])(?:${all.map(escape).join('|')})(?![A-Za-z0-9])`, 'gi');
    if (this.knownRe) this.knownAny = new RegExp(this.knownRe.source, 'i');
    this.datum = k.datum;
  }

  // the placeholder of a value, numbered per kind; secrets and places all alike
  private name(kind: Kind, value: string): string {
    if (kind === 'secret' || kind === 'place') return `<${kind}>`;
    const key = `${kind} ${value.toLowerCase()}`;
    let n = this.names.get(key);
    if (!n) {
      const i = (this.numbers[kind] ?? 0) + 1;
      this.numbers[kind] = i;
      n = `<${kind}-${i}>`;
      this.names.set(key, n);
    }
    return n;
  }

  // replaced: the placeholder, counted; a generic host or user (by what tells it) stays as it is
  private put(kind: Kind, value: string, tell = value): string {
    if ((kind === 'host' || kind === 'user') && isGeneric(tell)) return value;
    this.counts[kind] = (this.counts[kind] ?? 0) + 1;
    return this.name(kind, value);
  }

  // an area's name where a field holds it, however short; its placeholder stays as it is
  area(value: string): string {
    return /^<area-\d+>$/.test(value) ? value : this.put('area', value.trim());
  }

  // a number where a field holds it: one that reads as degrees near the datum goes
  number(n: number): number | string {
    const [int, dec = ''] = String(Math.abs(n)).split('.');
    return this.datum.length && !/e/i.test(int) && nearDatum(this.datum, int, dec) ? this.put('place', '') : n;
  }

  // replaced as text() does, counted apart: the counts so far stay as they are
  counted(s: string): {text: string; counts: Partial<Record<Kind, number>>} {
    const kept = this.counts;
    this.counts = {};
    try {
      return {text: this.text(s), counts: this.counts};
    } finally {
      this.counts = kept;
    }
  }

  // the known values wherever they stand, also in a field's name or a fixed word: a finished part once more, as the final
  // check reads it
  knownIn(s: string, count = true, quoted = false): string {
    if (!this.knownRe) return s;
    return s.replace(this.knownRe, (m: string, at: number) => {
      // a placeholder stays as it is: <secret>, <ssid-1>, also its number
      if (s[at - 1] === '<' && /^(-\d+)?>/.test(s.slice(at + m.length, at + m.length + 8))) return m;
      if (s[at + m.length] === '>' && /^\d+$/.test(m) && /<[a-z]+-$/.test(s.slice(Math.max(0, at - 12), at))) return m;
      const v = this.known.get(m.toLowerCase())!;
      const p = count ? this.put(v.kind, v.value) : this.name(v.kind, v.value);
      return quoted ? `"${p}"` : p;
    });
  }

  // json the same way, a known value outside its strings (a number) as a string: the json stays valid
  knownInJson(s: string, count = true): string {
    if (!this.knownAny?.test(s)) return s;
    return s.replace(/"[^"\\]*(?:\\.[^"\\]*)*"|[^"]+/g, (t) => this.knownIn(t, count, t[0] !== '"'));
  }

  text(s: string): string {
    let out = s;
    const secret = (_m: string, key: string, sep: string, value: string) => {
      if (isPlaceholder(value) || keepValue(key, value)) return _m;
      const q = value[0] === '"' || value[0] === "'" ? value[0] : '';
      return `${key}${sep}${q}${this.put('secret', '')}${q}`;
    };
    out = out.replace(PATTERN.url, (_m, scheme: string, login: string | undefined, host: string) => {
      if (login !== undefined) this.put('secret', '');
      const bare = host.replace(/^\[|\]$/g, '');
      const kind = IPV4_ONLY.test(bare) || host.startsWith('[') ? 'ip' : this.known.get(bare.toLowerCase())?.kind === 'ip' ? 'ip' : 'host';
      return `${scheme}${this.put(kind, bare)}`;
    });
    out = out.replace(PATTERN.login, (_m, host: string) => `${this.put('secret', '')}@${this.put(IPV4_ONLY.test(host) ? 'ip' : 'host', host)}`);
    out = out.replace(PATTERN.email, (m) => this.put('email', m.replace('%40', '@')));
    out = this.knownIn(out);
    if (this.datum.length) {
      const place = (m: string, int: string, dec = '') => (nearDatum(this.datum, int, dec) ? this.put('place', '') : m);
      out = out.replace(PATTERN.number, place).replace(PATTERN.comma, place);
    }
    for (const [at, end] of degreePairs(out).reverse()) out = out.slice(0, at) + this.put('place', '') + out.slice(end);
    out = out.replace(PATTERN.mac, (m) => this.put('mac', m));
    out = out.replace(PATTERN.ipv4, (m) => this.put('ip', m));
    out = out.replace(PATTERN.ipv6, (m) => this.put('ip', m));
    out = out.replace(PATTERN.localHost, (m, first: string) => this.put('host', m, first));
    out = out.replace(PATTERN.hostPort, (m) => this.put('host', m));
    out = out.replace(PATTERN.mountpoint, (m, scheme: string | undefined, host: string, port: string, mount: string) =>
      scheme && !/^21\d\d$/.test(port) ? m : `${scheme ?? ''}${host}:${port}/${this.put('ntrip', mount)}`,
    );
    out = out.replace(PATTERN.userPath, (_m, dir: string, user: string) => `${dir}${this.put('user', user)}`);
    out = out.replace(PATTERN.quoted, secret);
    out = out.replace(PATTERN.ssid, secret);
    out = out.replace(PATTERN.passphrase, secret);
    out = out.replace(PATTERN.bearer, (m, w1?: string, g1?: string, w2?: string, g2?: string) => `${w1 ?? w2}${g1 ?? g2}${this.put('secret', '')}`);
    out = out.replace(PATTERN.keyed, secret);
    out = out.replace(PATTERN.flag, secret);
    out = out.replace(PATTERN.xml, (m, head: string, value: string) => (isPlaceholder(value) || !value ? m : `${head}${this.put('secret', '')}`));
    out = out.replace(PATTERN.degrees, (_m, key: string, sep: string) => `${key}${sep}${this.put('place', '')}`);
    out = out.replace(PATTERN.token, () => this.put('secret', ''));
    return out;
  }
}

export interface KnownInput {
  // the app's list of mowers: their names and addresses
  mowers?: Partial<Pick<OtherMower, 'name' | 'host'>>[];
  // area names in map order, so the placeholders follow it
  areas?: (string | undefined)[];
  datum?: Datum | null;
  // OpenMower's parameters: strings under a private name are known values too, datum_lat/long the datum
  params?: Record<string, unknown>;
  ip?: string[];
  ssid?: string[];
  // values that identify the device (the hash of its serial number)
  secrets?: string[];
  // casters and their mountpoints, MowBite OS's from its CORRECTIONS events
  ntrip?: {host?: string; mountpoint?: string; user?: string}[];
  push?: {server?: string; topic?: string; token?: string; name?: string; url?: string; pushes?: string[]};
}

const hostOf = (s: string) => s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^[^@/]*@/, '').split(/[/:?#]/)[0];

// an address as a known value: an ip or a host name, a mower's or one in the home network also by its first label (logs
// often say only that; a mower may have a tailscale or dyndns name)
function address(host: string | undefined, mower = false): Known[] {
  const h = host ? hostOf(host.trim()) : '';
  if (!h) return [];
  if (IPV4_ONLY.test(h) || h.includes(':')) return [{kind: 'ip', value: h}];
  const first = h.split('.')[0];
  const local = mower || new RegExp(`\\.${LOCAL_SUFFIX}$`, 'i').test(h);
  return [{kind: 'host', value: h}, ...(local && first !== h ? [{kind: 'host' as const, value: first}] : [])];
}

export function knownFrom(k: KnownInput): KnownValues {
  const v: Known[] = [];
  const datum = k.datum ? [k.datum.lat, k.datum.lon] : [];
  const add = (kind: Kind, value: unknown) => typeof value === 'string' && v.push({kind, value});
  for (const name of k.areas ?? []) add('area', name);
  for (const m of k.mowers ?? []) {
    add('mower', m.name);
    v.push(...address(m.host, true));
  }
  for (const ip of k.ip ?? []) add('ip', ip);
  for (const s of k.ssid ?? []) add('ssid', s);
  for (const s of k.secrets ?? []) add('secret', s);
  for (const n of k.ntrip ?? []) {
    v.push(...address(n.host));
    add('ntrip', n.mountpoint);
    add('user', n.user);
  }
  if (k.push) {
    v.push(...address(k.push.server), ...address(k.push.url));
    add('push', k.push.topic);
    add('secret', k.push.token);
    add('mower', k.push.name);
    for (const p of k.push.pushes ?? []) add('push', p);
  }
  for (const [key, value] of Object.entries(k.params ?? {})) {
    if (/datum_(lat|lon)/i.test(key) && Number.isFinite(Number(value)) && value !== '') datum.push(Number(value));
    const parts = nameParts(key);
    const kind = privateKind(parts);
    if (typeof value === 'string') {
      if (kind === 'address') v.push(...address(value));
      else if (kind && kind !== 'place') add(kind, value);
    } else if (typeof value === 'number' && (kind === 'user' || NUMBER_SECRET.test(parts))) add(kind === 'user' ? 'user' : 'secret', String(value));
  }
  return {values: v, datum};
}
