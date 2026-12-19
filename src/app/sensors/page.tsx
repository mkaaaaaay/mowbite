'use client';

import {TitleMark} from '@/components/Logo';
import {TitleRow} from '@/components/TopWeather';
import {RadialGauge, TempGauge} from '@/components/gauges';
import {BatteryIcon, TurnIcon} from '@/components/icons';
import InfoTip from '@/components/InfoTip';
import {isTemperature, tempItems} from '@/lib/dashboard';
import Sparkline from '@/components/Sparkline';
import {useBatteryLevel} from '@/hooks/useBatteryLevel';
import {useEmergencyReasons} from '@/hooks/useEmergencyReasons';
import {emergencySince} from '@/lib/roslog';
import {useMowerSensors, type SensorInfo} from '@/hooks/useMowerSensors';
import {isLive, useMowerState} from '@/hooks/useMowerState';
import {keptOnMower, useSensorHistory, type Sample} from '@/hooks/useSensorHistory';
import {useState, useSyncExternalStore} from 'react';
import {bladeState, outOfRange, passedLimit} from '@/lib/sensorLimits';
import {sharedSettings} from '@/lib/settings';
import {batteryColor, chargeOf, chargeStateText, dockText, GPS_QUALITY_LABEL, gpsQuality, isDocked, onCharger, staleText, stateColor, statusText} from '@/lib/status';
import {useChargeConfirmed} from '@/hooks/useChargeConfirmed';
import {useRecentRuns} from '@/hooks/useRecentRuns';
import {useMowbiteOs, useOsApi} from '@/lib/mowerOs';
import {numParam, useMowerParams} from '@/hooks/useMowerParams';
import {PARAM} from '@/lib/openmower';
import styles from './page.module.css';
import System from './System';
import BatteryHistory from './BatteryHistory';
import {emergencyText} from '@/lib/events';
import {gpsOffNow} from '@/lib/gpslog';
import {fmt, tr, useLang} from '@/lib/i18n';
import {sightValue} from '@/lib/obstacles';

// sensors that get their own card instead of the generic one
const BATTERY_IDS = new Set(['om_v_battery', 'om_v_charge', 'om_charge_current', 'om_charge_state']);
// what MowBite OS's text sensors os_ntrip_state and os_obstacle_sight say, translated; any other text as it comes
const NTRIP_STATES = ['off', 'waiting', 'connecting', 'connected', 'rejected'];
const textValue = (id: string, v: string | undefined) =>
  v === undefined ? '–' : id === 'os_obstacle_sight' ? sightValue(v) : NTRIP_STATES.includes(v) ? tr(v) : v;
const MOTOR_IDS = new Set(['om_mow_motor_current', 'om_mow_motor_rpm']);
const GPS_ID = 'om_gps_accuracy';
// xbot_positioning reports 999 when there's no fix
const NO_FIX = 999;

function unitOf(info: SensorInfo) {
  return info.unit === 'deg.C' ? '°C' : info.unit;
}

function digitsOf(info: SensorInfo) {
  switch (info.value_description) {
    case 'TEMPERATURE':
      return 1;
    case 'REVOLUTIONS':
      return 0;
    default:
      return 2;
  }
}

function Card({title, children}: {title: React.ReactNode; children: React.ReactNode}) {
  return (
    <div className={styles.card}>
      <span className={styles.cardLabel}>{title}</span>
      {children}
    </div>
  );
}

// the mower's sensors, or the computer in it (memory, storage, cpu). the last one picked is kept per device
type Tab = 'mower' | 'system';

const savedTab = (): Tab => {
  try {
    return localStorage.getItem('sensorsTab') === 'system' ? 'system' : 'mower';
  } catch {
    return 'mower';
  }
};
// the saved tab only changes by picking one here
const onTabChange = () => () => {};

