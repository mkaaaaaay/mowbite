// Map symbols to pick from in the settings. Mower icons face +x and span about -1..1, the caller
// scales and rotates them. A side view (side: true) has the ground at +y, the caller mirrors it when the
// mower heads left so it stays upright. A figure (upright: true) isn't turned at all, only faces left or right.
// A real mower from above (fit: its width over its length) fills -1..1 both ways from its back to its front: with the
// mower's sizes set the map stretches it onto the body exactly, otherwise it's drawn that much narrower.
// Docks are in the same unit box, signs upright, a real station (real) from above with its tower at +x. The signs of both
// are in mapSigns.tsx.
import type {Settings} from '@/lib/settings';
import {memo} from 'react';
import {clipped, type DockLook, driving, f, fromAbove, halting, loop, type Look, move, pace, rolling, SCALING, Shaded, shade, type Stop, stops} from './iconArt';
import * as animals from './mapAnimals';
import * as signs from './mapSigns';
import {OPENMOWER_EDGE, OPENMOWER_PATHS} from './openmowerArt';

// a leg from the hip at 0,0, black trousers and a brown shoe unless told otherwise, swinging while the mower drives,
// one step cycle per half metre
export const stepDur = (speed: number) => Math.min(2, Math.max(0.4, 0.5 / speed));
export const leg = (from: number, speed: number, trousers = '#141414', shoe = '#5d4037') => (
  <g transform={`rotate(${from / 4})`}>
    {speed > 0.08 && (
      <animateTransform
        attributeName="transform"
        type="rotate"
        values={`${from};${-from};${from}`}
        dur={`${stepDur(speed).toFixed(1)}s`}
        repeatCount="indefinite"
      />
    )}
    <path d="M-0.065,0 L0.065,0 L0.07,0.64 L-0.07,0.64 Z" fill={trousers} />
    <path d="M-0.075,0.62 L0.1,0.63 Q0.21,0.65 0.2,0.76 L-0.075,0.76 Z" fill={shoe} />
  </g>
);

// a wheel of the push mower with a cross in it, rolling along as fast as the mower goes
const pushWheel = (cx: number, cy: number, r: number, speed: number) => (
  <g>
    <circle cx={cx} cy={cy} r={r} fill="#212121" />
    <g>
      {driving(speed) && (
        <animateTransform
          attributeName="transform"
          type="rotate"
          values={`0 ${cx} ${cy};360 ${cx} ${cy}`}
          dur={`${Math.min(3, Math.max(0.3, 0.4 / speed)).toFixed(1)}s`}
          repeatCount="indefinite"
        />
      )}
      <path
        d={`M${cx - r * 0.8},${cy} L${cx + r * 0.8},${cy} M${cx},${cy - r * 0.8} L${cx},${cy + r * 0.8}`}
        stroke="#757575"
        strokeWidth={0.035}
        style={SCALING}
      />
    </g>
    <circle cx={cx} cy={cy} r={r * 0.42} fill="#9e9e9e" />
  </g>
);

// a cordless push mower: grass box, rounded hood with the battery on top, big rear wheels. the handle ends at about
// -0.08,-0.2, the deck runs from 0.28 to 1.04, the wheels stand on 0.88
export const pushMower = (speed: number, hood = 'var(--c-mower)') => (
  <>
    <path d="M0.1,0.2 L0.34,0.24 L0.36,0.52 L0.14,0.52 Q0.08,0.36 0.1,0.2 Z" fill="#546e7a" />
    <path d="M0.14,0.3 L0.33,0.32 M0.13,0.4 L0.34,0.42" stroke="#78909c" strokeWidth={0.03} style={SCALING} />
    <path d="M-0.12,-0.14 L-0.02,-0.18 Q0.16,0.1 0.42,0.4 L0.34,0.44 Q0.06,0.14 -0.12,-0.14 Z" fill="#37474f" />
    <path d="M-0.16,-0.2 L0.0,-0.24 L0.02,-0.16 L-0.14,-0.12 Z" fill="#212121" />
    <path
      d="M0.3,0.62 L0.3,0.44 Q0.36,0.28 0.62,0.27 Q0.92,0.27 1.0,0.46 L1.02,0.62 Z"
      fill={hood}
      stroke="#fff"
      strokeWidth={0.05}
      style={SCALING}
    />
    <path d="M0.325,0.62 V0.52 H1 L1.005,0.62 Z" fill="#000" fillOpacity={0.18} />
    <path d="M0.4,0.42 Q0.62,0.34 0.94,0.46" stroke="#fff" strokeOpacity={0.6} strokeWidth={0.04} fill="none" style={SCALING} />
    <rect x={0.52} y={0.2} width={0.22} height={0.09} rx={0.03} fill="#212121" />
    <circle cx={0.69} cy={0.245} r={0.018} fill="#76ff03" />
    <rect x={0.28} y={0.58} width={0.76} height={0.08} rx={0.03} fill="#263238" />
    {pushWheel(0.38, 0.72, 0.16, speed)}
    {pushWheel(0.92, 0.75, 0.12, speed)}
  </>
);

// cut grass flying from under the deck into the grass box while the blade runs
const BOX_CLIPPINGS = [
  {c: '#7cb342', d: 0},
  {c: '#9ccc65', d: 0.2},
  {c: '#558b2f', d: 0.4},
  {c: '#aed581', d: 0.6},
].map((g, i) => (
  <circle key={`b${i}`} cx={0.62} cy={0.58} r={0.035} fill={g.c} opacity={0}>
    <animate attributeName="cx" values="0.62;0.42;0.24" dur="0.8s" begin={`${g.d}s`} repeatCount="indefinite" />
    <animate attributeName="cy" values="0.58;0.12;0.3" dur="0.8s" begin={`${g.d}s`} repeatCount="indefinite" />
    <animate attributeName="opacity" values="0;1;0" dur="0.8s" begin={`${g.d}s`} repeatCount="indefinite" />
  </circle>
));

type MowerIcon = {
  key: string;
  label: string;
  side?: boolean;
  upright?: boolean;
  fit?: number;
  draw: (o?: Look) => React.ReactNode;
};

// the wheel of the openmower logo is its second part, turning around its middle while the mower drives. the
// other parts are passed through as they are
const OPENMOWER_WHEEL = '416.751 153.017';
const wheel = (part: number, speed: number, el: React.ReactElement, key: string) =>
  part === 1 && driving(speed) ? (
    <g key={key}>
      <animateTransform
        attributeName="transform"
        type="rotate"
        values={`0 ${OPENMOWER_WHEEL};-360 ${OPENMOWER_WHEEL}`}
        dur={`${Math.min(3, Math.max(0.4, 0.5 / speed)).toFixed(1)}s`}
        repeatCount="indefinite"
      />
      {el}
    </g>
  ) : (
    <g key={key}>{el}</g>
  );

// bits of grass flying up behind the openmower while the blade runs, each on its own beat
const CLIPPINGS = [
  {x: 300, c: '#7cb342', d: 0},
  {x: 250, c: '#9ccc65', d: 0.25},
  {x: 330, c: '#558b2f', d: 0.5},
  {x: 280, c: '#aed581', d: 0.75},
].map((g, i) => (
  <circle key={`g${i}`} cx={g.x} cy={250} r={11} fill={g.c} opacity={0}>
    <animate attributeName="cx" values={`${g.x};${g.x + 150}`} dur="1s" begin={`${g.d}s`} repeatCount="indefinite" />
    <animate attributeName="cy" values="250;150;215" dur="1s" begin={`${g.d}s`} repeatCount="indefinite" />
    <animate attributeName="opacity" values="0;1;0" dur="1s" begin={`${g.d}s`} repeatCount="indefinite" />
  </circle>
));

const line = {stroke: '#000', strokeWidth: 0.75, strokeOpacity: 0.6} as const;
// around what's black, so it shows on a dark map
const lightEdge = {stroke: '#9aa0a6', strokeWidth: 0.75, strokeOpacity: 0.5} as const;
const soft = {stroke: '#000', strokeWidth: 0.6, strokeOpacity: 0.25} as const;
// the stop button, flashing white on an emergency stop
const stopButton = (place: React.SVGProps<SVGRectElement>, look: React.SVGProps<SVGRectElement>, emergency: boolean) => (
  <>
    <rect {...place} {...look} />
    {emergency && (
      <rect {...place} fill="#fff" opacity={0}>
        <animate attributeName="opacity" values="0;1;0" dur="0.8s" repeatCount="indefinite" />
      </rect>
    )}
  </>
);
// its word upright across a mower as wide over its length as fit, the tops of the letters to the front
const stopWord = (fit: number, x: number, fontSize: number, letterSpacing = 0.004) => (
  <text transform={`matrix(0 1 ${-fit} 0 ${x} 0)`} fontSize={fontSize} letterSpacing={letterSpacing} fill="#fff" fontFamily="Arial Black, Arial, Helvetica, sans-serif" fontWeight={900} textAnchor="middle">
    STOP
  </text>
);

type Pt = readonly [number, number];

// a closed outline through the points, curving between them (Catmull-Rom as Béziers), sharp at the corners given
function outline(pts: readonly Pt[], corners: readonly number[] = []): string {
  const n = pts.length;
  const at = (i: number) => pts[(i + n) % n];
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const from = corners.includes(i);
    const to = corners.includes((i + 1) % n);
    if (from && to) {
      d += `L${f(c[0])},${f(c[1])}`;
      continue;
    }
    const c1 = from ? b : [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6];
    const c2 = to ? c : [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    d += `C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(c[0])},${f(c[1])}`;
  }
  return d + 'Z';
}

// a symmetric outline from its left half, both ends of it on the middle line
function both(half: readonly Pt[], corners: readonly number[] = []): string {
  const n = half.length;
  const right = half.slice(1, -1).reverse().map(([x, y]): Pt => [x, -y]);
  return outline([...half, ...right], [...corners, ...corners.filter((i) => i > 0 && i < n - 1).map((i) => 2 * n - 2 - i)]);
}

// the left and the right one of a part drawn for the left
const SIDES = [1, -1];
const Mirrored = ({children, ...look}: React.SVGProps<SVGGElement>) =>
  SIDES.map((s) => (
    <g key={s} transform={`scale(1 ${s})`} {...look}>
      {children}
    </g>
  ));

// a Classic 500B, traced from a photo from straight above. Symmetric parts as their left half from the front round to
// the back, both() adds the right one
const C500_FIT = 42.5 / 57;
const C500 = {
  base: both(
    [
      [1, 0], [0.996, -0.214], [0.982, -0.397], [0.966, -0.506], [0.958, -0.53], [0.916, -0.533], [0.904, -0.625],
      [0.884, -0.717], [0.857, -0.781], [0.826, -0.824], [0.789, -0.849], [0.742, -0.86], [0.62, -0.872],
      [0.485, -0.886], [0.282, -0.909], [0.147, -0.934], [0.011, -0.956], [-0.09, -0.971], [-0.191, -0.982],
      [-0.293, -0.991], [-0.394, -0.996], [-0.462, -0.995], [-0.523, -0.989], [-0.527, -0.941], [-0.529, -0.695],
      [-0.935, -0.695], [-0.982, -0.658], [-0.996, -0.585], [-0.999, 0],
    ],
    [4, 5, 22, 23, 24, 28],
  ),
  bumper: both(
    [
      [0.991, 0], [0.986, -0.214], [0.973, -0.397], [0.958, -0.501], [0.95, -0.512], [0.924, -0.512], [0.932, -0.384],
      [0.942, -0.214], [0.945, 0],
    ],
    [3, 4, 5],
  ),
  shell: both(
    [
      [0.943, 0], [0.941, -0.137], [0.935, -0.229], [0.931, -0.269], [0.918, -0.375], [0.904, -0.463], [0.89, -0.527],
      [0.877, -0.584], [0.863, -0.637], [0.85, -0.676], [0.836, -0.705], [0.823, -0.724], [0.796, -0.753],
      [0.755, -0.776], [0.701, -0.788], [0.62, -0.804], [0.539, -0.823], [0.458, -0.839], [0.377, -0.855],
      [0.295, -0.868], [0.214, -0.88], [0.133, -0.892], [0.052, -0.902], [-0.029, -0.912], [-0.11, -0.921],
      [-0.191, -0.93], [-0.272, -0.939], [-0.354, -0.947], [-0.452, -0.622], [-0.489, -0.625], [-0.597, -0.64],
      [-0.8, -0.643], [-0.922, -0.639], [-0.954, -0.618], [-0.974, -0.576], [-0.986, -0.512], [-0.991, -0.43],
      [-0.992, 0],
    ],
    [27, 28],
  ),
  hood: both(
    [
      [0.942, 0], [0.939, -0.399], [0.877, -0.404], [0.782, -0.43], [0.682, -0.469], [0.489, -0.507], [0.295, -0.547],
      [0.147, -0.572], [0.011, -0.587], [-0.124, -0.601], [-0.259, -0.611], [-0.354, -0.614], [-0.452, -0.617],
      [-0.489, -0.618], [-0.597, -0.494], [-0.732, -0.457], [-0.992, -0.452], [-0.992, 0],
    ],
    [11, 12],
  ),
  spine: both(
    [
      [0.89, 0], [0.876, -0.366], [0.654, -0.355], [0.431, -0.322], [0.282, -0.302], [0.228, -0.315], [0.079, -0.343],
      [-0.124, -0.37], [-0.293, -0.393], [-0.496, -0.419], [-0.732, -0.439], [-0.992, -0.446], [-0.992, 0],
    ],
  ),
  window: both(
    [
      [0.88, 0], [0.876, -0.252], [0.823, -0.265], [0.62, -0.274], [0.451, -0.28], [0.436, -0.269], [0.436, 0],
    ],
  ),
  windowIn: both([[0.832, 0], [0.83, -0.216], [0.755, -0.225], [0.62, -0.232], [0.471, -0.239], [0.47, 0]]),
  lip: both([[0.47, 0], [0.471, -0.239], [0.452, -0.274], [0.435, -0.271], [0.435, 0]]),
  plateau: both(
    [
      [0.248, 0], [0.241, -0.274], [0.174, -0.311], [0.011, -0.329], [-0.191, -0.34], [-0.276, -0.347], [-0.276, 0],
    ],
  ),
  fender: outline(
    [
      [-0.285, -0.92], [-0.45, -0.6], [-0.524, -0.598], [-0.436, -0.881], [-0.439, -0.956], [-0.335, -0.956],
    ],
    [0, 1, 2, 3, 4, 5],
  ),
  fenderTop: outline([[-0.285, -0.92], [-0.45, -0.6], [-0.47, -0.6], [-0.308, -0.914]], [0, 1, 2, 3]),
  shine:
    outline(
      [
        [0.939, -0.399], [0.877, -0.404], [0.782, -0.43], [0.682, -0.469], [0.489, -0.507], [0.295, -0.547],
        [0.147, -0.572], [0.011, -0.587], [-0.124, -0.601], [-0.259, -0.611], [-0.354, -0.614], [-0.354, -0.629],
        [-0.259, -0.625], [-0.124, -0.616], [0.011, -0.601], [0.147, -0.587], [0.295, -0.561], [0.489, -0.522],
        [0.682, -0.484], [0.782, -0.444], [0.877, -0.419], [0.939, -0.413],
      ],
      [0, 10, 11, 21],
    ) +
    outline(
      [
        [-0.462, -0.437], [-0.597, -0.442], [-0.8, -0.448], [-0.976, -0.452], [-0.976, -0.472], [-0.8, -0.468],
        [-0.597, -0.463], [-0.462, -0.457],
      ],
      [0, 3, 4, 7],
    ),
  keypad: outline(
    [
      [-0.284, -0.332], [-0.284, 0.334], [-0.298, 0.353], [-0.604, 0.353], [-0.632, 0.334], [-0.632, 0.054],
      [-0.546, -0.083], [-0.546, -0.33], [-0.529, -0.352], [-0.3, -0.352],
    ],
  ),
};

