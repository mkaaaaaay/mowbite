import {useId} from 'react';

// what the map's icons are drawn with, in the colors picked in the settings
export const MOWER = 'var(--c-mower)';
export const DOCK = 'var(--c-dock)';
// a number as short as a path needs it
export const f = (v: number) => +v.toFixed(3);

// strokes in the icon's own units, the map and the settings draw lines non-scaling
export const SCALING = {vectorEffect: 'none'} as const;

// what a mower's icon shows: how fast it drives (m/s), its blade running (as far as the mower tells, position/json), the
// emergency stop on, on the charger. px: how long it's drawn on screen, where that's known
export type Look = {speed?: number; emergency?: boolean; blades?: boolean; charging?: boolean; px?: number};
// a dock's. awaited: the mower is on its way to it. layer: one with a hood in two, its plate under the mower and its hood over it
export type DockLook = {awaited?: boolean; layer?: 'plate' | 'hood'};

// an icon of a mower: on an emergency stop nothing of it drives, cuts or charges
export const halting = (draw: (look: Look) => React.ReactNode) => (look: Look = {}) => draw(look.emergency ? {emergency: true, px: look.px} : look);

// over and over again
export const loop = (attributeName: string, values: string, dur: number, keyTimes?: string, begin = 0) => (
  <animate attributeName={attributeName} values={values} keyTimes={keyTimes} dur={`${dur}s`} begin={begin ? `${begin}s` : undefined} repeatCount="indefinite" />
);
export const move = (type: 'rotate' | 'translate' | 'scale', values: string, dur: number, keyTimes?: string, begin = 0) => (
  <animateTransform attributeName="transform" type={type} values={values} keyTimes={keyTimes} dur={`${dur}s`} begin={begin ? `${begin}s` : undefined} repeatCount="indefinite" />
);
export const driving = (speed = 0) => speed > 0.05;
// the speed an icon moves at, in steps of 0.1 m/s: it's kept until the mower is clearly at another one, so its icon isn't
// drawn again with every position
export const speedStep = (step: number, speed: number) => {
  if (!driving(speed)) return 0;
  return step && Math.abs(speed - step) < 0.07 ? step : Math.max(0.1, Math.round(speed * 10) / 10);
};
// how long a step or a turn of the wheels takes, quicker the faster the mower drives
export const pace = (speed = 0, length: number) => +Math.min(length * 5, Math.max(length, length / speed)).toFixed(2);

// children only where they're in a shape
export const clipped = (id: string, inside: React.ReactNode, children: React.ReactNode) => (
  <>
    <clipPath id={id}>{inside}</clipPath>
    <g clipPath={`url(#${id})`}>{children}</g>
  </>
);

// a wheel's tread or grips. while it drives they roll on by a step to the next row, only seen in the wheel (inside), with
// more rows to come after
export const rolling = (id: string, inside: React.ReactNode, step: string, speed: number | undefined, tread: (more: boolean) => React.ReactNode) =>
  driving(speed)
    ? clipped(
        id,
        inside,
        <g>
          {move('translate', `0 0;${step}`, pace(speed, 0.09))}
          {tread(true)}
        </g>,
      )
    : tread(false);

// grass thrown out behind a mower seen from above while it cuts: each blade gets smaller towards where it lands, at x -1.95.
// moved by its transform alone, fading it out costs a phone twice the work for every frame
const BLADES: [from: number, to: number, color: string, begin: number][] = [
  [-0.42, -0.75, '#b5e655', 0],
  [0.3, 0.6, '#7cc243', -0.12],
  [-0.05, -0.16, '#d6f58a', -0.26],
  [0.52, 0.9, '#a4dc4a', -0.4],
  [-0.24, -0.2, '#7cc243', -0.53],
  [0.12, 0.34, '#b5e655', -0.66],
];
export const grass = (
  <g fill="none" strokeWidth={0.13} strokeLinecap="round">
    {BLADES.map(([from, to, color, begin]) => (
      <g key={from} transform={`translate(-1.95 ${to})`}>
        <path d={`M1.25,${f(from - to - 0.05)}q0.13,${from > 0 ? -0.09 : 0.09} 0.28,0.04`} stroke={color} style={SCALING}>
          {move('scale', '1;0', 0.8, undefined, begin)}
        </path>
      </g>
    ))}
  </g>
);

// gradients need ids of their own on the page, one inside a hidden svg would paint nothing
export function Shaded({draw}: {draw: (id: string) => React.ReactNode}) {
  return draw(useId());
}

// a mower seen from above, the grass coming out from under it while it cuts
export const fromAbove = (body: (id: string, look: Look) => React.ReactNode) =>
  halting((look) => (
    <Shaded
      draw={(id) => (
        <>
          {look.blades && grass}
          {body(id, look)}
        </>
      )}
    />
  ));

export type Stop = readonly [offset: number, color: string, opacity?: number];
export const stops = (list: readonly Stop[]) =>
  list.map(([offset, color, opacity]) => <stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />);

// a gradient over the whole shape: across the mower (y), along it from its front (x) or round from the middle
export const shade = (id: string, way: 'across' | 'along' | 'round', list: readonly Stop[]) => {
  if (way === 'round') return <radialGradient id={id}>{stops(list)}</radialGradient>;
  return (
    <linearGradient id={id} x1={way === 'along' ? 1 : 0} y1="0" x2="0" y2={way === 'across' ? 1 : 0}>
      {stops(list)}
    </linearGradient>
  );
};
