import {WifiSignalIcon} from '@/components/icons';
import {wifiLevel} from '@/lib/coverage';
import {mainOf, type Fact} from '@/lib/factRows';
import {tr} from '@/lib/i18n';
import {batteryColor} from '@/lib/status';
import type {ReactNode} from 'react';
import styles from './StageSigns.module.css';

// how many of the Wi-Fi's arcs are full
const ARCS = {good: 2, ok: 1, bad: 0} as const;

interface Props {
  // fresh, else the battery is pale
  live: boolean;
  // %
  battery: number;
  charging: boolean;
  // in an emergency stop the battery is gray, it isn't what it's about then
  stopped: boolean;
  wifi: {dbm: number; said: string} | null;
  gps: Fact | undefined;
  fixed: boolean;
  // a button at the right end
  children?: ReactNode;
}

// at the right of the head over the 3D model: the Wi-Fi, the battery and the GPS under them, said in full to who can't
// see them
export function StageSigns({live, battery, charging, stopped, wifi, gps, fixed, children}: Props) {
  const signal = wifi && {level: wifiLevel(wifi.dbm), name: `${tr('Wi-Fi')}: ${wifi.said}`};
  const gpsName = gps && `${gps.label}: ${gps.value}`;
  return (
    <div className={styles.signs}>
      <div>
        {signal && (
          <span className={styles.wifi} role="img" aria-label={signal.name} title={signal.name} data-wifi={signal.level}>
            <WifiSignalIcon arcs={ARCS[signal.level]} />
          </span>
        )}
        <span className={live ? styles.battery : `${styles.battery} ${styles.old}`} role="img" aria-label={`${tr('Battery level')} ${battery}\u202f%`} data-level={stopped ? undefined : batteryColor(battery)}>
          <strong>{`${battery}\u202f%`}</strong>
          <BatterySign percent={battery} charging={charging} />
        </span>
        {children}
      </div>
      {gps && (
        <span className={styles.gps} role="img" aria-label={gpsName} title={gpsName} data-gps={gps.warn ? 'warn' : fixed ? 'fix' : 'plain'}>
          {gps.label} <strong>{mainOf(gps.value)}</strong>
        </span>
      )}
    </div>
  );
}

// as full as it is, a bolt over it while it charges
function BatterySign({percent, charging}: {percent: number; charging: boolean}) {
  return (
    <svg width="31" height="17" viewBox="0 0 31 17" fill="none" aria-hidden>
      <rect x="1" y="1.5" width="25.5" height="14" rx="4.2" stroke="currentColor" strokeWidth="1.7" opacity="0.75" />
      <path d="M29 6.2v4.6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity="0.75" />
      <rect x="3.6" y="4.1" width={(18.4 * Math.max(8, Math.min(100, percent))) / 100} height="8.8" rx="2.2" className={styles.charge} />
      {charging && <path d="M16.2 0.8L9.8 9.2h4.4l-1.6 7 6.6-8.6h-4.5z" fill="#fff" stroke="#1a2230" strokeWidth="1.3" strokeLinejoin="round" />}
    </svg>
  );
}
