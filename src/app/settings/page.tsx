'use client';

import {GardenDownload, SupportButton} from '@/components/SupportPackage';
import {TitleMark} from '@/components/Logo';
import {SwitchLine} from '@/components/Switch';
import {TitleRow} from '@/components/TopWeather';
import {flushSettings, forgetOwnSettings, saveSettings, settingsStore, sharedSettings, type OtherMower, type Settings} from '@/lib/settings';
import {useEffect, useReducer, useState, useSyncExternalStore} from 'react';
import styles from './page.module.css';
import {dec, setLangChoice, tr, useLang, useLangChoice} from '@/lib/i18n';
import {setThemeChoice, useThemeChoice} from '@/lib/theme';
import {addressPortBad, appPort, CONTAINER_PORT, DEMO_ID, enterAway, forgetMowerKeys, isDemo, pageFromMower, parseAddress, portOf, sameMowBite, saveAppMowers, selectedMower, selectMower, WS_PORT} from '@/lib/mowers';
import {forgetMqtt5} from '@/lib/mqttClient';
import {leaveFirst} from '@/lib/leaving';
import {setSwipeEnabled, useSwipeEnabled} from '@/lib/swipe';
import {OpenMowerNote, ParamGroupRows, summary, useCanSetParams} from '@/components/MowerParamSettings';
import {AutoUpdate, DockgeUpdateGuide, UpdaterPageNextToOs} from '@/components/AutoUpdate';
import {HardwareOff, OsRestart, TrialConfirm, UsbMode} from '@/components/HostOs';
import {AlarmSettings} from '@/components/AlarmSettings';
import {PowerOffNote} from '@/components/PowerOff';
import {useAppMowers} from '@/hooks/useAppMowers';
import {useIsApp} from '@/hooks/useIsApp';
import {useRemoteOffered} from '@/hooks/useRemoteOffered';
import {AwayAddressField} from '@/components/AwayAddress';
import {HomeOnly} from '@/components/HomeOnly';
import {HostSsh} from '@/components/HostSsh';
import {CellularHint, CellularSettings} from '@/components/CellularSettings';
import {HostWifi} from '@/components/HostWifi';
import {HotspotHint, HotspotSettings} from '@/components/HotspotSettings';
import {RemoteHint, RemoteSettings} from '@/components/RemoteAccess';
import {useHostOffers, useHostSsh, useHostWifiSsid, useHotspot} from '@/lib/hostOs';
import {DATA_METHODS, MowerData} from '@/components/MowerData';
import {OpenMowerBack} from '@/components/OpenMowerBack';
import {SystemHold, SystemRestart} from '@/components/SystemRestart';
import {OsByHand, OsCount, OsKernel, OsUpdate} from '@/components/OsUpdate';
import {AppVersion, LegalFooter, UpdateSettings} from '@/components/Updates';
import {slic3rPlans, useAskPlanner, usePlannerSettings, usePlannerWaiting} from '@/lib/mowerBody';
import {leftoversOn, setLeftoversAuto} from '@/lib/leftovers';
import PlannerWaiting from '@/components/PlannerWaiting';
import Link from 'next/link';
import {MowerBodySettings} from '@/components/MowerBodySettings';
import {MowerSizesSettings} from '@/components/MowerSizesSettings';
import {CalibrationLink} from '@/components/CalibrationLink';
import {offersSetup} from '@/lib/setup';
import {CALIB_SHOWN, calibrationWay} from '@/lib/calibration';
import {NotifySettings} from '@/components/NotifySettings';
import {LightSettings} from '@/components/LightSettings';
import {QuietHint} from '@/components/QuietTime';
import {SoundHint, SoundSettings} from '@/components/SoundSettings';
import {OpenMowerSounds} from '@/components/OpenMowerSounds';
import {NtripHint, NtripSettings, type StoredNtrip} from '@/components/NtripSettings';
import {ObstacleSettings} from '@/components/ObstacleSettings';
import {useObstacleHead} from '@/hooks/useObstacles';
import {sensitivityActing} from '@/lib/obstacles';
import {GroupOpen} from '@/hooks/useGroupOpen';
import {subscribeHash, useHash} from '@/hooks/useHash';
import {useExpertTabs} from '@/hooks/useExpertTabs';
import {useMowerSounds} from '@/hooks/useMowerSounds';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {HOTSPOT_API, RPC} from '@/lib/openmower';
import {useMowbiteOs, useOsApi} from '@/lib/mowerOs';
import {soundHint} from '@/lib/openMowerSounds';
import {osUpdatesOffered} from '@/lib/osUpdate';
import {DashboardItems} from '@/components/DashboardItems';
import {DockLearned} from '@/components/DockLearned';
import {DockingTestStart} from '@/components/DockingTest';
import {datumFromParams, useMowerParams} from '@/hooks/useMowerParams';
import {posixTz} from '@/lib/schedule';
import {groupFields, PARAM_GROUPS, paramName, type ParamGroup} from '@/lib/mowerParams';
import {APP_VERSION} from '@/lib/updates';
import {answerError} from '@/lib/rpcText';
import {loginShown, useAuth} from '@/lib/auth/ui';
import {ConfirmBar, LoginLine, LoginSettings} from '@/components/LoginSettings';
import {SettingsSearch} from '@/components/SettingsSearch';
import {
  BellIcon,
  BladeIcon,
  CameraIcon,
  ChecklistIcon,
  ConeIcon,
  FileIcon,
  GlobeIcon,
  GuideIcon,
  HomeIcon,
  JournalIcon,
  LeftoversIcon,
  LockIcon,
  MastIcon,
  MowerIcon,
  PackageIcon,
  PaletteIcon,
  PhoneIcon,
  RainIcon,
  RulerIcon,
  SatelliteIcon,
  ShieldIcon,
  SignalIcon,
  SpeakerIcon,
  StorageIcon,
  TerminalIcon,
  UpdateIcon,
  WifiIcon,
  BulbIcon,
} from '@/components/icons';

