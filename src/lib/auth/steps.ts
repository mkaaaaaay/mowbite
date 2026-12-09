import {BUSY_MS, type AuthStatus} from './login';

// the steps of turning the login on (on), a new password at the mower (forgot), the first password of a mower that is
// on without one (unset) and turning it off (off). the mower's status moves them on, times by the mower's clock (s)
export type FlowKind = 'on' | 'forgot' | 'unset' | 'off';
export type Phase =
  | {at: 'intro'}
  // asked for the window, until: when the mower stops waiting for the press, seen: its status showed this request
  | {at: 'press'; until: number | null; seen?: boolean}
  // atPassword: turned down when the password went out, not at the request
  | {at: 'refused'; reason: string; retryAt?: number; atPassword?: boolean}
  // arm or disarm sent at since, seen: the mower showed it busy since
  | {at: 'busy'; since: number; seen: boolean}
  // message: the mower's detail, none when it didn't answer in time
  | {at: 'failed'; message?: string; unanswered?: boolean}
  // closed: the window is gone while the password was typed. why as the mower says: key, taken back by a press there;
  // gone, before its time otherwise or without a reason; none, it ran out (or the mower doesn't say)
  | {at: 'password'; closed: boolean; why?: 'key' | 'gone'}
  | {at: 'ha'}
  // another device set the password while this one was at it
  | {at: 'taken'}
  | {at: 'done'};

// this device in the steps: the commit of the request it made (login.windowCommit), setting: its own password is on its
// way to the mower or set
export interface Mine {
  commit: string | null;
  setting: boolean;
}
// the request this device made is gone before its time, without a window: the mower moved or another device asked too
export const REQUEST_GONE = 'REQUEST_GONE';
// the clocks agree to about a second: a request gone this close to its end ran out
const GONE_S = 5;
// and a press in the last moment of a request still opens its window
const LATE_S = 2;

const BUSY_S = BUSY_MS / 1000;
const anyWindow = (s: AuthStatus | null, now: number) => (s?.window && s.window.until > now ? s.window : null);
// the window this device asked for is open: only into it its password goes
export const windowOpen = (s: AuthStatus | null, now: number, commit: string | null) => !!commit && anyWindow(s, now)?.commit === commit;
// the password's step without this device's window, and why. a window still listed ran out by the clock
const shut = (s: AuthStatus | null): Phase => {
  const c = s?.window ? undefined : s?.closed;
  const why = c === undefined || c?.reason === 'expired' ? undefined : c?.reason === 'key' ? 'key' : 'gone';
  return {at: 'password', closed: true, ...(why && {why})};
};
// another device's window is open and a press at the mower would close it (a mower that says how a window ended)
export const takesBack = (s: AuthStatus | null, now: number, commit: string | null) =>
  s?.closed !== undefined && !!anyWindow(s, now) && !windowOpen(s, now, commit);
// a password is set that this device didn't set: who turns the login on or sets the first one sees the state change
const taken = (s: AuthStatus | null, kind: FlowKind, me: Mine) => (kind === 'on' || kind === 'unset') && !me.setting && s?.state === 'set';

// an arm turned down: on already goes on to the password, a mower on the move says so like at the request
export const armRefused = (why: string | null, message: string): Phase =>
  why === 'AUTH_ARMED' ? {at: 'password', closed: false} : why === 'AUTH_NOT_AT_REST' ? {at: 'refused', reason: why} : {at: 'failed', message};

// where the steps go with this status at now; the same phase when nothing changes
export function next(p: Phase, s: AuthStatus | null, now: number, kind: FlowKind, me: Mine): Phase {
  // wherever the steps are: a window now would replace that password, not set the first one
  if (p.at !== 'taken' && p.at !== 'done' && taken(s, kind, me)) return {at: 'taken'};
  switch (p.at) {
    case 'press': {
      // a press now would count for the other device: said at once
      if (anyWindow(s, now)) {
        if (!windowOpen(s, now, me.commit)) return {at: 'refused', reason: 'AUTH_NOT_YOURS'};
        return kind === 'on' && s!.state === 'open' ? {at: 'busy', since: now, seen: false} : {at: 'password', closed: false};
      }
      const r = s?.request && s.request.until > now ? s.request : null;
      if (r && (!me.commit || r.commit !== me.commit)) return {at: 'refused', reason: 'AUTH_REQUEST_CONFLICT'};
      if (s && !r && p.seen && p.until !== null && p.until - now > GONE_S) return {at: 'refused', reason: REQUEST_GONE};
      const until = r?.until ?? p.until;
      if (until !== null && until + LATE_S <= now) return {at: 'refused', reason: 'AUTH_REQUEST_EXPIRED'};
      const seen = p.seen || !!r;
      return until === p.until && seen === !!p.seen ? p : {...p, until, seen};
    }
    case 'refused':
      // a press after it counted for another device: said like at the request
      return kind !== 'off' && p.reason !== 'AUTH_NOT_YOURS' && anyWindow(s, now) && !windowOpen(s, now, me.commit)
        ? {at: 'refused', reason: 'AUTH_NOT_YOURS', atPassword: p.atPassword}
        : p;
    case 'busy': {
      const doing = kind === 'off' ? 'disarming' : 'arming';
      if (s?.busy === doing) return p.seen ? p : {...p, seen: true};
      if (s && !s.busy) {
        const failure = s.failure?.reason === (kind === 'off' ? 'DISARMING_FAILED' : 'ARMING_FAILED') ? s.failure : null;
        if (kind === 'off' ? s.state === 'open' : s.state === 'unset') return kind === 'off' ? {at: 'done'} : windowOpen(s, now, me.commit) ? {at: 'password', closed: false} : shut(s);
        if (failure && (p.seen || (failure.t ?? 0) >= p.since)) return {at: 'failed', message: failure.message};
      }
      return now - p.since > BUSY_S ? {at: 'failed', unanswered: true} : p;
    }
    case 'password':
      // while this device's password is on its way the window closing is its own doing
      return !p.closed && !me.setting && !windowOpen(s, now, me.commit) ? shut(s) : p;
    default:
      return p;
  }
}
