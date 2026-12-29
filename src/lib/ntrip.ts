import {fmt, tr} from './i18n';
import {NTRIP_PORT, RPC} from './openmower';
import {NO_MOUNTPOINTS} from './reasonTexts';
import {callRpc} from './rpc';
import {answerError, refusalEvent} from './rpcText';
import {portOf} from './mowers';

// The access to the caster for RTK corrections on a mower with MowBite OS (ntrip.*). User and password only go to the
// mower: it never sends them back, and the app keeps them nowhere but in the open form

export interface NtripAccess {
  configured: boolean;
  host?: string;
  port?: number;
  mountpoint?: string;
  version?: 1 | 2;
  has_user?: boolean;
  has_password?: boolean;
  // why the mower can't use what is stored
  error?: string;
}

export interface NtripForm {
  host: string;
  port: string;
  mountpoint: string;
  version: 1 | 2;
  user: string;
  password: string;
}

// the form for a stored access, user and password always empty
export const ntripForm = (a?: NtripAccess | null): NtripForm => ({
  host: a?.host ?? '',
  port: String(a?.port ?? NTRIP_PORT),
  mountpoint: a?.mountpoint ?? '',
  version: a?.version === 1 ? 1 : 2,
  user: '',
  password: '',
});

// a stored login counts only for the host and port it was saved with
const sameCaster = (stored: NtripAccess | null | undefined, f: NtripForm) =>
  !!stored?.configured && stored.host === f.host.trim() && stored.port === portOf(f.port);

// what's wrong with the caster in the form, in english (the key of its text), null when it can be asked
export function casterProblem(f: Pick<NtripForm, 'host' | 'port'>): string | null {
  const host = f.host.trim();
  if (!host) return 'Enter the host of the caster.';
  if (/[\s/:@]/.test(host)) return 'Only the name of the host, without http://, port or path.';
  if (portOf(f.port) === null) return 'The port is a number from 1 to 65535.';
  return null;
}

// what keeps the form from being sent, the same way
export function ntripProblem(f: NtripForm): string | null {
  const caster = casterProblem(f);
  if (caster) return caster;
  const mountpoint = f.mountpoint.trim();
  if (!mountpoint) return 'Enter the mountpoint.';
  if (/[\s/]/.test(mountpoint)) return 'The mountpoint has no spaces and no slash.';
  return null;
}

// what ntrip.set gets: for the same host and port an empty user or password is left out and the mower keeps the stored
// one; for another caster it needs both, "" for none
export function ntripParams(f: NtripForm, stored: NtripAccess | null | undefined) {
  const same = sameCaster(stored, f);
  const user = f.user.trim();
  const password = f.password;
  return {
    host: f.host.trim(),
    port: portOf(f.port),
    mountpoint: f.mountpoint.trim(),
    version: f.version,
    ...((user || !same) && {user}),
    ...((password || !same) && {password}),
  };
}

// the mower drops a stored login it gets no new one for once the host or the port changes
export function loginDropped(stored: NtripAccess | null | undefined, f: NtripForm): boolean {
  if (!stored?.configured || !(stored.has_user || stored.has_password)) return false;
  return !(f.user.trim() && f.password) && !sameCaster(stored, f);
}

// a text to show without the user and password just typed, whoever put them in it
export const withoutLogin = (text: string, f: Pick<NtripForm, 'user' | 'password'>): string =>
  [f.password, f.user.trim()].filter(Boolean).reduce((t, secret) => t.split(secret).join('***'), text);

// only what the contract names, nothing else an answer might carry
const access = (r: NtripAccess): NtripAccess => ({
  configured: !!r?.configured,
  host: r?.host,
  port: r?.port,
  mountpoint: r?.mountpoint,
  version: r?.version,
  has_user: !!r?.has_user,
  has_password: !!r?.has_password,
  error: r?.error,
});

// a stream a caster lists. The list tells where the garden is: it stays in the open form, nothing keeps it, and it never gets into a
// support package, a log or an error
export interface Mountpoint {
  name: string;
  place: string;
  // the satellite systems as the caster names them, GPS+GLO+GAL
  systems: string;
  // the caster works the corrections out for the mower's place, or picks the station for it
  nearest: boolean;
  // wants the user and password
  login: boolean;
  fee: boolean;
  // m from the mower, none with nearest or while one of the places is unknown
  distance?: number;
}
export interface Mountpoints {
  // those the mower can use, the best first
  list: Mountpoint[];
  // how many the caster has, and whether the mower left some of the fitting ones out for their number
  total: number;
  cut: boolean;
}
interface MountpointAnswer {
  total: number;
  skipped: number;
  mountpoints: (Omit<Mountpoint, 'login'> & {login: 'none' | 'basic' | 'digest'})[];
}

// the mower asks the caster for up to 20 s
const LIST_MS = 25_000;
// what the caster in the form offers, asked without a login. nothing gets stored by it
export async function loadMountpoints(f: Pick<NtripForm, 'host' | 'port'>): Promise<Mountpoints> {
  const r = await callRpc<MountpointAnswer>(RPC.ntripMountpoints, {host: f.host.trim(), port: portOf(f.port)}, LIST_MS);
  return {
    // (the mower can't log in with digest)
    list: r.mountpoints
      .filter((m) => m.login !== 'digest')
      .map(({name, place, systems, nearest, login, fee, distance}) => ({
        name,
        place,
        systems,
        nearest,
        login: login === 'basic',
        fee,
        ...(typeof distance === 'number' && {distance}),
      })),
    total: r.total,
    cut: r.total > r.skipped + r.mountpoints.length,
  };
}

// what the corrections are and where the access comes from, in the settings and in the guide
export const ABOUT_CORRECTIONS =
  'For a position to the centimeter the mower needs corrections from a service like SAPOS. The caster is the server of that service, the mountpoint the stream it sends from there. Host, port, mountpoint and login come with your access to the service.';

// the distance to a station: a decimal below 10 km
export const kmText = (m: number) => `${fmt(m / 1000, m < 9950 ? 1 : 0)} km`;

// a list with nothing in it for the mower, total: how many the caster has
export function nothingFits(total: number): string {
  if (!total) return tr("This service's list is empty. Enter the mountpoint yourself in the field above.");
  return total === 1 ? tr("This service's only mountpoint doesn't work with the mower.") : tr("None of this service's {n} mountpoints work with the mower.", {n: total});
}

// why the list can't be had and what to do
export function listError(e: unknown): string {
  const refused = refusalEvent(e);
  const words = refused?.type === 'NTRIP_REFUSED' ? NO_MOUNTPOINTS[refused.reason ?? ''] : undefined;
  return words ? `${tr(words.help)} ${tr(words.fix)}` : answerError(e);
}

export const loadNtrip = () => callRpc<NtripAccess>(RPC.ntripGet, {}).then(access);
export const saveNtrip = (f: NtripForm, stored: NtripAccess | null | undefined) => callRpc<NtripAccess>(RPC.ntripSet, ntripParams(f, stored)).then(access);
export const deleteNtrip = () => callRpc<NtripAccess>(RPC.ntripDelete, {}).then(access);
