import {BUSY_MS, type AuthStatus} from './login';

// the steps of turning the login on (on), a new password at the mower (forgot), the first password of a mower that is
// on without one (unset) and turning it off (off). the mower's status moves them on, times by the mower's clock (s)
export type FlowKind = 'on' | 'forgot' | 'unset' | 'off';
export type Phase =
  | {at: 'intro'}
  // asked for the window, until: when the mower stops waiting for the press, seen: its status showed this request
  | {at: 'press'; until: number | null; seen?: boolean}
  // atPassword: turned down when the password went out, not at the request. why: how the window of another device
  // ended (OTHER_OVER), none when the mower doesn't say
  | {at: 'refused'; reason: string; retryAt?: number; atPassword?: boolean; why?: 'key' | 'expired' | 'moved'}
  // arm or disarm sent at since, seen: the mower showed it busy since
  | {at: 'busy'; since: number; seen: boolean}
  // message: the mower's detail, none when it didn't answer in time. needsNewer: turned down with LOGIN_NEEDS_NEWER
  | {at: 'failed'; message?: string; unanswered?: boolean; needsNewer?: boolean}
  // closed: the window is gone while the password was typed. why as the mower says: key, taken back by a press there;
  // gone, the mower moved or it says no reason; unsure, a new password over an old one may be set all the same; none,
  // it ran out (or the mower doesn't say)
  | {at: 'password'; closed: boolean; why?: 'key' | 'gone' | 'unsure'}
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
// the window of another device, said as AUTH_NOT_YOURS before, is over and the mower doesn't say a password went in
export const OTHER_OVER = 'OTHER_OVER';
// the clocks agree to about a second: a request gone this close to its end ran out
const GONE_S = 5;
// and a press in the last moment of a request still opens its window
const LATE_S = 2;

const BUSY_S = BUSY_MS / 1000;
const anyWindow = (s: AuthStatus | null, now: number) => (s?.window && s.window.until > now ? s.window : null);
// the window this device asked for is open: only into it its password goes
export const windowOpen = (s: AuthStatus | null, now: number, commit: string | null) => !!commit && anyWindow(s, now)?.commit === commit;
// the password's step without this device's window, and why. a window still listed ran out by the clock. a new
// password (forgot) leaves the state as it is: after used or without a reason it may be set, said as unsure. used
// at the first password is said without a reason, the state tells it there (taken)
const shut = (s: AuthStatus | null, kind: FlowKind): Phase => {
  const c = s?.window ? undefined : s?.closed;
  const r = c?.reason;
  const settled = c === undefined || r === 'expired';
  const why = r === 'key' ? 'key' : r === 'moved' ? 'gone' : settled ? undefined : kind === 'forgot' ? 'unsure' : c === null ? 'gone' : undefined;
  return {at: 'password', closed: true, ...(why && {why})};
};
// the password turned down as not this device's (AUTH_NOT_YOURS): without a window open its own one just closed
export const passwordRefused = (s: AuthStatus | null, now: number, kind: FlowKind): Phase =>
  s && !anyWindow(s, now) ? shut(s, kind) : {at: 'refused', reason: 'AUTH_NOT_YOURS', atPassword: true};
// another device's window is open and a press at the mower would close it (a mower that says how a window ended)
export const takesBack = (s: AuthStatus | null, now: number, commit: string | null) =>
  s?.closed !== undefined && !!anyWindow(s, now) && !windowOpen(s, now, commit);
// a password is set that this device didn't set: who turns the login on or sets the first one sees the state change
const taken = (s: AuthStatus | null, kind: FlowKind, me: Mine) => (kind === 'on' || kind === 'unset') && !me.setting && s?.state === 'set';

// an arm turned down: on already goes on to the password, a mower on the move says so like at the request
export const armRefused = (why: string | null, message: string): Phase =>
  why === 'AUTH_ARMED'
    ? {at: 'password', closed: false}
    : why === 'AUTH_NOT_AT_REST'
      ? {at: 'refused', reason: why}
      : why === 'LOGIN_NEEDS_NEWER'
        ? {at: 'failed', needsNewer: true}
        : {at: 'failed', message};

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
    case 'refused': {
      if (kind === 'off') return p;
      const open = anyWindow(s, now);
      // a press after it counted for another device: said like at the request
      if (p.reason !== 'AUTH_NOT_YOURS') return open && !windowOpen(s, now, me.commit) ? {at: 'refused', reason: 'AUTH_NOT_YOURS', atPassword: p.atPassword} : p;
      if (!s || open) return p;
      // that window is over: a password set in it is said as that, else how it ended. one still listed ran out by the clock
      const end = s.window ? 'expired' : s.closed?.reason;
      if (end === 'used') return {at: 'taken'};
      return {at: 'refused', reason: OTHER_OVER, atPassword: p.atPassword, ...(end && {why: end})};
    }
    case 'busy': {
      const doing = kind === 'off' ? 'disarming' : 'arming';
      if (s?.busy === doing) return p.seen ? p : {...p, seen: true};
      if (s && !s.busy) {
        const failure = s.failure?.reason === (kind === 'off' ? 'DISARMING_FAILED' : 'ARMING_FAILED') ? s.failure : null;
        if (kind === 'off' ? s.state === 'open' : s.state === 'unset') return kind === 'off' ? {at: 'done'} : windowOpen(s, now, me.commit) ? {at: 'password', closed: false} : shut(s, kind);
        if (failure && (p.seen || (failure.t ?? 0) >= p.since)) return {at: 'failed', message: failure.message};
      }
      return now - p.since > BUSY_S ? {at: 'failed', unanswered: true} : p;
    }
    case 'password':
      // while this device's password is on its way the window closing is its own doing
      return s && !p.closed && !me.setting && !windowOpen(s, now, me.commit) ? shut(s, kind) : p;
    default:
      return p;
  }
}
