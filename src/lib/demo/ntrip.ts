import type {NtripAccess} from '../ntrip';
import {NTRIP_PORT, RPC} from '../openmower';
import {demoFlags} from './flags';

// ntrip.* as MowBite OS answers it, on with window.mowbiteDemoNtrip, only ntrip.get with window.mowbiteDemoNtripReadOnly. The list of
// a caster (api 129) can be changed with window.mowbiteDemoNtripList: a reason it can't be had for, 'empty', 'misfit' (none the mower
// can use), 'many' (more than the mower gives) or 'none' for a mower that can't ask for one

interface Stored {
  host: string;
  port: number;
  mountpoint: string;
  version: 1 | 2;
  user: string;
  password: string;
}

// a refusal as the mower sends it
class Refused extends Error {
  code = -32600;
}

const refuse = (reason: string, message: string) => Object.assign(new Error(message), {code: -32000, data: {event: 'NTRIP_REFUSED', reason, message}});

// made up places, the demo's garden is nowhere
const stream = (name: string, place: string, more: object = {}) => ({name, place, format: 'RTCM 3.2', systems: 'GPS+GLO+GAL+BDS', nearest: false, login: 'basic', fee: false, ...more});
const STREAMS = [
  stream('VRS_3_4G', 'Demo state', {nearest: true, fee: true}),
  stream('NEAR_3_4G', 'Demo state', {nearest: true, systems: 'GPS+GLO+GAL'}),
  stream('DEMO00', 'Molehill', {distance: 4210, login: 'none'}),
  stream('DEMO01', 'Clover Valley', {distance: 9960}),
  stream('DEMO02', 'Daisy Bridge', {distance: 23480, systems: 'GPS+GLO'}),
  stream('DEMO03', 'Upper Haystack', {distance: 41200, login: 'digest'}),
  stream('DEMO04', 'Moss End', {distance: 87650}),
  stream('DEMO05', '', {systems: ''}),
];
function streams(host: string, port: number) {
  const wanted = String(demoFlags().mowbiteDemoNtripList ?? '');
  if (/^[A-Z_]+$/.test(wanted)) throw refuse(wanted, `${host}:${port}: ${wanted}`);
  if (wanted === 'empty') return {host, port, total: 0, skipped: 0, mountpoints: []};
  if (wanted === 'misfit') return {host, port, total: 14, skipped: 13, mountpoints: [STREAMS[5]]};
  const many = Array.from({length: 192}, (_, i) => stream(`FAR${String(i).padStart(3, '0')}`, 'Far away', {distance: 100_000 + 1000 * i}));
  return wanted === 'many' ? {host, port, total: 871, skipped: 63, mountpoints: [...STREAMS, ...many]} : {host, port, total: STREAMS.length + 3, skipped: 3, mountpoints: STREAMS};
}

// onSet: an access was stored
export function demoNtrip(state: () => string, onSet: () => void = () => {}): Record<string, (params: unknown) => unknown> {
  let stored: Stored | null = {host: 'caster.example', port: NTRIP_PORT, mountpoint: 'VRS_3_4G', version: 2, user: 'demo', password: 'demo'};
  const answer = (): NtripAccess =>
    stored
      ? {
          configured: true,
          host: stored.host,
          port: stored.port,
          mountpoint: stored.mountpoint,
          version: stored.version,
          has_user: !!stored.user,
          has_password: !!stored.password,
        }
      : {configured: false};
  const idle = (method: string) => {
    if (state() !== 'IDLE') throw new Refused(`${method} only in IDLE`);
  };
  const get = {[RPC.ntripGet]: answer};
  if (demoFlags().mowbiteDemoNtripReadOnly) return get;
  return {
    ...get,
    [RPC.ntripSet]: (params) => {
      idle(RPC.ntripSet);
      const {host, port = NTRIP_PORT, mountpoint, version = 2, user, password} = (params ?? {}) as Partial<Stored>;
      if (typeof host !== 'string' || !host || typeof mountpoint !== 'string' || !mountpoint) throw new Error('host and mountpoint are required');
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('port is 1 to 65535');
      if (version !== 1 && version !== 2) throw new Error('version is 1 or 2');
      // a stored login stays only for the same host and port, another caster needs both ("" for none)
      const same = stored && stored.host === host && stored.port === port ? stored : null;
      for (const [key, value] of [['user', user], ['password', password]] as const)
        if (value === undefined && !same) throw new Error(`${key}: needed for a new caster ("" for none)`);
      stored = {host, port, mountpoint, version, user: user ?? same?.user ?? '', password: password ?? same?.password ?? ''};
      onSet();
      return answer();
    },
    [RPC.ntripDelete]: () => {
      idle(RPC.ntripDelete);
      stored = null;
      return answer();
    },
    ...(demoFlags().mowbiteDemoNtripList !== 'none' && {
      [RPC.ntripMountpoints]: (params: unknown) => {
        const {host, port = NTRIP_PORT} = (params ?? {}) as Partial<Stored>;
        if (typeof host !== 'string' || !host) throw new Error('host is required');
        return streams(host, port);
      },
    }),
  };
}
