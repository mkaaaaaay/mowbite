'use client';

import {useAppMowers} from '@/hooks/useAppMowers';
import {useAway} from '@/hooks/useAway';
import {useIsApp} from '@/hooks/useIsApp';
import {loginShown, useAuth} from '@/lib/auth/ui';
import {numericDay} from '@/lib/dates';
import {tr, useLang} from '@/lib/i18n';
import {selectedMower} from '@/lib/mowers';
import {
  askSignIn,
  cancelSignIn,
  canRenew,
  openSignIn,
  remoteView,
  switchOffRemote,
  useAskingSignIn,
  useRemoteAccess,
  useSignInPage,
  type RemoteAccess,
} from '@/lib/remoteAccess';
import {isRemoteAddress, signOutRemote} from '@/lib/remoteAddress';
import {endsText, heldText, remoteStateText} from '@/lib/remoteText';
import {useState, type ReactNode} from 'react';
import {AwaySheet} from './AwaySheet';
import {ErrorLine, useGo} from './CellularSettings';
import local from './RemoteAccess.module.css';
import {Wait} from './Wait';
import {SwitchLine} from './Switch';

// where the owner lets the mower into the own network
const DEVICES = 'https://login.tailscale.com/admin/machines';

// the state under the group's title
export function RemoteHint() {
  useLang();
  const r = useRemoteAccess();
  const asking = useAskingSignIn();
  return <>{asking === 'on' ? tr('Turning on…') : r && remoteStateText(r)}</>;
}

