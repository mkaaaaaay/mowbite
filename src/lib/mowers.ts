import {awayStore, NotFromAway, whenReached, type AwayAddress} from './away';
import {homeConfirmed, homeStore, homeTold, OtherMowerError, type Expected} from './homeMower';
import {leaveFirst} from './leaving';
import type {SetupWifiGesture} from './mowerOs';
import {isApp} from './native';
import {settingsStore, type OtherMower} from './settings';

// which mower this device looks at: '' is the one the app is served from. switching reloads the
// app, so every connection, cache and page starts clean on the other mower
const KEY = 'mower';
// in the app the list is kept on the phone, there is no mower of its own to keep it on
const APP_KEY = 'appMowers';
// a mower made up inside the app (lib/demo), to look around without one
export const DEMO_ID = 'demo';
const DEMO: OtherMower = {id: DEMO_ID, name: 'Demo', host: ''};
export const isDemo = () => typeof window !== 'undefined' && selectedMowerId() === DEMO_ID;

// a host as it can be typed: a name, an IPv4 address or an IPv6 one in brackets
const HOST = /^(?:[a-z0-9_-]+(?:\.[a-z0-9_-]+)*|\[[0-9a-f.]*:[0-9a-f:.]*\])$/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

// a mower's address as typed: the host, and MowBite's port when one is typed after it (http:// and a path left out).
// null when it isn't an address
export function parseAddress(input: string): {host: string; port: number | null} | null {
  const m = ADDRESS.exec(input.trim());
  const host = (m?.[1] ?? '').toLowerCase();
  // (only digits and dots is an IPv4 address)
  const ip = /^[\d.]+$/.test(host);
  if (!HOST.test(host) || (ip && !(IPV4.test(host) && host.split('.').every((n) => Number(n) < 256)))) return null;
  return {host, port: portOf(m?.[2] ?? '')};
}
const ADDRESS = /^(?:https?:\/\/)?(\[[^\]]*\]|[^/:]*)(?::(\d+))?/i;

// a port as typed: a whole number from 1 to 65535, null for anything else
export function portOf(text: string): number | null {
  const t = text.trim();
  const n = Number(t);
  return /^\d+$/.test(t) && n > 0 && n < 65536 ? n : null;
}

// an address typed with a port after it that isn't one (parseAddress leaves it out)
export const addressPortBad = (input: string) => !!ADDRESS.exec(input.trim())?.[2] && parseAddress(input)?.port === null;

export function appMowers(): OtherMower[] {
  return parseMowers(storedMowers());
}
export function parseMowers(text: string): OtherMower[] {
  try {
    return JSON.parse(text);
  } catch {
    return [];
  }
}

// the list as it's stored, told to who shows it when it changes here (hooks/useAppMowers)
const listeners = new Set<() => void>();
export function storedMowers(): string {
  try {
    return localStorage.getItem(APP_KEY) ?? '[]';
  } catch {
    return '[]';
  }
}
export function onAppMowers(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function saveAppMowers(list: OtherMower[]) {
  try {
    localStorage.setItem(APP_KEY, JSON.stringify(list));
  } catch {}
  listeners.forEach((l) => l());
}

// the mowers there are to switch to: the phone's list in the app, the shared one on a mower
export function mowerList(): OtherMower[] {
  return isApp() ? appMowers() : (settingsStore.snapshot().mowers ?? []);
}

// the mower this page looks at, taken at its first use and kept until the page reloads: another tab picking another one
// or leaving the demo doesn't move it. its entry is taken on its own, it needs the list (in a browser from the settings)
let viewedId: string | null = null;
let viewed: OtherMower | null | undefined;

export function selectedMowerId(): string {
  try {
    return (viewedId ??= localStorage.getItem(KEY) ?? '');
  } catch {
    return '';
  }
}

export function selectedMower(): OtherMower | null {
  if (viewed === undefined) viewed = lookedAt();
  return viewed;
}

function lookedAt(): OtherMower | null {
  const id = selectedMowerId();
  if (id === DEMO_ID) return DEMO;
  const list = mowerList();
  // the app always talks to one of its mowers, the first one if none is picked
  if (isApp()) return list.find((m) => m.id === id) ?? list[0] ?? null;
  return id ? (list.find((m) => m.id === id) ?? null) : null;
}

// inline before anything is drawn (settings' colorBootScript): m, the id of the mower the app looks at as lookedAt has it
export const APP_MOWER_SCRIPT = `var m=localStorage.getItem('${KEY}')||'',l=JSON.parse(localStorage.getItem('${APP_KEY}')||'[]');\
if(m!=='${DEMO_ID}'&&!l.some(function(x){return x.id===m}))m=(l[0]||{}).id||'';`;

// the mower looked at before the demo, leaving it goes back there
const BEFORE_DEMO_KEY = 'mowerBeforeDemo';

// something unsaved asks first (wait: what leaveFirst said, asked already), and only then the choice is written: until
// the reload everything still talks to this one
export function selectMower(id: string, wait = leaveFirst()) {
  if (wait === false) return;
  setTimeout(() => {
    try {
      if (id !== DEMO_ID) localStorage.removeItem(BEFORE_DEMO_KEY);
      else if (!isDemo()) localStorage.setItem(BEFORE_DEMO_KEY, selectedMower()?.id ?? '');
      if (id) localStorage.setItem(KEY, id);
      else localStorage.removeItem(KEY);
    } catch {}
    window.location.reload();
  }, wait);
}

export function leaveDemo() {
  let before = '';
  try {
    before = localStorage.getItem(BEFORE_DEMO_KEY) ?? '';
  } catch {}
  selectMower(before);
}

// a browser whose mower was taken out of the list (on another device too) goes back to the one the page comes from
export function leaveRemoved() {
  const id = selectedMowerId();
  if (!isApp() && id && id !== DEMO_ID && !mowerList().some((m) => m.id === id)) selectMower('');
}

// a key in this device's storage for what's kept for a mower (the one looked at unless named), the key alone for the one
// the page comes from
export function mowerKey(key: string, id = selectedMower()?.id): string {
  return id ? `${key} ${id}` : key;
}

// a mower taken out of the list: what this device kept for it by its id goes (mowerKey: the key, a space, the id), the
// other mowers' and the device's own stay
export function forgetMowerKeys(id: string) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.endsWith(` ${id}`)) localStorage.removeItem(k);
    }
  } catch {}
}

