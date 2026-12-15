import {describe, expect, it} from 'vitest';
import type {AuthStatus} from './login';
import {armRefused, next, OTHER_OVER, passwordRefused, REQUEST_GONE, takesBack, type Mine, type Phase} from './steps';

const status = (s: Partial<AuthStatus>): AuthStatus => ({
  mower_id: 'm1',
  state: 'open',
  busy: null,
  request: null,
  window: null,
  retry_at: null,
  failure: null,
  clients: null,
  confirm: [],
  ...s,
});
const press: Phase = {at: 'press', until: 1120};
// this device's commit, another device's
const A = 'a'.repeat(43);
const B = 'b'.repeat(43);
const me: Mine = {commit: A, setting: false};
const win = (commit: string | null = A, until = 1600) => ({until, proof: 'button', commit});

describe('steps of the login', () => {
  it('waits for the press, then arms an open mower or asks for the password', () => {
    const waiting = next(press, status({request: {until: 1120, commit: A}}), 1000, 'on', me);
    expect(waiting).toEqual({at: 'press', until: 1120, seen: true});
    expect(next(waiting, status({request: {until: 1120, commit: A}}), 1001, 'on', me)).toBe(waiting);
    const open = status({window: win()});
    expect(next(press, open, 1010, 'on', me)).toEqual({at: 'busy', since: 1010, seen: false});
    expect(next(press, {...open, state: 'unset'}, 1010, 'on', me)).toEqual({at: 'password', closed: false});
    expect(next(press, {...open, state: 'set'}, 1010, 'forgot', me)).toEqual({at: 'password', closed: false});
    expect(next(press, {...open, state: 'unset'}, 1010, 'unset', me)).toEqual({at: 'password', closed: false});
  });

  it('runs out once the request did, a window already past counts for nothing', () => {
    expect(next(press, status({}), 1122, 'on', me)).toEqual({at: 'refused', reason: 'AUTH_REQUEST_EXPIRED'});
    expect(next(press, status({window: win(A, 1000)}), 1122, 'forgot', me)).toEqual({at: 'refused', reason: 'AUTH_REQUEST_EXPIRED'});
    expect(next({at: 'press', until: null}, status({}), 5000, 'on', me)).toEqual({at: 'press', until: null});
    expect(next({at: 'press', until: null}, status({request: {until: 5100, commit: A}}), 5000, 'on', me)).toEqual({at: 'press', until: 5100, seen: true});
  });

  it('a window of another device is not its own: no arming, no password, said at once', () => {
    for (const commit of [B, null]) {
      for (const [state, kind] of [['open', 'on'], ['unset', 'unset'], ['set', 'forgot']] as const)
        expect(next(press, status({state, window: win(commit)}), 1010, kind, me)).toEqual({at: 'refused', reason: 'AUTH_NOT_YOURS'});
      expect(next({at: 'password', closed: false}, status({state: 'unset', window: win(commit)}), 1500, 'unset', me)).toEqual({at: 'password', closed: true});
      expect(next({at: 'busy', since: 1010, seen: true}, status({state: 'unset', window: win(commit)}), 1020, 'on', me)).toEqual({at: 'password', closed: true});
    }
    // without a secret of its own no window is
    for (const commit of [A, null])
      expect(next(press, status({state: 'unset', window: win(commit)}), 1010, 'unset', {commit: null, setting: false})).toEqual({at: 'refused', reason: 'AUTH_NOT_YOURS'});
  });

  it('a request of another device while it waits for the press: both are void, said before anyone presses', () => {
    expect(next(press, status({request: {until: 1125, commit: B}}), 1010, 'on', me)).toEqual({at: 'refused', reason: 'AUTH_REQUEST_CONFLICT'});
    expect(next(press, status({request: {until: 1125, commit: null}}), 1010, 'forgot', me)).toEqual({at: 'refused', reason: 'AUTH_REQUEST_CONFLICT'});
    // one that ran out already is nobody's
    expect(next(press, status({request: {until: 1005, commit: B}}), 1010, 'on', me)).toBe(press);
  });

  it('its request gone before its time: no press now. not before the status showed it, not in its last seconds', () => {
    const seen: Phase = {at: 'press', until: 1120, seen: true};
    expect(next(seen, status({}), 1050, 'on', me)).toEqual({at: 'refused', reason: REQUEST_GONE});
    expect(next(press, status({}), 1050, 'on', me)).toBe(press);
    expect(next(seen, null, 1050, 'on', me)).toBe(seen);
    expect(next(seen, status({}), 1117, 'on', me)).toBe(seen);
    expect(next(seen, status({}), 1122, 'on', me)).toEqual({at: 'refused', reason: 'AUTH_REQUEST_EXPIRED'});
  });

  it('a press in the last moment still counts: the request runs out two seconds late, its window opens until then', () => {
    expect(next(press, status({}), 1120, 'on', me)).toBe(press);
    expect(next(press, status({}), 1121, 'on', me)).toBe(press);
    expect(next(press, status({state: 'unset', window: win()}), 1121, 'unset', me)).toEqual({at: 'password', closed: false});
    // another device's request in that time: no press
    expect(next(press, status({request: {until: 1240, commit: B}}), 1121, 'on', me)).toEqual({at: 'refused', reason: 'AUTH_REQUEST_CONFLICT'});
  });

  it('after a refusal the window of another device is said, whatever the refusal was', () => {
    const nobody: Mine = {commit: null, setting: false};
    for (const reason of ['AUTH_REQUEST_CONFLICT', REQUEST_GONE, 'AUTH_REQUEST_EXPIRED', 'AUTH_NOT_AT_REST', 'AUTH_THROTTLED', 'NO_ANSWER']) {
      const p: Phase = {at: 'refused', reason, retryAt: 1500};
      for (const kind of ['on', 'forgot', 'unset'] as const) {
        for (const commit of [B, null]) {
          expect(next(p, status({state: kind === 'forgot' ? 'set' : 'unset', window: win(commit)}), 1010, kind, nobody)).toEqual({at: 'refused', reason: 'AUTH_NOT_YOURS'});
        }
        expect(next(p, status({state: kind === 'forgot' ? 'set' : 'unset', window: win(B)}), 1010, kind, me)).toEqual({at: 'refused', reason: 'AUTH_NOT_YOURS'});
      }
      // none, one already past, another device's request alone: as it was
      expect(next(p, status({}), 1010, 'on', nobody)).toBe(p);
      expect(next(p, status({window: win(B, 1000)}), 1010, 'on', nobody)).toBe(p);
      expect(next(p, status({request: {until: 1125, commit: B}}), 1010, 'on', nobody)).toBe(p);
      expect(next(p, null, 1010, 'on', nobody)).toBe(p);
      // turning the login off asks for no window
      expect(next(p, status({state: 'set', window: win(B)}), 1010, 'off', nobody)).toBe(p);
    }
  });

  it('this device’s own window leaves a refusal standing, and the place it came from stays', () => {
    const open: Phase = {at: 'refused', reason: 'BROKER_OPEN', atPassword: true};
    expect(next(open, status({state: 'unset', window: win()}), 1010, 'unset', me)).toBe(open);
    expect(next(open, status({state: 'unset', window: win(B)}), 1010, 'unset', me)).toEqual({at: 'refused', reason: 'AUTH_NOT_YOURS', atPassword: true});
    const notMine: Phase = {at: 'refused', reason: 'AUTH_NOT_YOURS'};
    expect(next(notMine, status({state: 'unset', window: win(B)}), 1010, 'unset', me)).toBe(notMine);
  });

  it('the window of another device over: said with how it ended, a password set in it as that', () => {
    const nobody: Mine = {commit: null, setting: false};
    const notMine: Phase = {at: 'refused', reason: 'AUTH_NOT_YOURS', retryAt: 1500};
    for (const [kind, state] of [['on', 'unset'], ['unset', 'unset'], ['forgot', 'set']] as const) {
      const over = (closed: AuthStatus['closed'], p = notMine) => next(p, status({state, closed}), 1700, kind, nobody);
      for (const why of ['key', 'expired', 'moved'] as const) expect(over({reason: why, t: 1690})).toEqual({at: 'refused', reason: OTHER_OVER, why});
      // no reason: none listed, a mower that doesn't say
      expect(over(null)).toEqual({at: 'refused', reason: OTHER_OVER});
      expect(over(undefined)).toEqual({at: 'refused', reason: OTHER_OVER});
      expect(over(null)).not.toHaveProperty('why');
      // still listed, past by the clock: ran out, whatever an earlier window ended with
      expect(next(notMine, status({state, window: win(B, 1600), closed: {reason: 'key', t: 900}}), 1700, kind, nobody)).toEqual({at: 'refused', reason: OTHER_OVER, why: 'expired'});
      // a password went in: also a new one over the old, where the state stays set
      expect(over({reason: 'used', t: 1690})).toEqual({at: 'taken'});
      // the place it came from stays
      expect(over({reason: 'key', t: 1690}, {...notMine, atPassword: true})).toEqual({at: 'refused', reason: OTHER_OVER, why: 'key', atPassword: true});
      // still open, or no status: as it was
      expect(next(notMine, status({state, window: win(B), closed: null}), 1010, kind, nobody)).toBe(notMine);
      expect(next(notMine, null, 1700, kind, nobody)).toBe(notMine);
      // said once: stays without a window, a press that counts for another device again is said again
      const said = over({reason: 'key', t: 1690});
      expect(next(said, status({state, closed: {reason: 'expired', t: 1800}}), 1900, kind, nobody)).toBe(said);
      expect(next(said, status({state, window: win(B, 2600)}), 2000, kind, nobody)).toEqual({at: 'refused', reason: 'AUTH_NOT_YOURS'});
    }
    // the first password set through that window: the state says it too
    expect(next(notMine, status({state: 'set', closed: {reason: 'used', t: 1690}}), 1700, 'unset', nobody)).toEqual({at: 'taken'});
    expect(next(notMine, status({state: 'set', closed: {reason: 'key', t: 1690}}), 1700, 'off', nobody)).toBe(notMine);
  });

  it('the password turned down as not this device’s: without a window its own just closed, said as that and left there', () => {
    const nobody: Mine = {commit: null, setting: false};
    // closed while the password was on its way: no other device in it
    for (const kind of ['on', 'unset', 'forgot'] as const) {
      const state = kind === 'forgot' ? 'set' : 'unset';
      const own = passwordRefused(status({state, closed: {reason: 'key', t: 1490}}), 1500, kind);
      expect(own).toEqual({at: 'password', closed: true, why: 'key'});
      expect(next(own, status({state, closed: {reason: 'key', t: 1490}}), 1501, kind, nobody)).toBe(own);
      expect(passwordRefused(status({state, closed: {reason: 'expired', t: 1490}}), 1500, kind)).toEqual({at: 'password', closed: true});
      expect(passwordRefused(status({state, window: win(A, 1499)}), 1500, kind)).toEqual({at: 'password', closed: true});
      // a window open, whoever's the status says it is: the mower took it for another device
      for (const commit of [A, B, null]) {
        const other = passwordRefused(status({state, window: win(commit), closed: null}), 1500, kind);
        expect(other).toEqual({at: 'refused', reason: 'AUTH_NOT_YOURS', atPassword: true});
        expect(next(other, status({state, closed: {reason: 'key', t: 1510}}), 1511, kind, nobody)).toEqual({at: 'refused', reason: OTHER_OVER, why: 'key', atPassword: true});
      }
      expect(passwordRefused(null, 1500, kind)).toEqual({at: 'refused', reason: 'AUTH_NOT_YOURS', atPassword: true});
    }
    expect(passwordRefused(status({state: 'set', closed: {reason: 'used', t: 1490}}), 1500, 'forgot')).toEqual({at: 'password', closed: true, why: 'unsure'});
  });

  it('an unreadable status leaves the open password window as it is', () => {
    expect(next({at: 'password', closed: false}, null, 1500, 'on', {commit: 'c', setting: false})).toEqual({at: 'password', closed: false});
  });

  it('a password set by another device is said as that, wherever the first password or turning on is', () => {
    const set = status({state: 'set'});
    const phases: Phase[] = [{at: 'intro'}, press, {at: 'refused', reason: 'AUTH_NOT_YOURS'}, {at: 'busy', since: 1000, seen: true}, {at: 'failed'}, {at: 'password', closed: false}, {at: 'password', closed: true}];
    for (const p of phases) for (const kind of ['on', 'unset'] as const) expect(next(p, set, 1010, kind, me)).toEqual({at: 'taken'});
    // its own password on the way or set, a new password over an old one, turning off: not that
    expect(next({at: 'password', closed: false}, set, 1010, 'unset', {commit: A, setting: true})).toEqual({at: 'password', closed: false});
    expect(next({at: 'done'}, set, 1010, 'on', {commit: null, setting: true})).toEqual({at: 'done'});
    expect(next({at: 'password', closed: false}, status({state: 'set', window: win()}), 1010, 'forgot', me)).toEqual({at: 'password', closed: false});
    expect(next({at: 'intro'}, set, 1010, 'forgot', me)).toEqual({at: 'intro'});
    expect(next({at: 'intro'}, set, 1010, 'off', me)).toEqual({at: 'intro'});
    expect(next({at: 'taken'}, set, 1010, 'unset', me)).toEqual({at: 'taken'});
  });

  it('takes a failure of arming only once it is this one', () => {
    const busy: Phase = {at: 'busy', since: 1010, seen: false};
    const old = {reason: 'ARMING_FAILED', message: 'earlier', t: 900};
    expect(next(busy, status({failure: old}), 1012, 'on', me)).toBe(busy);
    const seen = next(busy, status({busy: 'arming'}), 1013, 'on', me);
    expect(seen).toEqual({at: 'busy', since: 1010, seen: true});
    expect(next(seen, status({failure: {reason: 'ARMING_FAILED', message: 'broker', t: 1015}}), 1016, 'on', me)).toEqual({at: 'failed', message: 'broker'});
    expect(next(busy, status({failure: {reason: 'ARMING_FAILED', t: 1011}}), 1016, 'on', me)).toEqual({at: 'failed', message: undefined});
    expect(next(seen, status({state: 'unset', window: win()}), 1020, 'on', me)).toEqual({at: 'password', closed: false});
    expect(next(busy, status({failure: old}), 1056, 'on', me)).toEqual({at: 'failed', unanswered: true});
  });

  it('turns off once open, a failure leaves the login on', () => {
    const busy: Phase = {at: 'busy', since: 2000, seen: false};
    expect(next(busy, status({state: 'set', busy: 'disarming'}), 2001, 'off', me)).toEqual({...busy, seen: true});
    expect(next({...busy, seen: true}, status({state: 'open'}), 2005, 'off', me)).toEqual({at: 'done'});
    expect(next({...busy, seen: true}, status({state: 'set', failure: {reason: 'DISARMING_FAILED', t: 2003}}), 2005, 'off', me)).toEqual({at: 'failed', message: undefined});
    expect(next(busy, status({state: 'set'}), 2010, 'off', me)).toBe(busy);
  });

  it('says why the window went as far as the mower tells: a press there, before its time otherwise, or it ran out', () => {
    const typing: Phase = {at: 'password', closed: false};
    const gone = (closed: AuthStatus['closed']) => next(typing, status({state: 'unset', closed}), 1500, 'unset', me);
    expect(gone({reason: 'key', t: 1490})).toEqual({at: 'password', closed: true, why: 'key'});
    expect(gone({reason: 'moved', t: 1490})).toEqual({at: 'password', closed: true, why: 'gone'});
    expect(gone(null)).toEqual({at: 'password', closed: true, why: 'gone'});
    // used at the first password claims nothing: the state says whose password it is
    expect(gone({reason: 'used', t: 1490})).toEqual({at: 'password', closed: true});
    expect(gone({reason: 'used', t: 1490})).not.toHaveProperty('why');
    // ran out, also by this clock while the mower still lists it, and a mower that doesn't say
    expect(gone({reason: 'expired', t: 1500})).toEqual({at: 'password', closed: true});
    expect(gone(undefined)).toEqual({at: 'password', closed: true});
    expect(next(typing, status({state: 'unset', window: win(A, 1499), closed: null}), 1500, 'unset', me)).toEqual({at: 'password', closed: true});
    // closed while arming
    const armed = status({state: 'unset', closed: {reason: 'key', t: 1015}});
    expect(next({at: 'busy', since: 1010, seen: true}, armed, 1020, 'on', me)).toEqual({at: 'password', closed: true, why: 'key'});
    // said once: what comes later changes nothing
    const said = gone({reason: 'key', t: 1490});
    expect(next(said, status({state: 'unset', closed: null}), 1600, 'unset', me)).toBe(said);
  });

  it('a new password over an old one: used or without a reason it may be set, not said as nothing set', () => {
    const typing: Phase = {at: 'password', closed: false};
    const gone = (closed: AuthStatus['closed'], kind: 'on' | 'forgot') => next(typing, status({state: kind === 'forgot' ? 'set' : 'unset', closed}), 1500, kind, me);
    expect(gone({reason: 'used', t: 1490}, 'forgot')).toEqual({at: 'password', closed: true, why: 'unsure'});
    expect(gone(null, 'forgot')).toEqual({at: 'password', closed: true, why: 'unsure'});
    expect(gone({reason: 'key', t: 1490}, 'forgot')).toEqual({at: 'password', closed: true, why: 'key'});
    expect(gone({reason: 'moved', t: 1490}, 'forgot')).toEqual({at: 'password', closed: true, why: 'gone'});
    expect(gone({reason: 'expired', t: 1490}, 'forgot')).toEqual({at: 'password', closed: true});
    expect(gone(undefined, 'forgot')).toEqual({at: 'password', closed: true});
    expect(gone(undefined, 'forgot')).not.toHaveProperty('why');
    // turning on: the state tells that no password is set
    expect(gone(null, 'on')).toEqual({at: 'password', closed: true, why: 'gone'});
    expect(gone({reason: 'moved', t: 1490}, 'on')).toEqual({at: 'password', closed: true, why: 'gone'});
  });

  it("a press takes back another device's open window, on a mower that says how a window ended", () => {
    expect(takesBack(status({window: win(B), closed: null}), 1010, A)).toBe(true);
    expect(takesBack(status({window: win(null), closed: {reason: 'key', t: 900}}), 1010, null)).toBe(true);
    expect(takesBack(status({window: win(B)}), 1010, A)).toBe(false);
    expect(takesBack(status({window: win(A), closed: null}), 1010, A)).toBe(false);
    expect(takesBack(status({window: win(B, 1000), closed: null}), 1010, A)).toBe(false);
    expect(takesBack(status({closed: {reason: 'key', t: 1000}}), 1010, A)).toBe(false);
    expect(takesBack(null, 1010, A)).toBe(false);
  });

  it('keeps the password typed when the window closes, it only says so; not while its own password is on the way', () => {
    const typing: Phase = {at: 'password', closed: false};
    expect(next(typing, status({state: 'unset', window: win()}), 1500, 'on', me)).toBe(typing);
    expect(next(typing, status({state: 'unset'}), 1500, 'on', me)).toEqual({at: 'password', closed: true});
    expect(next(typing, status({state: 'set'}), 1500, 'forgot', {commit: A, setting: true})).toBe(typing);
  });

  it('an arm turned down: on already to the password, a mower on the move like at the request, else failed', () => {
    expect(armRefused('AUTH_ARMED', 'x')).toEqual({at: 'password', closed: false});
    expect(armRefused('AUTH_NOT_AT_REST', 'x')).toEqual({at: 'refused', reason: 'AUTH_NOT_AT_REST'});
    expect(armRefused('BUSY', 'The mower is already doing that.')).toEqual({at: 'failed', message: 'The mower is already doing that.'});
    // said in the steps' own words, without the mower's detail
    expect(armRefused('LOGIN_NEEDS_NEWER', 'x')).toEqual({at: 'failed', needsNewer: true});
    expect(armRefused('LOGIN_NEEDS_NEWER', 'x')).not.toHaveProperty('message');
  });
});
