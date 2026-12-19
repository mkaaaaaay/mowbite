'use client';

import {useAuth} from '@/lib/auth/ui';
import {useHotspot} from '@/lib/hostOs';
import {
  hotspotModes,
  loadHotspot,
  setHotspot,
  type HotspotAccess,
  type HotspotChange,
  type HotspotLimits,
  type HotspotMode,
  type HotspotStatus,
} from '@/lib/hotspot';
import {changeProblem, hotspotError, hotspotReasonText, hotspotStateText, hotspotUsage, loginNeeded} from '@/lib/hotspotText';
import {tr, useLang} from '@/lib/i18n';
import {useState} from 'react';
import {Choice, ErrorLine, useGo} from './CellularSettings';
import local from './CellularSettings.module.css';

const MODES: Record<HotspotMode, string> = {off: 'Off', extender: 'Extender', extender_cellular: 'Extender with mobile data'};
const ACCESS: [HotspotAccess, string][] = [
  ['internet', 'Only the internet'],
  ['app', 'The internet and MowBite'],
];
const digits = (v: string) => v.replace(/\D/g, '');
// an empty field is NaN
const numberOf = (v: string) => (v.trim() === '' ? NaN : Number(v));

// the state under the group's title
export function HotspotHint() {
  useLang();
  const h = useHotspot();
  return <>{h ? hotspotStateText(h) : ''}</>;
}

