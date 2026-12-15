'use client';

import {askPassword, purposeOf, withPassword} from '@/lib/auth/ask';
import {deviceName} from '@/lib/auth/box';
import {
  arm,
  authStatus,
  BROKER_OPEN,
  devices,
  disarm,
  forgetAccess,
  forgetWindow,
  leaveWindow,
  logIn,
  mowerNow,
  PASSWORD_MIN,
  passwordOk,
  reason,
  requestWindow,
  revoke,
  setPassword,
  windowCommit,
  type Device,
} from '@/lib/auth/login';
import {armRefused, next, OTHER_OVER, passwordRefused, REQUEST_GONE, takesBack, windowOpen, type FlowKind, type Phase} from '@/lib/auth/steps';
import {authText, flowStore, haUser, left, mmss, seenLine, startFlow, suggestedName, useAuth, useMowerNow} from '@/lib/auth/ui';
import {tr, useLang} from '@/lib/i18n';
import {getMqttClient} from '@/lib/mqttClient';
import {RpcError} from '@/lib/rpc';
import {useEffect, useRef, useState} from 'react';
import {HaSheet} from './LoginSettings';
import styles from './Login.module.css';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// once the connection is up again after the broker restarted or this device logged in anew, at most about 15 s
async function reconnected() {
  await sleep(600);
  for (let i = 0; i < 25 && !getMqttClient().connected; i++) await sleep(600);
}
// a call right after the mower dropped this connection goes again on the new one when it went unanswered
async function again<T>(run: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run();
    } catch (e) {
      if (i === 2 || !(e instanceof RpcError && e.code === 'timeout')) throw e;
      await reconnected();
    }
  }
}

// a password field with its button to show what's typed
export function PasswordField(p: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  onShow?: () => void;
  autoComplete: 'current-password' | 'new-password';
  bad?: boolean;
  note?: React.ReactNode;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={p.id}>{p.label}</label>
      <span className={styles.inrow} data-bad={p.bad || undefined}>
        <input id={p.id} type={p.show ? 'text' : 'password'} value={p.value} autoComplete={p.autoComplete} onChange={(e) => p.onChange(e.target.value)} />
        {p.onShow && (
          <button type="button" className={styles.btn} aria-pressed={p.show} onClick={p.onShow}>
            {p.show ? tr('Hide') : tr('Show')}
          </button>
        )}
      </span>
      {p.note}
    </div>
  );
}

// a new password twice, as the mower takes it: at least PASSWORD_MIN characters, said while typing
export function NewPassword({pw, setPw, again, setAgain, label}: {pw: string; setPw: (v: string) => void; again: string; setAgain: (v: string) => void; label: string}) {
  const [show, setShow] = useState(false);
  const short = PASSWORD_MIN - [...pw.normalize('NFKC')].length;
  const tooShort = !!pw && short > 0;
  const same = !!again && again === pw;
  return (
    <>
      <PasswordField
        id="new-password"
        label={label}
        value={pw}
        onChange={setPw}
        show={show}
        onShow={() => setShow(!show)}
        autoComplete="new-password"
        bad={tooShort}
        note={
          <span className={styles.note} data-bad={tooShort || undefined}>
            {tooShort ? tr('{n} more characters. Longer is better, for example a few words.', {n: short}) : tr('At least 10 characters. Longer is better, for example a few words.')}
          </span>
        }
      />
      <PasswordField
        id="new-password-again"
        label={tr('Repeat the password')}
        value={again}
        onChange={setAgain}
        show={show}
        autoComplete="new-password"
        bad={!!again && !same}
        note={
          again && (
            <span className={styles.note} data-bad={!same || undefined} data-good={same || undefined}>
              {same ? tr('Matches.') : tr('Doesn’t match.')}
            </span>
          )
        }
      />
    </>
  );
}
export const newPasswordOk = (pw: string, again: string) => passwordOk(pw) && pw === again;