export default function SensorsPage() {
  useLang();
  // read after the page came up, the prebuilt page always starts with the mower tab
  const saved = useSyncExternalStore(onTabChange, savedTab, () => 'mower' as Tab);
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab = picked ?? saved;
  const pick = (t: Tab) => {
    setPicked(t);
    try {
      localStorage.setItem('sensorsTab', t);
    } catch {}
  };
  const {infos, values} = useMowerSensors();
  const link = useMowerState();
  const {state} = link;
  // no connection or no fresh state: what's shown is old, greyed out as on the dashboard
  const live = isLive(link);
  const old = live ? '' : styles.stale;
  const params = useMowerParams();
  const history = useSensorHistory();
  const level = useBatteryLevel();
  const os = useMowbiteOs();
  const info = (id: string) => infos.find((i) => i.sensor_id === id);
  const num = (id: string) => (values[id] !== undefined ? Number(values[id]) : undefined);

  const currentState = state?.current_state;
  const docked = isDocked(state, values['om_v_charge']);
  // MowBite OS tells whether it really charges (from api 4 on, the runs are only asked for then), as on the dashboard
  const api = useOsApi();
  const recent = useRecentRuns(currentState, api >= 4);
  const why = useEmergencyReasons(!!state?.emergency, emergencySince(recent?.today));
  const confirmed = useChargeConfirmed(api, state ? onCharger(state, values['om_v_charge']) : undefined, recent?.today, recent?.latest);
  const battery = level ?? (state ? Math.round(state.battery_percentage * 100) : undefined);
  const charge = chargeOf(values['om_charge_state'], num('om_charge_current'), battery);
  const charging = onCharger(state, values['om_v_charge']);
  const out = (i: SensorInfo | undefined, raw: string | undefined) => outOfRange(i, raw, currentState, charging);
  const criticalCount = infos.filter((i) => out(i, values[i.sensor_id])).length;

  const batteryCritical = ['om_v_battery', 'om_v_charge', 'om_charge_current'].some((id) => out(info(id), values[id]));
  // a value of the battery past its limit: red, with the limit OpenMower set for it under it
  const batteryValue = (id: string, label: string, digits: number, unit: string) => {
    const limit = passedLimit(info(id), values[id], currentState, charging);
    return (
      <div className={limit === undefined ? undefined : styles['text-error']} data-out={limit === undefined ? undefined : id}>
        <span className={styles.dim}>{label}</span>
        {fmt(num(id)!, digits)} {unit}
        {limit !== undefined && <span className={styles.dim}>{tr('limit {limit} {unit}', {limit: fmt(limit, digits), unit})}</span>}
      </div>
    );
  };
  const batteryTone = batteryCritical ? 'error' : batteryColor(battery ?? 0);

  // as on the dashboard: the blade side first, then the wheels, the rest as they come
  const temps = tempItems(infos);
  const others = infos.filter(
    (i) =>
      !BATTERY_IDS.has(i.sensor_id) &&
      !MOTOR_IDS.has(i.sensor_id) &&
      i.sensor_id !== GPS_ID &&
      !isTemperature(i),
  );

  const gps = num(GPS_ID);
  const noFix = gps !== undefined && gps >= NO_FIX;
  const gpsHistory: Sample[] | undefined = history[GPS_ID]
    ?.filter((s) => s.v < NO_FIX)
    .map((s) => ({t: s.t, v: s.v * 100, lo: s.lo === undefined ? undefined : s.lo * 100, hi: s.hi === undefined ? undefined : s.hi * 100}));

  const rpmInfo = info('om_mow_motor_rpm');
  const rpm = num('om_mow_motor_rpm');
  const motorCurrent = num('om_mow_motor_current');

  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <TitleRow className={styles.titleRow}>
          <div className={styles.header}>
            <h1>
              <TitleMark />
              {tr('Sensors')}
            </h1>
            {state && (
              <span
                className={[styles.chip, styles[`chip-${state.emergency ? 'error' : docked ? (dockText(charge, confirmed).warn ? 'warning' : 'success') : stateColor(currentState)}`], old].join(' ')}
              >
                {statusText(state, docked, charge, confirmed)}
                {state.emergency && why ? `: ${emergencyText(why)}` : ''}
              </span>
            )}
            {state && !live && (
              <span className={link.resuming ? styles.dim : styles['text-warning']}>{link.resuming ? tr('connecting…') : staleText(link, os)}</span>
            )}
            {criticalCount > 0 && <span className={styles.error}>{tr('{n} out of range', {n: criticalCount})}</span>}
          </div>
        </TitleRow>

        <div className={styles.tabs}>
          <button className={tab === 'mower' ? styles.tabOn : undefined} onClick={() => pick('mower')}>
            {tr('Mower')}
          </button>
          <button className={tab === 'system' ? styles.tabOn : undefined} onClick={() => pick('system')}>
            {tr('System')}
          </button>
        </div>

        {tab === 'system' ? (
          <System history={history} />
        ) : infos.length === 0 ? (
          <p className={styles.dim}>{tr('Waiting for sensor data…')}</p>
        ) : (
          <>
            <div className={[styles.grid, old].join(' ')}>
              <Card
                title={
                  <>
                    {tr('Battery')}
                    <InfoTip>
                      {os
                        ? tr(
                            "The percentage comes from the mower itself: MowBite OS takes what its battery or board reports, on the Airseekers Tron the battery's own management (BMS). The app doesn't work it out from the voltage here.",
                          )
                        : level !== undefined
                        ? tr(
                            "MowBite works out the percentage from the battery voltage as if only the electronics drew on it, so it stays put when the blade starts or the mower leaves the dock. It goes up only while charging and down only while not. 0 % is where OpenMower sends the mower home. In the dock it goes down slowly after a full charge until the charger tops it up.",
                          )
                        : tr(
                            "The percentage is worked out from the battery voltage, between the empty and full voltage set on the mower. While charging, the charger pushes the voltage up, so it drops a bit as soon as the mower leaves the dock. Under load, especially with the blade running or uphill, it sags and comes back when the mower stops. Short jumps are normal, only the trend over a whole mow says something about the battery.",
                          )}
                    </InfoTip>
                  </>
                }
              >
                <div className={styles.batteryRow}>
                  <span className={styles[`text-${batteryTone}`]}>
                    <BatteryIcon size={26} />
                  </span>
                  <strong className={[styles.big, styles[`text-${batteryTone}`]].join(' ')}>{`${battery ?? '–'}\u202f%`}</strong>
                  {values['om_charge_state'] && docked && <span className={styles.pill}>{chargeStateText(values['om_charge_state'])}</span>}
                </div>
                <div className={styles.details}>
                  {num('om_v_battery') !== undefined && batteryValue('om_v_battery', tr('Voltage'), 2, 'V')}
                  {/* MowBite OS measures none, it tells its setting while on the contacts */}
                  {num('om_v_charge') !== undefined && docked && !os && batteryValue('om_v_charge', tr('Charge voltage'), 1, 'V')}
                  {num('om_charge_current') !== undefined && batteryValue('om_charge_current', tr('Charge current'), 2, 'A')}
                </div>
                <Sparkline samples={history['om_v_battery']} digits={2} unit="V" minSpan={0.5} />
              </Card>

              <Card title={tr('Mow motor')}>
                {rpm !== undefined && bladeState(rpm) === 'turning' ? (
                  <>
                    <strong className={[styles.big, out(rpmInfo, values['om_mow_motor_rpm']) ? styles.error : ''].join(' ')}>
                      {Math.abs(rpm).toFixed(0)} {tr('rpm')} <TurnIcon reverse={rpm < 0} />
                    </strong>
                    <span className={styles.dim}>
                      {rpm < 0 ? tr('turning the other way') : tr('turning the normal way')}
                      {params[PARAM.mowerLogic('randomize_mow_motor_direction')] === true && ` · ${tr('changes with every start')}`}
                    </span>
                    {rpmInfo && <RadialGauge value={Math.abs(rpm)} info={rpmInfo} spin={rpm} />}
                  </>
                ) : (
                  <strong className={styles.big}>{bladeState(rpm) === 'off' ? tr('Off') : '–'}</strong>
                )}
                {motorCurrent !== undefined && <span className={styles.dim}>{fmt(motorCurrent, 2)} A</span>}
                <Sparkline samples={history['om_mow_motor_current']} digits={2} unit="A" minSpan={1} />
              </Card>

              <Card
                title={
                  <>
                    {tr('GPS accuracy')}
                    <InfoTip>
                      {os
                        ? tr(
                            "How far off the position might be. MowBite OS only takes RTK fixes within the mower's limit (Required GPS accuracy), without one the number grows with the distance driven and the time since the last. MowBite goes by that number: up to 5 cm it says RTK fix, up to the limit float, which is still usable. Above that the mower doesn't drive by the position.",
                          )
                        : tr(
                            "How far off the position might be, as estimated by the receiver. With an RTK fix it's usually a few cm. The receiver doesn't report fix or float, so MowBite goes by the accuracy: up to 5 cm is an RTK fix, up to the mower's limit (max_position_accuracy) float, which is still usable. Above that the mower ignores the position.",
                          )}
                      {!os && ` ${tr("The mower turns GPS off while it's idle, docking or leaving the dock.")}`}
                    </InfoTip>
                  </>
                }
              >
                <strong className={styles.big}>
                  {gps === undefined
                    ? '–'
                    : noFix
                      ? gpsOffNow(currentState, os)
                        ? tr('GPS off')
                        : tr('No fix')
                      : `${fmt(gps * 100, 1)} cm`}
                </strong>
                {!noFix && gps !== undefined && (
                  <span className={styles.dim}>{tr(GPS_QUALITY_LABEL[gpsQuality(gps, numParam(params, PARAM.maxPositionAccuracy, os))])}</span>
                )}
                {noFix && docked && <span className={styles.dim}>{tr('in the dock')}</span>}
                <Sparkline samples={gpsHistory} digits={1} unit="cm" minSpan={5} />
              </Card>
            </div>
            {/* the container keeps a day of it, MowBite OS two, without either the curves start when the app does */}
            {!sharedSettings() && !keptOnMower() && <p className={styles.footnote}>{tr('History covers the last hour while the app is open.')}</p>}

            {temps.length > 0 && (
              <>
                <h2 className={styles.categoryTitle}>{tr('Temperatures')}</h2>
                <div className={[styles.grid, old].join(' ')}>
                  {temps.map(({info: t, key, label}) => {
                    const v = num(key);
                    return (
                      <Card key={key} title={label}>
                        <strong className={[styles.big, out(t, values[key]) ? styles.error : ''].join(' ')}>
                          {v !== undefined ? `${fmt(v, 1)} °C` : '–'}
                        </strong>
                        {v !== undefined && <TempGauge value={v} info={t} />}
                        <Sparkline samples={history[key]} digits={1} unit="°C" minSpan={5} />
                      </Card>
                    );
                  })}
                </div>
              </>
            )}

            {others.length > 0 && (
              <>
                <h2 className={styles.categoryTitle}>{tr('Other')}</h2>
                <div className={[styles.grid, old].join(' ')}>
                  {others.map((o) => {
                    const v = num(o.sensor_id);
                    const numeric = o.value_type === 'DOUBLE' && v !== undefined && !Number.isNaN(v);
                    return (
                      <Card key={o.sensor_id} title={tr(o.sensor_name)}>
                        <strong className={[styles.big, out(o, values[o.sensor_id]) ? styles.error : ''].join(' ')}>
                          {numeric ? `${fmt(v, digitsOf(o))} ${unitOf(o)}` : textValue(o.sensor_id, values[o.sensor_id])}
                        </strong>
                        {numeric && <Sparkline samples={history[o.sensor_id]} digits={digitsOf(o)} unit={unitOf(o)} />}
                      </Card>
                    );
                  })}
                </div>
              </>
            )}

            <BatteryHistory />
          </>
        )}
      </main>
    </div>
  );
}
