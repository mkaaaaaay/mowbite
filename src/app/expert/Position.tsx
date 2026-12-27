'use client';

import {datumFromParams, numParam, useMowerParams} from '@/hooks/useMowerParams';
import {useMowerState} from '@/hooks/useMowerState';
import {CopyButton} from '@/lib/clipboard';
import {compass} from '@/lib/compass';
import {ago, compassOf, TRAIL_BOX, trailView, type Trail} from '@/lib/expert';
import {lonLatOf} from '@/lib/geojson';
import {fmt, tr} from '@/lib/i18n';
import {PARAM} from '@/lib/openmower';
import {GPS_QUALITY_LABEL, gpsQuality} from '@/lib/status';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import styles from './page.module.css';

// this long without a position is told, s
const OLD_S = 5;

// seconds since the last state came, looked at once a second as they come
function useAge(lastAt: number): number {
  const latest = useRef(lastAt);
  useEffect(() => {
    latest.current = lastAt;
  }, [lastAt]);
  const [age, setAge] = useState(() => (Date.now() - lastAt) / 1000);
  useEffect(() => {
    const t = setInterval(() => setAge((Date.now() - latest.current) / 1000), 1000);
    return () => clearInterval(t);
  }, []);
  return age;
}

// the way of the last minutes on a grid, the mower at its end (heading: as a compass has it, null while it isn't known)
function Way({trail, heading}: {trail: Trail; heading: number | null}) {
  const fixes = useSyncExternalStore(trail.subscribe, trail.get, trail.get);
  if (!fixes.length) return null;
  const {at, lines, step, xs, ys} = trailView(fixes);
  const {width, height} = TRAIL_BOX;
  return (
    <div className={styles.way}>
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <path className={styles.grid} d={[...xs.map((x) => `M${x} 0V${height}`), ...ys.map((y) => `M${-width} ${y}H${2 * width}`)].join('')} />
        {lines.map((l, i) => (
          <polyline key={i} className={l.recent ? undefined : styles.before} points={l.points.map(at).join(' ')} />
        ))}
        <g transform={`translate(${at(fixes[fixes.length - 1]).join(' ')}) rotate(${heading ?? 0})`}>
          {heading === null ? <circle className={styles.mower} r="6" /> : <path className={styles.mower} d="M0 -11L8 9L0 5L-8 9Z" />}
        </g>
      </svg>
      <span>
        {tr('Track from the last 5 minutes')} · {tr('grid {n} m', {n: step})}
      </span>
    </div>
  );
}

const degrees = (v: number, side: string) => `${fmt(Math.abs(v), 6)}°\u00a0${side}`;

export default function Position({trail}: {trail: Trail}) {
  const {state, lastAt} = useMowerState();
  const age = useAge(lastAt);
  const params = useMowerParams();
  const datum = datumFromParams(params);
  if (!state) return null;
  const {x, y, heading, heading_valid, heading_accuracy, pos_accuracy} = state.pose;
  const quality = gpsQuality(pos_accuracy, numParam(params, PARAM.maxPositionAccuracy, true));
  const accuracy = quality === 'none' ? '' : `${pos_accuracy < 1 ? `${fmt(pos_accuracy * 100, 1)} cm` : `${fmt(pos_accuracy, 1)} m`} · `;
  const north = heading_valid ? compassOf(heading) : null;
  const off = heading_accuracy === undefined ? '' : ` · ${tr('accurate to within {n}°', {n: fmt((heading_accuracy * 180) / Math.PI, 1)})}`;
  const m = (v: number) => ({m: fmt(Math.abs(v), 2)});
  const [lon, lat] = datum ? lonLatOf({x, y}, datum) : [];
  const facts: [string, string][] = [
    [tr('Accuracy'), accuracy + tr(GPS_QUALITY_LABEL[quality])],
    [tr('Heading'), north === null ? tr('heading not known yet') : `${north}° (${tr(compass(north - 90))})${off}`],
    [tr('On the map'), `${x < 0 ? tr('{m} m west', m(x)) : tr('{m} m east', m(x))}, ${y < 0 ? tr('{m} m south', m(y)) : tr('{m} m north', m(y))}`],
  ];
  // only with the place the map is measured from
  if (lat !== undefined && lon !== undefined) facts.push([tr('Coordinates'), `${degrees(lat, lat < 0 ? 'S' : 'N')}, ${degrees(lon, lon < 0 ? 'W' : tr('E'))}`]);
  facts.push([tr('Last update'), ago(age, age < 10 ? 1 : 0)]);
  return (
    <section className={styles.card}>
      <Way trail={trail} heading={north} />
      {age >= OLD_S && <p className={styles.warn}>{tr('No new position for {n} s.', {n: Math.floor(age)})}</p>}
      <dl className={styles.facts}>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {lat !== undefined && lon !== undefined && (
        <>
          <div className={styles.row}>
            <CopyButton className={styles.button} name={tr('Copy coordinates')} text={`${lat.toFixed(6)}, ${lon.toFixed(6)}`} />
          </div>
          <p className={styles.dim}>{tr("The coordinates reveal where your garden is. Only share them if you're fine with that.")}</p>
        </>
      )}
    </section>
  );
}
