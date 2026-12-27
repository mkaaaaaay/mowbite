import {TempBar, TempGauge} from '@/components/gauges';
import Sparkline from '@/components/Sparkline';
import type {SensorInfo} from '@/hooks/useMowerSensors';
import type {Sample} from '@/hooks/useSensorHistory';
import {fmt} from '@/lib/i18n';
import {useState} from 'react';
import styles from './Temperatures.module.css';

export interface Temperature {
  key: string;
  label: string;
  info: SensorInfo;
  value?: number;
  // past its limit
  out: boolean;
  samples?: Sample[];
}

function Row({temp: {key, label, info, value, out, samples}}: {temp: Temperature}) {
  const [open, setOpen] = useState(false);
  return (
    <details className={styles.temp} data-temp={key} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span>{label}</span>
        <span className={styles.line}>
          <Sparkline samples={samples} minSpan={5} bare />
        </span>
        <strong className={out ? styles.out : undefined}>{value !== undefined ? `${fmt(value, 1)}\u00a0°C` : '–'}</strong>
        {value !== undefined && (
          <span className={styles.bar}>
            <TempBar value={value} info={info} />
          </span>
        )}
      </summary>
      {value !== undefined && <TempGauge value={value} info={info} />}
      {open && <Sparkline samples={samples} digits={1} unit="°C" minSpan={5} />}
    </details>
  );
}

// the temperatures in one card, a row each with its history, value and a bar up to its limit. a tap on one opens its
// scale and its history large
export default function Temperatures({temps, className}: {temps: Temperature[]; className?: string}) {
  return (
    <div className={[styles.card, className].filter(Boolean).join(' ')} data-card="temperatures">
      {temps.map((t) => (
        <Row key={t.key} temp={t} />
      ))}
    </div>
  );
}