function classic500(id: string, {emergency = false, speed}: Look) {
  const tread = (more: boolean) =>
    (more ? [-1, 0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4, 5]).map((i) => <rect key={i} x={-0.579 - i * 0.065} y={-0.856} width={0.03} height={0.141} rx={0.007} ry={0.009} fill="#3d3d3d" />);
  return (
    <>
      <defs>
        {shade(id + 's', 'across', [
          [0, '#d9520b'],
          [0.2, '#f4650f'],
          [0.5, '#ff7016'],
          [0.8, '#f4650f'],
          [1, '#d9520b'],
        ])}
        {shade(id + 'h', 'across', [
          [0, '#f96a12'],
          [0.5, '#ff7d26'],
          [1, '#f96a12'],
        ])}
        {shade(id + 'p', 'along', [
          [0, '#ff8a3a'],
          [0.55, '#ff8030'],
          [1, '#ff7a26'],
        ])}
        <radialGradient id={id + 'k'} cx="0.42" cy="0.4" r="0.7">
          <stop offset="0" stopColor="#4a4f57" />
          <stop offset="1" stopColor="#1f2226" />
        </radialGradient>
        {shade(id + 'r', 'along', [
          [0, '#f23a52'],
          [1, '#c8132f'],
        ])}
      </defs>
      {/* the rear wheels with their tread and the rim outside */}
      <Mirrored>
        <rect x={-0.945} y={-0.902} width={0.49} height={0.208} rx={0.024} ry={0.033} fill="#232323" {...line} />
        {rolling(id + 't', <rect x={-0.935} y={-0.9} width={0.47} height={0.2} />, '0.065 0', speed, tread)}
        <rect x={-0.935} y={-0.902} width={0.47} height={0.023} rx={0.008} ry={0.011} fill="#a9abad" />
      </Mirrored>
      <path d={C500.base} fill="#2a2d32" {...line} />
      <path d={C500.bumper} fill="#474b52" />
      <Mirrored>
        <path d={C500.fender} fill="#2e3137" {...line} />
        <path d={C500.fenderTop} fill="#50545b" />
      </Mirrored>
      <path d={C500.shell} fill={`url(#${id}s)`} {...line} />
      <path d={C500.hood} fill={`url(#${id}h)`} {...soft} />
      <path d={C500.spine} fill={`url(#${id}p)`} {...soft} />
      {SIDES.map((s) => (
        <path key={s} transform={`scale(1 ${s})`} d={C500.shine} fill="#ffb07a" fillOpacity={0.55} />
      ))}
      <path d={C500.window} fill="#ff8d45" {...soft} />
      <path d={C500.windowIn} fill="#ff9752" />
      <path d={C500.lip} fill="#ffc8a2" />
      {/* the height knob on its plateau */}
      <path d={C500.plateau} fill="#ff8a3e" {...soft} />
      <ellipse cx={0.015} cy={0} rx={0.161} ry={0.218} fill="#1b1d20" {...line} />
      {[
        [0.167, 0],
        [0.015, 0.205],
        [-0.137, 0],
        [0.015, -0.205],
      ].map(([cx, cy]) => (
        <ellipse key={`${cx} ${cy}`} cx={cx} cy={cy} rx={0.006} ry={0.008} fill="#f2f2f2" />
      ))}
      <ellipse cx={0.017} cy={0} rx={0.116} ry={0.157} fill={`url(#${id}k)`} />
      <ellipse cx={0.018} cy={0} rx={0.065} ry={0.088} fill="#16181b" />
      <ellipse cx={0.037} cy={-0.024} rx={0.027} ry={0.037} fill="#fff" fillOpacity={0.22} />
      {/* the keypad */}
      <path d={C500.keypad} fill="#2c3036" {...line} />
      <g fill="#383d45" stroke="#ff7a3c" strokeOpacity={0.85} strokeWidth={0.6}>
        <rect x={-0.347} y={-0.283} width={0.03} height={0.093} rx={0.008} ry={0.011} />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <rect key={'b' + i} x={-0.406} y={-0.288 + i * 0.1} width={0.035} height={0.08} rx={0.009} ry={0.013} />
        ))}
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <rect key={'d' + i} x={-0.448} y={-0.301 + i * 0.085} width={0.03} height={0.073} rx={0.008} ry={0.011} />
        ))}
      </g>
      {/* the panel at the back with the stop button */}
      <rect x={-0.999} y={-0.399} width={0.351} height={0.799} rx={0.018} ry={0.024} fill="#2b2e33" {...line} />
      <rect x={-0.89} y={-0.223} width={0.174} height={0.446} rx={0.02} ry={0.027} fill="#8f0f22" />
      {stopButton({x: -0.867, y: -0.207, width: 0.142, height: 0.413, rx: 0.015, ry: 0.02}, {fill: `url(#${id}r)`}, emergency)}
      {/* upright on the button: across the mower, the tops of the letters to the front */}
      {stopWord(C500_FIT, -0.839, 0.154)}
    </>
  );
}

// a John Deere Tango E5 (the same as a SABO MOWiT 500F), traced from a photo from straight above. Symmetric parts as
// their left half from the front round to the back, both() adds the right one; vent, stripe, panel and faces are
// the left ones, the right ones are drawn mirrored
const TANGO_FIT = 53.5 / 77.5;
const TANGO = {
  base: both(
    [
      [1, 0], [1, -0.138], [0.977, -0.336], [0.923, -0.55], [0.871, -0.677], [0.819, -0.759], [0.755, -0.819],
      [0.613, -0.879], [0.406, -0.927], [0.148, -0.972], [-0.136, -0.996], [-0.369, -0.994], [-0.524, -0.979],
      [-0.658, -0.959], [-0.7, -0.94],
      [-0.734, -0.879], [-0.801, -0.68],
      [-0.902, -0.613], [-0.948, -0.557], [-1, -0.389], [-1, 0],
    ],
  ),
  shell: both(
    [
      [0.961, 0], [0.961, -0.15], [0.923, -0.407], [0.871, -0.591], [0.819, -0.699], [0.755, -0.785], [0.613, -0.86],
      [0.406, -0.923], [0.148, -0.972], [-0.136, -0.996], [-0.369, -0.994], [-0.524, -0.979], [-0.658, -0.959], [-0.7, -0.94],
      [-0.734, -0.879], [-0.801, -0.68],
      [-0.902, -0.613], [-0.948, -0.557], [-1, -0.389], [-1, 0],
    ],
  ),
  hood: both(
    [
      [0.965, 0], [0.961, -0.164], [0.946, -0.331], [0.799, -0.379], [0.602, -0.374], [0.415, -0.372], [0.133, -0.391],
      [-0.144, -0.419], [-0.144, 0],
    ],
    [3, 7, 8],
  ),
  vent: outline([[0.94, -0.316], [0.943, -0.348], [0.794, -0.472], [0.789, -0.439]], [0, 1, 2, 3]),
  chrome: outline([[0.943, -0.348], [0.941, -0.357], [0.793, -0.481], [0.794, -0.472]], [0, 1, 2, 3]),
  brow: outline([[0.803, -0.379], [0.803, 0.379], [0.791, 0.379], [0.791, -0.379]], [0, 1, 2, 3]),
  stripeEdge: outline(
    [
      [0.79, -0.485], [0.696, -0.547], [0.583, -0.593], [0.471, -0.641], [0.358, -0.677], [0.246, -0.707],
      [0.133, -0.73], [0.021, -0.75], [-0.092, -0.768], [-0.205, -0.779], [-0.317, -0.79], [-0.43, -0.797],
      [-0.514, -0.795], [-0.514, -0.765], [-0.43, -0.766], [-0.317, -0.76], [-0.205, -0.749], [-0.092, -0.737],
      [0.021, -0.72], [0.133, -0.699], [0.246, -0.677], [0.358, -0.646], [0.471, -0.611], [0.583, -0.563],
      [0.696, -0.516], [0.79, -0.455],
    ],
    [0, 12, 13, 25],
  ),
  stripe: outline(
    [
      [0.79, -0.477], [0.696, -0.539], [0.583, -0.586], [0.471, -0.634], [0.358, -0.669], [0.246, -0.699],
      [0.133, -0.722], [0.021, -0.742], [-0.092, -0.76], [-0.205, -0.771], [-0.317, -0.783], [-0.43, -0.789],
      [-0.514, -0.788], [-0.514, -0.773], [-0.43, -0.774], [-0.317, -0.768], [-0.205, -0.756], [-0.092, -0.745],
      [0.021, -0.727], [0.133, -0.707], [0.246, -0.684], [0.358, -0.654], [0.471, -0.619], [0.583, -0.571],
      [0.696, -0.524], [0.79, -0.462],
    ],
    [0, 12, 13, 25],
  ),
  panel: outline(
    [
      [0.799, -0.379], [0.787, -0.47], [0.696, -0.516], [0.583, -0.563], [0.471, -0.611], [0.358, -0.646],
      [0.246, -0.677], [0.133, -0.699], [0.021, -0.72], [-0.092, -0.737], [-0.205, -0.749], [-0.317, -0.76],
      [-0.43, -0.766], [-0.486, -0.765], [-0.486, -0.423], [-0.144, -0.419], [0.133, -0.391], [0.415, -0.372],
      [0.602, -0.374],
    ],
    [0, 1, 12, 13, 14],
  ),
  rearFace: outline(
    [
      [-0.486, -0.423], [-0.486, -0.765], [-0.617, -0.763], [-0.739, -0.747], [-0.803, -0.697], [-0.885, -0.638],
      [-0.938, -0.574], [-0.976, -0.486], [-0.991, -0.381], [-0.955, -0.379], [-0.867, -0.376], [-0.711, -0.402],
      [-0.523, -0.417],
    ],
    [0, 1, 8, 9, 10],
  ),
  haunch: outline(
    [
      [-0.101, -0.808], [-0.242, -0.884], [-0.43, -0.928], [-0.617, -0.919], [-0.73, -0.871], [-0.692, -0.816],
      [-0.486, -0.818], [-0.289, -0.808],
    ],
  ),
  plate: both([[-0.015, 0], [-0.015, -0.331], [-0.023, -0.355], [-0.135, -0.375], [-0.144, -0.364], [-0.144, 0]]),
  bezel: both(
    [
      [-0.135, 0], [-0.139, -0.253], [-0.148, -0.412], [-0.169, -0.427], [-0.336, -0.424], [-0.486, -0.417],
      [-0.711, -0.402], [-0.833, -0.386], [-0.865, -0.348], [-0.868, 0],
    ],
  ),
  bezelTop: both(
    [
      [-0.135, 0], [-0.139, -0.253], [-0.148, -0.412], [-0.169, -0.427], [-0.225, -0.426], [-0.221, -0.253],
      [-0.22, 0],
    ],
    [4, 5],
  ),
  handle: both([[-0.867, 0], [-0.868, -0.376], [-0.901, -0.379], [-0.953, -0.348], [-0.957, 0]], [1]),
  lip: both([[-0.959, 0], [-0.958, -0.331], [-0.985, -0.318], [-0.993, 0]]),
  // the warning triangles on the stickers
  warn: [
    'M-0.29,-0.322L-0.339,-0.286L-0.339,-0.358L-0.29,-0.322Z',
    'M-0.29,-0.202L-0.339,-0.166L-0.339,-0.238L-0.29,-0.202Z',
    'M-0.29,0.202L-0.339,0.238L-0.339,0.166L-0.29,0.202Z',
    'M-0.29,0.322L-0.339,0.358L-0.339,0.286L-0.29,0.322Z',
  ].join(''),
};

