import Sparkline from '@/components/Sparkline';
import type {SensorInfo} from '@/hooks/useMowerSensors';
import type {Sample} from '@/hooks/useSensorHistory';
import {cameraRow, CAMERAS} from '@/lib/cameraSensors';
import {fmt, tr} from '@/lib/i18n';
import {sightRow} from '@/lib/obstacles';
import {outOfRange} from '@/lib/sensorLimits';
import {upperFirst} from '@/lib/text';
import styles from './page.module.css';
import SensorRows, {Facts, type SensorRow} from './SensorRows';

const NTRIP = 'os_ntrip_state';
const AGE = 'os_correction_age';
const SIGHT = 'os_obstacle_sight';
const NTRIP_STATES = ['off', 'waiting', 'connecting', 'connected', 'rejected'];
// what a text sensor says: the states of NTRIP translated, any other text as it comes
export const textValue = (v: string | undefined) => (v && NTRIP_STATES.includes(v) ? tr(v) : v || '–');

const camerasOf = (infos: SensorInfo[]) => CAMERAS.filter((c) => infos.some((i) => i.sensor_id === c.state));

// the sensors that have their row in these cards
export const osSensorIds = (infos: SensorInfo[]) => new Set([NTRIP, AGE, SIGHT, ...camerasOf(infos).flatMap((c) => [c.state, c.seen, c.rate])]);

function Section({title, card, rows, className}: {title: string; card: string; rows: SensorRow[]; className?: string}) {
  if (!rows.length) return null;
  return (
    <>
      <h2 className={styles.categoryTitle}>{title}</h2>
      <SensorRows rows={rows} card={card} className={className} />
    </>
  );
}

// the cards of MowBite OS: correction data and cameras
export default function OsSensors({
  infos,
  value,
  history,
  className,
}: {
  infos: SensorInfo[];
  value: (id: string) => string | undefined;
  history: Record<string, Sample[] | undefined>;
  className?: string;
}) {
  const info = (id: string) => infos.find((i) => i.sensor_id === id);

  const corrections: SensorRow[] = [];
  if (info(NTRIP)) {
    corrections.push({id: NTRIP, label: 'NTRIP', value: upperFirst(textValue(value(NTRIP)))});
  }
  if (info(AGE)) {
    const age = value(AGE);
    corrections.push({
      id: AGE,
      label: tr('Correction data age'),
      value: age ? `${fmt(Number(age), 1)}\u00a0s` : '–',
      out: outOfRange(info(AGE), age, undefined),
      line: history[AGE],
      more: <Sparkline samples={history[AGE]} digits={1} unit="s" />,
    });
  }

  const cameras: SensorRow[] = [];
  if (info(SIGHT)) {
    const {state, note} = sightRow(value(SIGHT));
    cameras.push({id: SIGHT, label: tr('Obstacle detection'), value: state, note});
  }
  for (const camera of camerasOf(infos)) {
    const {state, note, facts} = cameraRow(camera, value);
    cameras.push({
      id: camera.state,
      label: tr(camera.label),
      value: state,
      note,
      more: (
        <>
          <Facts facts={facts} />
          <Sparkline
            samples={history[camera.rate]}
            digits={camera.live ? 0 : 1}
            unit={tr('{n} images/s', {n: ''}).trim()}
            label={camera.live && tr('Live view')}
          />
        </>
      ),
    });
  }

  return (
    <>
      <Section title={tr('Correction data')} card="corrections" rows={corrections} className={className} />
      <Section title={tr('Cameras')} card="cameras" rows={cameras} className={className} />
    </>
  );
}