const noop = () => () => {};

type Tab = 'mower' | 'app';
// the tab last picked, per device
const TAB_KEY = 'settingsTab';

function storedTab(): Tab {
  try {
    return localStorage.getItem(TAB_KEY) === 'app' ? 'app' : 'mower';
  } catch {
    return 'mower';
  }
}

function keepTab(tab: Tab) {
  try {
    if (tab === 'app') localStorage.setItem(TAB_KEY, tab);
    else localStorage.removeItem(TAB_KEY);
  } catch {}
}

// the tab the anchor's part is in, once it's on the page
function linkedTab(): Tab | null {
  const hash = window.location.hash.slice(1);
  const target = hash ? document.getElementById(hash) : null;
  return target ? (target.closest('#panel-app') ? 'app' : 'mower') : null;
}

// the icon of each of OpenMower's groups of settings
const PARAM_ICONS: Partial<Record<ParamGroup, React.ReactNode>> = {
  auto: <RainIcon />,
  gps: <SatelliteIcon />,
  docking: <HomeIcon />,
  motor: <BladeIcon />,
  journal: <JournalIcon />,
};

// other words the search finds a group by, each language its own list (not shown on the page)
const SEARCH_WORDS: Record<string, string> = {
  setup: 'commissioning, wizard, test, first start, setup',
  login: 'password, sign in, account, access, security, log in, logout',
  mower: 'size, cutting width, wheelbase, offset, dimensions',
  docktest: 'charging station, dock, camera',
  lights: 'LED, lamp, headlight, night',
  sounds: 'speaker, loudness, voice, mute, quiet, volume, sound, audio, talk',
  wifi: 'WLAN, wireless, network, router, SSID, Wi-Fi, internet',
  cellular: 'SIM, eSIM, LTE, 4G, cellular, modem, SMS, 5G, mobile data',
  hotspot: 'hotspot, repeater, range, booster, extender, access point',
  remote: 'Tailscale, VPN, away, internet',
  ssh: 'console, terminal, root, shell',
  ntrip: 'RTK, caster, base station, corrections',
  gps: 'position, satellites, fix, accuracy, signal, GNSS, location',
  obstacles: 'obstacle detection, collision, bumper, sensitivity, avoidance',
  auto: 'rain sensor, weather, wet, schedule',
  docking: 'charging station, charging, return home, battery, dock',
  motor: 'blade, RPM, temperature, cutting height, speed',
  journal: 'log, history, statistics, hours, stats',
  leftovers: 'unmowed, gaps, missed spots, leftover, skipped',
  update: 'update, version, firmware, upgrade',
  data: 'storage, delete, tracks, events, clear',
  support: 'bug report, logs, diagnostics, debug',
  garden: 'map, backup, export, import, areas, boundaries',
  expert: 'log, errors, warnings, coordinates, raw values',
  notify: 'push, alert, alarm, warning',
  look: 'language, theme, dark mode, colors, light mode, appearance',
  updates: 'version, about, info, license, privacy',
  guides: 'help, tutorial, introduction, guide, manual, FAQ',
  mowers: 'add, switch, multiple, IP address, connect',
};

// open or not while the app runs: every start, all groups are folded again
const opened = new Map<string, boolean>();

// a few cards that belong together, folding away so the page stays short. The line under the title says what's
// inside. A link to it or to one of its cards (#updates) opens it
function Group({
  id,
  icon,
  title,
  hint,
  foldedHint,
  homeOnly,
  anchors = [],
  children,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  hint?: React.ReactNode;
  // the hint only while folded: the group says the same at its top
  foldedHint?: boolean;
  // from away it's shown but locked
  homeOnly?: boolean;
  anchors?: string[];
  children: React.ReactNode;
}) {
  const linked = [id, ...anchors].includes(useHash());
  // a link to it opens it, also when it was folded by hand before or since
  const [toggled, setToggled] = useState<boolean | null>(() => (linked ? null : (opened.get(id) ?? null)));
  const [wasLinked, setWasLinked] = useState(linked);
  if (linked !== wasLinked) {
    setWasLinked(linked);
    if (linked) setToggled(null);
  }
  const open = toggled ?? linked;
  return (
    <details
      id={id}
      data-words={SEARCH_WORDS[id] && tr(SEARCH_WORDS[id])}
      className={styles.group}
      open={open}
      onToggle={(e) => {
        const now = (e.currentTarget as HTMLDetailsElement).open;
        if (now === open) return;
        setToggled(now);
        opened.set(id, now);
      }}
    >
      <summary>
        <span className={styles.groupHead}>
          <span className={styles.groupIcon} data-icon>
            {icon}
          </span>
          <span className={styles.groupTitle} data-title>
            {title}
            {hint && !(foldedHint && open) && <small>{hint}</small>}
          </span>
        </span>
      </summary>
      <div className={styles.groupBody}>
        <GroupOpen value={open}>{homeOnly ? <HomeOnly>{children}</HomeOnly> : children}</GroupOpen>
      </div>
    </details>
  );
}

