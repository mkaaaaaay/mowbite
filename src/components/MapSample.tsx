import {DASHES, GARDEN_LAWN, PELLETS, thingOf, type PlanStyle, type ThingKey} from '@/lib/mapThings';
import styles from './MapSample.module.css';
import {useGardenStyle, useMapPrefs} from './useMapPrefs';

// the rest of the plan has its line per device
const dotted = DASHES.dotted.pattern.replace('W', 'var(--w-planTodo, 1px)');
const PLAN: Record<PlanStyle, React.CSSProperties> = {
  dashed: {},
  solid: {strokeDasharray: 'none'},
  dotted: {strokeDasharray: dotted, strokeLinecap: 'round'},
  dots: {
    stroke: 'var(--own-planTodo, #ffd54f)',
    strokeOpacity: 'max(0.6, var(--o-planTodo, 0.9))',
    strokeWidth: 'calc(2.4 * var(--w-planTodo, 1px))',
    strokeDasharray: PELLETS,
    strokeLinecap: 'round',
  },
};
// the plan lies on the lawn
const LAWN = 'color-mix(in srgb, var(--c-mow) calc(100% * var(--o-mow, var(--lawn-opacity))), var(--map-ground))';

// how something on the map is drawn, small on a bit of its ground: from the same css variables (lookVars), a line at
// least as strong as it takes to be seen on this little of it
export function MapSample({thing, small}: {thing: ThingKey; small?: boolean}) {
  const {group, kind, dash = 'none', width = 1, opacity = 1} = thingOf(thing);
  const {planStyle} = useMapPrefs().ticked;
  const garden = useGardenStyle();
  const plan = group === 'plan';
  const [w, h] = small ? [24, 18] : [34, 20];
  const color = `var(--c-${thing})`;
  const seen = `var(--o-${thing}, ${opacity})`;
  return (
    <svg className={styles.sample} width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={plan ? {background: garden ? GARDEN_LAWN : LAWN} : undefined}>
      {kind === 'line' ? (
        <path
          d={`M4 ${h / 2}H${w - 4}`}
          style={{
            stroke: plan && garden ? `var(--own-${thing}, #fffaf0)` : color,
            strokeOpacity: `max(${plan ? 0.6 : 0.35}, ${seen})`,
            strokeWidth: `max(1.2px, 1.2 * var(--w-${thing}, ${width}px))`,
            strokeDasharray: `var(--d-${thing}, ${dash})`,
            strokeLinecap: `var(--l-${thing}, butt)` as 'butt',
            ...(thing === 'planTodo' && PLAN[planStyle]),
          }}
        />
      ) : kind === 'area' ? (
        <rect x={3} y={3} width={w - 6} height={h - 6} rx={3} style={{fill: color, fillOpacity: seen, stroke: color, strokeWidth: 1.4}} />
      ) : (
        <circle
          cx={w / 2}
          cy={h / 2}
          r={h / 2 - 4}
          style={{
            transform: `var(--s-${thing}, none)`,
            ...(kind === 'warning' ? {opacity: `var(--o-${thing}, 1)`, fill: color, fillOpacity: 0.45, stroke: color, strokeWidth: 1.6} : {fill: color}),
          }}
        />
      )}
    </svg>
  );
}
