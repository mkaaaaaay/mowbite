'use client';

import {tr, useLang} from '@/lib/i18n';
import {appMowers, CONTAINER_PORT, DEMO_ID, isDemo, OS_PORT, osServesApp, parseAddress, PROBE_MS, saveAppMowers, selectMower, WS_PORT} from '@/lib/mowers';
import {isApp} from '@/lib/native';
import {clearShared} from '@/lib/saveFile';
import {useEffect, useState, useSyncExternalStore} from 'react';
import LogoMark from './Logo';
import styles from './AppSetup.module.css';

const never = () => () => {};

// first start of the android app: which mower to talk to
export default function AppSetup() {
  useLang();
  const app = useSyncExternalStore(never, isApp, () => false);
  // the demo mower counts, it's what the app shows then
  const hasMower = useSyncExternalStore(never, () => appMowers().length > 0 || isDemo(), () => true);
  const [host, setHost] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // what the app shared before this start
  useEffect(() => void clearShared(), []);
  if (!app || hasMower) return null;

  // MowBite on another port than its container's, typed after the host
  const typed = parseAddress(host);
  const clean = typed?.host ?? '';
  const port = typed?.port ?? CONTAINER_PORT;
  const save = (appPort = port) => {
    const id = Math.random().toString(36).slice(2, 10);
    saveAppMowers([{id, name: name.trim(), host: clean, appPort, wsPort: WS_PORT}]);
    selectMower(id);
  };
  const connect = async () => {
    setBusy(true);
    setFailed(false);
    try {
      // only whether something answers there, older MowBite versions don't allow reading from the app
      await fetch(`http://${clean}:${port}/manifest.json`, {mode: 'no-cors', signal: AbortSignal.timeout(PROBE_MS)});
      save();
    } catch {
      // no container there and no port typed: MowBite OS serves the app itself
      if (!typed?.port && (await osServesApp(clean))) return save(OS_PORT);
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <div className={styles.screen}>
      <div className={styles.box}>
        <LogoMark size={64} />
        <h1>
          <strong>mow</strong>bite
        </h1>
        <p>{tr('Which mower should the app connect to? Your phone has to be in the same network (or connected by VPN).')}</p>
        <label>
          {tr("The mower's address (IP or name in your network)")}
          <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.2.162" autoCapitalize="off" autoCorrect="off" />
        </label>
        <label>
          {tr('Name (optional)')}
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('e.g. Back garden')} />
        </label>
        {failed && (
          <p className={styles.error}>
            {tr("MowBite doesn't answer there. Check the address and that MowBite runs on the mower.")}{' '}
            <button className={styles.link} data-flat onClick={() => save()}>
              {tr('Use it anyway')}
            </button>
          </p>
        )}
        <button className={styles.connect} data-primary onClick={() => void connect()} disabled={!clean || busy}>
          {busy ? tr('connecting…') : tr('Connect')}
        </button>
        <button className={styles.link} data-flat onClick={() => selectMower(DEMO_ID)}>
          {tr('No mower at hand? Look around with a demo mower')}
        </button>
      </div>
    </div>
  );
}
