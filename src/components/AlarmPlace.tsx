'use client';

import {useMowerMap} from '@/hooks/useMowerMap';
import {knownDatum} from '@/hooks/useMowerParams';
import {awayText, type AlarmPosition} from '@/lib/alarm';
import {localOf} from '@/lib/geojson';
import {tr} from '@/lib/i18n';
import styles from './AlarmPlace.module.css';

const W = 320;
const H = 190;
const PAD = 26;

// where the mower is in an alarm beside the garden, north up, to scale: the circle it lies in, the way from the dock
export function AlarmPlace({at}: {at: AlarmPosition}) {
  const map = useMowerMap();
  const datum = knownDatum();
  const dock = map?.docking_stations[0]?.position;
  if (!map || !datum || !dock) return null;
  const p = localOf(at.lon, at.lat, datum);
  const lawns = map.areas.filter((a) => a.outline.length > 2 && ['mow', 'nav'].includes(a.properties.type ?? ''));
  const points = [dock, {x: p.x - at.accuracy, y: p.y - at.accuracy}, {x: p.x + at.accuracy, y: p.y + at.accuracy}, ...lawns.flatMap((a) => a.outline)];
  const [x0, x1] = [Math.min(...points.map((q) => q.x)), Math.max(...points.map((q) => q.x))];
  const [y0, y1] = [Math.min(...points.map((q) => q.y)), Math.max(...points.map((q) => q.y))];
  const k = Math.min((W - 2 * PAD) / (x1 - x0), (H - 2 * PAD) / (y1 - y0));
  const sx = (x: number) => W / 2 + (x - (x0 + x1) / 2) * k;
  const sy = (y: number) => H / 2 - (y - (y0 + y1) / 2) * k;
  const away = Math.hypot(p.x - dock.x, p.y - dock.y);
  const [mx, my] = [(sx(p.x) + sx(dock.x)) / 2, (sy(p.y) + sy(dock.y)) / 2];
  const text = awayText(away);
  return (
    <svg className={styles.place} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr('{away} from the dock', {away: text})}>
      {lawns.map((a) => (
        <polygon key={a.id} className={styles.lawn} points={a.outline.map((q) => `${sx(q.x)},${sy(q.y)}`).join(' ')} />
      ))}
      <path className={styles.way} d={`M${sx(dock.x)} ${sy(dock.y)}L${sx(p.x)} ${sy(p.y)}`} />
      <circle className={styles.dock} cx={sx(dock.x)} cy={sy(dock.y)} r={4} />
      <text className={styles.name} x={sx(dock.x)} y={sy(dock.y) + (p.y > dock.y ? 20 : -12)}>
        {tr('Dock')}
      </text>
      <circle className={styles.near} cx={sx(p.x)} cy={sy(p.y)} r={Math.max(11, at.accuracy * k)} />
      <circle className={styles.mower} cx={sx(p.x)} cy={sy(p.y)} r={5.5} />
      <g transform={`translate(${mx} ${my})`}>
        <rect className={styles.tag} x={-text.length * 3.8 - 7} y={-10} width={text.length * 7.6 + 14} height={20} rx={10} />
        <text className={styles.away} y={4.3}>
          {text}
        </text>
      </g>
    </svg>
  );
}