// the maker's badge on the hood: the deer as on the photo, upright seen from in front of the mower
const TANGO_DEER = outline(
  [
    [0.741, -0.077], [0.736, -0.07], [0.728, -0.062], [0.719, -0.033], [0.712, -0.02], [0.712, 0.026], [0.711, 0.045],
    [0.715, 0.045], [0.721, 0.038], [0.726, 0.031], [0.723, 0.043], [0.717, 0.053], [0.712, 0.062], [0.707, 0.067],
    [0.703, 0.065], [0.7, 0.054], [0.699, 0.042], [0.697, 0.038], [0.687, 0.033], [0.68, 0.031], [0.678, 0.037],
    [0.675, 0.039], [0.671, 0.029], [0.667, 0.049], [0.664, 0.033], [0.657, 0.046], [0.66, 0.029], [0.651, 0.031],
    [0.659, 0.021], [0.647, 0.012], [0.659, 0.01], [0.661, 0.006], [0.668, -0.007], [0.67, 0.004], [0.673, 0.009],
    [0.678, 0.011], [0.686, 0.013], [0.69, 0.011], [0.693, 0.007], [0.695, -0.036], [0.691, -0.038], [0.682, -0.034],
    [0.687, -0.043], [0.692, -0.047], [0.699, -0.046], [0.714, -0.053], [0.726, -0.068], [0.732, -0.076],
  ],
  [0, 9, 23, 24, 25, 26, 27, 28, 29, 30, 32, 41],
);

// the same body in three colors: a John Deere Tango E5, a SABO MOWiT 500F in red and its series II in anthracite
const TANGO_COLORS = {
  deere: {shell: ['#2c7a23', '#3b922f', '#46a237'], vent: '#14301a', badge: null},
  red: {shell: ['#8e1b17', '#b0241d', '#c42d25'], vent: '#360b09', badge: '#a7a9ab'},
  anthracite: {shell: ['#1b2426', '#2a3639', '#364548'], vent: '#0a0f10', badge: '#c8202a'},
};
const tango = (look: keyof typeof TANGO_COLORS) =>
  function drawTango(id: string, {emergency = false}: Look) {
    const {shell: [dark, middle, light], vent, badge} = TANGO_COLORS[look];
    return (
      <>
        <defs>
          {shade(id + 's', 'across', [
            [0, dark],
            [0.22, middle],
            [0.5, light],
            [0.78, middle],
            [1, dark],
          ])}
          {shade(id + 'r', 'along', [
            [0, '#ef3b44'],
            [1, '#c4161f'],
          ])}
          <linearGradient id={id + 'l'} x1="1" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#a7b19a" />
            <stop offset="1" stopColor="#7d8873" />
          </linearGradient>
        </defs>
        {/* the grey bumper along the front, the green shell over all the rest */}
        <path d={TANGO.base} fill="#5a6066" {...(look === 'anthracite' ? lightEdge : line)} />
        <path d={TANGO.shell} fill={`url(#${id}s)`} {...(look === 'anthracite' ? lightEdge : line)} />
        {/* its faces: the wheel arches in the light, the side panels and the faces sloping down at the back darker, the
            hood in the middle lighter */}
        <Mirrored>
          <path d={TANGO.haunch} fill="#fff" fillOpacity={0.1} />
          <path d={TANGO.panel} fill="#000" fillOpacity={0.1} />
          <path d={TANGO.rearFace} fill="#000" fillOpacity={0.24} />
        </Mirrored>
        <path d={TANGO.hood} fill="#fff" fillOpacity={0.1} {...soft} />
        <path d={TANGO.brow} fill="#fff" fillOpacity={0.28} />
        {/* the maker's badge */}
        {badge ? (
          <rect x={0.647} y={-0.112} width={0.07} height={0.224} rx={0.01} ry={0.014} fill={badge} stroke="#e8eaec" strokeWidth={0.5} />
        ) : (
          <>
            <rect x={0.638} y={-0.102} width={0.116} height={0.205} rx={0.013} ry={0.018} fill="#1a1a1a" />
            <rect x={0.64} y={-0.1} width={0.113} height={0.199} rx={0.012} ry={0.016} fill="#ffd400" />
            <rect x={0.647} y={-0.091} width={0.099} height={0.182} rx={0.009} ry={0.013} fill="#151515" />
            <path d={TANGO_DEER} fill="#ffd400" />
          </>
        )}
        {/* the slots beside the hood's front with their silver edge, the yellow stripes along the shoulders */}
        <Mirrored>
          <path d={TANGO.vent} fill={vent} />
          <path d={TANGO.chrome} fill="#dfe4e8" />
          {!badge && (
            <>
              <path d={TANGO.stripeEdge} fill="#111" />
              <path d={TANGO.stripe} fill="#ffd400" />
            </>
          )}
        </Mirrored>
        {/* the console: the plate, the bezel with the stop button between the stickers, the display and keypad, the handle */}
        <path d={TANGO.plate} fill="#1c1f22" {...line} />
        <path d={TANGO.bezel} fill="#6d7479" {...line} />
        <path d={TANGO.bezelTop} fill="#a9afb4" />
        <g fill="#1b1d20">
          <rect x={-0.474} y={-0.396} width={0.244} height={0.268} rx={0.013} ry={0.018} />
          <rect x={-0.474} y={0.129} width={0.244} height={0.268} rx={0.013} ry={0.018} />
          <rect x={-0.474} y={-0.114} width={0.244} height={0.227} rx={0.013} ry={0.018} />
        </g>
        <g fill="#f4cf00">
          <rect x={-0.444} y={-0.381} width={0.181} height={0.24} rx={0.008} ry={0.01} />
          <rect x={-0.444} y={0.141} width={0.181} height={0.24} rx={0.008} ry={0.01} />
        </g>
        <path d={TANGO.warn} fill="none" stroke="#000" strokeWidth={0.5} />
        {stopButton({x: -0.454, y: -0.091, width: 0.206, height: 0.182, rx: 0.017, ry: 0.023}, {fill: `url(#${id}r)`, stroke: '#7d0d14', strokeWidth: 0.75}, emergency)}
        {stopWord(TANGO_FIT, -0.365, 0.055, 0.002)}
        <rect x={-0.839} y={-0.379} width={0.326} height={0.758} rx={0.021} ry={0.028} fill="#25282c" {...line} />
        <rect x={-0.735} y={-0.212} width={0.125} height={0.357} rx={0.008} ry={0.01} fill={`url(#${id}l)`} {...soft} />
        <g fill="#9aa0a5">
          <rect x={-0.639} y={-0.318} width={0.024} height={0.076} rx={0.006} ry={0.008} />
          <rect x={-0.681} y={-0.318} width={0.024} height={0.076} rx={0.006} ry={0.008} />
          <rect x={-0.723} y={-0.318} width={0.024} height={0.076} rx={0.006} ry={0.008} />
        </g>
        <ellipse cx={-0.672} cy={0.274} rx={0.075} ry={0.101} fill="#b5bbc0" {...soft} />
        <ellipse cx={-0.672} cy={0.274} rx={0.03} ry={0.04} fill="#8a9095" />
        <g fill="#b5bbc0">
          <rect x={-0.808} y={-0.307} width={0.04} height={0.082} rx={0.008} ry={0.01} />
          <rect x={-0.808} y={0.141} width={0.04} height={0.08} rx={0.008} ry={0.01} />
          <rect x={-0.808} y={0.251} width={0.04} height={0.096} rx={0.008} ry={0.01} />
        </g>
        <path d={TANGO.handle} fill="#121416" {...soft} />
        <path d={TANGO.lip} fill="#fff" fillOpacity={0.12} />
      </>
    );
  };

// a black NX60 with the Punisher skull on its front, traced from photos from above. Fin, scoop and wing are the left
// ones, the right ones are drawn mirrored. The skull is upright seen from the front, its teeth to the front
const NX_FIT = 41 / 61;
const NX60 = {
  skirt: both(
    [
      [0.997, 0], [0.995, -0.311], [0.929, -0.51], [0.86, -0.733], [0.792, -0.817], [0.723, -0.848], [0.608, -0.868],
      [0.449, -0.891], [0.312, -0.92], [0.175, -0.942], [0.038, -0.955], [-0.132, -0.967], [-0.296, -0.986],
      [-0.46, -0.996], [-0.597, -1.002], [-0.707, -0.996], [-0.803, -0.967], [-0.885, -0.875], [-0.953, -0.642],
      [-0.989, -0.35], [-1, 0],
    ],
  ),
  shell: both(
    [
      [0.995, 0], [0.992, -0.311], [0.929, -0.51], [0.86, -0.733], [0.792, -0.817], [0.723, -0.848], [0.608, -0.868],
      [0.449, -0.891], [0.312, -0.92], [0.175, -0.942], [0.038, -0.955], [-0.132, -0.967], [-0.296, -0.986],
      [-0.46, -0.996], [-0.597, -1], [-0.7, -0.99], [-0.782, -0.957], [-0.852, -0.879], [-0.899, -0.739],
      [-0.926, -0.486], [-0.94, 0],
    ],
  ),
  hood: both(
    [
      [0.992, 0], [0.99, -0.311], [0.973, -0.389], [0.841, -0.428], [0.704, -0.451], [0.533, -0.467], [0.327, -0.479],
      [0.197, -0.486], [0.197, 0],
    ],
  ),
  fin: outline(
    [
      [0.722, -0.739], [0.636, -0.786], [0.553, -0.8], [0.416, -0.794], [0.285, -0.776], [0.341, -0.642],
      [0.416, -0.549], [0.533, -0.51], [0.738, -0.533], [0.649, -0.576], [0.619, -0.623], [0.636, -0.681],
    ],
    [0, 4, 8],
  ),
  scoop: outline(
    [
      [0.722, -0.739], [0.636, -0.681], [0.619, -0.623], [0.649, -0.576], [0.738, -0.533], [0.704, -0.584],
      [0.674, -0.642], [0.69, -0.7],
    ],
    [0, 4],
  ),
  frame: both(
    [
      [0.652, 0], [0.648, -0.195], [0.622, -0.307], [0.575, -0.374], [0.523, -0.405], [0.416, -0.42], [0.293, -0.432],
      [0.244, -0.451], [0.192, -0.584], [0.118, -0.732], [0.033, -0.704], [-0.077, -0.673], [-0.268, -0.65],
      [-0.405, -0.623], [-0.455, -0.568], [-0.477, -0.467], [-0.488, -0.346], [-0.515, -0.323], [-0.614, -0.323],
      [-0.63, -0.292], [-0.633, 0],
    ],
    [16],
  ),
  wing: outline(
    [
      [0.195, -0.44], [0.156, -0.576], [0.104, -0.685], [0.005, -0.661], [-0.173, -0.634], [-0.364, -0.611],
      [-0.419, -0.568], [-0.436, -0.486], [-0.405, -0.432], [-0.132, -0.416], [0.115, -0.416],
    ],
  ),
  lid: both(
    [
      [0.622, 0], [0.616, -0.214], [0.581, -0.323], [0.512, -0.374], [0.416, -0.389], [0.279, -0.397], [0.115, -0.401],
      [-0.132, -0.397], [-0.364, -0.385], [-0.405, -0.342], [-0.408, 0],
    ],
  ),
  tomb: both(
    [
      [0.255, 0], [0.247, -0.156], [0.211, -0.253], [0.142, -0.307], [0.033, -0.323], [-0.132, -0.327], [-0.4, -0.327],
      [-0.403, 0],
    ],
  ),
  skull:
    both(
      [
        [0.642, 0], [0.648, -0.11], [0.664, -0.176], [0.692, -0.217], [0.728, -0.231], [0.765, -0.227], [0.799, -0.215],
        [0.818, -0.204], [0.829, -0.202], [0.843, -0.197], [0.852, -0.184], [0.855, -0.162], [0.855, -0.136],
        [0.851, -0.126], [0.847, -0.121], [0.85, -0.099], [0.86, -0.081], [0.871, -0.072], [0.937, -0.072],
        [0.942, -0.068], [0.942, -0.044], [0.937, -0.04], [0.873, -0.04], [0.873, -0.035], [0.94, -0.035],
        [0.944, -0.031], [0.944, -0.007], [0.94, -0.003], [0.873, -0.003], [0.873, 0],
      ],
      [13, 14, 17, 18, 21, 22, 23, 24, 27, 28],
    ) +
    outline(
      [
        [0.746, -0.195], [0.751, -0.147], [0.765, -0.088], [0.783, -0.044], [0.801, -0.018], [0.802, -0.074],
        [0.795, -0.132], [0.781, -0.176], [0.765, -0.191],
      ],
      [0, 4],
    ) +
    outline(
      [
        [0.746, 0.195], [0.751, 0.147], [0.765, 0.088], [0.783, 0.044], [0.801, 0.018], [0.802, 0.074], [0.795, 0.132],
        [0.781, 0.176], [0.765, 0.191],
      ],
      [0, 4],
    ) +
    outline([[0.818, -0.037], [0.81, -0.028], [0.812, -0.005], [0.84, -0.005]], [0, 1, 2, 3]) +
    outline([[0.818, 0.037], [0.81, 0.028], [0.812, 0.005], [0.84, 0.005]], [0, 1, 2, 3]),
};