const State = ({tone, children}: {tone: 'good' | 'warn' | 'bad'; children: ReactNode}) => (
  <p className={local.state} data-tone={tone}>
    {children}
  </p>
);
// the mower in the owner's network
function Facts({r}: {r: RemoteAccess}) {
  if (!r.address && !r.name) return null;
  const facts = [
    ['Address', r.address],
    ['Name', r.name],
    ['Signed in until', r.expires === null ? tr('no end date') : numericDay(r.expires)],
  ] as const;
  return (
    <dl className={local.facts}>
      {facts.map(
        ([name, value]) =>
          value && (
            <div key={name}>
              <dt>{tr(name)}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

// The way to the mower from away, where MowBite OS has it: a tunnel into the owner's network at Tailscale. Switched on, signed
// in and out here; the app keeps the mower's address there itself (lib/remoteAddress)
export function RemoteSettings({styles}: {styles: Record<string, string>}) {
  useLang();
  const r = useRemoteAccess();
  const page = useSignInPage();
  const asking = useAskingSignIn();
  const away = !!useAway();
  const loginOff = useAuth().status?.state === 'open' && loginShown();
  const app = useIsApp();
  const mower = useAppMowers().find((m) => m.id === selectedMower()?.id);
  const {busy, error, go} = useGo();
  // switching it off from away and signing out ask first
  const [sure, setSure] = useState<'off' | 'out' | null>(null);
  if (!r)
    return (
      <section className={styles.card}>
        <p className={styles.dim}>{tr('Asking the mower…')}</p>
      </section>
    );
  const view = remoteView(r, page, !!asking);
  const ends = endsText(r);
  const held = heldText(r);
  const button = (label: string, act: () => void, primary = false) => (
    <button type="button" className={styles.pillButton} data-primary={primary || undefined} disabled={busy} onClick={act}>
      {tr(label)}
    </button>
  );
  const signIn = () => go(askSignIn);
  const close = () => setSure(null);
  const end = (call: () => Promise<unknown>) => {
    close();
    go(call);
  };
  // whoever has the page can take the mower: said wherever it opens
  const keepPage = <p className={local.small}>{tr("Don't share this page. Anyone who opens it can add the mower to their own network.")}</p>;

  return (
    <section className={styles.card} data-remote={view}>
      {view !== 'unavailable' && (
        <SwitchLine checked={view !== 'off'} disabled={busy || !!asking} onChange={(on) => (on ? signIn() : away ? setSure('off') : go(switchOffRemote))}>
          {tr('Remote access')}
        </SwitchLine>
      )}
      {view === 'off' && (
        <>
          <p className={styles.dim}>
            {tr("This lets you reach the mower when you're not at home. You need a Tailscale account and the Tailscale app on your phone.")}
          </p>
          {loginOff && (
            <div className={local.note} data-login-off>
              <p data-tone="warn">{tr('Login is off, so any device in your Tailscale network can control the mower. Turn on login first.')}</p>
              <a className={styles.pillButton} href="#login">
                {tr('Go to login')}
              </a>
            </div>
          )}
          <p className={styles.dim}>{tr('Driving the mower yourself, Wi-Fi, and SSH still only work at home.')}</p>
        </>
      )}
      {view === 'asking' && <Wait>{tr('The mower is getting the sign-in page. This can take up to 30 seconds.')}</Wait>}
      {view === 'sign-in' && (
        <>
          <p className={local.state}>{tr('Sign the mower in to Tailscale')}</p>
          <p className={local.text}>{tr('Open the sign-in page and confirm the mower there with your account.')}</p>
          <div className={local.buttons}>
            {button('Open sign-in page', openSignIn, true)}
            {button('Cancel', () => go(cancelSignIn))}
          </div>
          {keepPage}
        </>
      )}
      {view === 'waiting' && (
        <>
          <Wait>
            {tr('Waiting for you to sign in to Tailscale…')}
            <small>{tr('Once the mower is signed in, "Connected" will appear here.')}</small>
          </Wait>
          <div className={local.buttons}>
            {button('Open page again', openSignIn)}
            {button('Cancel', () => go(cancelSignIn))}
          </div>
          {keepPage}
        </>
      )}
      {view === 'signed-out' && (
        <>
          <State tone="bad">{remoteStateText(r)}</State>
          <p className={local.text}>{tr("The Tailscale sign-in is missing or has expired. Sign the mower in again to reach it when you're away.")}</p>
          <div className={local.buttons}>{button('Sign in again', signIn, true)}</div>
        </>
      )}
      {view === 'renewing' && (
        <>
          <State tone="warn">{remoteStateText(r)}</State>
          <p className={local.text}>
            {tr("The mower will go back to its previous sign-in within 10 minutes. Until then, you may not be able to reach it when you're away.")}
          </p>
          <div className={local.buttons}>{button('Renew sign-in', signIn, true)}</div>
          <Facts r={r} />
        </>
      )}
      {view === 'approval' && (
        <>
          <p className={local.text} data-tone="warn">
            {tr('Approve the mower in your Tailscale account. You can do this in the device list there.')}
          </p>
          <a className={styles.pillButton} data-primary href={DEVICES} target="_blank" rel="noopener noreferrer">
            {tr('Open device list')}
          </a>
        </>
      )}
      {view === 'connecting' && (
        <>
          <State tone="warn">{remoteStateText(r)}</State>
          <p className={local.text}>{tr("The mower can't reach Tailscale right now and will keep trying. If this continues, check its Wi-Fi.")}</p>
          <Facts r={r} />
        </>
      )}
      {(view === 'held' || view === 'unavailable') && (
        <>
          <State tone="warn">{held.name}</State>
          {held.more && <p className={local.text}>{held.more}</p>}
        </>
      )}
      {view === 'on' && (
        <>
          <State tone={ends ? 'warn' : 'good'}>{tr('Connected')}</State>
          {ends && (
            <p className={local.text} data-tone="warn">
              {ends}
            </p>
          )}
          {ends && <div className={local.buttons}>{button('Renew sign-in', signIn, true)}</div>}
          <Facts r={r} />
          {!ends && app && isRemoteAddress(mower?.away, r) && (
            <p className={local.note}>{tr("The app has saved this address. When you're away, Tailscale must be active on this device.")}</p>
          )}
          {!ends && canRenew(r) && <div className={local.buttons}>{button('Renew sign-in', signIn)}</div>}
          <button type="button" className={styles.linkButton} data-flat disabled={busy} onClick={() => setSure('out')}>
            {tr('Sign the mower out of Tailscale')}
          </button>
        </>
      )}
      <ErrorLine error={error} />
      {sure && (
        <AwaySheet
          title={tr(sure === 'off' ? 'Turn off remote access?' : 'Sign the mower out of Tailscale?')}
          onClose={close}
          buttons={
            <>
              <button type="button" data-primary onClick={() => end(sure === 'off' ? switchOffRemote : signOutRemote)}>
                {tr(sure === 'off' ? 'Turn off' : 'Sign out')}
              </button>
              <button type="button" onClick={close}>
                {tr('Cancel')}
              </button>
            </>
          }
        >
          {away && <p>{tr("You're connected remotely right now. After this, you can only reach the mower at home.")}</p>}
          {sure === 'out' && (
            <p>
              {tr(
                'This turns off remote access. To turn it back on, sign the mower in again. If the mower has no internet right now, also remove it from your Tailscale account.',
              )}
            </p>
          )}
        </AwaySheet>
      )}
    </section>
  );
}
