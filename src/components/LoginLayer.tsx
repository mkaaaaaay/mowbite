'use client';

import {askStore, type Ask} from '@/lib/auth/ask';
import {deviceName} from '@/lib/auth/box';
import {confirm, logIn, reason, type AuthStatus, type Device} from '@/lib/auth/login';
import {anyUnseen, authText, flowStore, left, loginShown, mmss, seenLine, startFlow, suggested, suggestedName, toReplace, useAuth, useMowerNow} from '@/lib/auth/ui';
import {tr, useLang} from '@/lib/i18n';
import {readStored, writeStored} from '@/lib/mowers';
import {brokerHost} from '@/lib/mqttClient';
import {RpcError} from '@/lib/rpc';
import {useRouter} from 'next/navigation';
import {useState, useSyncExternalStore} from 'react';
import LogoMark from './Logo';
import {LoginFlow, NameField, PasswordField, Waiting} from './LoginFlow';
import {Sheet} from './LoginSettings';
import MowerSwitch from './MowerSwitch';
import styles from './Login.module.css';

const noop = () => () => {};

// MowBite OS's login over the whole app: signing in while this device has no access, the first password of a mower
// that is on without one, and the steps started from the settings; with them the sheet asking for the password and the
// note once before the login is on
export default function LoginLayer() {
  useLang();
  const shown = useSyncExternalStore(noop, loginShown, () => false);
  const {status, view, refused} = useAuth();
  const flow = useSyncExternalStore(flowStore.subscribe, flowStore.get, () => null);
  const ask = useSyncExternalStore(askStore.subscribe, askStore.get, () => null);
  const router = useRouter();
  if (!shown || !status) return null;

  const leave = (to?: string) => {
    startFlow(null);
    if (to) router.push(to);
  };
  // not in: nothing but signing in, and the steps it leads to, with the way to another mower
  const out = view === 'login' || view === 'unset';
  const kind = flow ?? (view === 'unset' ? 'unset' : null);
  let screen: React.ReactNode = null;
  if (kind) screen = <LoginFlow key={kind} kind={kind} leave={leave} />;
  else if (view === 'login') screen = <SignIn status={status} refused={refused} />;
  return (
    <>
      {screen && (
        <div className={styles.layer} data-login-layer={kind ?? 'sign-in'}>
          <div className={styles.card}>
            {out && (
              <div className={styles.brand}>
                <LogoMark />
                <span>
                  <b>MowBite</b>
                  <span className={styles.dim}>
                    {status.name || tr('Mower')} · {brokerHost()}
                  </span>
                </span>
              </div>
            )}
            {screen}
            {out && (
              <div className={styles.foot}>
                <span className={styles.small}>{tr('STOP works without signing in too.')}</span>
                <MowerSwitch />
              </div>
            )}
          </div>
        </div>
      )}
      {view === 'open' && !flow && <LoginNote status={status} />}
      {ask && <ConfirmSheet key={ask.id} ask={ask} />}
    </>
  );
}

// the first sight of a mower that can have a login without one: said once on this device
function LoginNote({status}: {status: AuthStatus}) {
  const key = `mowbite.loginNote.${status.mower_id}`;
  const [gone, setGone] = useState(false);
  if (gone || readStored<boolean>(key)) return null;
  const close = (on: boolean) => {
    writeStored(key, true);
    setGone(true);
    if (on) startFlow('on');
  };
  return (
    <Sheet label={tr('Login recommended')} onClose={() => close(false)}>
      <h2>{tr('Login recommended')}</h2>
      <p>{tr('With a login you enter a password once on each device, then the device stays signed in.')}</p>
      <p>
        {tr(
          'Without a login, any device on your Wi-Fi can control the mower and change its settings, even through an open web page. Someone listening in on your Wi-Fi can control the mower even with a login.',
        )}
      </p>
      <p className={styles.small}>{tr('STOP always works, with or without a login.')}</p>
      <div className={styles.buttons}>
        <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => close(true)}>
          {tr('Turn on')}
        </button>
        <button type="button" className={styles.btn} onClick={() => close(false)}>
          {tr('Later')}
        </button>
      </div>
      <p className={styles.small}>{tr('You only see this note once. The login is in Settings › Mower › Login.')}</p>
    </Sheet>
  );
}