// json kept in this device's storage, null when there's none or it can't be read
export function readStored<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

// null takes it out
export function writeStored(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

// the same for what's kept for the mower looked at (mowerKey)
export const readMower = <T>(key: string) => readStored<T>(mowerKey(key));
export const writeMower = (key: string, value: unknown) => writeStored(mowerKey(key), value);
// one such value heard by the pages that show it. read: what still counts of the stored one, null for none
export function mowerStore<T>(name: string, read: (stored: Partial<T>) => T | null) {
  let kept: {key: string; value: T | null} | null = null;
  const heard = new Set<() => void>();
  return {
    subscribe(l: () => void) {
      heard.add(l);
      return () => void heard.delete(l);
    },
    get(): T | null {
      const key = mowerKey(name);
      if (kept?.key !== key) {
        const stored = readStored<Partial<T>>(key);
        kept = {key, value: stored && read(stored)};
      }
      return kept.value;
    },
    set(value: T | null) {
      const key = mowerKey(name);
      writeStored(key, value);
      kept = {key, value};
      heard.forEach((l) => l());
    },
  };
}

// MowBite's port on a mower: its container's on OpenMower, MowBite OS serves the app itself (masterplan 3.5)
export const CONTAINER_PORT = 8082;
export const OS_PORT = 80;
// the mower's MQTT over websockets (mosquitto on OpenMower, the bridge on MowBite OS)
export const WS_PORT = 9001;
// how long a look for MowBite at an address waits
export const PROBE_MS = 6000;
// what this device found the mower to run, true MowBite OS, false OpenMower, kept for it like mowerKey has it
const OS_KEY = 'mowbiteOs';

// what system.info said about the mower looked at, kept for it (not for the demo)
function noteForMower(key: string, value: unknown) {
  const m = selectedMower();
  if (m && m.id !== DEMO_ID) writeMower(key, value);
}
export const noteOs = (os: boolean) => noteForMower(OS_KEY, os);

// what system.info said last time about the mower looked at, null where it never answered here
export const keptOs = (): boolean | null => {
  const os = readMower<boolean>(OS_KEY);
  return typeof os === 'boolean' ? os : null;
};

// the id of a mower of the list (mowbite/auth/status), kept for its entry once it was connected at home, else the one its
// second address was entered for. null for none, and for the mower the page comes from: that one is always itself
const MOWER_KEY = 'mowerId';
export const noteMower = (id: string) => noteForMower(MOWER_KEY, id);
export function knownMower(m = selectedMower()): string | null {
  return !m || m.id === DEMO_ID ? null : (readStored<string>(mowerKey(MOWER_KEY, m.id)) ?? m.away?.mowerId ?? null);
}
// the owner said that this mower is also the one without an id: it runs OpenMower now and then
const PLAIN_KEY = 'mowerPlain';
export const expectedMower = (): Expected => ({id: knownMower(), plain: readMower<boolean>(PLAIN_KEY) === true});
// the owner says that the mower at the address now is the one of this entry. the second address was the other one's: one the
// app entered goes, it enters the new one itself
export function confirmMower() {
  const {said} = homeStore.get();
  if (said === undefined) return;
  const m = selectedMower();
  if (!isDemo()) noteForMower(PLAIN_KEY, said === null || null);
  if (said !== null && !isDemo()) {
    noteMower(said);
    if (m?.away?.auto) enterAway(m.id, undefined, false);
    else if (m?.away?.mowerId) enterAway(m.id, {...m.away, mowerId: said});
  }
  homeConfirmed();
}

const SETUP_WIFI_KEY = 'mowbiteSetupWifi';

// the gesture that opens the setup WLAN of the mower looked at, kept for when the app can't reach it any more
export const noteSetupWifi = (gesture: SetupWifiGesture | null) => noteForMower(SETUP_WIFI_KEY, gesture);
export const keptSetupWifi = () => readMower<SetupWifiGesture>(SETUP_WIFI_KEY);

// whether MowBite OS serves the app at a host: its app.json there names the app (scripts/version.mjs writes it). only
// an OS that lets another origin read it can tell
export async function osServesApp(host: string): Promise<boolean> {
  try {
    const res = await fetch(`http://${host}:${OS_PORT}/app.json`, {cache: 'no-store', signal: AbortSignal.timeout(PROBE_MS)});
    return res.ok && ((await res.json()) as {owner?: unknown} | null)?.owner === 'mowbite-app';
  } catch {
    return false;
  }
}

type Address = Pick<OtherMower, 'host' | 'appPort'> & {id?: string};
// the port a mower's MowBite answers on: the one typed for it, else the container's, on MowBite OS the OS's (one kept
// with the container's port is taken as not typed there)
export const appPort = (m: Omit<Address, 'host'>): number =>
  m.appPort && m.appPort !== CONTAINER_PORT ? m.appPort : m.id && readStored(mowerKey(OS_KEY, m.id)) ? OS_PORT : CONTAINER_PORT;
// where a mower's MowBite answers
export const mowerBase = (m: Address) => `http://${m.host}:${appPort(m)}`;
// the same MowBite: the same host and port
export const sameMowBite = (a: Address, b: Address) => mowerBase(a).toLowerCase() === mowerBase(b).toLowerCase();

// the mower a push message is about, by the address of its MowBite in the message (the one its settings were saved
// from): the same host and port, else the only one in the list on that host. none when that doesn't tell them apart
export function mowerByAddress(api: string, list: OtherMower[]): OtherMower | undefined {
  let url: URL;
  try {
    url = new URL(api);
  } catch {
    return undefined;
  }
  const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
  const onHost = list.filter((m) => m.host.toLowerCase() === url.hostname);
  return onHost.find((m) => appPort(m) === port) ?? (onHost.length === 1 ? onHost[0] : undefined);
}

// where the selected mower's MowBite answers at home (sensor history, backups, schedule), what's kept for it goes by this
// from away too: mowerFetch takes the address
export function apiBase(): string {
  if (typeof window === 'undefined') return '';
  const m = selectedMower();
  return m && m.id !== DEMO_ID ? mowerBase(m) : '';
}

// the page came from the MowBite of the mower looked at: not the app, not another mower
export const pageFromMower = () => !isApp() && !apiBase();

// a request to the selected mower's MowBite, the demo mower answers it itself
export async function mowerFetch(url: string, init?: RequestInit): Promise<Response> {
  if (isDemo()) return (await import('./demo/api')).demoFetch(url, init);
  const m = selectedMower();
  const reads = (init?.method ?? 'GET') === 'GET';
  const atHome = async () => {
    if (!reads) await homeTold();
    if (!reads && homeStore.get().who === 'other') throw new OtherMowerError();
    return fetch(url, init);
  };
  if (!m?.away) return atHome();
  // with a second address it's first known over which one the mower answers. there nothing is changed on one that isn't
  // known to be the one entered, and nothing read of one that isn't told yet
  await whenReached();
  const away = awayStore.get();
  if (!away) return atHome();
  if (away.who !== 'known' && (away.who !== 'look' || !reads)) throw new NotFromAway();
  const base = apiBase();
  return fetch(url.startsWith(base) ? mowerBase({...m, host: away.address.host}) + url.slice(base.length) : url, init);
}

// the second address of a mower in the app's list entered, changed or taken out (undefined): the one looked at takes it with the
// next try to connect. out: the owner took it out, not the app
export function enterAway(id: string, away: AwayAddress | undefined, out = !away) {
  const change = (m: OtherMower): OtherMower => ({...m, away, noAway: !out ? undefined : m.away?.auto ? m.away.host : m.noAway});
  saveAppMowers(appMowers().map((m) => (m.id === id ? change(m) : m)));
  if (viewed?.id === id) viewed = change(viewed);
}