function punisherNx60(id: string, {emergency = false}: Look) {
  return (
    <>
      <defs>
        {shade(id + 's', 'across', [
          [0, '#26282b'],
          [0.22, '#36383c'],
          [0.5, '#3d4044'],
          [0.78, '#36383c'],
          [1, '#26282b'],
        ])}
        {shade(id + 'h', 'across', [
          [0, '#3b3e42'],
          [0.5, '#4a4d52'],
          [1, '#3b3e42'],
        ])}
        {shade(id + 'f', 'along', [
          [0, '#55585e'],
          [1, '#36393d'],
        ])}
        {shade(id + 'l', 'along', [
          [0, '#4e5156'],
          [1, '#43464b'],
        ])}
        <linearGradient id={id + 'g'} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a3138" />
          <stop offset="1" stopColor="#121519" />
        </linearGradient>
        {shade(id + 'r', 'along', [
          [0, '#ee3049'],
          [1, '#c0152e'],
        ])}
        <radialGradient id={id + 'k'} cx="0.6" cy="0.4" r="0.7">
          <stop offset="0" stopColor="#74777c" />
          <stop offset="1" stopColor="#3a3d41" />
        </radialGradient>
      </defs>
      {/* the skirt all round */}
      <path d={NX60.skirt} fill="#17181a" {...lightEdge} />
      <path d={NX60.shell} fill={`url(#${id}s)`} {...line} />
      <path d={NX60.hood} fill={`url(#${id}h)`} {...soft} />
      {/* the skull, faded like the real one */}
      <path d={NX60.skull} fill="#dfe2e6" fillOpacity={0.4} fillRule="evenodd" />
      <Mirrored>
        <path d={NX60.fin} fill={`url(#${id}f)`} {...line} />
        <path d={NX60.scoop} fill="#0f1012" />
      </Mirrored>
      {/* the ridge round the back of the lid */}
      <path
        d="M0.088,-0.712C0.024,-0.702 -0.191,-0.675 -0.296,-0.65C-0.401,-0.625 -0.485,-0.607 -0.542,-0.564C-0.6,-0.52 -0.622,-0.483 -0.641,-0.389C-0.66,-0.295 -0.658,-0.13 -0.658,0C-0.658,0.13 -0.66,0.295 -0.641,0.389C-0.622,0.483 -0.6,0.52 -0.542,0.564C-0.485,0.607 -0.401,0.625 -0.296,0.65C-0.191,0.675 0.024,0.702 0.088,0.712"
        fill="none"
        stroke="#fff"
        strokeOpacity={0.16}
        strokeWidth={0.8}
      />
      {/* the lid in its dark frame, the wings beside it, the display window */}
      <path d={NX60.frame} fill="#121315" />
      {SIDES.map((s) => (
        <path key={s} transform={`scale(1 ${s})`} d={NX60.wing} fill="#3e4146" />
      ))}
      <path d={NX60.lid} fill={`url(#${id}l)`} />
      <path d={NX60.tomb} fill="#52565b" {...soft} />
      <rect x={-0.337} y={-0.274} width={0.248} height={0.549} rx={0.025} ry={0.035} fill={`url(#${id}g)`} {...line} />
      <path d="M-0.337,-0.214 L-0.089,-0.058 L-0.089,0.019 L-0.337,-0.136Z" fill="#fff" fillOpacity={0.07} />
      {/* the stop button in its well */}
      <rect x={-0.627} y={-0.319} width={0.238} height={0.638} rx={0.03} ry={0.043} fill="#18191b" />
      {stopButton({x: -0.604, y: -0.286, width: 0.195, height: 0.572, rx: 0.027, ry: 0.039}, {fill: `url(#${id}r)`, stroke: '#7d0d1d', strokeWidth: 0.75}, emergency)}
      {stopWord(NX_FIT, -0.552, 0.187)}
      {/* the knob at the back, the two sensors at the front */}
      <ellipse cx={-0.792} cy={0} rx={0.077} ry={0.109} fill="#1b1c1e" {...line} />
      <ellipse cx={-0.77} cy={0} rx={0.068} ry={0.097} fill={`url(#${id}k)`} />
      <ellipse cx={-0.751} cy={-0.027} rx={0.022} ry={0.031} fill="#fff" fillOpacity={0.25} />
      {SIDES.map((s) => (
        <rect key={s} x={0.958} y={s > 0 ? -0.051 : 0.008} width={0.026} height={0.043} rx={0.004} ry={0.006} fill="#ececec" />
      ))}
    </>
  );
}

// an Airseekers Tron from above, in mm: its parts where they were measured (lib/tronShape.ts), their looks from photos.
// x to the right of the middle, y back from the front of the bar. With fewer details when small, its emergency stop as a red ring around it
const TRON_SIZE = {width: 470, length: 715.5};
const TRON_FIT = TRON_SIZE.width / TRON_SIZE.length;
const TRON_ART = `matrix(0 ${2 / TRON_SIZE.width} ${-2 / TRON_SIZE.length} 0 1 0)`;
// both sides, drawn for the right one
const TRON_SIDES = ['', 'scale(-1 1)'];
// below this many pixels long the details don't show
const TRON_DETAIL_PX = 40;

const TRON_TREAD = 23.6;
const tronTread = (rows: number) =>
  Array.from({length: rows}, (_, i) => 500 + i * TRON_TREAD)
    .map((y, i) => `M167,${y}l19,3l14,6v7l-16,-5l-17,-2Z` + (i < rows - 1 ? `M229,${y + 11}l-19,3l-14,6v6l16,-4l17,-2Z` : ''))
    .join('');
const TRON = {
  body: 'M0,43H60L100,133L150,211L203,227L222,413L197,481L160,495V558H172V648H104V663H-104V648H-172V558H-160V495L-197,481L-222,413L-203,227L-150,211L-100,133L-60,43Z',
  bar: 'M-132,0H-62L-56,3H56L62,0H132Q140,0 146,4L215,50Q223,56 219,64Q216,71 208,68L140,38Q128,30 112,30H-112Q-128,30 -140,38L-208,68Q-216,71 -219,64Q-223,56 -215,50L-146,4Q-140,0 -132,0Z',
  barEdge: 'M-209,52L-143,8Q-138,5 -130,4.5H-64L-57,7.5H57L64,4.5H130Q138,5 143,8L209,52',
  // the handle in front and the step it goes around
  handle: 'M-52,22H52Q72,22 76,42L92,140H69L56,56Q54,46 44,46H-44Q-54,46 -56,56L-69,140H-92L-76,42Q-72,22 -52,22Z',
  step: 'M-62,34H62L74,140H-74Z',
  ribs: 'M-50,62H50M-52,72H52M-53,82H53M-54,92H54M-55,102H55M-56,112H56',
  // the frame around the lid, a handle at the back
  frame: 'M-98,168Q-96,150 -84,144H84Q96,150 98,168L108,300L110,640Q110,706 52,706H-52Q-110,706 -110,640L-108,300ZM-78,640Q-84,688 -46,688H46Q84,688 78,640Z',
  lid: 'M-80,151H80Q87,151 87,160L85,250Q85,265 86,290L88,560V606Q88,648 46,648H-46Q-88,648 -88,606V560L-86,290Q-85,265 -85,250L-87,160Q-87,151 -80,151Z',
  lights: 'M-67,562V590Q-67,622 -35,622H35Q67,622 67,590V562',
  // the lattice beside the lid and its openings
  lattice: 'M94,160L116,172Q122,175 127,180L200,232Q206,236 207,243L222,408Q223,415 220,421L201,474Q198,481 191,484L160,496L118,520L94,500Z',
  openings: 'M147,212L189,243Q194,247 195,253L206,352L166,300ZM160,316L207,404Q209,410 206,416L190,463Q187,470 180,468L149,474ZM121,205L153,276Q156,283 154,290L143,318L119,240ZM133,330L144,366L137,462L121,484L119,372Z',
  below: 'M156,232L186,254L195,326ZM166,344L197,406L183,452L159,458Z',
  latticeEdge: 'M118,176L199,234Q204,238 205,244L220,409Q221,415 218,421L199,473Q196,479 190,482L160,494',
  struts: 'M116,186L159,281Q162,288 159,296L148,322L152,480M159,293L212,392',
  // what the wheels sit on
  mounts: 'M84,126L118,103L150,108L156,146L138,190L92,196ZM104,566L140,572H176V634H140L104,640Z',
  tire: 'M178,491H216Q226,497 227,520V686Q226,709 216,715H178Q169,709 168,686V520Q169,497 178,491Z',
  tread: tronTread(9),
  rollingTread: tronTread(11),
  keys: 'M-22.5,404.5A5,5 0 1 0 -15.5,404.5M-19,402V407.5M-5.4,408a5.4,5.4 0 1 0 10.8,0a5.4,5.4 0 1 0 -10.8,0M-1.8,405.4L1.4,408L-1.8,410.6ZM2.6,405.4V410.6M13.6,407.2L19,402.6L24.4,407.2M15,406.6V413H23V406.6',
};

// a front wheel is a ring of rollers, each a barrel with rows of lugs
const roller = (long: number, wide: number, rows: number) => {
  const f = (v: number) => +v.toFixed(1);
  const [h, b, e] = [long / 2, wide / 2, wide * 0.27];
  const lugs = Array.from({length: rows}, (_, i) => {
    const at = -h + (long * (i + 0.5)) / rows;
    const half = b * (1 - 0.32 * (at / h) ** 2);
    return [[-0.82, -0.36], [-0.2, 0.26], [0.42, 0.84]].map(([from, to]) => `M${f(half * from)},${f(at)}H${f(half * to)}`).join('');
  });
  return {
    barrel: `M${f(-e)},${-h}H${f(e)}C${b},${f(-h * 0.62)} ${b},${f(h * 0.62)} ${f(e)},${h}H${f(-e)}C${-b},${f(h * 0.62)} ${-b},${f(-h * 0.62)} ${f(-e)},${-h}Z`,
    lugs: lugs.join(''),
    lug: f((long / rows) * 0.4),
  };
};
const TRON_WHEEL = 'translate(169 125) rotate(-26)';
const placed = (x: number, y: number, turn: number, shape: ReturnType<typeof roller>) => ({at: `translate(${x} ${y}) rotate(${turn})`, shape});
// the lower ones, then the three on top
const TRON_ROLLERS = {
  under: [placed(-15, -52, 16, roller(44, 27, 3)), placed(-19, 0, 0, roller(40, 27, 3)), placed(-15, 52, -16, roller(44, 27, 3))],
  over: [placed(1, -65, -15, roller(50, 38, 4)), placed(1, 65, 15, roller(50, 38, 4)), placed(8, 0, 0, roller(62, 43, 5))],
};
// one of those on top going round, and where they are on their way (x, y, turn): from the front to below at the back
const TRON_ROLLER = roller(58, 41, 5);
const TRON_ROUND = [
  [-7, -122, -32],
  [1, -65, -15],
  [8, 0, 0],
  [1, 65, 15],
  [-7, 122, 32],
] as const;

// a line as wide as its part, it scales with the drawing
const art = (stroke: string, width: number, opacity?: number) =>
  ({stroke, strokeWidth: width, strokeOpacity: opacity, strokeLinecap: 'round', strokeLinejoin: 'round', style: SCALING}) as const;
// a light edge so the dark mower shows on a dark map
const TRON_EDGE = {stroke: '#b4bbc2', strokeWidth: 0.6, strokeOpacity: 0.7} as const;

const tronSmall = (id: string, speed?: number) => (
  <>
    <path d={TRON.body} fill="#2b2f34" {...TRON_EDGE} />
    {TRON_SIDES.map((side) => (
      <g key={side} transform={side}>
        <path d="M94,160L124,176L205,234L222,413L197,481L118,518L94,500Z" fill="#525a62" />
        <path d="M150,226L187,250L199,345ZM158,328L202,408L184,464L152,474Z" fill="#111315" />
        <rect x={167} y={490} width={66} height={226} rx={17} fill="#1a1d20" {...TRON_EDGE} />
        {rolling(id + 't', <rect x={167} y={492} width={66} height={222} rx={17} />, '0 -52', speed, (more) => (
          <path d={`M172,528L228,542M172,580L228,594M172,632L228,646M172,684L228,698${more ? 'M172,736L228,750' : ''}`} {...art('#5a626a', 11)} />
        ))}
        <g transform={TRON_WHEEL}>
          <rect x={-24} y={-98} width={52} height={196} rx={24} fill="#1a1d20" {...TRON_EDGE} />
          {rolling(id + 'f', <rect x={-24} y={-96} width={52} height={192} rx={24} />, '0 -66', speed, (more) => (
            <path d={`M-17,-33H22M-17,33H22${more ? 'M-17,99H22' : ''}`} {...art('#6a727a', 12)} />
          ))}
        </g>
      </g>
    ))}
    <path d={TRON.handle} fill="#4a5159" />
    <path d={TRON.step} fill="#17191c" />
    <path d={TRON.bar} fill="#646c75" {...TRON_EDGE} />
    <path d={TRON.frame} fillRule="evenodd" fill="#3a4046" {...TRON_EDGE} />
    <path d={TRON.lid} fill="#e2e5e7" />
    <rect x={-50} y={130} width={100} height={98} rx={14} fill="#24282c" />
    <rect x={-44} y={304} width={88} height={58} rx={15} fill="#f0303b" />
  </>
);

// from one side to the other (across: x here) or from the front to the back (along: y)
const TRON_SHADES: [string, 'across' | 'along', Stop[]][] = [
  ['lid', 'across', [[0, '#8f959b'], [0.09, '#c3c8cc'], [0.32, '#e4e7e9'], [0.62, '#dde0e3'], [0.91, '#bcc1c6'], [1, '#868c92']]],
  ['ends', 'along', [[0, '#5b6268', 0.5], [0.1, '#5b6268', 0.12], [0.25, '#fff', 0.1], [0.85, '#6a7076', 0.04], [1, '#5b6268', 0.35]]],
  ['body', 'across', [[0, '#3b4046'], [0.35, '#24272b'], [0.65, '#24272b'], [1, '#3b4046']]],
  ['lattice', 'across', [[0, '#31363b'], [0.6, '#434950'], [1, '#565e66']]],
  ['frame', 'across', [[0, '#575e66'], [0.09, '#3a3f45'], [0.5, '#454b52'], [0.91, '#3a3f45'], [1, '#575e66']]],
  ['bar', 'along', [[0, '#6a727b'], [0.25, '#4d545b'], [1, '#363b41']]],
  ['camera', 'along', [[0, '#565d65'], [0.14, '#3c4248'], [0.84, '#2b2f34'], [1, '#191c1f']]],
  ['stop', 'along', [[0, '#ff5a60'], [0.5, '#ee2f3a'], [1, '#d31f2c']]],
  ['tire', 'across', [[0, '#0f1113'], [0.45, '#2d3135'], [1, '#0f1113']]],
  ['roller', 'across', [[0, '#121416'], [0.55, '#3a3f45'], [1, '#1a1d20']]],
  ['mount', 'along', [[0, '#2a2e33'], [0.4, '#555c64'], [1, '#1e2125']]],
];

