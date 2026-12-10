'use client';

import {askPassword, purposeOf, withPassword} from '@/lib/auth/ask';
import {deviceName} from '@/lib/auth/box';
import {changePassword, confirmationStore, devices, forgetConfirmation, grantHa, logOut, revoke, type Device} from '@/lib/auth/login';
import {authText, haUser, left, seenLine, startFlow, useAuth, useMowerNow} from '@/lib/auth/ui';
import {CopyButton} from '@/lib/clipboard';
import {tr, useLang} from '@/lib/i18n';
import {useEffect, useState, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {NewPassword, newPasswordOk, protects} from './LoginFlow';
import RemoteStop from './RemoteStop';
import styles from './Login.module.css';

// the mower's accounts, asked for while the settings show them: one list for the group's line and its body
let list: Device[] | null = null;
const listeners = new Set<() => void>();
async function loadDevices() {
  try {
    list = await devices();
  } catch {
    list = null;
  }
  listeners.forEach((l) => l());
}
function useDevices(view: string) {
  const got = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => list,
    () => null,
  );
  useEffect(() => {
    if (view === 'in') void loadDevices();
  }, [view]);
  return view === 'in' ? got : null;
}

// the line under the group's title
export function LoginLine() {
  useLang();
  const {view} = useAuth();
  const all = useDevices(view);
  if (view === 'newer') return <>{tr('On')}</>;
  if (view !== 'in') return <>{tr('Off')}</>;
  if (!all) return <>{tr('On')}</>;
  const ha = all.filter((d) => d.kind === 'ha').length;
  const n = all.length - ha;
  const devices = n === 1 ? tr('1 device, {m} Home Assistant', {m: ha}) : tr('{n} devices, {m} Home Assistant', {n, m: ha});
  return <>{`${tr('On')} · ${devices}`}</>;
}

