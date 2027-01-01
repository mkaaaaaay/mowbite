import Sparkline from '@/components/Sparkline';
import type {SensorInfo} from '@/hooks/useMowerSensors';
import type {Sample} from '@/hooks/useSensorHistory';
import {cameraRow, CAMERAS} from '@/lib/cameraSensors';
import {CORRECTION_AGE, NTRIP, textValue} from '@/lib/correctionSensors';
import {fmt, tr} from '@/lib/i18n';
import {sightRow} from '@/lib/obstacles';
import {outOfRange} from '@/lib/sensorLimits';
import {upperFirst} from '@/lib/text';
import styles from './page.module.css';
import SensorRows, {Facts, type SensorRow} from './SensorRows';

const SIGHT = 'os_obstacle_sight';

const camerasOf = (infos: SensorInfo[]) => CAMERAS.filter((c) => infos.some((i) => i.sensor_id === c.state));

// the sensors that have their row in these cards
export const osSensorIds = (infos: SensorInfo[]) => new Set([NTRIP, CORRECTION_AGE, SIGHT, ...camerasOf(infos).flatMap((c) => [c.state, c.seen, c.rate])]);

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
  if (info(CORRECTION_AGE)) {
    const age = value(CORRECTION_AGE);
    corrections.push({
      id: CORRECTION_AGE,
      label: tr('Correction data age'),
      value: age ? `${fmt(Number(age), 1)}\u00a0s` : '–',
      out: outOfRange(info(CORRECTION_AGE), age, undefined),
      line: history[CORRECTION_AGE],
      more: <Sparkline samples={history[CORRECTION_AGE]} digits={1} unit="s" />,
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