function tronDetailed(id: string, speed?: number) {
  const paint = (name: string) => `url(#${id}${name})`;
  const drum = ({barrel, lugs, lug}: typeof TRON_ROLLER) => (
    <>
      <path d={barrel} fill={paint('roller')} {...art('#08090a', 1.4)} />
      <path d={lugs} fill="none" {...art('#646c75', lug, 0.6)} strokeLinecap="butt" />
    </>
  );
  const rollers = (list: typeof TRON_ROLLERS.over) =>
    list.map(({at, shape}) => (
      <g key={at} transform={at}>
        {drum(shape)}
      </g>
    ));
  // the rollers on top going round to the front, the last one coming up from below
  const turning = () => {
    const dur = pace(speed, 0.14);
    return TRON_ROUND.slice(1).map(([x, y, turn], i) => {
      const [nx, ny, next] = TRON_ROUND[i];
      return (
        <g key={y}>
          {move('translate', `${x} ${y};${nx} ${ny}`, dur)}
          <g>
            {move('rotate', `${turn};${next}`, dur)}
            {drum(TRON_ROLLER)}
          </g>
        </g>
      );
    });
  };
  return (
    <>
      <defs>
        {TRON_SHADES.map(([name, way, list]) => (
          <linearGradient key={name} id={id + name} x1="0" y1="0" x2={way === 'across' ? 1 : 0} y2={way === 'along' ? 1 : 0}>
            {stops(list)}
          </linearGradient>
        ))}
      </defs>
      <path d={TRON.body} fill={paint('body')} {...art('#8b939b', 2, 0.5)} />
      {/* the wheels and the lattice are under the handle, the bar and the lid's frame */}
      <path d={TRON.step} fill="#191b1e" />
      <path d={TRON.ribs} fill="none" {...art('#4a5057', 4)} />
      {TRON_SIDES.map((side) => (
        <g key={side} transform={side}>
          <path d={TRON.mounts} fill={paint('mount')} />
          <rect x={219} y={558} width={16} height={90} rx={6} fill="#3a3f45" />
          <path d={TRON.tire} fill={paint('tire')} {...art('#060708', 1.5)} />
          {rolling(id + 't', <path d={TRON.tire} />, `0 ${-TRON_TREAD}`, speed, (more) => (
            <path d={more ? TRON.rollingTread : TRON.tread} fill="#454b51" />
          ))}
          <path d="M198,493V713" {...art('#0b0c0d', 1.2, 0.6)} />
          <g transform={TRON_WHEEL}>
            {rollers(TRON_ROLLERS.under)}
            <ellipse cx={-9} cy={0} rx={20} ry={58} fill="#1b1e21" />
            <ellipse cx={-12} cy={0} rx={14} ry={42} fill="#33383e" />
            <path d="M-2,-78Q15,0 -2,78" fill="none" {...art('#565d65', 15)} />
            {driving(speed) ? clipped(id + 'f', <rect x={-40} y={-93} width={80} height={186} rx={26} />, turning()) : rollers(TRON_ROLLERS.over)}
          </g>
          <path d={TRON.openings} fill="#0c0e0f" />
          <path d={TRON.below} fill="#25292d" />
          <path d={TRON.lattice + TRON.openings} fillRule="evenodd" fill={paint('lattice')} />
          <path d={TRON.openings} fill="none" {...art('#0a0b0c', 2.6)} />
          <path d={TRON.latticeEdge} fill="none" {...art('#98a0a8', 2.2, 0.8)} />
          <path d={TRON.struts} fill="none" {...art('#7e868f', 2.4, 0.7)} />
        </g>
      ))}
      <path d={TRON.handle} fill={paint('bar')} {...art('#7d858e', 1.3)} />
      <path d={TRON.bar} fill={paint('bar')} {...art('#8d959e', 1.5)} />
      <path d={TRON.barEdge} fill="none" {...art('#b3bac1', 2, 0.7)} />
      <path d={TRON.frame} fillRule="evenodd" fill={paint('frame')} {...art('#798189', 1.5)} />
      <path d="M-64,657H64L58,675H-58Z" fill="#1d2023" />
      {/* the front with its two lights, the lid with its shadow on the frame */}
      <path d="M-76,150Q-76,127 -56,125H56Q76,127 76,150Z" fill="#1c1f22" {...art('#59616a', 1.4)} />
      <path d="M-79,152Q-79,134 -68,128M79,152Q79,134 68,128" fill="none" {...art('#eef1f3', 4)} />
      <path d={TRON.lid} transform="translate(0 4)" fill="#000" fillOpacity={0.4} />
      <path d={TRON.lid} fill={paint('lid')} />
      <path d={TRON.lid} fill={paint('ends')} {...art('#f4f6f7', 1.6, 0.75)} />
      {/* the cameras: one to each side, the box over them */}
      <rect x={-49} y={150} width={98} height={84} rx={14} fill="#3d444b" fillOpacity={0.22} />
      <rect x={-47} y={146} width={94} height={82} rx={12} fill="#22262a" fillOpacity={0.3} />
      <rect x={-51} y={158} width={102} height={32} rx={9} fill="#17191c" />
      <rect x={-45} y={136} width={90} height={86} rx={11} fill={paint('camera')} {...art('#6b737c', 1.3)} />
      <path d="M-36,141H36" {...art('#9aa2aa', 2, 0.7)} />
      <path d="M-38,211Q0,217 38,211" fill="none" {...art('#5a626a', 1.5)} />
      <rect x={-12} y={241} width={24} height={9.5} rx={4.7} fill="#15171a" />
      <path d="M-4.5,245.7h0M4.5,245.7h0" {...art('#dfe3e6', 4)} />
      <rect x={-36} y={315} width={72} height={42} rx={12} fill="#5a0f16" fillOpacity={0.75} />
      <rect x={-34.5} y={313.5} width={69} height={40} rx={11} fill={paint('stop')} {...art('#a31621', 1.2)} />
      <path d="M-26,316.5H26" {...art('#ffb3b6', 1.8, 0.8)} />
      <text y={341} textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize={20.5} fontWeight={700} letterSpacing={0.8} fill="#fff" fillOpacity={0.92}>
        STOP
      </text>
      <rect x={-30.5} y={397} width={61} height={22} rx={4.5} fill="#f7f8f9" {...art('#8d949b', 1.3)} />
      <path d="M-10,397.5V418.5M10,397.5V418.5" {...art('#a4abb2', 1.2)} />
      <path d={TRON.keys} fill="none" {...art('#555c64', 1.5)} />
      <path d={TRON.lights} fill="none" {...art('#8a9198', 8.5)} />
      <path d={TRON.lights} fill="none" {...art('#f3f5f7', 5.8)} />
      <text y={577} textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize={13.5} fontWeight={700} letterSpacing={1.1} fill="#43494f">
        <tspan fontWeight={400}>AIR</tspan>
        SEEKERS
      </text>
    </>
  );
}

const airseekersTron = (id: string, {emergency = false, speed, px = Infinity}: Look) => (
  <>
    <g transform={TRON_ART}>{(px < TRON_DETAIL_PX ? tronSmall : tronDetailed)(id, speed)}</g>
    {emergency && <ellipse rx={1.08} ry={1.08} fill="none" stroke="var(--error)" strokeOpacity={0.7} strokeWidth={2.5} />}
  </>
);

// a stock NX60i to NX100i, the same body as the Punisher's in its own colors: black on an orange skirt, the orange lid with
// the silver plate in front, the silver fins with the ultrasonic sensors, the charging ports at the very front
const NX_STOCK = {
  shell: both(
    [
      [0.995, 0], [0.992, -0.311], [0.929, -0.51], [0.86, -0.715], [0.792, -0.782], [0.723, -0.803], [0.608, -0.82],
      [0.449, -0.843], [0.312, -0.872], [0.175, -0.893], [0.038, -0.907], [-0.132, -0.923], [-0.26, -0.945],
      [-0.36, -0.985], [-0.46, -0.996], [-0.597, -1], [-0.7, -0.99], [-0.782, -0.957], [-0.852, -0.879], [-0.899, -0.739],
      [-0.926, -0.486], [-0.94, 0],
    ],
  ),
  scoop: outline(
    [
      [0.72, -0.725], [0.63, -0.71], [0.578, -0.66], [0.575, -0.6], [0.62, -0.56], [0.735, -0.54], [0.715, -0.6], [0.705, -0.66],
    ],
    [0, 5],
  ),
  front: both([[0.998, 0], [0.996, -0.311], [0.93, -0.51], [0.862, -0.733], [0.8, -0.81], [0.74, -0.6], [0.74, 0]], [4, 5]),
  back: both(
    [
      [-0.3, 0], [-0.3, -0.988], [-0.46, -0.998], [-0.597, -1.003], [-0.707, -0.998], [-0.803, -0.969], [-0.885, -0.877],
      [-0.953, -0.642], [-0.99, -0.35], [-1, 0],
    ],
    [1],
  ),
  plate: both(
    [
      [0.622, 0], [0.616, -0.214], [0.581, -0.323], [0.512, -0.374], [0.416, -0.389], [0.36, -0.393], [0.318, -0.26],
      [0.3, 0],
    ],
    [5],
  ),
};

function yardForceNx(id: string, {emergency = false}: Look) {
  return (
    <>
      <defs>
        {shade(id + 's', 'across', [
          [0, '#1c1e20'],
          [0.2, '#303336'],
          [0.5, '#3c3f43'],
          [0.8, '#303336'],
          [1, '#1c1e20'],
        ])}
        {shade(id + 'h', 'along', [
          [0, '#2b2d30'],
          [0.5, '#4a4e53'],
          [1, '#3a3d41'],
        ])}
        {shade(id + 'l', 'along', [
          [0, '#ff8a3c'],
          [0.45, '#ff6a1a'],
          [1, '#f0560c'],
        ])}
        {shade(id + 'p', 'along', [
          [0, '#8f969c'],
          [0.4, '#f4f6f8'],
          [1, '#b9c0c6'],
        ])}
        {shade(id + 'g', 'along', [
          [0, '#3a424a'],
          [1, '#14181c'],
        ])}
        {shade(id + 'r', 'along', [
          [0, '#ff4a4a'],
          [1, '#cc1424'],
        ])}
      </defs>
      <path d={NX60.skirt} fill="#ff6a1a" {...line} />
      <path d={NX_STOCK.front} fill="#1a1b1d" {...lightEdge} />
      <path d={NX_STOCK.back} fill="#1a1b1d" {...lightEdge} />
      <path d={NX_STOCK.shell} fill={`url(#${id}s)`} {...line} />
      <path d={NX60.hood} fill={`url(#${id}h)`} {...soft} />
      {/* the creases of the shell beside the lid */}
      <Mirrored fill="none" stroke="#fff" strokeWidth={0.8}>
        <path d="M0.27,-0.8C0,-0.83 -0.35,-0.88 -0.55,-0.88C-0.75,-0.88 -0.84,-0.76 -0.87,-0.5" strokeOpacity={0.2} />
        <path d="M0.95,-0.33C0.88,-0.4 0.78,-0.43 0.7,-0.445" strokeOpacity={0.3} />
      </Mirrored>
      {/* the charging ports */}
      <Mirrored>
        <rect x={0.905} y={-0.335} width={0.082} height={0.285} rx={0.02} ry={0.03} fill="#ff6a1a" />
        <rect x={0.925} y={-0.3} width={0.03} height={0.215} rx={0.01} ry={0.015} fill="#3a1703" />
      </Mirrored>
      <rect x={0.8} y={-0.055} width={0.03} height={0.11} rx={0.008} ry={0.012} fill="#0e0f10" />
      {/* the fins and the sensors in them */}
      <Mirrored>
        <path d={NX60.fin} fill={`url(#${id}p)`} {...line} />
        <path d={NX_STOCK.scoop} fill="#0f1012" />
        <ellipse cx={0.655} cy={-0.625} rx={0.034} ry={0.05} fill="#3a3e43" stroke="#6d7379" strokeWidth={0.5} />
      </Mirrored>
      <path d={NX60.frame} fill="#0f1012" />
      <Mirrored>
        <path d={NX60.wing} fill="#e2520d" />
        <path d="M0.156,-0.576C0.104,-0.66 0.005,-0.645 -0.173,-0.618C-0.3,-0.6 -0.4,-0.59 -0.42,-0.5" fill="none" stroke="#ffb27a" strokeOpacity={0.8} strokeWidth={0.8} />
      </Mirrored>
      <path d={NX60.lid} fill={`url(#${id}l)`} />
      <path d={NX60.tomb} fill="#ff7a2c" stroke="#a83600" strokeWidth={0.6} strokeOpacity={0.6} />
      <path d={NX_STOCK.plate} fill={`url(#${id}p)`} {...soft} />
      <path d="M0.55,-0.255L0.47,-0.265V0.265L0.55,0.255Z" fill="#fff" fillOpacity={0.25} />
      <rect x={0.43} y={-0.2} width={0.035} height={0.4} rx={0.012} ry={0.018} fill="#33383d" fillOpacity={0.75} />
      <rect x={-0.337} y={-0.274} width={0.248} height={0.549} rx={0.025} ry={0.035} fill={`url(#${id}g)`} {...line} />
      <path d="M-0.337,-0.214 L-0.089,-0.058 L-0.089,0.019 L-0.337,-0.136Z" fill="#fff" fillOpacity={0.12} />
      <rect x={-0.627} y={-0.319} width={0.238} height={0.638} rx={0.03} ry={0.043} fill="#18191b" />
      {stopButton({x: -0.612, y: -0.295, width: 0.21, height: 0.59, rx: 0.03, ry: 0.043}, {fill: `url(#${id}r)`, stroke: '#7d0d1d', strokeWidth: 0.75}, emergency)}
      {stopWord(NX_FIT, -0.556, 0.195)}
    </>
  );
}

