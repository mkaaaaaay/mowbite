'use client';

import {tr} from '@/lib/i18n';
import type {MowerBody} from '@/lib/mowerBody';
import type {MowerLook} from '@/lib/mowerLook';
import {defaultColor} from '@/lib/settings';
import local from './MowerSketch.module.css';

// the mower from above, heading right, to scale: its look with the sizes as measuring lines, the blade, the point it
// follows and the gps antenna. the rectangle of the sizes where there's no look or it doesn't fit them
export function MowerSketch({body, look, antenna}: {body: MowerBody; look: MowerLook | null; antenna?: {x: number; y: number}}) {
  const {front, rear} = body;
  const pad = 0.12;
  // more room on the left, the width is written there
  const left = pad + 0.06;
  const side = body.width / 2;
  const halfW = Math.max(side, body.blade / 2 + Math.abs(body.bladeOffset));
  const x0 = -rear - left;
  const w = front + rear + pad + left;
  const h = 2 * halfW + 2 * pad;
  const label = (v: number) => `${Math.round(v * 100)} cm`;
  // the measuring lines stand off the body, a short tick at each end
  const [off, tick] = [0.022, 0.012];
  const [top, back] = [side + off, -rear - off];
  const along = `M${-rear} ${top}H${front}` + [-rear, 0, front].map((x) => `M${x} ${top - tick}V${top + tick}`).join('');
  const across = `M${back} ${-side}V${side}` + [-side, side].map((y) => `M${back - tick} ${y}H${back + tick}`).join('');
  return (
    <svg className={local.sketch} viewBox={`${x0} ${-halfW - pad} ${w} ${h}`} role="img" aria-label={tr('The mower from above')}>
      {/* y flipped: left of the mower is up */}
      <g transform="scale(1 -1)">
        {look && (
          <g className={look.fits ? undefined : local.behind}>
            {look.parts.map((p) => {
              const Line = p.closed ? 'polygon' : 'polyline';
              return <Line key={p.id} className={local.part} data-kind={p.kind} data-part={p.id} points={p.points.map((q) => q.join(',')).join(' ')} />;
            })}
          </g>
        )}
        {!look?.fits && <rect className={look ? local.frame : local.body} x={-rear} y={-side} width={front + rear} height={body.width} rx={0.03} />}
        <path className={local.measure} d={along + across} />
        {body.blade > 0 && <circle className={local.blade} cx={body.bladeAhead} cy={body.bladeOffset} r={body.blade / 2} />}
        <line className={local.axle} x1={0} y1={-side} x2={0} y2={side} />
        <circle className={local.point} cx={0} cy={0} r={0.015} />
        {(look?.parts.length ?? 1) === 1 && (
          <path className={local.heading} data-plain={!look || undefined} d={`M ${front - 0.09} 0 l -0.05 0.035 m 0.05 -0.035 l -0.05 -0.035`} />
        )}
        {antenna && <circle className={local.antenna} fill={defaultColor('mow')} cx={antenna.x} cy={antenna.y} r={0.02} />}
      </g>
      <text className={local.text} x={front / 2} y={-side - 0.042} textAnchor="middle">
        {label(front)}
      </text>
      <text className={local.text} x={-rear / 2} y={-side - 0.042} textAnchor="middle">
        {label(rear)}
      </text>
      <text className={local.text} x={-rear - 0.04} y={0.015} textAnchor="end">
        {label(body.width)}
      </text>
    </svg>
  );
}