function MowersSection({settings}: {settings: Settings}) {
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [typedPort, setTypedPort] = useState(String(CONTAINER_PORT));
  const [wsPort, setWsPort] = useState(String(WS_PORT));
  const [error, setError] = useState<string | null>(null);
  // the android app keeps its list on the phone, a mower keeps it in its shared settings
  const app = useIsApp();
  const phoneList = useAppMowers();
  const demo = useSyncExternalStore(noop, isDemo, () => false);
  const others = app ? phoneList : (settings.mowers ?? []);
  const store = (list: OtherMower[]) => (app ? saveAppMowers(list) : saveSettings({...settingsStore.snapshot(), mowers: list}));
  // remove needs a second tap, id of the mower it's armed for
  const [sure, setSure] = useState<string | null>(null);
  // the mower looked at taken out: something unsaved asks before the list changes, its last save goes out, then the app
  // switches (in a browser to the page's own mower). what this device kept for it goes
  const remove = async (m: OtherMower) => {
    const viewed = selectedMower()?.id === m.id;
    const wait = viewed ? leaveFirst() : 0;
    if (wait === false) return;
    const rest = others.filter((x) => x.id !== m.id);
    store(rest);
    if (viewed) await Promise.race([flushSettings(), new Promise((r) => setTimeout(r, 3000))]);
    forgetMowerKeys(m.id);
    forgetOwnSettings(m.id);
    forgetMqtt5(m, rest);
    if (viewed) selectMower(app ? (rest[0]?.id ?? '') : '', wait);
  };
  const add = () => {
    const typed = parseAddress(host);
    if (!typed) {
      setError(tr("That's not an address. Enter an IP or the mower's name in your network."));
      return;
    }
    // a port that isn't one is said, not swapped for the usual one
    const own = typed.port ?? portOf(typedPort);
    const ws = portOf(wsPort);
    const badPort = addressPortBad(host) ? tr('The port after the address') : own === null ? tr('MowBite port') : ws === null ? tr('MQTT websocket port') : null;
    if (badPort || own === null || ws === null) {
      setError(tr('{what}: a port is a whole number from 1 to 65535.', {what: badPort ?? ''}));
      return;
    }
    const mower: OtherMower = {id: Math.random().toString(36).slice(2, 10), name: name.trim(), host: typed.host, appPort: own, wsPort: ws};
    // (another MowBite on the same host answers on another port)
    const port = Number(window.location.port) || 80;
    if (!app && [window.location.hostname, 'localhost', '127.0.0.1'].some((h) => sameMowBite(mower, {host: h, appPort: port}))) {
      setError(tr("That's this mower, it's already included. Enter the address of another one."));
      return;
    }
    if (others.some((m) => sameMowBite(m, mower))) {
      setError(tr('This mower is already in the list.'));
      return;
    }
    store([...others, mower]);
    setName('');
    setHost('');
    setError(null);
  };
  return (
    <section className={styles.card}>
      <p className={styles.dim}>
        {app
          ? tr("More than one mower with MowBite? Add the others here and switch between them at the top of the dashboard. Colors and icons are each mower's own, the language is the app's.")
          : tr(
              'More than one mower with MowBite? Add the others here and switch between them at the top of the dashboard (on a computer in the sidebar). Colors and the language stay the same for all, each mower has its own icons, map style and pictures and the values its dashboard shows.',
            )}
      </p>
      {/* (in a browser the list is kept in the settings, the demo's are gone once it's left) */}
      {demo && !app && <p className={styles.dim}>{tr('Not in the demo: leave it to add your mowers.')}</p>}

      {!app && !demo && (
        <label className={styles.field}>
          {tr('This mower (the one this app runs on)')}
          <input
            key={'this' + (settings.thisName ?? '')}
            defaultValue={settings.thisName ?? ''}
            placeholder={tr('Name, e.g. Back garden')}
            onBlur={(e) => saveSettings({...settingsStore.snapshot(), thisName: e.target.value.trim() || undefined})}
          />
        </label>
      )}

      {others.length > 0 && <span className={styles.subTitle}>{app ? tr('Your mowers') : tr('Other mowers')}</span>}
      {others.map((m) => (
        <div key={m.id} className={styles.mowerEntry}>
          <div className={styles.mowerRow}>
            <span>
              <strong>{m.name || m.host}</strong>{' '}
              <span className={styles.dim}>
                {m.host}:{appPort(m)}
              </span>
            </span>
            <button
              className={styles.linkButton}
              data-flat
              onClick={() => (sure === m.id ? void remove(m) : setSure(m.id))}
              onBlur={() => setSure(null)}
            >
              {sure === m.id ? tr('Really remove?') : tr('Remove')}
            </button>
          </div>
          {app && <AwayAddressField mower={m} onChange={(away) => enterAway(m.id, away)} />}
        </div>
      ))}

      {!(demo && !app) && (
        <div className={styles.mowerAdd}>
          <span className={styles.subTitle}>{tr('Add another mower')}</span>
          <label className={styles.field}>
            {tr('Name')}
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('e.g. Front garden')} />
          </label>
          <label className={styles.field}>
            {tr("Address of the other mower (IP or name in your network)")}
            <input
              value={host}
              aria-invalid={!!error}
              onChange={(e) => {
                setHost(e.target.value);
                setError(null);
              }}
              placeholder="192.168.2.170"
              autoCapitalize="off"
              autoCorrect="off"
            />
          </label>
          <details className={styles.ports}>
            <summary>{tr('Ports (only if you changed them)')}</summary>
            <label className={styles.field}>
              {tr('MowBite port')}
              <input value={typedPort} onChange={(e) => setTypedPort(e.target.value)} inputMode="numeric" />
            </label>
            <label className={styles.field}>
              {tr('MQTT websocket port')}
              <input value={wsPort} onChange={(e) => setWsPort(e.target.value)} inputMode="numeric" />
            </label>
          </details>
          {error && <span className={styles.error}>{error}</span>}
          <button className={styles.pillButton} onClick={add} disabled={!host.trim()}>
            {tr('Add mower')}
          </button>
        </div>
      )}
      {!demo && (
        <button className={styles.linkButton} data-flat onClick={() => selectMower(DEMO_ID)}>
          {tr('Look around with a demo mower')}
        </button>
      )}
    </section>
  );
}