// an SA650 from above, from photos: the round arches over the rear wheels stand off the body, which widens to the bumper in
// front, the orange lid with the stop button, the display and the grip, the orange nose with its two ports
const SA650_FIT = 39 / 57;
const SA650 = {
  bumper: both(
    [
      [1, 0], [0.995, -0.5], [0.972, -0.74], [0.91, -0.88], [0.79, -0.94], [0.6, -0.95], [0.3, -0.92], [0.05, -0.87],
      [-0.2, -0.8], [-0.2, 0],
    ],
    [8],
  ),
  body: both(
    [
      [0.945, 0], [0.94, -0.48], [0.912, -0.7], [0.835, -0.825], [0.7, -0.87], [0.5, -0.86], [0.25, -0.815], [0, -0.75],
      [-0.3, -0.66], [-0.7, -0.58], [-0.92, -0.53], [-0.985, -0.4], [-1, 0],
    ],
  ),
  arch: outline(
    [
      [-0.88, -0.5], [-0.975, -0.62], [-0.99, -0.78], [-0.93, -0.905], [-0.76, -0.955], [-0.5, -0.945], [-0.28, -0.89],
      [-0.11, -0.83], [-0.01, -0.765], [0.03, -0.69], [0, -0.63], [-0.12, -0.59], [-0.3, -0.57],
    ],
    [0, 12],
  ),
  lid: both(
    [
      [0.385, 0], [0.38, -0.31], [0.2, -0.485], [0.05, -0.5], [-0.12, -0.46], [-0.42, -0.36], [-0.86, -0.34], [-0.905, -0.29],
      [-0.91, 0],
    ],
    [1, 2, 6, 7],
  ),
  lidTop: both(
    [
      [0.35, 0], [0.345, -0.27], [0.19, -0.42], [0.05, -0.435], [-0.12, -0.4], [-0.42, -0.31], [-0.85, -0.295], [-0.875, -0.26],
      [-0.88, 0],
    ],
    [1, 2, 6, 7],
  ),
  grip: both([[0.21, 0], [0.205, -0.31], [0.17, -0.34], [-0.13, -0.265], [-0.155, -0.235], [-0.155, 0]], [1, 2, 3, 4]),
  nose: both([[0.955, 0], [0.95, -0.42], [0.905, -0.66], [0.73, -0.47], [0.6, -0.31], [0.585, 0]], [2, 3, 4]),
};

function sa650(id: string, {emergency = false, speed}: Look) {
  return (
    <>
      <defs>
        {shade(id + 's', 'across', [
          [0, '#222427'],
          [0.25, '#383b40'],
          [0.5, '#484c52'],
          [0.75, '#383b40'],
          [1, '#222427'],
        ])}
        {shade(id + 'a', 'across', [
          [0, '#26282b'],
          [0.35, '#54585e'],
          [1, '#2b2e32'],
        ])}
        {shade(id + 'l', 'along', [
          [0, '#ffa04a'],
          [0.5, '#ff8420'],
          [1, '#f47410'],
        ])}
        {shade(id + 'g', 'along', [
          [0, '#3d454e'],
          [1, '#14181c'],
        ])}
        {shade(id + 'r', 'along', [
          [0, '#ff4a4a'],
          [1, '#c81426'],
        ])}
      </defs>
      <Mirrored>
        <rect x={-0.87} y={-1} width={0.62} height={0.3} rx={0.05} ry={0.07} fill="#c3c9ce" {...line} />
        {rolling(id + 't', <rect x={-0.85} y={-1} width={0.58} height={0.2} />, '0.1 0', speed, (more) => (
          <path d={`${more ? 'M-0.9,-1V-0.95' : ''}M-0.8,-1V-0.95M-0.7,-1V-0.95M-0.6,-1V-0.95M-0.5,-1V-0.95M-0.4,-1V-0.95M-0.3${more ? '' : '1'},-1V-0.95`} stroke="#50555b" strokeWidth={0.8} />
        ))}
      </Mirrored>
      <path d={SA650.bumper} fill="#17191b" {...lightEdge} />
      <path d="M0.12,-0.85C0.3,-0.885 0.45,-0.91 0.62,-0.915L0.79,-0.905C0.92,-0.86 0.965,-0.7 0.972,-0.5V0.5C0.965,0.7 0.92,0.86 0.79,0.905L0.62,0.915C0.45,0.91 0.3,0.885 0.12,0.85" fill="none" stroke="#5b6067" strokeWidth={0.7} />
      <path d={SA650.body} fill={`url(#${id}s)`} {...line} />
      <Mirrored>
        <path d={SA650.arch} fill={`url(#${id}a)`} {...line} />
        <path d="M-0.93,-0.72C-0.92,-0.84 -0.86,-0.89 -0.74,-0.9C-0.55,-0.91 -0.33,-0.87 -0.1,-0.76" fill="none" stroke="#fff" strokeOpacity={0.3} strokeWidth={0.8} />
        {/* the creases from the nose back along the lid */}
        <path d="M0.885,-0.73L0.7,-0.6L0.53,-0.4M0.7,-0.6C0.5,-0.72 0.2,-0.66 0,-0.6C-0.2,-0.54 -0.5,-0.45 -0.86,-0.42" fill="none" stroke="#fff" strokeOpacity={0.22} strokeWidth={0.8} />
      </Mirrored>
      <path d={SA650.lid} fill="#d85f08" stroke="#000" strokeWidth={0.9} strokeOpacity={0.75} />
      <path d={SA650.lidTop} fill={`url(#${id}l)`} />
      <path d={SA650.grip} fill="#ffb066" stroke="#c85a06" strokeWidth={0.7} strokeOpacity={0.8} />
      <path d="M0.205,-0.31L0.17,-0.34L-0.13,-0.265L-0.155,-0.235V0.235L-0.13,0.265L0.17,0.34L0.205,0.31L0.14,0.27L-0.1,0.21V-0.21L0.14,-0.27Z" fill="#e86f0e" />
      <rect x={-0.55} y={-0.255} width={0.24} height={0.51} rx={0.02} ry={0.03} fill={`url(#${id}g)`} {...line} />
      <path d="M-0.55,-0.2 L-0.31,-0.05 L-0.31,0.03 L-0.55,-0.12Z" fill="#fff" fillOpacity={0.14} />
      {stopButton({x: -0.835, y: -0.275, width: 0.21, height: 0.55, rx: 0.025, ry: 0.036}, {fill: `url(#${id}r)`, stroke: '#7d0d1d', strokeWidth: 0.75}, emergency)}
      {stopWord(SA650_FIT, -0.78, 0.187)}
      <path d={SA650.nose} fill={`url(#${id}l)`} stroke="#000" strokeWidth={0.75} strokeOpacity={0.7} />
      <path d="M0.79,-0.26H0.74V0.26H0.79" fill="none" stroke="#c85a06" strokeWidth={0.7} strokeOpacity={0.7} />
      <rect x={0.675} y={-0.21} width={0.035} height={0.42} rx={0.012} ry={0.018} fill="#2b2f33" fillOpacity={0.75} />
      {SIDES.map((s) => (
        <rect key={s} x={0.835} y={s > 0 ? 0.17 : -0.45} width={0.06} height={0.28} rx={0.014} ry={0.02} fill="#241003" />
      ))}
    </>
  );
}

const MODELS: MowerIcon[] = [
  {
    key: 'yf500',
    label: 'YardForce Classic 500',
    fit: C500_FIT,
    // a Classic 500B (57 x 42.5 cm) from above: the shell with its creases, the height knob, the keypad and the stop button
    // at the back, under it the base with the bumper and the fenders over the rear wheels
    draw: fromAbove(classic500),
  },
  {
    key: 'sa650',
    label: 'YardForce SA650',
    fit: SA650_FIT,
    draw: fromAbove(sa650),
  },
  {
    key: 'nx100',
    label: 'YardForce NX100',
    fit: NX_FIT,
    draw: fromAbove(yardForceNx),
  },
  {
    key: 'jd-tango',
    label: 'John Deere Tango E5',
    fit: TANGO_FIT,
    draw: fromAbove(tango('deere')),
  },
  {
    key: 'sabo-mowit',
    label: 'SABO MOWiT 500F',
    fit: TANGO_FIT,
    draw: fromAbove(tango('red')),
  },
  {
    key: 'sabo-mowit-2',
    label: 'SABO MOWiT 500F Series II',
    fit: TANGO_FIT,
    draw: fromAbove(tango('anthracite')),
  },
  {
    key: 'tron',
    label: 'Airseekers Tron',
    fit: TRON_FIT,
    draw: fromAbove(airseekersTron),
  },
  {
    key: 'punisher',
    label: 'NX60 Punisher',
    fit: NX_FIT,
    draw: fromAbove(punisherNx60),
  },
];

// the gardener's straw hat with its band
const HAT = (
  <>
    <path d="M-0.62,-0.8 Q-0.6,-1.04 -0.43,-1.02 Q-0.26,-1.04 -0.24,-0.8 Z" fill="#dcb970" />
    <path d="M-0.62,-0.8 Q-0.6,-1.04 -0.43,-1.02 Q-0.53,-0.96 -0.53,-0.8 Z" fill="#000" fillOpacity={0.12} />
    <path d="M-0.622,-0.79 L-0.612,-0.87 H-0.248 L-0.238,-0.79 Z" fill="#8d3b2f" />
    <path d="M-0.72,-0.79 H-0.14 Q-0.1,-0.77 -0.14,-0.745 Q-0.43,-0.72 -0.72,-0.745 Q-0.76,-0.77 -0.72,-0.79 Z" fill="#c9a45c" />
  </>
);