// Settings › Mower › Login, on a mower with MowBite OS's login
export function LoginSettings({styles: page}: {styles: Record<string, string>}) {
  useLang();
  const {view} = useAuth();
  const all = useDevices(view);
  const now = useMowerNow();
  const [sure, setSure] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'ha' | 'password' | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (view === 'open')
    return (
      <section className={page.card}>
        <p className={page.dim}>
          {tr('With a login you enter a password once on each device, then the device stays signed in. Right now the login is off: any device on your Wi-Fi can use the mower.')}
        </p>
        <button type="button" className={page.pillButton} data-primary onClick={() => startFlow('on')}>
          {tr('Turn on')}
        </button>
      </section>
    );
  if (view === 'newer')
    return (
      <section className={page.card}>
        <p className={page.dim}>{tr('This mower has a newer login. Update the app to sign in.')}</p>
      </section>
    );
  if (view !== 'in') return null;

  const ask = async (d: Device) => {
    setError(null);
    if (d.self) return void logOut();
    if (await askPassword(tr('To sign out “{name}”.', {name: d.name}))) setSure(d.id);
  };
  const signOut = async (d: Device) => {
    try {
      await withPassword('auth.revoke', () => revoke(d.id), tr('To sign out “{name}”.', {name: d.name}));
      setSure(null);
      void loadDevices();
    } catch (e) {
      setError(authText(e));
    }
  };
  const open = async (what: 'ha' | 'password') => {
    setError(null);
    if (await askPassword(purposeOf(what === 'ha' ? 'auth.grant_ha' : 'auth.change_password'))) setSheet(what);
  };
  const row = (d: Device) =>
    sure === d.id ? (
      <div key={d.id} className={`${styles.item} ${styles.sure}`}>
        <span>
          <b>{tr('Sign out “{name}”?', {name: d.name})}</b>
          {d.kind === 'ha' ? tr('Home Assistant can then only reach the mower with a new access.') : tr('The device has to sign in again afterwards.')}
        </span>
        <span className={styles.row}>
          <button type="button" className={`${styles.btn} ${styles.small} ${styles.dangerFill}`} onClick={() => signOut(d)}>
            {tr('Sign out')}
          </button>
          <button type="button" className={`${styles.btn} ${styles.small}`} onClick={() => setSure(null)}>
            {tr('Cancel')}
          </button>
        </span>
      </div>
    ) : (
      <div key={d.id} className={styles.item}>
        <span>
          <b>
            {d.name}
            {d.self && <span className={styles.badge}>{tr('This device')}</span>}
          </b>
          {d.kind === 'ha' ? (
            <span>
              <span className={styles.mono}>{haUser(d)}</span> · {seenLine(d, now)}
            </span>
          ) : (
            seenLine(d, now)
          )}
        </span>
        <button type="button" className={`${styles.btn} ${styles.small} ${d.self ? '' : styles.danger}`} onClick={() => ask(d)}>
          {tr('Sign out')}
        </button>
      </div>
    );
  const devs = (all ?? []).filter((d) => d.kind === 'device').sort((a, b) => Number(!!b.self) - Number(!!a.self));
  const has = (all ?? []).filter((d) => d.kind === 'ha');
  return (
    <section className={page.card} data-login="on">
      <p className={page.dim}>
        {tr('Each device signs in once with the password and stays signed in. Before changes here and to SSH, Wi-Fi, NTRIP and push messages, the app asks for it again, then not for 5 minutes.')}
      </p>
      <h3 className={page.subTitle}>
        {tr('Devices')} · {tr('{n} of 32', {n: all?.length ?? 0})}
      </h3>
      <div className={styles.list}>{devs.map(row)}</div>
      <h3 className={page.subTitle}>{tr('Home Assistant')}</h3>
      {has.length > 0 && <div className={styles.list}>{has.map(row)}</div>}
      <button type="button" className={page.pillButton} onClick={() => open('ha')}>
        {tr('Create access for Home Assistant')}
      </button>
      <h3 className={page.subTitle}>{tr('Password')}</h3>
      <div className={styles.row}>
        <button type="button" className={page.pillButton} onClick={() => open('password')}>
          {tr('Change password')}
        </button>
        <button type="button" className={page.pillButton} onClick={() => startFlow('forgot')}>
          {tr('Forgot the password?')}
        </button>
      </div>
      <p className={page.dim}>{protects()}</p>
      {error && (
        <p className={page.error} role="alert">
          {error}
        </p>
      )}
      <button type="button" className={`${page.pillButton} ${styles.danger}`} onClick={() => startFlow('off')}>
        {tr('Turn the login off')}
      </button>
      {sheet === 'ha' && (
        <HaSheet
          onClose={() => {
            setSheet(null);
            void loadDevices();
          }}
        />
      )}
      {sheet === 'password' && <PasswordSheet onClose={() => setSheet(null)} />}
    </section>
  );
}

// while the password is confirmed: how long still, and to lock it before
export function ConfirmBar() {
  useLang();
  const until = useSyncExternalStore(confirmationStore.subscribe, confirmationStore.until, () => null);
  const now = useMowerNow();
  const s = left(until, now);
  if (!s) return null;
  return (
    <div className={styles.confirmBar} role="status">
      <span>
        <b>{tr('Password confirmed')}</b>, {tr('{n} min left', {n: Math.ceil(s / 60)})}
      </span>
      <button type="button" className={`${styles.btn} ${styles.small}`} onClick={forgetConfirmation}>
        {tr('Lock')}
      </button>
    </div>
  );
}

// the sheet covers the layout's STOP, its layer brings its own at the same place
export function Sheet({label, onClose, children}: {label: string; onClose?: () => void; children: React.ReactNode}) {
  return createPortal(
    <div className={styles.backdrop} onClick={onClose}>
      <section className={styles.sheet} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {children}
      </section>
      <RemoteStop />
    </div>,
    document.body,
  );
}

