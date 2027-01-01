'use client';

import {startSensorHistory} from '@/hooks/useSensorHistory';
import {isLive, useMowerStateValue} from '@/hooks/useMowerState';
import {useHardwareOff} from '@/lib/hostOs';
import {loadPlannerSettings} from '@/lib/mowerBody';
import {systemInfo} from '@/lib/mowerOs';
import {holdMessages, passMessages} from '@/lib/mqttClient';
import {startRemoteAddress} from '@/lib/remoteAddress';
import {syncSettings} from '@/lib/settings';
import {barePath, parentTab} from '@/lib/tabs';
import LogoMark from './Logo';
import {WitchHat} from './Costumes';
import {useHalloween} from '@/lib/eggs';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useEffect} from 'react';
import styles from './Nav.module.css';
import {tr, useLang} from '@/lib/i18n';
import MowerSwitch from './MowerSwitch';
import {useUnsavedMap} from '@/lib/unsavedMap';

const ICONS = {
  dashboard: (
    <>
      <path d="M6.3 18.7a8 8 0 1 1 11.4 0" />
      <path d="m12 13 3.5-3.5" />
      <circle cx="12" cy="13" r="1.2" />
    </>
  ),
  map: (
    <>
      <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z" />
      <path d="M9 4v14M15 6v14" />
    </>
  ),
  sensors: <path d="M3 12h4l3-7 4 14 3-7h4" />,
  activity: <path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  schedule: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4M12 13v3l2 1.5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    </>
  ),
};

const LINKS = [
  {href: '/', label: 'Dashboard', icon: ICONS.dashboard},
  {href: '/map', label: 'Map', icon: ICONS.map},
  {href: '/sensors', label: 'Sensors', icon: ICONS.sensors},
  {href: '/schedule', label: 'Schedule', icon: ICONS.schedule},
  {href: '/activity', label: 'Activity', icon: ICONS.activity},
];

export default function Nav() {
  // the static export uses trailing slashes, /map/ has to match /map
  const pathname = barePath(usePathname());
  useLang();
  const unsavedMap = useUnsavedMap();
  // the emergency stop as the mower said it last, not the one it reports with its hardware off (the overview says that)
  const emergency = useMowerStateValue((l) => !!l.state?.emergency);
  const hardwareOff = useHardwareOff();
  const alarm = emergency && !hardwareOff;
  const live = useMowerStateValue(isLive);
  // halloween: the eater in the nav wears a witch's hat too
  const halloween = useHalloween();
  // nav is always mounted, so sensor history records no matter which page is open. the planner's settings are there
  // before the map is opened, it's drawn with the mower's body from the start
  useEffect(() => {
    startSensorHistory();
    // what runs on the mower, it also tells which MQTT version the next connection takes (lib/mqttClient)
    void systemInfo();
    void syncSettings();
    loadPlannerSettings().catch(() => {});
    startRemoteAddress();
  }, []);
  // the messages wait while another page is drawn (lib/mqttClient), they come once it's there
  useEffect(() => passMessages(), [pathname]);
  const leave = (href: string) => () => {
    if (href !== pathname) holdMessages();
  };
  // the tab of the page shown: its own page, or one that belongs to it
  const shown = parentTab(pathname) ?? pathname;
  const current = (href: string) => (href === pathname ? 'page' : href === shown ? 'true' : undefined);
  return (
    <nav className={styles.nav} data-bar>
      <Link href="/" className={styles.logo} aria-label="MowBite" onNavigate={leave('/')}>
        <LogoMark className={halloween.day ? styles.hatted : undefined}>{halloween.day && <WitchHat />}</LogoMark>
        <span className={styles.wordmark}>
          <strong>mow</strong>bite
        </span>
      </Link>
      <MowerSwitch className={styles.mowerSwitch} />
      {LINKS.map((link) => {
        const red = alarm && link.href === '/';
        return (
          <Link
            key={link.href}
            href={link.href}
            className={[shown === link.href ? styles.active : '', red ? styles.alarm : '', red && !live ? styles.stale : ''].filter(Boolean).join(' ') || undefined}
            aria-current={current(link.href)}
            aria-label={red ? `${tr(link.label)}, ${tr('Emergency stop')}` : undefined}
            onNavigate={leave(link.href)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {link.icon}
              {red && <circle className={styles.alarmDot} cx="23.5" cy="2.5" r="5" />}
            </svg>
            <span>{tr(link.label)}</span>
            {link.href === '/map' && unsavedMap && <i className={styles.unsaved} title={tr('Unsaved changes')} />}
          </Link>
        );
      })}
      <Link
        href="/settings"
        className={[styles.settings, shown === '/settings' ? styles.active : ''].join(' ')}
        aria-current={current('/settings')}
        onNavigate={leave('/settings')}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {ICONS.settings}
        </svg>
        <span>{tr('Settings')}</span>
      </Link>
    </nav>
  );
}