export function NameField({value, onChange}: {value: string; onChange: (v: string) => void}) {
  return (
    <div className={styles.field}>
      <label htmlFor="device-name">{tr('Name of this device')}</label>
      <span className={styles.inrow} data-bad={!deviceName(value) || undefined}>
        <input id="device-name" value={value} maxLength={64} onChange={(e) => onChange(e.target.value)} />
      </span>
      <span className={styles.note}>{tr('That’s what this device is called in the device list.')}</span>
    </div>
  );
}

export const Waiting = ({title, line}: {title: string; line?: string}) => (
  <div className={styles.waiting} role="status">
    <span className={styles.spin} aria-hidden="true" />
    <span>
      <b>{title}</b>
      {line && <span className={styles.dim}>{line}</span>}
    </span>
  </div>
);

const Box = ({kind, title, children}: {kind?: 'warn' | 'bad'; title: string; children?: React.ReactNode}) => (
  <div className={[styles.box, kind && styles[kind]].filter(Boolean).join(' ')} role={kind ? 'alert' : undefined}>
    <strong>{title}</strong>
    {children}
  </div>
);

// a request turned down for these is over on the mower too
const OVER = ['AUTH_REQUEST_EXPIRED', 'AUTH_REQUEST_CONFLICT', 'AUTH_NOT_YOURS', REQUEST_GONE, OTHER_OVER];

// how the window of another device ended. without a reason from the mower a new password may be set through it
const otherOver = (why: 'key' | 'expired' | 'moved' | undefined, kind: FlowKind) =>
  why === 'key'
    ? tr('On/OK was pressed again, that took the confirmation for the other device back. No password was set.')
    : why === 'expired'
      ? tr('The time for the other device is up. No password was set.')
      : why === 'moved'
        ? tr('The mower drove off, so the confirmation for the other device no longer applies. No password was set.')
        : kind === 'forgot'
          ? tr('The confirmation for the other device no longer applies. This page can’t tell whether that device set a new password. To be safe, set a new one here.')
          : tr('The confirmation for the other device no longer applies. No password was set.');

const STEPS: Record<FlowKind, Partial<Record<Phase['at'], number>> & {of: number}> = {
  on: {of: 3, intro: 1, press: 2, refused: 2, busy: 2, failed: 2, password: 3},
  forgot: {of: 4, intro: 1, press: 2, refused: 2, password: 3, ha: 4},
  unset: {of: 2, press: 1, refused: 1, password: 2},
  off: {of: 0},
};

