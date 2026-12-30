import type {Sample} from '@/hooks/useSensorHistory';
import styles from './Sparkline.module.css';
import {clock, dayDate, dayKey} from '@/lib/dates';
import {fmt, tr, useLang} from '@/lib/i18n';
import {memo} from 'react';

// small line of the history, lowest and highest value next to it
// minSpan keeps sensor noise from looking like big swings on an otherwise flat line. joined: one line through all of
// them, for values that come one at a time (a charge each) and not as a stream. bare: the line alone, nothing before
// there is one. band: what lies between the lowest and the highest of each step too. label: what the values are, before them
export default memo(function Sparkline({
  samples,
  digits = 1,
  unit = '',
  minSpan = 1,
  joined = false,
  bare = false,
  band = false,
  label = '',
}: {
  samples?: Sample[];
  digits?: number;
  unit?: string;
  minSpan?: number;
  joined?: boolean;
  bare?: boolean;
  band?: boolean;
  label?: string;
}) {
  useLang();
  if (!samples || samples.length < 2) return bare ? null : <div className={styles.empty}>{tr('Collecting history…')}</div>;

  const w = 200;
  const h = 32;
  const t0 = samples[0].t;
  const t1 = samples[samples.length - 1].t;
  const lo = Math.min(...samples.map((s) => s.lo ?? s.v));
  const hi = Math.max(...samples.map((s) => s.hi ?? s.v));
  const span = Math.max(hi - lo, minSpan);
  const base = (lo + hi) / 2 - span / 2;
  const at = (s: Pick<Sample, 't' | 'v'>) => `${(((s.t - t0) / (t1 - t0 || 1)) * w).toFixed(1)},${(h - 2 - ((s.v - base) / span) * (h - 4)).toFixed(1)}`;
  // no line over the time without data (gps only comes while it mows): a new piece after a gap of three times the
  // usual step, ten minutes at least
  const steps = samples.slice(1).map((s, i) => s.t - samples[i].t).sort((a, b) => a - b);
  const gap = joined ? Infinity : Math.max(600000, 3 * (steps[Math.floor(steps.length / 2)] ?? 0));
  const pieces: Sample[][] = [];
  samples.forEach((s, i) => (i && s.t - samples[i - 1].t <= gap ? pieces[pieces.length - 1].push(s) : pieces.push([s])));
  const line = (
    <svg className={styles.svg} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      {band &&
        pieces.map((p, i) => (
          <polygon key={i} points={[...p.map((s) => at({t: s.t, v: s.hi ?? s.v})), ...p.map((s) => at({t: s.t, v: s.lo ?? s.v})).reverse()].join(' ')} />
        ))}
      {pieces.map((p, i) => (p.length > 1 ? <polyline key={i} points={p.map(at).join(' ')} /> : <circle key={i} cx={at(p[0]).split(',')[0]} cy={at(p[0]).split(',')[1]} r={1.2} />))}
    </svg>
  );
  if (bare) return line;
  const minutes = Math.max(1, Math.round((t1 - t0) / 60000));
  // the 48 h of MowBite OS in hours, a little more or less
  const range = minutes < 90 ? `${minutes} min` : minutes < 4320 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} ${tr('d')}`;
  // when the data ends: a gap up to now isn't drawn either. the day too when that isn't today
  const end = new Date(t1);
  const time = dayKey(end) === dayKey(new Date()) ? clock(t1 / 1000) : `${dayDate(end)}, ${clock(t1 / 1000)}`;
  const until = ` · ${tr('until {time}', {time})}`;

  return (
    <div className={styles.wrap}>
      {line}
      <div className={styles.legend}>
        <span>
          {range}
          {until}
        </span>
        <span>
          {label && `${label} `}
          {fmt(lo, digits)}–{fmt(hi, digits)} {unit}
        </span>
      </div>
    </div>
  );
});
