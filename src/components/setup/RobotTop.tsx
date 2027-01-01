import {type ShapePart, shapePath, withWheels} from '@/lib/robotShape';
import {derivedParts, shapeOf, type Sizes} from '@/lib/setup';
import styles from './RobotTop.module.css';

// The mower from above with the front up: robot_shape where the mower gives one, with the drive wheels from the sizes,
// else its outline; the parts a step names in mark drawn over it
// pad: room around it (m), over: drawn over it, in m with the front up like shapePath
export function RobotTop({sizes, mark = [], pad = 0.02, over}: {sizes: Sizes | null; mark?: string[]; pad?: number; over?: (at: {left: number; right: number; front: number; rear: number}) => React.ReactNode}) {
  const shape = shapeOf(sizes);
  const derived = derivedParts(sizes);
  const sized = (id: string): ShapePart[] => (derived[id] ? [{id, kind: 'body', points: derived[id], closed: id !== 'contacts'}] : []);
  const parts = shape ? withWheels(shape, derived) : sized('outline');
  const marked = mark.flatMap((id) => {
    const own = parts.find((p) => p.id === id);
    return own ? [own] : sized(id);
  });
  const all = [...parts, ...marked].flatMap((p) => p.points);
  if (!all.length) return null;
  const xs = all.map(([, y]) => -y);
  const ys = all.map(([x]) => -x);
  const [x0, y0] = [Math.min(...xs) - pad, Math.min(...ys) - pad];
  const [w, h] = [Math.max(...xs) - x0 + pad, Math.max(...ys) - y0 + pad];
  return (
    <svg className={styles.top} viewBox={`${x0} ${y0} ${w} ${h}`} role="img" aria-hidden="true">
      {parts.map((p) => (
        <path key={p.id} d={shapePath(p.points, p.closed)} data-kind={p.kind} data-part={p.id} className={styles.part} />
      ))}
      {marked.map((p) => (
        <path key={`mark-${p.id}`} d={shapePath(p.points, p.closed)} data-mark={p.id} className={styles.mark} />
      ))}
      {over?.({left: x0 + pad, right: x0 + w - pad, front: y0 + pad, rear: y0 + h - pad})}
    </svg>
  );
}
