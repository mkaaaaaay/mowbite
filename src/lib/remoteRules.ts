// The mower from away as its host tells it (mowbite/host/remote, host.remote_*), without anything of the page: the demo has them too

const STATES = ['off', 'held', 'connecting', 'needs_login', 'needs_approval', 'on'] as const;
export interface RemoteAccess {
  // false where the mower can't do it, reason says why
  available: boolean;
  enabled: boolean;
  state: (typeof STATES)[number];
  // of REMOTE_ACCESS, with held or where it isn't available
  reason: string | null;
  // the mower in that network, null until it's signed in
  name: string | null;
  address: string | null;
  // the end of the sign-in (unix s), null without one
  expires: number | null;
  // the MQTT port there
  port: number;
}

const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
export function parseRemote(said: unknown): RemoteAccess | null {
  const r = (said ?? {}) as Record<string, unknown>;
  const state = STATES.find((s) => s === r.state);
  if (!state || typeof r.port !== 'number') return null;
  return {
    available: r.available === true,
    enabled: r.enabled === true,
    state,
    reason: text(r.reason),
    name: text(r.name),
    address: text(r.address),
    expires: typeof r.expires === 'number' ? r.expires : null,
    port: r.port,
  };
}

const DAY_S = 86400;
const daysLeft = (r: RemoteAccess, now: number) => (r.expires === null ? Infinity : (r.expires - now) / DAY_S);
// whole days until the sign-in ends once it's told (REMOTE_ACCESS_EXPIRES comes 14 days before), else null
const SOON_DAYS = 14;
export function endsIn(r: RemoteAccess, now = Date.now() / 1000): number | null {
  const left = daysLeft(r, now);
  return left > SOON_DAYS ? null : Math.max(0, Math.floor(left));
}
// before that the mower has no page to renew it
const RENEW_DAYS = 30;
export const canRenew = (r: RemoteAccess, now = Date.now() / 1000) => r.state === 'on' && daysLeft(r, now) < RENEW_DAYS;
// a renewal nobody finished yet: the mower still tells its address, signed out it has none
export const renewing = (r: RemoteAccess) => r.state === 'needs_login' && !!r.address;

// what the settings show of it. page: the one to sign in, there or opened already; asking: the call for it runs
export type RemoteView = 'off' | 'unavailable' | 'asking' | 'sign-in' | 'waiting' | 'signed-out' | 'renewing' | 'approval' | 'connecting' | 'held' | 'on';
export function remoteView(r: RemoteAccess, page: 'ready' | 'opened' | null, asking: boolean): RemoteView {
  if (asking) return 'asking';
  if (page) return page === 'ready' ? 'sign-in' : 'waiting';
  switch (r.state) {
    case 'off':
      return r.available ? 'off' : 'unavailable';
    case 'needs_login':
      return renewing(r) ? 'renewing' : 'signed-out';
    case 'needs_approval':
      return 'approval';
    default:
      return r.state;
  }
}
