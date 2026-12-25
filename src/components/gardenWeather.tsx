import {memo, type ReactNode} from 'react';
import {SCALING} from './mapIcons';

// the weather lying on the garden map's lawn, drawn by gardenLife in one layer
export type LawnWeather = 'snow' | 'wet' | 'frost';

// all in meters, the pattern is scaled to the map
interface Spot {
  x: number;
  y: number;
  // three random numbers from 0 to 1 that vary what's drawn there
  a: number;
  b: number;
  c: number;
}

// up to n spots spread over a tile, at least d apart across its edges too, the same ones every time for a seed
function spots(n: number, tile: number, d: number, seed: number): Spot[] {
  const random = () => ((seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x6d2b79f5) | 0) >>> 0) / 4294967296;
  const gap = (v: number) => Math.min(Math.abs(v), tile - Math.abs(v));
  const out: Spot[] = [];
  for (let i = 0; i < 9000 && out.length < n; i++) {
    const [x, y] = [random() * tile, random() * tile];
    if (out.every((o) => Math.hypot(gap(o.x - x), gap(o.y - y)) >= d)) out.push({x, y, a: random(), b: random(), c: random()});
  }
  return out;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

// something at each spot, r: how far it reaches. what sticks out of the tile comes in again on the other side
function scatter(tile: number, list: Spot[], r: number, draw: (s: Spot) => ReactNode): ReactNode {
  const shifts = [-tile, 0, tile];
  const inside = (v: number) => v + r > 0 && v - r < tile;
  return list.flatMap((s, i) =>
    shifts.flatMap((dx) =>
      shifts
        .filter((dy) => inside(s.x + dx) && inside(s.y + dy))
        .map((dy) => (
          <g key={`${i} ${dx} ${dy}`} transform={`translate(${r3(s.x + dx)} ${r3(s.y + dy)})`}>
            {draw(s)}
          </g>
        )),
    ),
  );
}

// a soft patch lying askew, filled with a gradient that fades to its rim
const patch = (s: Spot, w: [number, number], h: [number, number], turn: [number, number], fill: string) => (
  <ellipse rx={r3(w[0] + w[1] * s.a)} ry={r3(h[0] + h[1] * s.b)} transform={`rotate(${Math.round(turn[0] + turn[1] * s.c)})`} fill={fill} />
);

const Soft = ({id, color, opacity}: {id: string; color: string; opacity: number}) => (
  <radialGradient id={id}>
    <stop offset="0" stopColor={color} stopOpacity={opacity} />
    <stop offset="0.55" stopColor={color} stopOpacity={r3(opacity * 0.7)} />
    <stop offset="1" stopColor={color} stopOpacity="0" />
  </radialGradient>
);

// how wide the pattern's tile is
const TILE = {wet: 4, frost: 4, snow: 4.6};

// an ice crystal: six arms with two twigs each
function star(r: number) {
  let d = '';
  for (let i = 0; i < 6; i++) {
    const turn = (i * Math.PI) / 3;
    const at = (l: number, a = turn) => [Math.cos(a) * l, Math.sin(a) * l];
    const [ex, ey] = at(r);
    const [fx, fy] = at(r * 0.52);
    d += `M0 0L${r3(ex)} ${r3(ey)}`;
    for (const side of [-0.65, 0.65]) {
      const [tx, ty] = at(r * 0.36, turn + side);
      d += `M${r3(fx)} ${r3(fy)}L${r3(fx + tx)} ${r3(fy + ty)}`;
    }
  }
  return d;
}