export const MOWER_ICONS: MowerIcon[] = [
  {key: 'triangle', label: 'Arrowhead', draw: signs.arrowhead},
  {key: 'arrow', label: 'Arrow', draw: signs.arrow},
  {key: 'robot', label: 'Mower', draw: signs.robot},
  {key: 'dot', label: 'Dot', draw: signs.mowerDot},
  {key: 'chomper', label: 'Chomper', draw: signs.chomper},
  {key: 'rocket', label: 'Rocket', draw: signs.rocket},
  {key: 'sheep', label: 'Sheep', side: true, upright: true, draw: animals.sheep},
  {key: 'hedgehog', label: 'Hedgehog', side: true, upright: true, draw: animals.hedgehog},
  {
    key: 'gardener',
    label: 'Gardener',
    side: true,
    upright: true,
    // the middle of the push mower sits on the mower's position, the man walks behind it
    draw: halting(({speed = 0, emergency, blades}) => {
      const walking = speed > 0.08;
      return (
        <g transform="scale(0.8) translate(-0.65 -0.46)">
          {pushMower(speed)}
          {blades && walking && BOX_CLIPPINGS}
          {emergency ? (
            // emergency stop: he lies next to it, holding his knee and rocking with the pain
            <g transform="translate(-0.3 0.11) scale(0.85)">
              <g>
                <animateTransform attributeName="transform" type="rotate" values="-3 -0.4 0.7;3 -0.4 0.7;-3 -0.4 0.7" dur="1.2s" repeatCount="indefinite" />
                <path d="M-0.2,0.58 L0.14,0.6 L0.15,0.72 L-0.2,0.7 Z" fill="#141414" />
                <path d="M0.1,0.58 L0.22,0.59 Q0.27,0.66 0.24,0.73 L0.12,0.72 Z" fill="#5d4037" />
                <path d="M-0.2,0.5 L-0.1,0.44 L0.02,0.18 L0.12,0.22 L0.12,0.56 L0.02,0.56 L0.03,0.34 L-0.08,0.62 L-0.2,0.64 Z" fill="#141414" />
                <path d="M0.0,0.5 L0.13,0.5 Q0.18,0.56 0.14,0.62 L0.0,0.6 Z" fill="#5d4037" />
                <path d="M-0.72,0.44 Q-0.75,0.72 -0.68,0.72 L-0.18,0.72 L-0.16,0.46 Z" fill="#43a047" />
                <path d="M-0.725,0.6 Q-0.73,0.72 -0.68,0.72 L-0.18,0.72 L-0.17,0.62 Z" fill="#000" fillOpacity={0.2} />
                <path d="M-0.23,0.455 H-0.155 L-0.17,0.725 H-0.24 Z" fill="#4e342e" />
                <path d="M-0.5,0.46 L-0.44,0.4 L0.02,0.22 L0.04,0.3 Z" fill="#43a047" />
                <circle cx={0.04} cy={0.25} r={0.07} fill="#f1c27d" />
                <circle cx={-0.88} cy={0.56} r={0.16} fill="#f1c27d" />
                <path d="M-0.87,0.4 Q-0.835,0.345 -0.8,0.41 Z" fill="#f1c27d" />
                <path d="M-0.94,0.71 Q-0.8,0.74 -0.74,0.65 Q-0.8,0.6 -0.9,0.63 Z" fill="#6d4c33" />
                <path d="M-0.89,0.47 l0.05,0.03 l-0.05,0.03 M-0.77,0.43 q0.03,0.03 0.03,0.07" stroke="#2b1d12" strokeWidth={0.022} fill="none" strokeLinecap="round" style={SCALING} />
                <path d="M-0.94,0.4 Q-1.12,0.5 -1.08,0.72 L-1.02,0.74 L-1.0,0.42 Z" fill="#dcb970" />
                <path d="M-1.03,0.4 Q-0.97,0.39 -0.96,0.45 L-0.99,0.76 Q-1.03,0.79 -1.05,0.75 Z" fill="#c9a45c" />
              </g>
              <path
                d="M0.12,0.02 L0.2,-0.1 M0.24,0.12 L0.38,0.06 M0.0,0.0 L-0.02,-0.14"
                stroke="#ff5252"
                strokeWidth={0.05}
                strokeLinecap="round"
                style={SCALING}
              >
                <animate attributeName="opacity" values="1;0.2;1" dur="0.6s" repeatCount="indefinite" />
              </path>
            </g>
          ) : (
            // the man pushing it. walking he bobs along with his steps and now and then wipes the sweat off his
            // forehead, standing he lifts his hat now and then
            <>
              <g transform="translate(-0.45 0.12)">
                {leg(22, walking ? speed : 0)}
                {leg(-22, walking ? speed : 0)}
              </g>
              <g>
                {walking && (
                  <animateTransform
                    attributeName="transform"
                    type="translate"
                    values="0 0;0 -0.035;0 0"
                    dur={`${(stepDur(speed) / 2).toFixed(2)}s`}
                    repeatCount="indefinite"
                  />
                )}
                <path d="M-0.51,-0.62 H-0.37 V-0.46 H-0.51 Z" fill="#dba766" />
                <path d="M-0.52,-0.53 Q-0.63,-0.5 -0.64,-0.34 L-0.625,0.17 H-0.275 L-0.27,-0.34 Q-0.28,-0.5 -0.37,-0.53 Q-0.44,-0.47 -0.52,-0.53 Z" fill="#43a047" />
                <path d="M-0.52,-0.53 Q-0.63,-0.5 -0.64,-0.34 L-0.625,0.17 H-0.53 Q-0.575,-0.2 -0.52,-0.53 Z" fill="#000" fillOpacity={0.2} />
                <path d="M-0.55,-0.52 L-0.52,-0.55 Q-0.44,-0.46 -0.36,-0.55 L-0.33,-0.52 L-0.43,-0.42 Z" fill="#66bb6a" />
                <path d="M-0.625,0.1 H-0.275 V0.18 H-0.625 Z" fill="#4e342e" />
                <path d="M-0.35,0.105 H-0.29 V0.175 H-0.35 Z" fill="#ffd54f" />
                <path d="M-0.52,-0.4 Q-0.5,-0.52 -0.38,-0.47 L-0.06,-0.2 L-0.13,-0.1 L-0.46,-0.28 Q-0.52,-0.32 -0.52,-0.4 Z" fill="#4caf50" />
                <path d="M-0.5,-0.32 L-0.13,-0.1 L-0.115,-0.12 L-0.47,-0.35 Z" fill="#1b5e20" fillOpacity={0.6} />
                <circle cx={-0.06} cy={-0.14} r={0.075} fill="#f1c27d" />
                <circle cx={-0.43} cy={-0.72} r={0.17} fill="#f1c27d" />
                <path d="M-0.27,-0.74 Q-0.215,-0.7 -0.265,-0.665 Z" fill="#f1c27d" />
                <path d="M-0.595,-0.77 Q-0.62,-0.64 -0.53,-0.59 Q-0.49,-0.64 -0.51,-0.74 Z" fill="#6d4c33" />
                <ellipse cx={-0.475} cy={-0.695} rx={0.03} ry={0.04} fill="#dba766" />
                <circle cx={-0.33} cy={-0.705} r={0.019} fill="#2b1d12" />
                <path d="M-0.36,-0.625 Q-0.32,-0.6 -0.285,-0.625" stroke="#8d4b2a" strokeWidth={0.022} fill="none" strokeLinecap="round" style={SCALING} />
                <g>
                  {!walking && (
                    <animateTransform
                      attributeName="transform"
                      type="translate"
                      values="0 0;0 0;0 -0.16;0 -0.16;0 0;0 0"
                      keyTimes="0;0.8;0.84;0.92;0.96;1"
                      dur="7s"
                      repeatCount="indefinite"
                    />
                  )}
                  {HAT}
                </g>
                {walking && (
                  <>
                    <path d="M-0.27,-0.66 Q-0.22,-0.58 -0.27,-0.55 Q-0.32,-0.58 -0.27,-0.66 Z" fill="#81d4fa" opacity={0}>
                      <animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;0.76;0.78;0.86;0.9;1" dur="9s" repeatCount="indefinite" />
                      <animateTransform attributeName="transform" type="translate" values="0 0;0 0;0 0.25;0 0.25" keyTimes="0;0.8;0.9;1" dur="9s" repeatCount="indefinite" />
                    </path>
                    <g opacity={0}>
                      <path d="M-0.44,-0.5 L-0.36,-0.5 L-0.16,-0.4 L-0.24,-0.74 L-0.3,-0.72 L-0.24,-0.47 L-0.42,-0.4 Z" fill="#388e3c" />
                      <circle cx={-0.27} cy={-0.75} r={0.07} fill="#f1c27d" />
                      <animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;0.8;0.81;0.95;0.96;1" dur="9s" repeatCount="indefinite" />
                      <animateTransform
                        attributeName="transform"
                        type="rotate"
                        values="0 -0.2 -0.42;0 -0.2 -0.42;-14 -0.2 -0.42;10 -0.2 -0.42;-14 -0.2 -0.42;10 -0.2 -0.42;0 -0.2 -0.42"
                        keyTimes="0;0.82;0.85;0.88;0.91;0.94;1"
                        dur="9s"
                        repeatCount="indefinite"
                      />
                    </g>
                  </>
                )}
              </g>
            </>
          )}
        </g>
      );
    }),
  },
  {
    key: 'openmower',
    label: 'OpenMower',
    side: true,
    draw: ({speed = 0, emergency = false, blades = false} = {}) => (
      // like the logo: black lines between the parts, a black edge and a white one around it so it shows on any map.
      // the edges grow with the icon (the map draws lines at a fixed width otherwise). driving, the wheel turns as fast
      // as the mower goes, with the blade on grass flies out behind it, on an emergency stop it shakes and the lines
      // flash red
      <g transform="scale(-0.0042 0.0042) translate(-269 -136)" strokeLinejoin="round">
        <g>
          {emergency && (
            <animateTransform attributeName="transform" type="translate" values="0 0;9 -3;-9 3;6 0;0 0" dur="0.35s" repeatCount="indefinite" />
          )}
          {OPENMOWER_EDGE.map((p, i) => wheel(i, speed, <path transform={p.transform} d={p.d} fill="none" stroke="#fff" strokeWidth={26} style={SCALING} />, `w${i}`))}
          {OPENMOWER_PATHS.map((p, i) =>
            wheel(
              i,
              speed,
              <path transform={p.transform} d={p.d} fill="#000" stroke="#000" strokeWidth={16} style={SCALING}>
                {emergency && (
                  <>
                    <animate attributeName="fill" values="#000;#e53935;#000" dur="0.8s" repeatCount="indefinite" />
                    <animate attributeName="stroke" values="#000;#e53935;#000" dur="0.8s" repeatCount="indefinite" />
                  </>
                )}
              </path>,
              `b${i}`,
            ),
          )}
          {OPENMOWER_PATHS.map((p, i) => wheel(i, speed, <path transform={p.transform} d={p.d} fill="var(--c-mower)" />, `c${i}`))}
          {blades && !emergency && driving(speed) && CLIPPINGS}
        </g>
      </g>
    ),
  },
  ...MODELS,
];

// the YardForce station of the NX models from above, measured on one: the plate 37 cm wide at the front, flaring to
// 45.8 at the back, the U of rails 4.3 cm wide the wheels run in, the studded fields for the wheels at the back and the
// tower at the front under its 20 x 15 cm cap, which reaches over the contacts. In units of half its length, the tower
// at +x
const YF_PLATE = both(
  [
    [0.984, 0], [0.984, -0.532], [0.965, -0.581], [0.919, -0.597], [0.165, -0.597], [-0.303, -0.739], [-0.939, -0.739],
    [-0.984, -0.726], [-1, -0.677], [-1, 0],
  ],
  [0, 1, 3, 4, 5, 6, 8, 9],
);
const YF_RAILS = both(
  [
    [0.758, 0], [0.758, -0.489], [0.739, -0.535], [0.694, -0.553], [0.165, -0.553], [-0.303, -0.694], [-0.332, -0.665],
    [-0.323, -0.568], [-0.3, -0.555], [0.142, -0.415], [0.671, -0.415], [0.706, -0.4], [0.719, -0.365], [0.719, 0],
  ],
  [0, 1, 3, 4, 5, 8, 9, 10, 12, 13],
);
const YF_RAIL_TOP = outline(
  [
    [0.681, -0.535], [0.174, -0.535], [-0.29, -0.674], [-0.3, -0.635], [0.152, -0.5], [0.681, -0.5],
  ],
  [0, 1, 2, 3, 4, 5],
);
// the studs for the wheels, both sides
const YF_STUDS = [1, -1]
  .flatMap((s) =>
    Array.from({length: 12 * 13}, (_, i) => {
      const x = -0.355 - Math.floor(i / 13) * 0.055;
      const y = s * (0.213 + (i % 13) * 0.04);
      return `M${(x - 0.008).toFixed(3)},${(y - 0.008).toFixed(3)}h0.016v0.016h-0.016z`;
    }),
  )
  .join('');

export const YF_STATION = {length: 0.62, width: 0.46, pins: 0.09, hood: true}; // m, the contacts this far behind the cap's front

// the station's green light, going on and off slowly while the mower is on its way. round on a station of that size
const lamp = (x: number, y: number, {length, width}: {length: number; width: number}) => (
  <g transform={`translate(${x} ${y}) scale(1 ${+(length / width).toFixed(3)})`}>
    <circle r={0.1} fill="#7dff8a" opacity={0.2}>
      {loop('opacity', '0.1;0.55;0.1', 1.8)}
      {loop('r', '0.05;0.13;0.05', 1.8)}
    </circle>
    <circle r={0.04} fill="#1d5a24" />
    <circle r={0.04} fill="#a8ffb0">{loop('opacity', '0.15;1;0.15', 1.8)}</circle>
  </g>
);

// the station with a cap on its tower: the plate, the U of rails, the studs, the holes for the pegs, then the cap, its
// back edge sloping down over the contacts
const yfStation = (cap: (id: string) => React.ReactNode, {awaited = false, layer}: DockLook = {}) => (
  <Shaded
    draw={(id) => (
      <>
        <defs>
          {shade(id + 'b', 'along', [
            [0, '#3a3d41'],
            [0.5, '#2a2c2f'],
            [1, '#34373b'],
          ])}
          {shade(id + 'r', 'along', [
            [0, '#5b6067'],
            [1, '#44484d'],
          ])}
        </defs>
        {layer !== 'hood' && (
          <>
            <path d={YF_PLATE} fill={`url(#${id}b)`} {...lightEdge} />
            <path d={YF_PLATE} transform="scale(0.976 0.966)" fill="none" stroke="#fff" strokeOpacity={0.16} strokeWidth={0.7} />
            {/* the fields for the wheels sunk in a little */}
            {SIDES.map((s) => (
              <rect key={s} x={-0.985} y={s > 0 ? 0.185 : -0.721} width={0.66} height={0.536} rx={0.03} fill="#1d1f21" />
            ))}
            <path d={YF_STUDS} fill="#565b61" />
            <path d={YF_RAILS} fill="#17181a" stroke="#000" strokeWidth={0.5} />
            <Mirrored>
              <path d="M0.694,-0.547L0.165,-0.547L-0.303,-0.686L-0.326,-0.66L-0.317,-0.572L0.142,-0.427H0.68L0.735,-0.47V-0.52Z" fill={`url(#${id}r)`} />
              <path d={YF_RAIL_TOP} fill="#7b8188" fillOpacity={0.55} />
            </Mirrored>
            <g fill="#0d0d0d" stroke="#63686e" strokeWidth={0.4}>
              <circle cx={0.668} cy={-0.361} r={0.018} />
              <circle cx={0.668} cy={0.361} r={0.018} />
              <circle cx={0.355} cy={0} r={0.018} />
            </g>
          </>
        )}
        {layer !== 'plate' && (
          <>
            {/* the cap's shadow on what's under it */}
            <rect x={0.486} y={-0.35} width={0.5} height={0.7} rx={0.09} fill="#000" fillOpacity={0.35} />
            {cap(id)}
            {awaited && lamp(0.93, 0, YF_STATION)}
          </>
        )}
      </>
    )}
  />
);

// the cap on the tower: its slope at the back, the light on its front edge and the recess
const cap = (id: string, colors: readonly [string, string, string], recess: string, edge: string) => (
  <>
    <defs>
      {shade(id + 'c', 'along', [
        [0, colors[0]],
        [0.35, colors[1]],
        [1, colors[2]],
      ])}
      {shade(id + 'w', 'along', [
        [0, '#0c0d0e'],
        [1, recess],
      ])}
    </defs>
    <rect x={0.516} y={-0.323} width={0.484} height={0.645} rx={0.071} fill={`url(#${id}c)`} stroke={edge} strokeWidth={0.75} />
    <path d="M0.6,-0.323H0.587Q0.516,-0.323 0.516,-0.252V0.252Q0.516,0.323 0.587,0.323H0.6Q0.575,0 0.6,-0.323Z" fill="#000" fillOpacity={0.22} />
    <path d="M0.62,-0.29H0.92Q0.968,-0.29 0.968,-0.24V0.24Q0.968,0.29 0.92,0.29H0.62" fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={0.8} />
    <rect x={0.645} y={-0.19} width={0.24} height={0.38} rx={0.05} fill={`url(#${id}w)`} stroke="#000" strokeOpacity={0.5} strokeWidth={0.6} />
  </>
);

// the John Deere Tango E5's station (the SABO MOWiT 500F's too) from above, from its 3D model: the plate with the studs for
// the wheels at the back, the hood over the mower's nose with the two contact plates inside, its box in front of that
const TANGO_PLATE = both(
  [
    [1, 0], [1, -0.273], [0.975, -0.441], [0.906, -0.571], [0.825, -0.643], [0.702, -0.685], [0.595, -0.692], [-0.821, -0.688],
    [-0.922, -0.681], [-0.973, -0.652], [-0.998, -0.6], [-1, -0.515], [-1, 0],
  ],
  [6, 7, 11],
);
const TANGO_HOOD = both(
  [
    [0.597, 0], [0.597, -0.692], [0.389, -0.665], [0.254, -0.665], [0.077, -0.667], [0.077, -0.6], [0.232, -0.587], [0.386, -0.549],
    [0.386, 0],
  ],
  [0, 1, 4, 5, 7, 8],
);
const TANGO_BOX = both(
  [
    [0.944, 0], [0.944, -0.15], [0.931, -0.188], [0.931, -0.37], [0.91, -0.419], [0.834, -0.47], [0.572, -0.52], [0.572, 0],
  ],
  [0, 6, 7],
);
// the studs: a field across the plate where the rear wheels stand, along its sides a bit further
const TANGO_STUDS = Array.from({length: 15 * 12}, (_, i) => {
  const row = Math.floor(i / 12);
  const x = -0.787 + row * 0.0555;
  const y = 0.027 + (i % 12) * 0.0526 + (row % 2) * 0.0262;
  const from = row < 6 ? 0 : Math.min(0.493, 0.392 + (row - 6) * 0.021);
  const slot = row === 0 && (y < 0.056 || (y > 0.526 && y < 0.605));
  return y < from || y > 0.616 || slot ? '' : [y, -y].map((at) => `M${(x - 0.011).toFixed(3)},${(at - 0.011).toFixed(3)}h.022v.022h-.022z`).join('');
}).join('');
export const TANGO_STATION = {length: 0.89, width: 0.62, pins: 0.13, hood: true}; // m, the contacts this far behind the plate's front

