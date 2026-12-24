'use client';

import {useAuth} from '@/lib/auth/ui';
import {useHotspot} from '@/lib/hostOs';
import {setHotspot, type HotspotMode} from '@/lib/hotspot';
import {hotspotError, hotspotReasonText, hotspotStateText, loginNeeded} from '@/lib/hotspotText';
import {tr, useLang} from '@/lib/i18n';
import {Choice, ErrorLine, useGo} from './CellularSettings';
import local from './CellularSettings.module.css';

const MODES: [HotspotMode, string][] = [
  ['off', 'Off'],
  ['repeater', 'Extender'],
];

// the state under the group's title
export function HotspotHint() {
  useLang();
  const h = useHotspot();
  return <>{h ? hotspotStateText(h) : ''}</>;
}

// The mower as a Wi-Fi extender, where the host's status has it: it sends the home Wi-Fi on under its name and password.
// State, reason and the number of devices come from the status; switching needs the login with a password
export function HotspotSettings({styles}: {styles: Record<string, string>}) {
  useLang();
  const h = useHotspot();
  const loginSet = useAuth().status?.state === 'set';
  const {busy, error, setError, go} = useGo();
  if (!h) return null;

  const pick = (mode: HotspotMode) => go(() => setHotspot(mode).catch((e) => setError(hotspotError(e))));
  const reason = hotspotReasonText(h);

  return (
    <section className={styles.card} data-hotspot={h.state}>
      <strong>{hotspotStateText(h)}</strong>
      {reason && <p className={styles.dim}>{reason}</p>}
      {!loginSet && h.reason !== 'LOGIN' && <p className={styles.dim}>{loginNeeded()}</p>}
      {/* switching off goes without the login too */}
      {(loginSet || h.mode !== 'off') && (
        <Choice label="Wi-Fi extender" bare options={MODES} value={h.mode} locked={busy} pick={pick} styles={styles} />
      )}
      <p className={styles.dim}>
        {tr('The mower extends your home Wi-Fi with the same name and password. Devices near it stay in your home network.')}{' '}
        {tr("The mower's Wi-Fi uses the same channel as your home Wi-Fi and is slower.")}
      </p>
      {h.mode !== 'off' && <p className={styles.dim}>{tr('For now the Wi-Fi is off while the mower mows.')}</p>}
      <p className={styles.dim} data-hotspot-router>
        {tr("Your router sees every device on the extender as the mower. Parental controls, time limits and device blocks of the router don't work for them. If you use those, leave the extender off.")}
      </p>
      <details>
        <summary>{tr('More')}</summary>
        <div className={local.stack}>
          <p className={styles.dim}>{tr("Finding printers or casting to a TV doesn't work over the extender.")}</p>
          <p className={styles.dim}>{tr('Only the number of devices shows, never names or addresses.')}</p>
        </div>
      </details>
      <ErrorLine error={error} />
    </section>
  );
}