export default function SettingsPage() {
  useLang();
  const choice = useLangChoice();
  const theme = useThemeChoice();
  const swipe = useSwipeEnabled();
  // the tab a link leads into, else the one picked, else the one picked last on this device. a tab picked counts until
  // the next link
  const hash = useHash();
  const linked = useSyncExternalStore(subscribeHash, linkedTab, () => null);
  const stored = useSyncExternalStore(noop, storedTab, () => 'mower');
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<{tab: Tab; hash: string} | null>(null);
  const tab = picked?.hash === hash ? picked.tab : (linked ?? stored);
  // then to the part itself once it shows (some only once the mower told what it has)
  const [, lookAgain] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!hash) return;
    const go = () => {
      const target = document.getElementById(hash);
      // (there but in the other tab: linkedTab finds it now)
      if (target && !target.getClientRects().length) lookAgain();
      if (!target?.getClientRects().length) return false;
      target.scrollIntoView({block: 'start'});
      return true;
    };
    if (go()) return;
    const later = new MutationObserver(() => go() && later.disconnect());
    later.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open']});
    return () => later.disconnect();
  }, [hash]);
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const shared = useSyncExternalStore(settingsStore.subscribe, sharedSettings, () => false);
  // the MowBite Planner on the mower: its settings are with the map. Asked here too, the page may be the first one
  // opened
  const planner = usePlannerSettings();
  const params = useMowerParams();
  const obstacleHead = useObstacleHead();
  const datum = datumFromParams(params);
  // the leftovers setting with a time zone (the one set first, like the schedule's) and the mower's place: the container
  // needs them for "not in the dark" when no schedule is saved
  const leftovers = (change: Partial<NonNullable<Settings['leftovers']>>): Settings['leftovers'] => ({
    ...settingsStore.snapshot().leftovers,
    ...change,
    tz: settingsStore.snapshot().leftovers?.tz ?? posixTz(),
    ...(datum ? {pos: `${datum.lat.toFixed(2)} ${datum.lon.toFixed(2)}`} : {}),
  });
  // no answer (OpenMower restarting, a slow connection): the sizes as without the planner, so they can be set
  const [unanswered, setUnanswered] = useState(false);
  // why the planner's switch for the leftovers didn't change, it stays as the planner says
  const [leftoversFailed, setLeftoversFailed] = useState<string | null>(null);
  useAskPlanner(() => setUnanswered(true));
  // the planner there but busy: it's waited for, not the sizes as without it
  const waiting = usePlannerWaiting()?.what === 'load';
  const sizes = planner !== undefined || unanswered || waiting;
  const demo = useSyncExternalStore(noop, isDemo, () => false);
  // the lights by state, on a mower that has them (MowBite OS)
  const methods = useRpcMethods();
  const alarm = !!methods?.has(RPC.alarmSettingsGet);
  const lights = !!methods?.has(RPC.lightGet);
  const mowerSounds = useMowerSounds();
  const sounds = mowerSounds?.kind === 'os';
  const ntrip = !!methods?.has(RPC.ntripGet);
  const [ntripAccess, setNtripAccess] = useState<StoredNtrip>();
  const obstacles = !!methods?.has(RPC.obstaclesList);
  const setup = offersSetup(methods);
  const dockTest = !!methods?.has(RPC.dockingTest);
  // MowBite OS keeps the sizes itself, with its planner or without
  const geometry = !!methods?.has(RPC.geometry);
  // the calibration isn't there on MowBite OS, nor is the way to its guide
  const os = useMowbiteOs();
  const calibrate = calibrationWay(methods, os);
  // the log, the position and the raw sensors, on a mower with at least one of them
  const expert = !!useExpertTabs()?.length;
  // OpenMower's own settings, on one that takes them
  const can = useCanSetParams();
  // MowBite OS updates itself through its host: its own view, and the page from the mower is one of its parts there
  const osUpdates = osUpdatesOffered(methods);
  // the page from a MowBite OS mower comes with the OS: no card of the app's own, its version beside the OS's updates
  const appByOs = (osUpdates || os) && pageFromMower();
  // the updater not set up: its card shows the steps for it
  const [updaterUnset, setUpdaterUnset] = useState(false);
  // the WLAN, set through MowBite OS's host
  const wifi = useHostOffers(RPC.hostWifiSet);
  const wifiSsid = useHostWifiSsid();
  // the modem and its eSIM profiles, on a mower that has one
  const cellular = useHostOffers(RPC.hostCellularGet);
  // the mower as a Wi-Fi extender, where it offers it
  const api = useOsApi();
  const hotspotOs = api >= HOTSPOT_API;
  const hotspot = !!useHotspot() && hotspotOs;
  // the way to it from away
  const remote = useRemoteOffered();
  // root's login over ssh, where the host manages it
  const ssh = useHostSsh();
  // MowBite OS's login, on one that has it
  const loginOn = useSyncExternalStore(noop, loginShown, () => false);
  const login = useAuth().view !== 'none' && loginOn;
  // a planner that sends the mower out for the leftovers itself, else the container's own switch
  const plannerLeftovers = planner?.settings.leftovers_auto;
  const leftoversAuto = plannerLeftovers ? leftoversOn(plannerLeftovers, settings) : !!settings.leftovers?.auto;
  const tabs: [Tab, string][] = [
    ['mower', tr('Mower')],
    ['app', tr('App')],
  ];

  return (
    <div className={styles.page} data-free-text>
      <main className={styles.main}>
        <TitleRow>
          <h1>
            <TitleMark />
            {tr('Settings')}
          </h1>
        </TitleRow>
        {demo && <p className={styles.dim}>{tr("These are the demo's settings, they're gone once you leave it. The ones only for this device stay.")}</p>}

        <SettingsSearch onSearching={setSearching} styles={styles} />

        <div className={styles.tabs} role="tablist" hidden={searching}>
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              id={'tab-' + k}
              aria-selected={tab === k}
              aria-controls={'panel-' + k}
              className={tab === k ? styles.tabOn : undefined}
              onClick={() => {
                setPicked({tab: k, hash});
                keepTab(k);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <ConfirmBar />

        {/* both there, the one not shown hidden: a link finds its part in either, nothing loads again on a switch */}
        <div className={styles.tabPanel} role="tabpanel" id="panel-mower" aria-labelledby="tab-mower" hidden={tab !== 'mower' || searching}>
            {!demo && <p className={styles.dim}>{tr('Saved on the mower, it applies to everyone who uses it.')}</p>}
            {(sizes || lights || mowerSounds || wifi || cellular || hotspot || remote || ssh || ntrip || obstacles || setup || dockTest || login) && (
              <section className={styles.section}>
                <h2 className={styles.sectionTitle}>{tr('The mower itself')}</h2>
                {setup && (
                  <Group id="setup" icon={<ChecklistIcon />} title={tr('Setup')} hint={tr('Check the mower step by step')}>
                    <Link href="/setup" className={styles.pillButton}>
                      {tr('To the setup')}
                    </Link>
                  </Group>
                )}
                {login && (
                  <Group id="login" homeOnly icon={<LockIcon open={false} />} title={tr('Login')} hint={<LoginLine />}>
                    <LoginSettings styles={styles} />
                  </Group>
                )}
                {alarm && (
                  <Group id="alarm" icon={<ShieldIcon sign="mark" />} title={tr('Alarm')} hint={tr('When someone carries the mower away')} anchors={['alarm-photos']}>
                    <AlarmSettings styles={styles} />
                  </Group>
                )}
                {sizes && (
                  <Group id="mower" icon={<RulerIcon />} title={calibrate ? tr('Dimensions and calibration') : tr('Mower dimensions')} hint={tr('Body, blade and antenna')} anchors={['sizes']}>
                    {/* set once: with the MowBite Planner kept by it, without it in the app, on MowBite OS by the OS */}
                    <div id="sizes">
                      {planner || geometry ? (
                        <MowerBodySettings styles={styles} />
                      ) : waiting ? (
                        <PlannerWaiting />
                      ) : (
                        <MowerSizesSettings settings={settings} styles={styles} />
                      )}
                    </div>
                    <CalibrationLink styles={styles} />
                  </Group>
                )}
                {dockTest && (
                  <Group id="docktest" homeOnly icon={<CameraIcon />} title={tr('Test docking by camera')} hint={tr('Without map or GPS')}>
                    <DockingTestStart styles={styles} />
                  </Group>
                )}
                {lights && (
                  <Group id="lights" icon={<BulbIcon />} title={tr('Lights')} hint={<QuietHint kind="light" plain={tr('Color and effect by state')} />}>
                    <LightSettings styles={styles} />
                  </Group>
                )}
                {mowerSounds && (
                  <Group
                    id="sounds"
                    icon={<SpeakerIcon />}
                    title={tr('Sounds')}
                    hint={
                      mowerSounds.kind === 'os' ? <SoundHint /> : soundHint(mowerSounds.running)
                    }
                  >
                    {mowerSounds.kind === 'os' ? <SoundSettings styles={styles} /> : <OpenMowerSounds styles={styles} running={mowerSounds.running} />}
                  </Group>
                )}
                {wifi && (
                  <Group id="wifi" homeOnly icon={<WifiIcon />} title={tr('Wi-Fi')} hint={wifiSsid ?? tr('The network the mower is on')}>
                    <HostWifi styles={styles} />
                  </Group>
                )}
                {cellular && (
                  <Group id="cellular" icon={<SignalIcon />} title={tr('Mobile data')} hint={<CellularHint />}>
                    <CellularSettings styles={styles} />
                  </Group>
                )}
                {hotspot && (
                  <Group id="hotspot" homeOnly icon={<WifiIcon out />} title={tr('Wi-Fi extender')} hint={<HotspotHint />} foldedHint>
                    <HotspotSettings styles={styles} />
                  </Group>
                )}
                {remote && (
                  <Group id="remote" icon={<GlobeIcon />} title={tr('Remote access')} hint={<RemoteHint />}>
                    <RemoteSettings styles={styles} />
                  </Group>
                )}
                {ssh && (
                  <Group id="ssh" homeOnly icon={<TerminalIcon />} title={tr('SSH access')} hint={ssh.enabled ? tr('On, as root') : tr('Off')}>
                    <HostSsh styles={styles} />
                  </Group>
                )}
                {ntrip && (
                  <Group id="ntrip" icon={<MastIcon />} title={tr('Correction data (NTRIP)')} hint={<NtripHint access={ntripAccess} />}>
                    <NtripSettings access={ntripAccess} setAccess={setNtripAccess} styles={styles} />
                  </Group>
                )}
                {obstacles && (
                  <Group id="obstacles" icon={<ConeIcon />} title={tr('Obstacles')} hint={summary('obstacles', {...params, [paramName('obstacle_sensitivity')]: sensitivityActing(params[paramName('obstacle_sensitivity')], obstacleHead)}, os, api)}>
                    <ObstacleSettings styles={styles} />
                  </Group>
                )}
              </section>
            )}

            {(can || planner) && (
              <section className={styles.section} id="openmower">
                <h2 className={styles.sectionTitle}>{tr('How it works')}</h2>
                {can &&
                  // a group without a setting this mower has (the journal outside MowBite OS) stays out
                  PARAM_GROUPS.filter((g) => g.key !== 'mowing' && groupFields(g.key, params, os, api).length).map((g) => (
                    <Group key={g.key} id={g.key} icon={PARAM_ICONS[g.key]} title={tr(g.title)} hint={summary(g.key, params, os, api)}>
                      <ParamGroupRows group={g.key} params={params} os={os} />
                      {g.key === 'docking' && <DockLearned styles={styles} />}
                    </Group>
                  ))}
                {can && <OpenMowerNote styles={styles} params={params} os={os} />}
                {planner && (
                  <Group id="leftovers" icon={<LeftoversIcon />} title={tr('Mow the leftovers')} hint={leftoversAuto ? tr('by itself after mowing') : tr('from the dashboard')}>
                    <section className={styles.card}>
                      <p className={styles.dim}>
                        {tr(
                          "After a finished mow the planner looks at the real track for pieces the mower missed, e.g. where it drifted or went around something. You can have them mowed from the dashboard, or the mower goes out again by itself once it's back in the dock.",
                        )}
                      </p>
                      {plannerLeftovers ? (
                        <>
                          {/* a planner that sends the mower out for the leftovers itself: its switch, the container's own stays
                              off. one switched on before the planner could stays on until this one is used. one the planner
                              doesn't let be set (MowBite OS decides it) only shows how it is */}
                          <SwitchLine
                            checked={leftoversAuto}
                            disabled={slic3rPlans(planner) || plannerLeftovers.settable === false}
                            onChange={(on) => {
                              setLeftoversFailed(null);
                              setLeftoversAuto(on).catch((err: unknown) => setLeftoversFailed(answerError(err)));
                            }}
                          >
                            {tr('Mow the leftovers automatically')}
                          </SwitchLine>
                          {leftoversFailed && <p className={styles.error}>{leftoversFailed}</p>}
                          {plannerLeftovers.settable === false && <p className={styles.dim}>{tr("Set by the mower, it can't be changed here.")}</p>}
                          {plannerLeftovers.value !== true && plannerLeftovers.settable !== false && settings.leftovers?.auto && (
                            <p className={styles.dim}>
                              {tr("Still done by MowBite on the mower as set before, from {m} m² and after charging, home again at the run's end time or at sunset. Turn it off and on to let the planner do it.", {
                                m: dec(settings.leftovers.min ?? 0.5),
                              })}
                            </p>
                          )}
                          <p className={styles.dim}>
                            {slic3rPlans(planner)
                              ? tr("Not with OpenMower's Slic3r planner, it plans no leftovers.")
                              : tr("It goes out again by itself if more than 0.3 m² it can reach was left, at most 15 minutes after the end, otherwise not at all. Not in the rain or with an emergency stop. It doesn't wait for daylight: after a mow that ended at dusk it goes out in the dark.")}
                          </p>
                        </>
                      ) : (
                        <>
                          <SwitchLine
                            checked={!!settings.leftovers?.auto}
                            onChange={(on) => saveSettings({...settingsStore.snapshot(), leftovers: leftovers({auto: on})})}
                          >
                            {tr('Mow the leftovers by itself after every finished mow')}
                          </SwitchLine>
                          <label className={styles.field}>
                            {tr('Only from this much left, in m²')}
                            <input
                              key={'leftmin' + (settings.leftovers?.min ?? '')}
                              inputMode="decimal"
                              defaultValue={settings.leftovers?.min ?? 0.5}
                              disabled={!settings.leftovers?.auto}
                              onBlur={(e) => {
                                const v = Number(e.target.value.trim().replace(',', '.'));
                                saveSettings({...settingsStore.snapshot(), leftovers: leftovers({min: Number.isFinite(v) && v >= 0 ? v : 0.5})});
                              }}
                            />
                          </label>
                          <p className={styles.dim}>
                            {tr('Not in the dark, not in the rain, not with an emergency stop, like the schedule. What it did is in the schedule log. Needs the MowBite container on the mower.')}
                          </p>
                        </>
                      )}
                    </section>
                  </Group>
                )}
              </section>
            )}

            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>{tr('Software and data')}</h2>
              <Group id="update" icon={<UpdateIcon />} title={tr('Updates')} hint={osUpdates || os ? 'MowBite OS' : updaterUnset ? tr('Not set up yet') : 'MowBite Updater'}>
                <section className={styles.card}>
                  {/* (else the updater's view has the heading) */}
                  {(osUpdates || os) && <h2>{tr('On the mower')}</h2>}
                  <TrialConfirm />
                  <HardwareOff />
                  <OsRestart />
                  <UsbMode />
                  <SystemRestart />
                  <PowerOffNote />
                  <SystemHold />
                  {osUpdates ? (
                    <>
                      <OsUpdate />
                      <UpdaterPageNextToOs />
                    </>
                  ) : (
                    <>
                      {os && methods && <OsByHand />}
                      <AutoUpdate unset={setUpdaterUnset} />
                      <DockgeUpdateGuide />
                    </>
                  )}
                  <OsKernel />
                  <OpenMowerBack />
                  <OsCount />
                  {appByOs && <AppVersion />}
                </section>
              </Group>
              {methods && DATA_METHODS.some((m) => methods.has(m)) && (
                <Group id="data" icon={<StorageIcon />} title={tr('Data on the mower')} hint={tr('Delete tracks and events')}>
                  <section className={styles.card}>
                    <MowerData methods={methods} />
                  </section>
                </Group>
              )}
              <Group id="support" icon={<PackageIcon />} title={tr('Support package')} hint={tr('One file to look into a problem')}>
                <section className={styles.card}>
                  <SupportButton className={styles.pillButton} label={tr('Create a support package')} />
                </section>
              </Group>
              {/* everything to plan and drive this garden again elsewhere, for sharing: one file */}
              {sizes && (
                <Group id="garden" icon={<FileIcon />} title={tr('Garden file')} hint={tr('The map and the settings in one file')}>
                  <section className={styles.card}>
                    <p className={styles.dim}>
                      {tr(
                        "The map, the planner's settings and the mower's settings for mowing and driving, in one file, to share for a look at a plan or to improve the planner. No logins and not where the garden is. For a mow that went wrong take the support package of that mow under Activity, it has this in it too.",
                      )}
                    </p>
                    <GardenDownload className={styles.pillButton} />
                  </section>
                </Group>
              )}
              {expert && (
                <Link id="expert" href="/expert" data-words={tr(SEARCH_WORDS.expert)} data-fold className={styles.groupLink}>
                  <span className={styles.groupHead}>
                    <span className={styles.groupIcon} data-icon>
                      <TerminalIcon />
                    </span>
                    <span className={styles.groupTitle} data-title>
                      {tr('Expert')}
                      <small>{tr('Mower log, position, and all sensors')}</small>
                    </span>
                  </span>
                </Link>
              )}
            </section>

            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>{tr('Set elsewhere')}</h2>
              <Link href="/map" className={styles.jump}>
                <span className={styles.groupTitle}>
                  {tr('Lanes, outline passes, driving')}
                  <small>{tr('For each area, with the map')}</small>
                </span>
              </Link>
              <Link href="/schedule" className={styles.jump}>
                <span className={styles.groupTitle}>
                  {tr('Start times and conditions')}
                  <small>{tr('In the schedule')}</small>
                </span>
              </Link>
            </section>
        </div>
        <div className={styles.tabPanel} role="tabpanel" id="panel-app" aria-labelledby="tab-app" hidden={tab !== 'app' || searching}>
            {!demo && <p className={styles.dim}>{shared ? tr('Saved on the mower, the same on all your devices.') : tr('Saved on this device only.')}</p>}
            <Group id="notify" icon={<BellIcon />} title={tr('Notifications')} hint={tr('On your phone when the mower needs you')}>
              <NotifySettings settings={settings} styles={styles} />
            </Group>

            <Group id="look" icon={<PaletteIcon />} title={tr('Appearance')} hint={tr('Language, design, map, weather')}>
              <section className={styles.card}>
                <h2>{tr('Language and design')}</h2>
                <span className={styles.subTitle}>{tr('Language')}</span>
                <div className={styles.segment}>
                  {(
                    [
                      ['auto', tr('Automatic')],
                      ['en', 'English'],
                      ['de', 'Deutsch'],
                    ] as const
                  ).map(([k, label]) => (
                    <button key={k} className={choice === k ? styles.segmentOn : undefined} onClick={() => setLangChoice(k)}>
                      {label}
                    </button>
                  ))}
                </div>
                <span className={styles.subTitle}>{tr('Design')}</span>
                <div className={styles.segment}>
                  {(
                    [
                      ['auto', tr('Automatic')],
                      ['light', tr('Light')],
                      ['dark', tr('Dark')],
                      ['frost', tr('Frosted glass')],
                      ['aurora', tr('Aurora')],
                      ['sunny', tr('Sunny')],
                      ['openmower', 'OpenMower'],
                    ] as const
                  ).map(([k, label]) => (
                    <button key={k} className={theme === k ? styles.segmentOn : undefined} onClick={() => setThemeChoice(k)}>
                      {label}
                    </button>
                  ))}
                </div>
                <p className={styles.dim}>{tr("Both only for this device. Automatic follows the device's setting.")}</p>
              </section>

              <section className={styles.card}>
                <h2>{tr('Display')}</h2>
                <SwitchLine
                  checked={settings.dashboard?.map === 'always'}
                  onChange={(on) => {
                    const cur = settingsStore.snapshot();
                    saveSettings({...cur, dashboard: {...cur.dashboard, map: on ? 'always' : 'auto'}});
                  }}
                >
                  {tr('Always show the map on the dashboard, not only while the mower drives')}
                </SwitchLine>
                <SwitchLine checked={settings.grass !== false} onChange={(on) => saveSettings({...settingsStore.snapshot(), grass: on})}>
                  {tr('Grass along the bottom of the screen')}
                </SwitchLine>
                <SwitchLine checked={settings.leaves !== false} onChange={(on) => saveSettings({...settingsStore.snapshot(), leaves: on})}>
                  {tr('Falling leaves in autumn, snow in winter')}
                </SwitchLine>
                <SwitchLine checked={swipe} onChange={setSwipeEnabled}>
                  {tr('Swipe left and right between the pages (on this device)')}
                </SwitchLine>
                <SwitchLine checked={!!settings.weather} onChange={(on) => saveSettings({...settingsStore.snapshot(), weather: on})}>
                  {tr('Show the weather for the garden')}
                </SwitchLine>
                <p className={styles.dim}>
                  {tr(
                    "Shows the current weather at the top and whether rain is coming. Tap it to see the next 7 days. The data comes from Open-Meteo, so the garden's position is sent there, rounded to about a kilometer.",
                  )}
                </p>
              </section>

              <section className={styles.card}>
                <h2>{tr('Dashboard')}</h2>
                <DashboardItems settings={settings} styles={styles} />
              </section>
            </Group>

            {!appByOs && (
              <Group id="updates" icon={<PhoneIcon />} title={tr('This app')} hint={`MowBite ${APP_VERSION}`}>
                <UpdateSettings cardClass={styles.card} />
              </Group>
            )}

            <Group id="guides" icon={<GuideIcon />} title={tr('Guides')} hint={tr('Step by step with moving pictures')}>
              <section className={styles.card}>
                <div className={styles.guides}>
                  <Link href="/guide" className={styles.pillButton}>
                    {tr('Map your garden')}
                  </Link>
                  <Link href="/guide/editor" className={styles.pillButton}>
                    {tr('Edit the map')}
                  </Link>
                  <Link href="/guide/app" className={styles.pillButton}>
                    {tr('Dashboard and mowers')}
                  </Link>
                  {(lights || sounds) && (
                    <Link href="/guide/lights" className={styles.pillButton}>
                      {lights ? tr('Lights and sounds') : tr('Sounds')}
                    </Link>
                  )}
                  {setup && (
                    <Link href="/guide/setup" className={styles.pillButton}>
                      {tr('Setup')}
                    </Link>
                  )}
                  {((CALIB_SHOWN && !os) || calibrate === 'os') && (
                    <Link href="/guide/calibration" className={styles.pillButton}>
                      {tr('Calibrating')}
                    </Link>
                  )}
                </div>
              </section>
            </Group>

            <Group id="mowers" icon={<MowerIcon />} title={tr('Your mowers')} hint={tr('Add one, switch between them')}>
              <MowersSection settings={settings} />
            </Group>

            <LegalFooter />
        </div>
      </main>
    </div>
  );
}