function SignIn({status, refused}: {status: AuthStatus; refused: boolean}) {
  const now = useMowerNow();
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [name, setName] = useState(suggestedName);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [full, setFull] = useState<Device[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const wait = left(Math.max(status.retry_at ?? 0, retryAt ?? 0), now);

  const signIn = async (replace?: string) => {
    setBusy(true);
    setFailed(false);
    setError(null);
    try {
      const r = await logIn(status, pw, name, replace);
      if (r) {
        const devs = toReplace(r.full);
        setFull(devs);
        setPick(suggested(devs));
      }
    } catch (e) {
      const why = reason(e);
      if (why === 'AUTH_THROTTLED') {
        const at = e instanceof RpcError ? e.data?.retry_at : undefined;
        setRetryAt(typeof at === 'number' ? at : null);
      } else if (why === 'AUTH_FAILED') setFailed(true);
      else setError(authText(e));
    } finally {
      setBusy(false);
    }
  };

  if (full) {
    const chosen = full.find((d) => d.id === pick);
    return (
      <>
        <h1>{tr('Replace a device')}</h1>
        <div className={`${styles.box} ${styles.warn}`}>
          <strong>{tr('No room left')}</strong>
          <p>{tr('The password is right, but 32 devices are signed in already. Pick a device to sign out to make room for this one.')}</p>
        </div>
        <div className={styles.list} role="radiogroup" aria-label={tr('Replace a device')}>
          {full.map((d) => (
            <button key={d.id} type="button" role="radio" aria-checked={d.id === pick} className={`${styles.item} ${styles.pick}`} onClick={() => setPick(d.id)}>
              <span>
                <b>{d.name}</b>
                {seenLine(d, now)}
              </span>
            </button>
          ))}
        </div>
        {anyUnseen(full) && <p className={styles.small}>{tr("The mower restarted. Devices it hasn't seen since then are at the bottom. They may still be in use.")}</p>}
        <p className={styles.small}>{tr("The devices that haven't been active for the longest are at the top. You sign out Home Assistant in the settings once you're signed in.")}</p>
        {error && (
          <p className={styles.note} data-bad role="alert">
            {error}
          </p>
        )}
        <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={busy || !chosen} onClick={() => signIn(pick!)}>
          {chosen ? tr('Replace “{name}” and sign in', {name: chosen.name}) : tr('Replace a device')}
        </button>
        <button type="button" className={styles.btn} onClick={() => setFull(null)}>
          {tr('Cancel')}
        </button>
      </>
    );
  }
  return (
    <>
      {refused && (
        <div className={`${styles.box} ${styles.warn}`} role="alert">
          <strong>{tr('This device was signed out')}</strong>
          <p>{tr("Someone signed this device out, or there's a new password. Sign in again.")}</p>
        </div>
      )}
      <h1>{tr('Sign in')}</h1>
      <p>{tr('You enter the password only once on this device, then the device stays signed in.')}</p>
      <PasswordField
        id="sign-in-password"
        label={tr('Password')}
        value={pw}
        onChange={(v) => {
          setPw(v);
          setFailed(false);
        }}
        show={show}
        onShow={() => setShow(!show)}
        autoComplete="current-password"
        bad={failed}
        note={
          failed && (
            <span className={styles.note} data-bad role="alert">
              {tr('The password isn’t right.')}
            </span>
          )
        }
      />
      {wait > 0 && (
        <div className={`${styles.box} ${styles.warn}`} role="status">
          <strong>{tr('Too many tries')}</strong>
          <p>{tr('The password was wrong too many times, on other devices too. Next try in {time}.', {time: mmss(wait)})}</p>
          <p className={styles.dim}>{tr('Devices that are signed in aren’t affected.')}</p>
        </div>
      )}
      <NameField value={name} onChange={setName} />
      {error && (
        <p className={styles.note} data-bad role="alert">
          {error}
        </p>
      )}
      <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={busy || wait > 0 || !pw || !deviceName(name)} onClick={() => signIn()}>
        {wait > 0 ? tr('Sign in (in {time})', {time: mmss(wait)}) : tr('Sign in')}
      </button>
      {busy && <Waiting title={tr('Waiting for the mower…')} />}
      <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={() => startFlow('forgot')}>
        {tr('Forgot the password?')}
      </button>
    </>
  );
}

// the password once more before a change that needs it, five minutes long
function ConfirmSheet({ask}: {ask: Ask}) {
  useLang();
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = async () => {
    setBusy(true);
    setError(null);
    try {
      await confirm(pw);
      ask.done(true);
    } catch (e) {
      setError(reason(e) === 'AUTH_FAILED' ? tr('The password isn’t right.') : authText(e));
    } finally {
      setBusy(false);
    }
  };
  const line = [ask.purpose, ask.again && tr('After that the app won’t ask again for 5 minutes.')].filter(Boolean).join(' ');
  return (
    <Sheet label={tr('Confirm password')} onClose={busy ? undefined : () => ask.done(false)}>
      <h2>{tr('Confirm password')}</h2>
      {line && <p>{line}</p>}
      <PasswordField
        id="confirm-password"
        label={tr('Password')}
        value={pw}
        onChange={setPw}
        show={show}
        onShow={() => setShow(!show)}
        autoComplete="current-password"
        bad={!!error}
        note={
          error && (
            <span className={styles.note} data-bad role="alert">
              {error}
            </span>
          )
        }
      />
      <div className={styles.buttons}>
        <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={busy || !pw} onClick={ok}>
          {tr('Confirm')}
        </button>
        <button type="button" className={styles.btn} disabled={busy} onClick={() => ask.done(false)}>
          {tr('Cancel')}
        </button>
      </div>
    </Sheet>
  );
}