// the Airseekers Tron's station from above, in mm like the Tron: x to the right of the middle, y to its front from the
// line between the wells its rear wheels stand in. The outline worked out from photos by the mower's track, the mower
// comes in backwards. The box is as wide as the plate, the tower at +x
export const TRON_STATION = {length: 0.5, width: 0.5, behind: 0.046}; // m, the mower backs in: the box's middle this far behind its point
const TRON_STATION_BOX = TRON_STATION.length * 500;
const TRON_STATION_ART = `matrix(0 ${1 / TRON_STATION_BOX} ${-1 / TRON_STATION_BOX} 0 ${(-TRON_STATION.behind * 1000) / TRON_STATION_BOX} 0)`;
const TRON_DOCK = {
  plate:
    'M-50,113H50Q55,113 58,116L69,127Q72,130 78,130H212Q219,130 224,126L245,111Q251,106 251,98L244,-150Q243,-165 228,-168L186,-174Q178,-175 171,-179L113,-217Q105,-222 95,-222H-95Q-105,-222 -113,-217L-171,-179Q-178,-175 -186,-174L-228,-168Q-243,-165 -244,-150L-251,98Q-251,106 -245,111L-224,126Q-219,130 -212,130H-78Q-72,130 -69,127L-58,116Q-55,113 -50,113Z',
  // the ribbed ramp at the front, right side
  ramp: 'M75,54H249L251,98Q251,106 245,111L224,126Q219,130 212,130H78Q72,130 69,127L64,122Z',
  ribs: [0, 1, 2, 3, 4, 5].map((i) => `M${80 - i * 1.5},${62 + i * 11}H${i > 4 ? 226 : 242}`).join(''),
  well: 'M158,-58H234Q241,-58 241,-50L243,38Q243,47 234,47H158Q150,47 150,38V-50Q150,-58 158,-58Z',
  holes: Array.from({length: 7 * 9}, (_, i) => `M${161 + (i % 9) * 8.6 + (Math.floor(i / 9) % 2) * 4},${-22 + Math.floor(i / 9) * 9}h3v3h-3z`).join(''),
  chock: 'M168,-164H226Q236,-164 237,-154L239,-88Q239,-80 231,-80H163Q156,-80 156,-88L158,-154Q159,-164 168,-164Z',
};
const TRON_LIGHT = {idle: ['#f1ecff', '#8f78ff'], awaited: ['#d8ffdc', '#36e05a']} as const;
// the bar of light on the tower. awaited: green and its glow coming and going
const tronLight = (y: number, awaited: boolean) => {
  const [bar, glow] = TRON_LIGHT[awaited ? 'awaited' : 'idle'];
  const [wide, high] = [27, 5];
  return (
    <>
      <g transform={`translate(0 ${y})`}>
        <ellipse rx={wide * 1.65} ry={high * 3.4} fill={glow} fillOpacity={0.18}>
          {awaited && move('scale', '0.5;1.6;0.5', 1.8)}
        </ellipse>
        <ellipse rx={wide * 1.3} ry={high * 2.2} fill={glow} fillOpacity={0.4}>
          {awaited && move('scale', '0.7;1.25;0.7', 1.8)}
        </ellipse>
      </g>
      <rect x={-wide} y={y - high} width={wide * 2} height={high * 2} rx={high * 0.7} fill={bar} />
    </>
  );
};
const both2 = (draw: React.ReactNode) => TRON_SIDES.map((side) => <g key={side} transform={side}>{draw}</g>);

const tronStation = ({awaited = false}: DockLook = {}) => (
  <Shaded
    draw={(id) => {
      const paint = (name: string) => `url(#${id}${name})`;
      const down = (name: string, list: [number, string][]) => (
        <linearGradient id={id + name} x1="0" y1="0" x2="0" y2="1">{stops(list)}</linearGradient>
      );
      return (
        <g transform={TRON_STATION_ART}>
          <defs>
            {down('p', [[0, '#596068'], [0.45, '#4a5057'], [0.8, '#42484e'], [1, '#3a3f45']])}
            {down('r', [[0, '#50575e'], [1, '#69717a']])}
            {down('w', [[0, '#17191b'], [0.35, '#24272a'], [0.75, '#34383d'], [1, '#6a727a']])}
            {down('c', [[0, '#23262a'], [0.24, '#2f3338'], [0.3, '#868e96'], [0.42, '#646b73'], [1, '#474c52']])}
            {down('l', [[0, '#5b626a'], [1, '#7b838b']])}
            {down('h', [[0, '#3a3f45'], [0.62, '#4c5259'], [0.66, '#7d858d'], [1, '#5d646c']])}
          </defs>
          <path d={TRON_DOCK.plate} fill={paint('p')} {...art('#b4bcc4', 2.8, 0.85)} />
          <path d={TRON_DOCK.plate} fill="none" {...art('#fff', 1.4, 0.18)} transform="matrix(0.977 0 0 0.968 0 -1.5)" />
          {both2(
            <>
              <path d={TRON_DOCK.ramp} fill={paint('r')} />
              <path d={TRON_DOCK.ribs} transform="translate(0 2.6)" fill="none" {...art('#8b939b', 1.6, 0.7)} />
              <path d={TRON_DOCK.ribs} fill="none" {...art('#1b1e21', 3)} />
              <path d={TRON_DOCK.well} fill={paint('w')} {...art('#1b1e21', 1.5)} />
              <path d="M156,45H236" fill="none" {...art('#99a1a9', 2, 0.8)} />
              <path d={TRON_DOCK.holes} fill="#0b0c0d" />
              <path d={TRON_DOCK.chock} transform="translate(-3 9)" fill="#000" fillOpacity={0.28} />
              <path d={TRON_DOCK.chock} fill={paint('c')} {...art('#15171a', 1.5)} />
              <path d="M161,-141H234" fill="none" {...art('#b4bcc4', 2.4, 0.9)} />
              {[[118, -180], [112, 28]].map(([x, y]) => (
                <g key={y} transform={`translate(${x} ${y})`}>
                  <circle r={10} fill="#22252a" {...art('#757d85', 1.4, 0.8)} />
                  <circle r={5.4} fill="#050606" />
                </g>
              ))}
            </>,
          )}
          {/* the note in front of the tower */}
          <rect x={-47} y={-124} width={94} height={66} rx={4} fill="#1a1c1f" />
          <path d="M-41,-97H41V-82H-41ZM-41,-78H41V-63H-41Z" fill="#f2dc1e" />
          <path d="M-34,-89.5H-12M-6,-89.5H8M14,-89.5H34M-34,-70.5H-20M-12,-70.5H18M24,-70.5H34" fill="none" {...art('#6d6206', 3, 0.7)} />
          {/* the tower: its shadow, the ledge over the contacts, the contacts, the head with the light */}
          <rect x={-68} y={-214} width={142} height={104} rx={13} fill="#000" fillOpacity={0.3} />
          <rect x={-60} y={-168} width={120} height={50} rx={6} fill={paint('l')} {...art('#1b1e21', 1.5)} />
          {both2(
            <>
              <rect x={17} y={-129} width={20} height={24} rx={3} fill="#1f2226" {...art('#6f777f', 1.2, 0.8)} />
              <rect x={19.5} y={-111} width={15} height={8} rx={2} fill="#e9edf0" />
            </>,
          )}
          <rect x={-65} y={-230} width={130} height={86} rx={15} fill={paint('h')} {...art('#a5adb5', 2, 0.8)} />
          <path d="M-60,-173H60" fill="none" {...art('#c4cbd2', 1.8, 0.8)} />
          <path d="M-52,-222H52" fill="none" {...art('#fff', 1.8, 0.2)} />
          {tronLight(-159, awaited)}
        </g>
      );
    }}
  />
);

// a real station's size (m) and where it lies to the docked mower: its contacts this far behind its front, at the front of
// a mower that drives in (pins), or its middle this far behind the point of one that backs in (behind). hood: it covers
// the mower's nose
type RealStation = {length: number; width: number; hood?: boolean} & ({pins: number} | {behind: number});
type DockIcon = {key: string; label: string; real?: RealStation; draw: (o?: DockLook) => React.ReactNode};
export const DOCK_ICONS: DockIcon[] = [
  {key: 'dot', label: 'Dot', draw: signs.dockDot},
  {
    key: 'yardforce',
    label: 'YardForce dock',
    real: YF_STATION,
    draw: (look) =>
      yfStation((id) => (
        <>
          {cap(id, ['#ff8d4a', '#f7662c', '#d94c14'], '#34383c', '#7a2a08')}
          <path d="M0.86,-0.15L0.68,-0.05V0.04L0.86,-0.06Z" fill="#fff" fillOpacity={0.12} />
        </>
      ), look),
  },
  {
    key: 'punisher',
    label: 'Punisher dock',
    real: YF_STATION,
    // the YardForce station with the cap painted black and the skull on it, like the NX60 Punisher's: in the cap's
    // recess, its top to the front
    draw: (look) =>
      yfStation((id) => (
        <>
          {cap(id, ['#43474c', '#2b2e31', '#1b1d1f'], '#1d1f21', '#6d7379')}
          <path d={NX60.skull} transform="matrix(-0.523 0 0 0.2446 1.1498 0)" fill="#f4f4f4" fillRule="evenodd" />
        </>
      ), look),
  },
  {
    key: 'tango',
    label: 'Tango dock',
    real: TANGO_STATION,
    draw: ({awaited = false, layer} = {}) => (
      <Shaded
        draw={(id) => (
          <>
            <defs>
              {shade(id + 'b', 'along', [
                [0, '#2c2f33'],
                [0.35, '#44484d'],
                [1, '#383b40'],
              ])}
              {shade(id + 'h', 'along', [
                [0, '#4a4f55'],
                [0.25, '#26282b'],
                [1, '#1b1d1f'],
              ])}
            </defs>
            {layer !== 'hood' && (
              <>
                <path d={TANGO_PLATE} fill={`url(#${id}b)`} {...lightEdge} />
                <path d={TANGO_STUDS} fill="#1c1e20" fillOpacity={0.75} />
                {/* the grooves where it drives up */}
                <Mirrored fill="none" stroke="#1c1e20" strokeWidth={0.7}>
                  <path d="M-0.95,-0.17V-0.59M-0.92,-0.17V-0.59M-0.89,-0.17V-0.59M-0.86,-0.17V-0.59" />
                </Mirrored>
              </>
            )}
            {layer !== 'plate' && (
              <>
                {/* the box, the shadow in the hood, the hood with its front edge in the light, the contact plates, the lamp */}
                <path d={TANGO_BOX} fill={`url(#${id}h)`} stroke="#000" strokeWidth={0.75} />
                <path d="M0.63,-0.46L0.8,-0.43Q0.85,-0.41 0.855,-0.35V-0.24L0.8,-0.18V0.18L0.855,0.24V0.35Q0.85,0.41 0.8,0.43L0.63,0.46" fill="none" stroke="#fff" strokeOpacity={0.22} strokeWidth={0.8} />
                <rect x={0.17} y={-0.55} width={0.24} height={1.1} fill="#000" fillOpacity={0.25} />
                <path d={TANGO_HOOD} fill={`url(#${id}h)`} stroke="#000" strokeWidth={0.75} />
                <path d="M0.575,-0.66V0.66" fill="none" stroke="#8b9198" strokeWidth={1.1} />
                <Mirrored>
                  <rect x={0.35} y={-0.369} width={0.045} height={0.227} rx={0.01} fill="#eef1f3" stroke="#6d7379" strokeWidth={0.5} />
                </Mirrored>
                <circle cx={0.83} cy={-0.07} r={0.05} fill="#5ccf5e" fillOpacity={0.35} />
                <circle cx={0.83} cy={-0.07} r={0.026} fill="#8df58f" />
                {awaited && lamp(0.83, -0.07, TANGO_STATION)}
              </>
            )}
          </>
        )}
      />
    ),
  },
  {key: 'tron', label: 'Tron dock', real: TRON_STATION, draw: tronStation},
  {key: 'bolt', label: 'Charger', draw: signs.bolt},
  {key: 'house', label: 'House', draw: signs.house},
  {key: 'plug', label: 'Plug', draw: signs.plug},
  {key: 'ghost', label: 'Ghost', draw: signs.ghost},
  {key: 'flag', label: 'Flag', draw: signs.flag},
  {key: 'shed', label: 'Garden shed', draw: signs.shed},
  {key: 'barn', label: 'Barn', draw: animals.barn},
  {key: 'leaves', label: 'Pile of leaves', draw: animals.leafHeap},
];

export function mowerIcon(key: string | undefined) {
  return MOWER_ICONS.find((i) => i.key === key) ?? MOWER_ICONS[0];
}

// an icon as it's drawn without the mower's sizes: a real mower as narrow as it is
export function drawMower(icon: MowerIcon, o?: Look) {
  return icon.fit ? <g transform={`scale(1 ${icon.fit})`}>{icon.draw(o)}</g> : icon.draw(o);
}

// on the map, where every position the mower sends draws again: only what's new for the icon. fitted: the box it's drawn in
// is as narrow as the mower already
export const MowerArt = memo(function MowerArt({icon, fitted, ...look}: {icon: MowerIcon; fitted?: boolean} & Look) {
  return fitted ? icon.draw(look) : drawMower(icon, look);
});
export const DockArt = memo(function DockArt({icon, ...look}: {icon: DockIcon} & DockLook) {
  return icon.draw(look);
});

// a dock icon for the settings, a station from above with its tower up
export function drawDock(icon: DockIcon) {
  return icon.real ? <g transform="rotate(-90)">{icon.draw()}</g> : icon.draw();
}

// drawn as long as it is: one from above without a choice too
export const dockAtReal = (icons: Settings['icons']) => icons?.dockRealSize ?? !!dockIcon(icons?.dock).real;
export function dockIcon(key: string | undefined) {
  return DOCK_ICONS.find((i) => i.key === key) ?? DOCK_ICONS[0];
}
