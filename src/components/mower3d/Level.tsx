import {fmt, tr} from '@/lib/i18n';
import type {Tilt} from '@/lib/mower3d/liveChannel';
import {useImperativeHandle, useRef, type Ref} from 'react';
import styles from './View.module.css';

// how far from the middle the bubble is at so many degrees (of 100 across): small ones show clearly, it's at the edge
// from MOST on
const MOST = 20;
const WAY = 38;
const wayAt = (degrees: number) => WAY * Math.sqrt(Math.min(MOST, degrees) / MOST);
const RINGS = [5, 10].map(wayAt);
const CROSS = 50 - wayAt(2);
const TEXT_MS = 200;
const degrees = (rad: number) => `${fmt(Math.abs((rad * 180) / Math.PI), 1)}°`;

export interface LevelHandle {
  show: (tilt: Tilt | null, accel: number | null) => void;
}

// how the mower stands: a bubble level seen from above, its nose up, the bubble on the higher side. told with every
// picture, past react, away while the mower doesn't say
export default function Level({ref}: {ref: Ref<LevelHandle>}) {
  const box = useRef<HTMLDivElement>(null);
  const bubble = useRef<SVGCircleElement>(null);
  const [pitch, roll, force] = [useRef<HTMLElement>(null), useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  const said = useRef(0);
  useImperativeHandle(ref, () => ({
    show(tilt, accel) {
      if (box.current) box.current.hidden = !tilt;
      if (!tilt) return;
      const steep = Math.hypot(tilt.pitch, tilt.roll);
      const far = steep && wayAt((steep * 180) / Math.PI) / steep;
      bubble.current?.setAttribute('cx', (-tilt.roll * far).toFixed(1));
      bubble.current?.setAttribute('cy', (tilt.pitch * far).toFixed(1));
      const now = performance.now();
      if (now - said.current < TEXT_MS || !pitch.current || !roll.current || !force.current) return;
      said.current = now;
      pitch.current.textContent = degrees(tilt.pitch);
      roll.current.textContent = degrees(tilt.roll);
      force.current.textContent = accel === null ? '' : `${fmt(accel, 2)} g`;
      force.current.parentElement!.hidden = accel === null;
    },
  }), [pitch, roll, force]);
  return (
    <div ref={box} className={styles.level} data-level hidden>
      <svg viewBox="-50 -50 100 100" fill="none" aria-hidden>
        <defs>
          <radialGradient id="bubble3d" cx="0.38" cy="0.32" r="0.7">
            <stop offset="0.22" stopColor="#fff" />
            <stop offset="0.6" stopColor="#fff" stopOpacity="0.72" />
            <stop offset="0.92" stopColor="#fff" stopOpacity="0.95" />
          </radialGradient>
        </defs>
        <g stroke="rgb(255 255 255 / 62%)" strokeWidth={1.3}>
          {RINGS.map((r) => (
            <circle key={r} r={r.toFixed(1)} />
          ))}
        </g>
        <path d={`M-50 0h${CROSS}M50 0h-${CROSS}M0 -50v${CROSS}M0 50v-${CROSS}`} stroke="rgb(255 255 255 / 34%)" strokeWidth={0.8} />
        <circle ref={bubble} r={9.6} fill="url(#bubble3d)" stroke="rgb(0 0 0 / 35%)" />
      </svg>
      <span>
        {tr('Pitch')} <b ref={pitch} />
      </span>
      <span>
        {tr('Roll')} <b ref={roll} />
      </span>
      <span>
        {tr('G-force')} <b ref={force} />
      </span>
    </div>
  );
}