const wet = (uid: string) => (
  <>
    <rect width={TILE.wet} height={TILE.wet} fill="#0b2c3c" fillOpacity="0.3" />
    {scatter(TILE.wet, spots(6, TILE.wet, 1.2, 11), 1, (s) => patch(s, [0.5, 0.45], [0.24, 0.18], [-25, 50], `url(#${uid}sheen)`))}
    {scatter(TILE.wet, spots(17, TILE.wet, 0.76, 5), 0.24, (s) => (
      <g transform={`scale(${r3(0.75 + 0.45 * s.a)})`}>
        <path d="M0 -.18C.045 -.085 .1 -.02 .1 .045A.1 .1 0 0 1 -.1 .045C-.1 -.02 -.045 -.085 0 -.18Z" fill="#cfe5fb" fillOpacity="0.9" />
        <path d="M-.055 .045A.055 .055 0 0 0 0 .1" fill="none" stroke="#fff" strokeWidth="0.026" strokeLinecap="round" style={SCALING} />
      </g>
    ))}
    {scatter(TILE.wet, spots(22, TILE.wet, 0.5, 23), 0.05, (s) => (
      <circle r={r3(0.02 + 0.016 * s.a)} fill="#eef7ff" fillOpacity={r3(0.55 + 0.35 * s.b)} />
    ))}
  </>
);

const frost = (uid: string) => (
  <>
    <rect width={TILE.frost} height={TILE.frost} fill="#d3e2f0" fillOpacity="0.46" />
    {scatter(TILE.frost, spots(8, TILE.frost, 1.1, 31), 1, (s) => patch(s, [0.5, 0.45], [0.28, 0.24], [-30, 60], `url(#${uid}sheen)`))}
    {scatter(TILE.frost, spots(14, TILE.frost, 0.82, 17), 0.26, (s) => (
      <path
        d={star(0.09 + 0.12 * s.a * s.a + 0.02 * s.c)}
        transform={`rotate(${Math.round(s.b * 60)})`}
        fill="none"
        stroke="#fff"
        strokeOpacity="0.95"
        strokeWidth="0.024"
        strokeLinecap="round"
        style={SCALING}
      />
    ))}
    {scatter(TILE.frost, spots(34, TILE.frost, 0.42, 41), 0.04, (s) => (
      <circle r={r3(0.014 + 0.014 * s.a)} fill="#fff" fillOpacity={r3(0.6 + 0.35 * s.b)} />
    ))}
  </>
);

const snow = (uid: string) => (
  <>
    <rect width={TILE.snow} height={TILE.snow} fill="#edf3fa" fillOpacity="0.97" />
    {scatter(TILE.snow, spots(8, TILE.snow, 1.32, 53), 1.3, (s) => patch(s, [0.65, 0.6], [0.32, 0.3], [-30, 50], `url(#${uid}hollow)`))}
    {scatter(TILE.snow, spots(8, TILE.snow, 1.32, 59), 1.1, (s) => patch(s, [0.5, 0.5], [0.28, 0.24], [-30, 50], `url(#${uid}sheen)`))}
    {/* tufts of grass sticking out */}
    {scatter(TILE.snow, spots(11, TILE.snow, 1.08, 61), 0.24, (s) => (
      <path
        d={`M-.05 0l-.05 -.1M0 0l${s.b > 0.5 ? '.01' : '-.01'} -.14M.05 0l.06 -.09${s.c > 0.5 ? 'M.09 0l.09 -.05' : ''}`}
        transform={`scale(${r3(0.75 + 0.6 * s.a)})`}
        fill="none"
        stroke="#5f8f4c"
        strokeOpacity="0.9"
        strokeWidth="0.03"
        strokeLinecap="round"
        style={SCALING}
      />
    ))}
  </>
);

const DRAWN = {wet, frost, snow};
const SHEEN = {wet: ['#d3e6fa', 0.2], frost: ['#ffffff', 0.5], snow: ['#ffffff', 1]} as const;

// the pattern {uid}weather, m: svg units per meter. drawn again only for another weather or size
export const WeatherPattern = memo(function WeatherPattern({uid, kind, m}: {uid: string; kind: LawnWeather; m: number}) {
  return (
    <>
      <Soft id={`${uid}sheen`} color={SHEEN[kind][0]} opacity={SHEEN[kind][1]} />
      {kind === 'snow' && <Soft id={`${uid}hollow`} color="#8fb0d6" opacity={0.46} />}
      <pattern id={`${uid}weather`} patternUnits="userSpaceOnUse" width={TILE[kind]} height={TILE[kind]} patternTransform={`scale(${m})`}>
        {DRAWN[kind](uid)}
      </pattern>
    </>
  );
});