// an access for Home Assistant: its own user and a password shown once
export function HaSheet({onClose}: {onClose: () => void}) {
  useLang();
  const [name, setName] = useState('Home Assistant');
  const [made, setMade] = useState<{user: string; password: string} | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      setMade(await withPassword('auth.grant_ha', () => grantHa(name)));
    } catch (e) {
      setError(authText(e));
    } finally {
      setBusy(false);
    }
  };
  if (made)
    return (
      <Sheet label={tr('Access for Home Assistant')}>
        <h2>{tr('Access for Home Assistant')}</h2>
        <div className={`${styles.box} ${styles.warn}`}>
          <strong>{tr('Only visible now')}</strong>
          <p>{tr("Enter user and password in Home Assistant under MowBite right away, the app won't show the password again. Lost the password? Create a new access.")}</p>
        </div>
        <div className={styles.secret}>
          <span className={styles.small}>{tr('User')}</span>
          <b data-ha-user>{made.user}</b>
          <CopyButton text={made.user} className={`${styles.btn} ${styles.small}`} />
        </div>
        <div className={styles.secret}>
          <span className={styles.small}>{tr('Password')}</span>
          <b data-ha-password>{made.password.match(/.{1,4}/g)!.join(' ')}</b>
          <CopyButton text={made.password} className={`${styles.btn} ${styles.small}`} />
        </div>
        <p className={styles.small}>{tr('The spaces are only for reading, copying leaves them out.')}</p>
        <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onClose}>
          {tr('Done')}
        </button>
      </Sheet>
    );
  return (
    <Sheet label={tr('Create access for Home Assistant')} onClose={busy ? undefined : onClose}>
      <h2>{tr('Create access for Home Assistant')}</h2>
      <p>
        {tr(
          "Home Assistant gets its own user and a password that you only see once. With them Home Assistant can do almost everything the app can, but it can't drive the mower by remote control or do anything the app asks for the password for.",
        )}
      </p>
      <div className={styles.field}>
        <label htmlFor="ha-name">{tr('Name')}</label>
        <span className={styles.inrow} data-bad={!deviceName(name) || undefined}>
          <input id="ha-name" value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
        </span>
        <span className={styles.note}>{tr('Only for the list.')}</span>
      </div>
      {error && (
        <p className={styles.note} data-bad role="alert">
          {error}
        </p>
      )}
      <div className={styles.buttons}>
        <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={busy || !deviceName(name)} onClick={create}>
          {tr('Create')}
        </button>
        <button type="button" className={styles.btn} disabled={busy} onClick={onClose}>
          {tr('Cancel')}
        </button>
      </div>
    </Sheet>
  );
}

// a new password, the other devices kept or signed out
function PasswordSheet({onClose}: {onClose: () => void}) {
  useLang();
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await withPassword('auth.change_password', () => changePassword(pw, keep));
      void loadDevices();
      onClose();
    } catch (e) {
      setError(authText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet label={tr('Change password')} onClose={busy ? undefined : onClose}>
      <h2>{tr('Change password')}</h2>
      <NewPassword pw={pw} setPw={setPw} again={again} setAgain={setAgain} label={tr('New password')} />
      <button type="button" role="switch" aria-checked={keep} className={styles.item} onClick={() => setKeep(!keep)}>
        <span>
          <b>{tr('Keep other devices signed in')}</b>
          {keep ? tr('Only the password changes.') : tr('All other devices have to sign in again. Good if someone knows the old password.')}
        </span>
        <span aria-hidden="true">{keep ? tr('On') : tr('Off')}</span>
      </button>
      <p className={styles.small}>{tr('Home Assistant stays signed in.')}</p>
      {error && (
        <p className={styles.note} data-bad role="alert">
          {error}
        </p>
      )}
      <div className={styles.buttons}>
        <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={busy || !newPasswordOk(pw, again)} onClick={save}>
          {tr('Change password')}
        </button>
        <button type="button" className={styles.btn} disabled={busy} onClick={onClose}>
          {tr('Cancel')}
        </button>
      </div>
    </Sheet>
  );
}