// The mower as a Wi-Fi extender, where the host's status has it. State, devices
// and use come from the status; the password and the limits only from the mower once "Show password" asked for them, and
// the password stays in this component
export function HotspotSettings({styles}: {styles: Record<string, string>}) {
  useLang();
  const h = useHotspot();
  const loginSet = useAuth().status?.state === 'set';
  const {busy, error, setError, go} = useGo();
  // the limits for checking an entry: from the first answer of the mower, until then it alone checks
  const [limits, setLimits] = useState<HotspotLimits | null>(null);
  // null: not edited, so the field shows the status's value
  const [ssid, setSsid] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  // the password as the mower has it, null while it hasn't been asked for
  const [shown, setShown] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [devices, setDevices] = useState<string | null>(null);
  if (!h) return null;

  const modes = hotspotModes(limits, h);
  // the number of devices is set only where the platform lets it vary
  const devicesSet = !!limits && limits.max_devices[0] < limits.max_devices[1];
  const change = changeOf(h, {ssid, password, shown, day, month, devices});
  const send = (what: HotspotChange) =>
    go(() =>
      setHotspot(what).then(
        (r) => {
          setLimits(r.limits);
          setShown((was) => (was === null ? null : r.password));
          if ('ssid' in what) setSsid(null);
          if ('password' in what) setPassword(null);
          if ('limit_day_mb' in what) setDay(null);
          if ('limit_month_mb' in what) setMonth(null);
          if ('max_devices' in what) setDevices(null);
        },
        (e) => setError(hotspotError(e, what, limits)),
      ),
    );
  const save = () => {
    const problem = limits && changeProblem(change, limits);
    if (problem) return setError(problem);
    send(change);
  };
  const look = () =>
    go(() =>
      loadHotspot().then((r) => {
        setLimits(r.limits);
        setShown(r.password);
      }),
    );
  const reason = hotspotReasonText(h);

  return (
    <section className={styles.card} data-hotspot={h.state}>
      <strong>{hotspotStateText(h)}</strong>
      {reason && <p className={styles.dim}>{reason}</p>}
      {h.mode === 'extender_cellular' && (
        <p className={styles.dim} data-hotspot-usage>
          {hotspotUsage(h)}
        </p>
      )}
      {!loginSet && h.reason !== 'LOGIN' && <p className={styles.dim}>{loginNeeded()}</p>}
      {loginSet && (
        <Choice
          label="Wi-Fi extender"
          bare
          options={modes.map((m): [HotspotMode, string] => [m, MODES[m]])}
          value={h.mode}
          locked={busy}
          pick={(mode) => send({mode})}
          styles={styles}
        />
      )}
      {loginSet && (
        <>
          <p className={styles.dim}>
            {tr('The mower opens its own Wi-Fi and brings the internet to the end of the garden. Devices on it reach the internet and MowBite, but not your home network.')}{' '}
            {tr("The mower's Wi-Fi uses the same channel as your home Wi-Fi and is slower.")}
            {h.mode === 'extender_cellular' &&
              ` ${tr("When your home Wi-Fi is gone, devices go online over the mower's mobile data. That uses your SIM's data.")}`}
          </p>
          {h.mode !== 'off' && <p className={styles.dim}>{tr('For now the Wi-Fi is off while the mower mows.')}</p>}
          <label className={styles.field}>
            {tr('Network name')}
            <input value={ssid ?? h.ssid ?? ''} autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={busy} onChange={(e) => setSsid(e.target.value)} />
          </label>
          <p className={styles.dim}>
            {tr("Use a name other than your home Wi-Fi's, otherwise devices switching between the two can lose the connection. If you leave it empty, the mower picks a name automatically.")}
          </p>
          <label className={styles.field}>
            {tr('Password')}
            <input
              name="hotspot-password"
              type={shown === null ? 'password' : 'text'}
              value={password ?? shown ?? ''}
              autoComplete="new-password"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {limits && (
            <p className={styles.dim}>
              {tr('At least {min} characters. If you leave it empty, the mower creates a {n}-character password automatically.', {min: limits.password_min, n: limits.password_made})}
            </p>
          )}
          {shown === null && (
            <div className={local.buttons}>
              <button type="button" className={styles.pillButton} disabled={busy} onClick={look}>
                {tr('Show password')}
              </button>
            </div>
          )}
          <Choice label="Devices in the mower's Wi-Fi may use" options={ACCESS} value={h.access} locked={busy} pick={(access) => send({access})} styles={styles} />
          {h.access === 'app' && <p className={styles.dim}>{tr("With this you can use MowBite in the garden over the mower's Wi-Fi, for now only in the Android app and without the live picture.")}</p>}
          {h.mode === 'extender_cellular' && (
            <>
              <label className={styles.field}>
                {tr('Mobile data per day (MB)')}
                <input inputMode="numeric" value={day ?? h.limit_day_mb} disabled={busy} onChange={(e) => setDay(digits(e.target.value))} />
              </label>
              <label className={styles.field}>
                {tr('Mobile data per month (MB)')}
                <input inputMode="numeric" value={month ?? h.limit_month_mb} disabled={busy} onChange={(e) => setMonth(digits(e.target.value))} />
              </label>
              <p className={styles.dim}>
                {tr(
                  "Counts only what devices in the mower's Wi-Fi use. Once a limit is reached, the Wi-Fi goes off. The mower itself stays online up to its data limit.",
                )}
              </p>
            </>
          )}
          <details>
            <summary>{tr('More')}</summary>
            <div className={local.stack}>
              {devicesSet && (
                <label className={styles.field}>
                  {tr('Most devices at once')}
                  <input inputMode="numeric" value={devices ?? h.max_devices} disabled={busy} onChange={(e) => setDevices(digits(e.target.value))} />
                </label>
              )}
              {!devicesSet && <p className={styles.dim}>{tr('Up to {n} devices at once.', {n: h.max_devices})}</p>}
              <p className={styles.dim}>
                {tr("A new phone signs in on your home Wi-Fi, not on the mower's Wi-Fi. After that it works on both.")}
              </p>
              <p className={styles.dim}>{tr('Only the number of devices shows, never names or addresses.')}</p>
            </div>
          </details>
          <div className={local.buttons}>
            <button type="button" className={styles.pillButton} data-primary disabled={busy || !Object.keys(change).length} onClick={save}>
              {tr('Save')}
            </button>
          </div>
        </>
      )}
      <ErrorLine error={error} />
    </section>
  );
}

// the fields edited so far that differ from what the mower has, as host.hotspot_set takes them
function changeOf(
  h: HotspotStatus,
  e: {ssid: string | null; password: string | null; shown: string | null; day: string | null; month: string | null; devices: string | null},
): HotspotChange {
  const out: HotspotChange = {};
  if (e.ssid !== null && e.ssid !== (h.ssid ?? '')) out.ssid = e.ssid;
  if (e.password !== null && e.password !== (e.shown ?? '')) out.password = e.password;
  if (e.day !== null && numberOf(e.day) !== h.limit_day_mb) out.limit_day_mb = numberOf(e.day);
  if (e.month !== null && numberOf(e.month) !== h.limit_month_mb) out.limit_month_mb = numberOf(e.month);
  if (e.devices !== null && numberOf(e.devices) !== h.max_devices) out.max_devices = numberOf(e.devices);
  return out;
}
