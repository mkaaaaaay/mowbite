import {fmt} from '@/lib/i18n';
import {useImperativeHandle, useRef, type Ref} from 'react';
import styles from './View.module.css';

// up to here (m/s)
const MOST = 0.5;
// the arc's middle and size in the picture, and its marks: every eighth is a longer one
const [CX, CY, R] = [78, 80, 65];
const MARKS = 40;
const marks = Array.from({length: MARKS + 1}, (_, i) => {
  const long = i % 8 === 0;
  const [c, s] = [Math.cos(Math.PI * (1 - i / MARKS)), Math.sin(Math.PI * (1 - i / MARKS))];
  const from = long ? R - 8 : R - 4;
  return {d: `M${(CX + from * c).toFixed(1)} ${(CY - from * s).toFixed(1)}L${(CX + (R + 4) * c).toFixed(1)} ${(CY - (R + 4) * s).toFixed(1)}`, long};
});
const lines = marks.map((m) => <path key={m.d} d={m.d} strokeWidth={m.long ? 2.4 : 1.6} strokeLinecap="round" />);
// this slow it stands (m/s)
const STANDS = 0.005;
const TEXT_MS = 200;

export interface SpeedHandle {
  show: (speed: number) => void;
}

// the speed on a scale that fills from the left, driving back from the right. told with every picture, past react
export default function SpeedScale({ref}: {ref: Ref<SpeedHandle>}) {
  const fill = useRef<SVGPathElement>(null);
  const tip = useRef<SVGCircleElement>(null);
  const text = useRef<HTMLElement>(null);
  const said = useRef(0);
  useImperativeHandle(ref, () => ({
    show(speed) {
      const share = Math.min(1, Math.abs(speed) / MOST);
      const back = speed < -STANDS;
      const a = Math.PI * (back ? share : 1 - share);
      fill.current?.setAttribute('stroke-dasharray', back ? `0 ${100 - share * 100} 200` : `${share * 100} 200`);
      tip.current?.setAttribute('cx', (CX + R * Math.cos(a)).toFixed(1));
      tip.current?.setAttribute('cy', (CY - R * Math.sin(a)).toFixed(1));
      const now = performance.now();
      if (now - said.current < TEXT_MS || !text.current) return;
      said.current = now;
      text.current.textContent = fmt(Math.abs(speed) < STANDS ? 0 : speed, 2);
    },
  }), []);
  return (
    <div className={styles.speed}>
      <svg viewBox="0 0 156 92" aria-hidden>
        <defs>
          <linearGradient id="speed3d">
            <stop offset="0" stopColor="#5b9df0" />
            <stop offset="1" stopColor="#c4e2ff" />
          </linearGradient>
          <mask id="speed3d-to" maskUnits="userSpaceOnUse" x="0" y="0" width="156" height="92">
            <path ref={fill} d="M12 80a66 66 0 0 1 132 0" fill="none" stroke="#fff" strokeWidth={14} pathLength={100} strokeDasharray="0 200" />
          </mask>
        </defs>
        <g stroke="rgb(255 255 255 / 42%)">{lines}</g>
        <g stroke="url(#speed3d)" mask="url(#speed3d-to)">
          {lines}
        </g>
        <circle ref={tip} cx={CX - R} cy={CY} r={3.6} fill="#fff" />
      </svg>
      <strong ref={text}>{fmt(0, 2)}</strong>
      <small>m/s</small>
    </div>
  );
}