// the steps of the login, over the whole screen: turning it on, a new password at the mower, the first password and
// turning it off. leave: done or cancelled, to a page or to where it was started from
export function LoginFlow({kind, leave}: {kind: FlowKind; leave: (to?: string) => void}) {
  useLang();
  const {status} = useAuth();
  // what to say of the mower's tone for a request: it plays, it doesn't (api 92 says which), or nothing said before
  const byTone = (plays: string, silent: string, unsaid: string) => (status?.tone === undefined ? unsaid : status.tone ? plays : silent);
  const now = useMowerNow();
  const [phase, setPhase] = useState<Phase>({at: 'intro'});
  const current = useRef(phase);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [pw, setPw] = useState('');
  const [pwAgain, setPwAgain] = useState('');
  const [name, setName] = useState(suggestedName);
  const [has, setHas] = useState<Device[]>([]);
  // the accesses for Home Assistant couldn't be listed after the new password
  const [haUnchecked, setHaUnchecked] = useState(false);
  const [drop, setDrop] = useState<string[]>([]);
  const [haSheet, setHaSheet] = useState(false);
  // this device's own password is on its way to the mower or set
  const setting = useRef(false);

  const go = (p: Phase) => {
    current.current = p;
    setPhase(p);
    // the request or the window is over: its secret goes, the next try makes a new one
    if (p.at === 'taken' || p.at === 'done' || (p.at === 'password' && p.closed) || (p.at === 'refused' && OVER.includes(p.reason))) forgetWindow();
  };
  useEffect(() => leaveWindow, []);
  // the mower's status and the clock move the steps on; arming starts as soon as the window is open
  useEffect(() => {
    const tick = () => {
      const p = current.current;
      const n = next(p, authStatus.get(), mowerNow(), kind, {commit: windowCommit(), setting: setting.current});
      if (n === p) return;
      go(n);
      if (n.at === 'busy' && p.at === 'press')
        arm().catch((e) => {
          if (current.current === n) go(armRefused(reason(e), authText(e)));
        });
      // off: every access is gone with it, this device connects as anyone on the network then
      if (n.at === 'done' && kind === 'off') forgetAccess();
    };
    const off = authStatus.subscribe(tick);
    const t = setInterval(tick, 1000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [kind]);

  const ask = async () => {
    setError(null);
    // kept running over the status changes it brings (the first password: unset, then set, then signed in)
    if (flowStore.get() !== kind) startFlow(kind);
    go({at: 'press', until: null});
    try {
      const r = await requestWindow();
      const until = r?.request?.until;
      const p = current.current;
      if (p.at === 'press' && typeof until === 'number') go({...p, until});
    } catch (e) {
      const retry = e instanceof RpcError ? e.data?.retry_at : undefined;
      let why = reason(e) ?? (e instanceof RpcError && e.code === 'timeout' ? 'NO_ANSWER' : 'OTHER');
      // busy with the window of another device
      const s = authStatus.get();
      if (why === 'BUSY' && s?.window && !windowOpen(s, mowerNow(), windowCommit())) why = 'AUTH_NOT_YOURS';
      go({at: 'refused', reason: why, retryAt: typeof retry === 'number' ? retry : (authStatus.get()?.retry_at ?? undefined)});
    }
  };

  const save = async () => {
    if (!newPasswordOk(pw, pwAgain) || !deviceName(name)) return;
    setWorking(true);
    setError(null);
    setting.current = true;
    // unanswered, the mower may have taken it all the same: signing in tells whose password is set
    let unsure = false;
    try {
      await setPassword(pw);
    } catch (e) {
      unsure = e instanceof RpcError && e.code === 'timeout';
      if (unsure) await reconnected();
      const s = authStatus.get();
      if (!unsure || s?.state !== 'set' || windowOpen(s, mowerNow(), windowCommit())) {
        setting.current = false;
        setWorking(false);
        const why = reason(e);
        if (why === 'AUTH_NOT_YOURS') return go(passwordRefused(s, mowerNow(), kind));
        return why === BROKER_OPEN ? go({at: 'refused', reason: why, atPassword: true}) : setError(authText(e));
      }
    }
    // set: this device logs in with it, after a new password once the mower dropped its old access
    try {
      const s = authStatus.get();
      const full = s && (await again(() => logIn(s, pw, name)));
      if (full) throw new Error('full');
      // signed in: the new password isn't kept, Home Assistant after it asks for it again
      setPw('');
      setPwAgain('');
      if (kind !== 'forgot') return go({at: 'done'});
      await reconnected();
      let ha: Device[] = [];
      try {
        ha = (await again(devices)).filter((d) => d.kind === 'ha');
      } catch {
        setHaUnchecked(true);
      }
      setHas(ha);
      go(ha.length ? {at: 'ha'} : {at: 'done'});
    } catch (e) {
      // not this device's password: the steps say what happened
      if (unsure && reason(e) === 'AUTH_FAILED') {
        setting.current = false;
        return setError(authText(new RpcError('auth.set_password', 'timeout', 'no answer')));
      }
      // the password is set: signing in on the screen that asks for it
      leave();
    } finally {
      setWorking(false);
    }
  };

  const finishHa = async () => {
    if (!drop.length) return leave('/settings#login');
    setWorking(true);
    setError(null);
    const out = has.filter((d) => drop.includes(d.id));
    try {
      await withPassword(
        'auth.revoke',
        async () => {
          while (out.length) {
            await revoke(out[0].id);
            out.shift();
          }
        },
        tr('To sign out “{name}”.', {name: out.map((d) => d.name).join(', ')}),
      );
      leave('/settings#login');
    } catch (e) {
      setError(authText(e));
    } finally {
      setWorking(false);
    }
  };

  const turnOff = async () => {
    setError(null);
    try {
      // timed from the call, not from the sheet before it
      let since = 0;
      const send = () => {
        since = mowerNow();
        return disarm();
      };
      await withPassword('auth.disarm', send, purposeOf('auth.disarm'), false);
      go({at: 'busy', since, seen: false});
    } catch (e) {
      setError(authText(e));
    }
  };

  const openHa = async () => {
    setError(null);
    if (await askPassword(purposeOf('auth.grant_ha'))) setHaSheet(true);
  };

  const steps = STEPS[kind];
  const atPassword = phase.at === 'password' || (phase.at === 'refused' && !!phase.atPassword);
  const n = steps[atPassword ? 'password' : phase.at];
  const passwordTitle = kind === 'forgot' ? tr('New password') : tr('Set the password');
  const cancel = (
    <button type="button" className={styles.btn} onClick={() => leave()}>
      {tr('Cancel')}
    </button>
  );
  const tryAgain = (disabled = false, primary = true) => (
    <button type="button" className={primary ? `${styles.btn} ${styles.primary}` : styles.btn} disabled={disabled} onClick={ask}>
      {tr('Try again')}
    </button>
  );
  const errorLine = error && (
    <p className={styles.note} data-bad role="alert">
      {error}
    </p>
  );
  const pressLeft = phase.at === 'press' ? left(status?.request?.until ?? phase.until, now) : 0;
  const windowLeft = left(status?.window?.until, now);

  let body: React.ReactNode;
  switch (phase.at) {
    case 'intro':
      body =
        kind === 'on' ? (
          <>
            <h1>{tr('Turn the login on')}</h1>
            <p>{tr('With a login you enter a password once on each device, then the device stays signed in. You can sign out each device on its own later.')}</p>
            <Box kind="warn" title={tr('Sign in the other devices')}>
              <p>
                {!!status?.clients && `${tr('About {clients} other devices are connected right now.', {clients: status.clients})} `}
                {tr('Afterwards you enter the password once on each of them. You create a separate access for Home Assistant.')}
              </p>
            </Box>
            <Box title={tr('What you need')}>
              <p>
                {byTone(
                  tr('The mower close by. It has to stand still, in the dock or on the lawn. After “Turn on” the mower plays a short sound every 2 seconds, then you briefly press On/OK once.'),
                  tr('The mower close by. It has to stand still, in the dock or on the lawn. After “Turn on” you briefly press On/OK once. The mower gives no sound for this.'),
                  tr('The mower close by. It has to stand still, in the dock or on the lawn. After “Turn on” you briefly press On/OK once.'),
                )}
              </p>
            </Box>
            <Box title={tr('STOP always works')}>
              <p>{tr('STOP in the app works without signing in too, and the buttons on the mower always work.')}</p>
            </Box>
            <p className={styles.small}>{protects()}</p>
            <div className={styles.buttons}>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={ask}>
                {tr('Turn on')}
              </button>
              {cancel}
            </div>
          </>
        ) : kind === 'forgot' ? (
          <>
            <h1>{tr('Forgot the password')}</h1>
            <p>{tr('You set a new password at the mower.')}</p>
            <Box kind="warn" title={tr('Afterwards all devices are signed out')}>
              <p>{tr('This one too. Everyone has to sign in again with the new password. Home Assistant stays signed in unless you sign it out at the end.')}</p>
            </Box>
            <p className={styles.small}>
              {byTone(
                tr('After “Next” the mower plays a short sound every 2 seconds. Then you briefly press On/OK once within 2 minutes.'),
                tr('After “Next” you briefly press On/OK once within 2 minutes. The mower gives no sound for this.'),
                tr('After “Next” you briefly press On/OK once within 2 minutes.'),
              )}
            </p>
            <div className={styles.buttons}>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={ask}>
                {tr('Next')}
              </button>
              {cancel}
            </div>
          </>
        ) : kind === 'unset' ? (
          <>
            <h1>{tr('No password yet')}</h1>
            <p>{tr('The login is on, but there’s no password yet. Here’s how to set one:')}</p>
            <ol className={styles.steps}>
              <li>{tr('Go to the mower, it has to stand still.')}</li>
              <li>
                {byTone(
                  tr('Tap “Next”, the mower plays a short sound every 2 seconds.'),
                  tr('Tap “Next”. The mower gives no sound for this.'),
                  tr('Tap “Next”.'),
                )}
              </li>
              <li>{tr('Briefly press On/OK once within 2 minutes, then set the password here.')}</li>
            </ol>
            <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={ask}>
              {tr('Next')}
            </button>
          </>
        ) : (
          <>
            <h1>{tr('Turn the login off')}</h1>
            <p>{tr('Afterwards any device on your Wi-Fi can use the mower again without a password. The mower has to stand still for this.')}</p>
            <Box kind="warn" title={tr('All sign-ins and the password are deleted')}>
              <p>{tr('If you turn the login on again later, everyone has to sign in again. You’ll need to set up Home Assistant again then.')}</p>
            </Box>
            <p className={styles.small}>{tr('The app asks for the password first. Turning off takes up to 30 seconds.')}</p>
            {errorLine}
            <div className={styles.buttons}>
              <button type="button" className={`${styles.btn} ${styles.dangerFill}`} onClick={turnOff}>
                {tr('Turn the login off')}
              </button>
              {cancel}
            </div>
          </>
        );
      break;
    case 'press':
      body = (
        <>
          {phase.until !== null && <span className={styles.chip} role="timer">{tr('{time} left', {time: mmss(pressLeft)})}</span>}
          <h1>{tr('Confirm at the mower')}</h1>
          <div className={styles.press} aria-hidden="true">
            <span className={styles.okButton}>{tr('On/OK')}</span>
            <span className={styles.small}>{tr('press once, briefly')}</span>
          </div>
          <p>
            {byTone(
              tr('The mower plays a short sound every 2 seconds now. Briefly press On/OK once.'),
              tr('Briefly press On/OK once now. The mower gives no sound, so press only while this page asks for it.'),
              tr('Briefly press On/OK once now, and only while this page asks for it.'),
            )}
          </p>
          <p className={styles.small}>{tr('That way the mower knows you’re standing next to it. Then this page moves on by itself.')}</p>
          <Waiting title={tr('Waiting for the mower…')} />
          {kind !== 'unset' && <div className={styles.buttons}>{cancel}</div>}
        </>
      );
      break;
    case 'refused': {
      const retryLeft = left(phase.retryAt, now);
      const quietLine = tr('Try again after the quiet time or change it in Settings › Mower › Sounds.');
      body = (
        <>
          <h1>{phase.atPassword ? passwordTitle : tr('Confirm at the mower')}</h1>
          {phase.reason === 'AUTH_REQUEST_EXPIRED' ? (
            <>
              <Box kind="warn" title={tr('Time’s up')}>
                <p>{tr('The mower didn’t notice a button press, nothing has changed.')}</p>
              </Box>
              <p>{tr('Tap “Try again”, then you have another 2 minutes.')}</p>
            </>
          ) : phase.reason === 'AUTH_QUIET_HOURS' ? (
            <>
              <Box kind="warn" title={tr('It’s quiet time')}>
                {kind === 'on' && <p>{tr('During quiet time the mower should stay quiet, so you can’t turn on the login right now.')}</p>}
              </Box>
              <p>{quietLine}</p>
            </>
          ) : phase.reason === 'AUTH_NOT_AT_REST' ? (
            <>
              <Box kind="warn" title={tr('The mower is on the move')}>
                <p>{tr('It has to stand still for this, in the dock or on the lawn.')}</p>
              </Box>
              <p>{tr('Try again once the mower has stopped.')}</p>
            </>
          ) : phase.reason === 'AUTH_THROTTLED' ? (
            <Box kind="warn" title={tr('Too many tries')}>
              <p>{tr('You can only try 3 times an hour. Next try in {time}.', {time: mmss(retryLeft)})}</p>
            </Box>
          ) : phase.reason === 'AUTH_REQUEST_CONFLICT' ? (
            <>
              <Box kind="warn" title={tr('Another device asked too')}>
                <p>
                  {byTone(
                    tr("Don't press On/OK now, even if the mower still plays its sound. Your request no longer applies, nothing has changed."),
                    tr("Don't press On/OK now. Your request no longer applies, nothing has changed."),
                    tr("Don't press On/OK now, even if the mower still plays a sound. Your request no longer applies, nothing has changed."),
                  )}
                </p>
              </Box>
              <p>{tr('If that wasn’t one of your devices, someone else on your Wi-Fi asked. Tap “Try again” and press only when this page tells you to.')}</p>
            </>
          ) : phase.reason === REQUEST_GONE ? (
            <>
              <Box kind="warn" title={tr('Your request no longer applies')}>
                <p>
                  {byTone(
                    tr('Don’t press On/OK now, even if the mower still plays its sound. The mower no longer stood still or another device asked at the same time, nothing has changed.'),
                    tr('Don’t press On/OK now. The mower no longer stood still or another device asked at the same time, nothing has changed.'),
                    tr('Don’t press On/OK now, even if the mower still plays a sound. The mower no longer stood still or another device asked at the same time, nothing has changed.'),
                  )}
                </p>
              </Box>
              <p>{tr('Tap “Try again” and press only when this page tells you to.')}</p>
            </>
          ) : phase.reason === 'AUTH_NOT_YOURS' ? (
            <>
              <Box kind="warn" title={tr('Confirmed for another device')}>
                <p>{tr('A button press on the mower counted for another device. Only that one can set the password now, for up to 10 minutes.')}</p>
              </Box>
              <p>{tr('If that was one of your devices, set the password there. If not, someone else on your Wi-Fi asked: as soon as a password is set, set a new one right away with “Forgot the password?”.')}</p>
              {takesBack(status, now, windowCommit()) && (
                <p>{tr('If that wasn’t one of your devices, briefly press On/OK at the mower once now: that takes the confirmation back.')}</p>
              )}
            </>
          ) : phase.reason === OTHER_OVER ? (
            <>
              <Box kind="warn" title={phase.why === 'key' ? tr('Taken back at the mower') : tr('The confirmation no longer applies')}>
                <p>{otherOver(phase.why, kind)}</p>
              </Box>
              <p>{tr('Tap “Try again” and press only when this page tells you to.')}</p>
            </>
          ) : phase.reason === BROKER_OPEN ? (
            <>
              <Box kind="bad" title={tr('Password not sent')}>
                <p>{tr('The mower’s login isn’t protecting right now. Other devices on your Wi-Fi could have read the password, so it wasn’t sent.')}</p>
              </Box>
              <p>{tr('Try again. If it fails again, make a support package.')}</p>
            </>
          ) : phase.reason === 'NO_ANSWER' ? (
            <Box kind="warn" title={tr('No answer from the mower. Check that it’s on and on your Wi-Fi, then try again.')} />
          ) : (
            <Box kind="warn" title={authText(new RpcError('auth.request_window', 0, '', {reason: phase.reason}))} />
          )}
          <div className={styles.buttons}>
            {phase.reason === 'AUTH_QUIET_HOURS' && kind === 'on' ? (
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => leave('/settings#sounds')}>
                {tr('To the sounds')}
              </button>
            ) : (
              tryAgain(phase.reason === 'AUTH_THROTTLED' && retryLeft > 0, phase.reason !== 'AUTH_NOT_YOURS')
            )}
            {cancel}
          </div>
        </>
      );
      break;
    }
    case 'busy':
      body = (
        <>
          <h1>{kind === 'off' ? tr('Turn the login off') : tr('Turn the login on')}</h1>
          {kind === 'off' ? (
            <Waiting title={tr('Turning off…')} />
          ) : (
            <Waiting title={tr('Turning on…')} line={tr('This takes up to 30 seconds. The connection drops briefly, that’s normal.')} />
          )}
        </>
      );
      break;
    case 'failed':
      body = (
        <>
          <h1>{kind === 'off' ? tr('Turn the login off') : tr('Turn the login on')}</h1>
          {phase.unanswered ? (
            <Box kind="bad" title={tr('No answer from the mower. Check that it’s on and on your Wi-Fi, then try again.')} />
          ) : (
            <Box kind="bad" title={tr('Didn’t work')}>
              <p>{kind === 'off' ? tr('Everything stays as it was, the login is still on.') : tr('The mower carries on as before, without a login.')}</p>
              {phase.message && <p className={styles.small}>{tr('Details: {message}', {message: phase.message})}</p>}
            </Box>
          )}
          {phase.needsNewer ? (
            <p>{tr('MowBite OS needs an update first. Update it in Settings › Software and data › Updates, then turn the login on.')}</p>
          ) : (
            kind !== 'off' && <p>{tr('Try again. If it fails again, make a support package.')}</p>
          )}
          <div className={styles.buttons}>
            {phase.needsNewer ? null : kind === 'off' ? (
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => go({at: 'intro'})}>
                {tr('Try again')}
              </button>
            ) : (
              tryAgain()
            )}
            {cancel}
          </div>
        </>
      );
      break;
    case 'password':
      body = (
        <>
          {!phase.closed && <span className={styles.chip} role="timer">{tr('{time} left for the password', {time: mmss(windowLeft)})}</span>}
          <h1>{passwordTitle}</h1>
          <p>
            {kind === 'forgot'
              ? tr('Afterwards this device signs back in by itself.')
              : tr('You need the password once on each device, and before you change SSH, Wi-Fi, NTRIP, push messages or the login.')}
          </p>
          <NewPassword pw={pw} setPw={setPw} again={pwAgain} setAgain={setPwAgain} label={tr('Password')} />
          <NameField value={name} onChange={setName} />
          {phase.closed ? (
            <>
              {phase.why === 'key' ? (
                <Box kind="warn" title={tr('Taken back at the mower')}>
                  <p>
                    {kind === 'on'
                      ? tr('On/OK was pressed again, that takes the confirmation back. The login is on, but there’s no password yet. Tap “Try again” and press On/OK only once.')
                      : tr('On/OK was pressed again, that takes the confirmation back. No password was set. Tap “Try again” and press On/OK only once.')}
                  </p>
                </Box>
              ) : phase.why === 'gone' ? (
                <Box kind="warn" title={tr('The confirmation no longer applies')}>
                  <p>
                    {kind === 'on'
                      ? tr('On/OK was pressed again or the mower drove off. The login is on, but there’s no password yet. Tap “Try again” and press On/OK only once.')
                      : tr('On/OK was pressed again or the mower drove off. No password was set. Tap “Try again” and press On/OK only once.')}
                  </p>
                </Box>
              ) : phase.why === 'unsure' ? (
                <Box kind="warn" title={tr('The confirmation no longer applies')}>
                  <p>{tr('The confirmation no longer applies. If you already tapped “Set the new password”, it may be set: try signing in with it. If not, tap “Try again” and press On/OK only once.')}</p>
                </Box>
              ) : (
                <Box kind="warn" title={tr('The time for the password is up. Confirm at the mower again.')}>
                  {kind === 'on' && <p>{tr('The login is on, but there’s no password yet.')}</p>}
                </Box>
              )}
              <div className={styles.buttons}>
                {tryAgain()}
                {kind !== 'unset' && cancel}
              </div>
            </>
          ) : (
            <>
              <p className={styles.small}>{tr('If the mower drives off, the time is up.')}</p>
              {errorLine}
              <button
                type="button"
                className={`${styles.btn} ${styles.primary}`}
                disabled={working || !newPasswordOk(pw, pwAgain) || !deviceName(name)}
                onClick={save}
              >
                {kind === 'forgot' ? tr('Set the new password') : tr('Set the password')}
              </button>
            </>
          )}
          {working && <Waiting title={tr('Waiting for the mower…')} />}
        </>
      );
      break;
    case 'taken':
      body = (
        <>
          <h1>{tr('Another device set a password')}</h1>
          <p>{tr('A password was set from another device while you were here. If that was you, sign in with it.')}</p>
          <p>{tr('If it wasn’t you, someone else now has the password to your mower. Set a new one at the mower right away: “Forgot the password?” on the sign-in page.')}</p>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => leave()}>
            {tr('To the sign-in')}
          </button>
        </>
      );
      break;
    case 'ha':
      body = (
        <>
          <span className={styles.done} aria-hidden="true">
            ✓
          </span>
          <h1>{tr('The new password is in effect')}</h1>
          <p>{tr('This device is signed in again. Home Assistant is still signed in. Keep it that way?')}</p>
          <div className={styles.list}>
            {has.map((d) => {
              const out = drop.includes(d.id);
              return (
                <div key={d.id} className={styles.item}>
                  <span>
                    <b>{d.name}</b>
                    <span>
                      <span className={styles.mono}>{haUser(d)}</span> · {seenLine(d, now)}
                    </span>
                  </span>
                  <span className={styles.two} role="group" aria-label={d.name}>
                    <button type="button" aria-pressed={!out} onClick={() => setDrop(drop.filter((x) => x !== d.id))}>
                      {tr('Keep')}
                    </button>
                    <button type="button" aria-pressed={out} onClick={() => setDrop([...drop.filter((x) => x !== d.id), d.id])}>
                      {tr('Sign out')}
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
          <p className={styles.small}>{tr('Sign out an access if you don’t know who uses it. You can create a new one any time.')}</p>
          {errorLine}
          <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={working} onClick={finishHa}>
            {tr('Done')}
          </button>
        </>
      );
      break;
    case 'done':
      body =
        kind === 'off' ? (
          <>
            <span className={styles.done} aria-hidden="true">
              ✓
            </span>
            <h1>{tr('The login is off')}</h1>
            <p>{tr('Any device on your Wi-Fi can use the mower again without a password.')}</p>
            <p className={styles.small}>{tr('You can turn the login back on any time in Settings › Mower › Login.')}</p>
            <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => leave('/settings#login')}>
              {tr('To the settings')}
            </button>
          </>
        ) : kind === 'forgot' ? (
          <>
            <span className={styles.done} aria-hidden="true">
              ✓
            </span>
            <h1>{tr('The new password is in effect')}</h1>
            <p>{tr('This device is signed in again.')}</p>
            {haUnchecked && <p className={styles.note}>{tr('Home Assistant couldn’t be checked. Open Settings › Mower › Login and sign out any access you don’t know.')}</p>}
            <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => leave('/settings#login')}>
              {tr('Done')}
            </button>
          </>
        ) : (
          <>
            <span className={styles.done} aria-hidden="true">
              ✓
            </span>
            <h1>{tr('The login is on')}</h1>
            <p>{tr('This device is signed in as “{name}” and stays signed in.', {name: deviceName(name) ?? name})}</p>
            <Box kind="warn" title={tr('Now sign in the other devices')}>
              <p>{tr('On the other phones and browsers the app asks for the password the next time it opens.')}</p>
            </Box>
            {errorLine}
            <div className={styles.buttons}>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={openHa}>
                {tr('Create access for Home Assistant')}
              </button>
              <button type="button" className={styles.btn} onClick={() => leave('/')}>
                {tr('To the dashboard')}
              </button>
            </div>
            <p className={styles.small}>{tr('Everything else is in Settings › Mower › Login.')}</p>
            {haSheet && <HaSheet onClose={() => setHaSheet(false)} />}
          </>
        );
      break;
  }
  return (
    <>
      {(n || (kind !== 'unset' && phase.at === 'intro')) && (
        <div className={styles.top}>{n !== undefined && <span className={styles.step}>{tr('Step {n} of {of}', {n, of: steps.of})}</span>}</div>
      )}
      {body}
    </>
  );
}

// what the login keeps out and what not, said before it's turned on and in the settings
export const protects = () =>
  tr("The login keeps unknown devices and web pages out. Someone listening in on your Wi-Fi can still control the mower, but can't get at the password, SSH, Wi-Fi or NTRIP.");
