'use client';

import {TempGauge} from '@/components/gauges';
import NoConnection from '@/components/NoConnection';
import Sparkline from '@/components/Sparkline';
import {useOnConnect} from '@/hooks/useOnConnect';
import type {SensorInfo} from '@/hooks/useMowerSensors';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import type {Sample} from '@/hooks/useSensorHistory';
import {fmt, tr} from '@/lib/i18n';
import {wifiLevel} from '@/lib/coverage';
import {RPC} from '@/lib/openmower';
import {WIFI_LEVEL_LABEL} from '@/lib/status';
import {loadSystem, type SystemInfo} from '@/lib/system';
import {useEffect, useState, type ComponentProps} from 'react';
import styles from './page.module.css';

const gb = (bytes: number) => `${fmt(bytes / 1e9, 1)} GB`;

const uptime = (s: number) => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  return d ? `${d} ${tr('d')} ${h} h` : `${h} h ${Math.floor((s % 3600) / 60)} min`;
};

function Bar({used, warn}: {used: number; warn?: boolean}) {
  return (
    <div className={styles.bar}>
      <div className={[styles.barFill, warn ? styles.barWarn : ''].join(' ')} style={{width: `${Math.min(100, used * 100)}%`}} />
    </div>
  );
}

// the computer side of the mower: memory, storage, cpu. from the container or MowBite OS, updated every 30 s, the
// recorded buckets like the sensors (sys_*)
export default function System({history, infos}: {history: Record<string, Sample[] | undefined>; infos: SensorInfo[]}) {
  // undefined: loading, null: not served (no answer yet); a failed call after an answer keeps the last one
  const [sys, setSys] = useState<SystemInfo | null | undefined>(undefined);
  // with the connection it's asked again at once, an answer from before doesn't count then
  const [round, setRound] = useState(0);
  useOnConnect(() => {
    setSys((last) => last ?? undefined);
    setRound((n) => n + 1);
  });
  useEffect(() => {
    let alive = true;
    const get = () => void loadSystem(true).then((s) => alive && setSys((last) => s ?? last ?? null));
    get();
    const every = setInterval(get, 30000);
    return () => {
      alive = false;
      clearInterval(every);
    };
  }, [round]);
  // on MowBite OS (system.stats) a call that failed is asked again, the container's sentence isn't said there
  const stats = !!useRpcMethods()?.has(RPC.systemStats);
  if (!sys || sys.memTotal === undefined)
    return (
      <NoConnection>
        <p className={styles.dim}>{sys === null && !stats ? tr('Only when MowBite runs as a container on the mower.') : tr('loading…')}</p>
      </NoConnection>
    );

  // MowBite OS records only those it has as a sensor
  const trend = (id: string, line: Omit<ComponentProps<typeof Sparkline>, 'samples'>) =>
    (!stats || infos.some((i) => i.sensor_id === id)) && <Sparkline samples={history[id]} {...line} />;
  const memUsed = sys.memTotal - (sys.memAvailable ?? 0);
  // the data volume only when it's a disk of its own
  const disks = [
    // (the recorder keeps a history of the first one only)
    {label: tr('Storage'), total: sys.diskTotal, free: sys.diskFree, kept: 'sys_disk_free'},
    ...(sys.dataTotal !== undefined && sys.dataTotal !== sys.diskTotal
      ? [{label: tr('Data drive'), total: sys.dataTotal, free: sys.dataFree, kept: undefined}]
      : []),
  ];

  return (
    <>
      {sys.remote && <p className={styles.dim}>{tr('Of the computer MowBite runs on, not the mower.')}</p>}
      <div className={styles.grid}>
        <div className={styles.card}>
          <span className={styles.cardLabel}>{tr('Memory')}</span>
          <strong className={styles.big}>{Math.round((memUsed / sys.memTotal) * 100)} %</strong>
          <Bar used={memUsed / sys.memTotal} warn={memUsed / sys.memTotal > 0.9} />
          <span className={styles.dim}>{tr('{used} of {total} in use', {used: gb(memUsed), total: gb(sys.memTotal)})}</span>
          {trend('sys_mem', {digits: 0, unit: '%', minSpan: 10})}
        </div>
        {disks.map(
          (d) =>
            d.total !== undefined &&
            d.free !== undefined && (
              <div key={d.label} className={styles.card}>
                <span className={styles.cardLabel}>{d.label}</span>
                <strong className={[styles.big, d.free < 1e9 ? styles.error : ''].join(' ')}>{tr('{free} free', {free: gb(d.free)})}</strong>
                <Bar used={1 - d.free / d.total} warn={d.free < 1e9} />
                <span className={styles.dim}>{tr('of {total}', {total: gb(d.total)})}</span>
                {d.kept && trend(d.kept, {digits: 1, unit: 'GB', minSpan: 1})}
              </div>
            ),
        )}
        {sys.cpuTemp !== undefined && (
          <div className={styles.card}>
            <span className={styles.cardLabel}>{tr('CPU temperature')}</span>
            <strong className={[styles.big, sys.cpuTemp >= 80 ? styles.error : ''].join(' ')}>{fmt(sys.cpuTemp, 0)} °C</strong>
            {/* a raspberry pi slows itself down from 80 °C on */}
            <TempGauge value={sys.cpuTemp} limits={{warn: 70, crit: 80}} />
            {trend('sys_cpu_temp', {digits: 0, unit: '°C', minSpan: 5})}
          </div>
        )}
        {sys.cpuPercent !== undefined && (
          <div className={styles.card}>
            <span className={styles.cardLabel}>{tr('CPU usage')}</span>
            <strong className={styles.big}>{Math.round(sys.cpuPercent)} %</strong>
            <Bar used={sys.cpuPercent / 100} />
            {sys.cpus !== undefined && sys.cpus > 1 && <span className={styles.dim}>{tr('across all {n} cores', {n: sys.cpus})}</span>}
            {trend('sys_cpu', {digits: 0, unit: '%', minSpan: 10})}
          </div>
        )}
        {(sys.wifiSignal !== undefined || sys.netIp) && (
          <div className={styles.card}>
            <span className={styles.cardLabel}>{sys.wifiSignal !== undefined ? tr('Wi-Fi') : tr('Network')}</span>
            {sys.wifiSignal !== undefined && (
              <>
                <strong className={[styles.big, wifiLevel(sys.wifiSignal) === 'bad' ? styles.error : ''].join(' ')}>
                  {sys.wifiSignal} dBm
                </strong>
                <span className={styles.dim}>{tr(WIFI_LEVEL_LABEL[wifiLevel(sys.wifiSignal)])}</span>
              </>
            )}
            {sys.netIp && (
              <span className={styles.dim}>
                {sys.netIface} · {sys.netIp}
              </span>
            )}
            {sys.wifiSignal !== undefined && trend('sys_wifi', {digits: 0, unit: 'dBm', minSpan: 10})}
          </div>
        )}
        {sys.uptime !== undefined && (
          <div className={styles.card}>
            <span className={styles.cardLabel}>{tr('Uptime')}</span>
            <strong className={styles.big}>{uptime(sys.uptime)}</strong>
          </div>
        )}
      </div>
    </>
  );
}
