import type {MapArea} from '@/hooks/useMowerMap';
import {isPin} from '@/lib/mowerBody';
import {HEIGHT, pointsAt, WIDTH, type At} from './mapFrame';
import styles from './MapView.module.css';

const LINE: Record<string, string> = {nav: styles.edgeNav, obstacle: styles.edgeObstacle};
// far beyond where the map can be moved to
const ALL = `M${-10 * WIDTH} ${-10 * HEIGHT}H${11 * WIDTH}V${11 * HEIGHT}H${-10 * WIDTH}Z`;

// the areas' outlines over the realistic ground of the editor's map, all round the picked one steps back
export function MapEdges({at: {toScreen}, areas, picked, uid}: {at: At; areas: MapArea[]; picked?: MapArea; uid: string}) {
  const path = (a: MapArea) => `M${pointsAt(a.outline, toScreen)}Z`;
  // the picked one's outline and points are MapOver's
  const others = areas.filter((a) => a.id !== picked?.id && !isPin(a) && a.outline.length > 2);
  return (
    <g className={styles.edges}>
      <pattern id={uid + 'off'} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="7" height="7" className={styles.offGround} />
        <rect width="2" height="7" className={styles.offLine} />
      </pattern>
      <path className={picked ? styles.edgeVeilPicked : styles.edgeVeil} d={ALL + (picked ? path(picked) : '')} fillRule="evenodd" />
      {others.map((a) => a.properties.active === false && <path key={a.id} d={path(a)} fill={`url(#${uid}off)`} />)}
      {others.map((a) => (
        <g key={a.id} data-edge={a.id}>
          <path className={styles.edgeRim} d={path(a)} />
          <path
            className={[LINE[a.properties.type ?? ''] ?? styles.edgeMow, a.properties.active === false ? styles.edgeOff : ''].filter(Boolean).join(' ')}
            d={path(a)}
          />
        </g>
      ))}
    </g>
  );
}
