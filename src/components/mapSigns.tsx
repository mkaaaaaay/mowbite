import {clipped, DOCK, type DockLook, driving, fromAbove, grass, halting, loop, move, MOWER, pace, rolling, SCALING, Shaded, shade} from './iconArt';

// The signs to pick from for the mower and the dock. They have the color picked in the settings, light and shade are laid
// over it so every color works. The mower's turn with it, so their light is the same on both
// sides, the dock's stand upright and are lit from above.

const mowerLight = (id: string) =>
  shade(id, 'across', [
    [0, '#000', 0.24],
    [0.2, '#000', 0.05],
    [0.32, '#fff', 0.06],
    [0.5, '#fff', 0.36],
    [0.68, '#fff', 0.06],
    [0.8, '#000', 0.05],
    [1, '#000', 0.24],
  ]);
const dockLight = (id: string) =>
  shade(id, 'across', [
    [0, '#fff', 0.42],
    [0.45, '#fff', 0],
    [0.55, '#000', 0],
    [1, '#000', 0.26],
  ]);
const ballLight = (id: string) =>
  shade(id, 'round', [
    [0, '#fff', 0.5],
    [0.55, '#fff', 0],
    [0.7, '#000', 0],
    [1, '#000', 0.3],
  ]);

// the white edge around a sign, on a soft dark one so it shows on a light map too. moves: how the shape does
const edge = (d: string, wide = 0.08, moves?: React.ReactNode) => (
  <g fill="none" strokeLinejoin="round">
    <path d={d} stroke="#000" strokeOpacity={0.3} strokeWidth={wide * 2 + 0.1} style={SCALING}>
      {moves}
    </path>
    <path d={d} stroke="#fff" strokeWidth={wide * 2} style={SCALING}>
      {moves}
    </path>
  </g>
);

// a shape in a color with the light over it
const lit = (d: string, color: string, light: string, moves?: React.ReactNode) => (
  <>
    <path d={d} fill={color}>
      {moves}
    </path>
    <path d={d} fill={`url(#${light})`}>
      {moves}
    </path>
  </>
);

const flat = (d: string) =>
  fromAbove((id, {speed}) => (
    <>
      <defs>{mowerLight(id)}</defs>
      {edge(d)}
      {lit(d, MOWER, id)}
      {/* light runs to the tip while it drives */}
      {driving(speed) &&
        clipped(
          id + 'c',
          <path d={d} />,
          <path d="M-0.3,-1L0.1,0L-0.3,1H-0.05L0.35,0L-0.05,-1Z" fill="#fff" fillOpacity={0.6}>
            {move('translate', '-1 0;1.1 0;1.1 0', pace(speed, 0.36), '0;0.75;1')}
          </path>,
        )}
    </>
  ));

export const arrowhead = flat('M0.86,-0.08Q0.98,0 0.86,0.08L-0.48,0.62Q-0.7,0.69 -0.62,0.47L-0.45,0.08Q-0.42,0 -0.45,-0.08L-0.62,-0.47Q-0.7,-0.69 -0.48,-0.62Z');

export const arrow = flat(
  'M0.87,-0.07Q0.97,0 0.87,0.07L-0.08,0.73Q-0.24,0.83 -0.24,0.65V0.31H-0.82Q-0.92,0.31 -0.92,0.21V-0.21Q-0.92,-0.31 -0.82,-0.31H-0.24V-0.65Q-0.24,-0.83 -0.08,-0.73Z',
);

const ROBOT =
  'M0.95,0C0.95,-0.36 0.88,-0.6 0.66,-0.68C0.4,-0.76 0,-0.75 -0.4,-0.71C-0.76,-0.68 -0.92,-0.6 -0.94,-0.34V0.34C-0.92,0.6 -0.76,0.68 -0.4,0.71C0,0.75 0.4,0.76 0.66,0.68C0.88,0.6 0.95,0.36 0.95,0Z';
const ROBOT_WHEELS = 'M-0.86,-0.94H-0.36Q-0.28,-0.94 -0.28,-0.86V-0.6H-0.94V-0.86Q-0.94,-0.94 -0.86,-0.94ZM-0.86,0.94H-0.36Q-0.28,0.94 -0.28,0.86V0.6H-0.94V0.86Q-0.94,0.94 -0.86,0.94Z';

const robotGrips = (more: boolean) => (
  <path
    d={`M-0.8,-0.93V-0.7M-0.67,-0.93V-0.7M-0.54,-0.93V-0.7M-0.41,-0.93V-0.7M-0.8,0.93V0.7M-0.67,0.93V0.7M-0.54,0.93V0.7M-0.41,0.93V0.7${more ? 'M-0.93,-0.93V-0.7M-0.93,0.93V0.7' : ''}`}
    stroke="#5a6067"
    strokeWidth={0.045}
    style={SCALING}
  />
);

export const robot = fromAbove((id, {speed, blades}) => (
  <>
    <defs>
      {shade(id, 'along', [
        [0, '#fff', 0.34],
        [0.4, '#fff', 0.08],
        [0.6, '#000', 0.02],
        [1, '#000', 0.24],
      ])}
      {shade(id + 'g', 'along', [
        [0, '#4a525b'],
        [0.45, '#23282d'],
        [1, '#101316'],
      ])}
      {ballLight(id + 'k')}
      {shade(id + 'l', 'along', [
        [0, '#fff6c2', 0],
        [1, '#fff6c2', 0.75],
      ])}
    </defs>
    {edge(ROBOT_WHEELS, 0.05)}
    {edge(ROBOT, 0.06)}
    <path d={ROBOT_WHEELS} fill="#202326" />
    {rolling(id + 'c', <path d={ROBOT_WHEELS} />, '0.13 0', speed, robotGrips)}
    {lit(ROBOT, MOWER, id)}
    {/* the shoulders, the lamps, the glass on top, the knob in it */}
    <path d="M0.72,-0.5C0.4,-0.58 0,-0.57 -0.4,-0.54C-0.66,-0.52 -0.78,-0.46 -0.8,-0.3M0.72,0.5C0.4,0.58 0,0.57 -0.4,0.54C-0.66,0.52 -0.78,0.46 -0.8,0.3" fill="none" stroke="#000" strokeOpacity={0.22} strokeWidth={0.035} strokeLinecap="round" style={SCALING} />
    {/* its light on the lawn while it drives */}
    {driving(speed) && <path d="M0.86,-0.4L1.6,-0.78V0.78L0.86,0.4Z" fill={`url(#${id}l)`} />}
    {[1, -1].map((s) => (
      <ellipse key={s} transform={`translate(0.8 ${s * 0.36}) rotate(${s * 12})`} rx={0.055} ry={0.12} fill="#fff" stroke="#000" strokeOpacity={0.3} strokeWidth={0.04} style={SCALING} />
    ))}
    <path d="M0.46,0C0.46,-0.24 0.36,-0.4 0.12,-0.42H-0.42C-0.62,-0.4 -0.68,-0.28 -0.68,0S-0.62,0.4 -0.42,0.42H0.12C0.36,0.4 0.46,0.24 0.46,0Z" fill={`url(#${id}g)`} />
    <path d="M0.4,-0.1C0.38,-0.26 0.3,-0.35 0.11,-0.36H-0.36" fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={0.035} strokeLinecap="round" style={SCALING} />
    <circle cx={-0.1} r={0.25} fill="#0c0e10" />
    <circle cx={-0.1} r={0.2} fill={MOWER} />
    <circle cx={-0.1} r={0.2} fill={`url(#${id}k)`} />
    {blades && (
      <g transform="translate(-0.1 0)">
        <path d="M0,-0.33A0.33,0.33 0 0 1 0.286,-0.165M0.286,0.165A0.33,0.33 0 0 1 0,0.33M-0.286,0.165A0.33,0.33 0 0 1 -0.286,-0.165" fill="none" stroke="#fff" strokeWidth={0.055} strokeLinecap="round" style={SCALING}>
          {move('rotate', '0;360', 0.9)}
        </path>
      </g>
    )}
  </>
));

// rings going out from the middle
const waves = (color: string, dur: number) =>
  [0, dur / 2].map((begin) => (
    <circle key={begin} r={0.6} fill="none" stroke={color} strokeWidth={0.09} opacity={0} style={SCALING}>
      {loop('r', '0.6;1.35', dur, undefined, begin)}
      {loop('opacity', '0.85;0', dur, undefined, begin)}
    </circle>
  ));

const POINTER = 'M0.7,-0.25Q0.97,-0.12 1.08,0Q0.97,0.12 0.7,0.25Q0.79,0 0.7,-0.25Z';

export const mowerDot = halting(({speed, blades}) => (
  <Shaded
    draw={(id) => (
      <>
        <defs>{ballLight(id)}</defs>
        {driving(speed) && waves(MOWER, 1.6)}
        {blades && grass}
        {edge(POINTER, 0.05)}
        <path d={POINTER} fill={MOWER} />
        <circle r={0.67} fill="#000" fillOpacity={0.3} />
        <circle r={0.62} fill="#fff" />
        <circle r={0.49} fill={MOWER} />
        <circle r={0.49} fill={`url(#${id})`} />
        {/* the blade turning in it */}
        {blades && (
          <path d="M-0.09,-0.34L0.09,-0.34L0.05,0L0.34,0.09L0.25,0.25L0,0.06L-0.25,0.25L-0.34,0.09L-0.05,0Z" fill="#fff" stroke="#fff" strokeWidth={0.05} strokeLinejoin="round" style={SCALING}>
            {move('rotate', '0;360', 0.7)}
          </path>
        )}
      </>
    )}
  />
));

const mouth = (deg: number) => {
  const a = (deg * Math.PI) / 180;
  const x = Math.cos(a).toFixed(3);
  const y = Math.sin(a).toFixed(3);
  return `M0,0 L${x},${y} A1,1 0 1,1 ${x},${-y} Z`;
};
const chewing = (dur: number) => loop('d', `${mouth(35)};${mouth(3)};${mouth(35)}`, dur);

export const chomper = halting(({speed, blades}) => (
  <Shaded
    draw={(id) => {
      const chews = driving(speed) && chewing(blades ? 0.36 : pace(speed, 0.18));
      return (
        <g transform="scale(0.93)">
          <defs>
            {shade(id, 'round', [
              [0, '#fff', 0.4],
              [0.5, '#fff', 0.05],
              [0.72, '#000', 0],
              [1, '#000', 0.34],
            ])}
          </defs>
          <path d={mouth(35)} fill="none" stroke="#000" strokeOpacity={0.75} strokeWidth={0.13} strokeLinejoin="round" style={SCALING}>
            {chews}
          </path>
          {lit(mouth(35), MOWER, id, chews)}
          <ellipse cx={0.08} cy={-0.52} rx={0.17} ry={0.15} fill="#111" />
          <circle cx={0.14} cy={-0.56} r={0.055} fill="#fff" />
          {/* the grass flies into its mouth */}
          {blades && (
            <g fill="none" strokeWidth={0.14} strokeLinecap="round">
              {[-0.16, 0.14, 0].map((y, i) => (
                <g key={y} transform={`translate(0.3 ${y * 0.4})`}>
                  <path d={`M1.1,${y * 2 + 0.04}q0.1,-0.1 0.2,-0.04`} stroke={['#b5e655', '#d6f58a', '#7cc243'][i]} style={SCALING}>
                    {move('scale', '1;0', 0.72, undefined, -i * 0.24)}
                  </path>
                </g>
              ))}
            </g>
          )}
        </g>
      );
    }}
  />
));

const HULL = 'M0.98,0C0.74,-0.3 0.3,-0.39 -0.1,-0.37C-0.4,-0.36 -0.6,-0.31 -0.74,-0.25V0.25C-0.6,0.31 -0.4,0.36 -0.1,0.37C0.3,0.39 0.74,0.3 0.98,0Z';
const FINS = 'M-0.14,-0.34C-0.44,-0.44 -0.72,-0.6 -0.92,-0.76Q-0.98,-0.8 -0.97,-0.7C-0.94,-0.5 -0.86,-0.36 -0.7,-0.2ZM-0.14,0.34C-0.44,0.44 -0.72,0.6 -0.92,0.76Q-0.98,0.8 -0.97,0.7C-0.94,0.5 -0.86,0.36 -0.7,0.2Z';

const flame = (half: number, tip: number) => {
  const mid = +(0.5 * (0.78 + tip) + 0.02).toFixed(3);
  return `M-0.78,${-half}Q${-mid},${-half * 0.8} ${-tip},0Q${-mid},${half * 0.8} -0.78,${half}Z`;
};

// its flames flickering: half as wide, how far back, and with the blade on
type Flicker = readonly [half: number, tip: number, far: number];
const FIRE: readonly (readonly [color: string, ...Flicker[]])[] = [
  ['#ff8f00', [0.19, 1.2, 1.42], [0.22, 1.42, 1.66], [0.18, 1.12, 1.3]],
  ['#fff176', [0.11, 1.03, 1.2], [0.13, 1.18, 1.36], [0.1, 0.98, 1.1]],
];

export const rocket = fromAbove((id, {speed, blades}) => (
  <>
    <defs>
      {mowerLight(id)}
      {shade(id + 'w', 'round', [
        [0, '#d9f4ff'],
        [1, '#4aa8d8'],
      ])}
    </defs>
    {/* no fire at rest */}
    {driving(speed) && (
      <>
        {FIRE.map(([color, ...flicker]) => {
          const flames = flicker.map(([half, tip, far]) => flame(half, blades ? far : tip));
          return (
            <path key={color} d={flames[0]} fill={color}>
              {loop('d', [...flames, flames[0]].join(';'), 0.28)}
            </path>
          );
        })}
        {[-0.1, 0.12, 0].map((y, i) => (
          <g key={y}>
            {move('translate', `-1.05 ${y};-1.75 ${y * 3}`, 0.9, undefined, -i * 0.3)}
            <circle r={0.15} fill="#e9edf0" fillOpacity={0.7}>
              {move('scale', '0.3;1;0', 0.9, '0;0.5;1', -i * 0.3)}
            </circle>
          </g>
        ))}
      </>
    )}
    <path d="M-0.72,-0.2L-0.86,-0.24V0.24L-0.72,0.2Z" fill="#4c545c" />
    {edge(FINS, 0.05)}
    {edge(HULL, 0.05)}
    <path d={FINS} fill={MOWER} />
    <path d={FINS} fill="#000" fillOpacity={0.35} />
    <path d={HULL} fill="#f4f6f8" />
    {/* the nose and the ring at its back in the color */}
    <path d="M0.98,0C0.85,-0.16 0.66,-0.26 0.45,-0.32Q0.53,0 0.45,0.32C0.66,0.26 0.85,0.16 0.98,0Z" fill={MOWER} />
    <path d="M-0.34,-0.354C-0.52,-0.33 -0.64,-0.29 -0.74,-0.25V0.25C-0.64,0.29 -0.52,0.33 -0.34,0.354Q-0.28,0 -0.34,-0.354Z" fill={MOWER} />
    <path d={HULL} fill={`url(#${id})`} />
    <circle cx={0.12} r={0.2} fill={MOWER} />
    <circle cx={0.12} r={0.2} fill="#000" fillOpacity={0.3} />
    <circle cx={0.12} r={0.14} fill={`url(#${id}w)`} />
    <ellipse cx={0.17} cy={-0.04} rx={0.05} ry={0.035} fill="#fff" />
  </>
));

export const dockDot = ({awaited = false}: DockLook = {}) => (
  <Shaded
    draw={(id) => (
      <>
        <defs>{dockLight(id)}</defs>
        {awaited && waves(DOCK, 2.4)}
        <circle r={0.73} fill="#000" fillOpacity={0.3} />
        <circle r={0.68} fill="#fff" />
        <circle r={0.55} fill={DOCK} />
        <circle r={0.55} fill={`url(#${id})`} />
        <ellipse cy={-0.3} rx={0.33} ry={0.16} fill="#fff" fillOpacity={0.35} />
      </>
    )}
  />
);

const BUTTON = 'M-0.46,-0.88H0.46Q0.88,-0.88 0.88,-0.46V0.46Q0.88,0.88 0.46,0.88H-0.46Q-0.88,0.88 -0.88,0.46V-0.46Q-0.88,-0.88 -0.46,-0.88Z';
const BOLT = 'M0.2,-0.68L-0.42,0.08Q-0.46,0.14 -0.38,0.14H-0.07L-0.2,0.68L0.42,-0.08Q0.46,-0.14 0.38,-0.14H0.07Z';

export const bolt = ({awaited = false}: DockLook = {}) => (
  <Shaded
    draw={(id) => (
      <>
        <defs>{dockLight(id)}</defs>
        {edge(BUTTON, 0.07)}
        {lit(BUTTON, DOCK, id)}
        <path d={BOLT} transform="translate(0 0.05)" fill="#000" fillOpacity={0.28} stroke="#000" strokeOpacity={0.28} strokeWidth={0.06} strokeLinejoin="round" style={SCALING} />
        <path d={BOLT} fill="#fff" stroke="#fff" strokeWidth={0.05} strokeLinejoin="round" style={SCALING}>
          {awaited && move('scale', '1;1.16;1;1', 1.6, '0;0.2;0.45;1')}
        </path>
        {/* sparks off its ends */}
        {awaited && (
          <path d="M-0.5,-0.5L-0.62,-0.62M0.5,0.5L0.62,0.62M-0.56,-0.3L-0.7,-0.34M0.56,0.3L0.7,0.34M-0.36,-0.62L-0.4,-0.74M0.36,0.62L0.4,0.74" stroke="#fff" strokeWidth={0.07} strokeLinecap="round" opacity={0} style={SCALING}>
            {loop('opacity', '0;1;0;0', 1.6, '0;0.2;0.45;1')}
          </path>
        )}
      </>
    )}
  />
);

// a window with the light on inside while the mower is on its way
const pane = (awaited: boolean, off: string) => (awaited ? '#ffdf7e' : off);

const WALLS = 'M-0.72,-0.16L0,-0.78L0.72,-0.16V0.82Q0.72,0.9 0.64,0.9H-0.64Q-0.72,0.9 -0.72,0.82Z';
const ROOF = 'M-0.07,-0.93Q0,-0.99 0.07,-0.93L0.95,-0.17Q1.01,-0.11 0.95,-0.04L0.9,0.02Q0.84,0.08 0.77,0.02L0,-0.64L-0.77,0.02Q-0.84,0.08 -0.9,0.02L-0.95,-0.04Q-1.01,-0.11 -0.95,-0.17Z';
const CHIMNEY = 'M0.42,-0.86H0.66V-0.3H0.42Z';

export const house = ({awaited = false}: DockLook = {}) => (
  <Shaded
    draw={(id) => (
      <>
        <defs>
          {dockLight(id)}
          {shade(id + 'w', 'across', [
            [0, '#e3d9c8'],
            [0.45, '#fffaf0'],
            [1, '#efe5d3'],
          ])}
        </defs>
        {/* a fire is lit and the lights are on */}
        {awaited &&
          [0, 1, 2].map((i) => (
            <circle key={i} r={0.12} fill="#f2f4f6" stroke="#8a949e" strokeOpacity={0.5} strokeWidth={0.02} opacity={0} style={SCALING}>
              {loop('opacity', '0;0.95;0', 3, '0;0.25;1', i)}
              {loop('r', '0.08;0.21', 3, undefined, i)}
              {move('translate', '0.54 -0.9;0.62 -1.15;0.84 -1.42', 3, undefined, i)}
            </circle>
          ))}
        {edge(WALLS, 0.05)}
        {edge(CHIMNEY, 0.05)}
        {edge(ROOF, 0.05)}
        <path d={CHIMNEY} fill="#a8503a" />
        <path d={WALLS} fill={`url(#${id}w)`} />
        {/* the shade under the roof */}
        <path d="M-0.72,-0.02L0,-0.64L0.72,-0.02V0.12L0,-0.5L-0.72,0.12Z" fill="#000" fillOpacity={0.14} />
        {lit(ROOF, DOCK, id)}
        <path d="M-0.18,0.9V0.32Q-0.18,0.22 -0.08,0.22H0.12Q0.22,0.22 0.22,0.32V0.9Z" fill={DOCK} />
        <path d="M-0.18,0.9V0.32Q-0.18,0.22 -0.08,0.22H0.12Q0.22,0.22 0.22,0.32V0.9Z" fill="#000" fillOpacity={0.42} />
        <circle cx={0.13} cy={0.58} r={0.04} fill="#fff3c4" />
        <g fill={pane(awaited, '#8fd0f2')} stroke="#fff" strokeWidth={0.05}>
          <rect x={-0.57} y={0.24} width={0.27} height={0.28} rx={0.03} style={SCALING} />
          <rect x={0.34} y={0.24} width={0.27} height={0.28} rx={0.03} style={SCALING} />
        </g>
        <circle cy={-0.22} r={0.11} fill={pane(awaited, '#8fd0f2')} stroke="#fff" strokeWidth={0.05} style={SCALING} />
      </>
    )}
  />
);

const DISC = 'M-0.88,0A0.88,0.88 0 1 1 0.88,0A0.88,0.88 0 1 1 -0.88,0Z';
const PLUG = 'M-0.31,-0.6Q-0.31,-0.67 -0.235,-0.67T-0.16,-0.6V-0.3H0.16V-0.6Q0.16,-0.67 0.235,-0.67T0.31,-0.6V-0.3H0.37Q0.45,-0.3 0.45,-0.22V-0.04C0.45,0.2 0.32,0.34 0.1,0.38V0.874H-0.1V0.38C-0.32,0.34 -0.45,0.2 -0.45,-0.04V-0.22Q-0.45,-0.3 -0.37,-0.3H-0.31Z';

export const plug = ({awaited = false}: DockLook = {}) => (
  <Shaded
    draw={(id) => (
      <>
        <defs>{dockLight(id)}</defs>
        {edge(DISC, 0.07)}
        {lit(DISC, DOCK, id)}
        {clipped(
          id + 'c',
          <path d={DISC} />,
          <g>
            {awaited && move('translate', '0 0;0 0.14;0 0.14;0 -0.05;0 0;0 0', 2, '0;0.2;0.35;0.45;0.55;1')}
            <path d={PLUG} fill="#000" fillOpacity={0.25} stroke="#000" strokeOpacity={0.2} strokeWidth={0.1} style={SCALING} />
            <path d={PLUG} fill="#fff" />
            <path d="M-0.45,-0.12H0.45V-0.04C0.45,0.2 0.32,0.34 0.1,0.38V0.874H-0.1V0.38C-0.32,0.34 -0.45,0.2 -0.45,-0.04Z" fill="#000" fillOpacity={0.1} />
          </g>,
        )}
        {awaited && (
          <path d="M-0.5,-0.62L-0.62,-0.74M0.5,-0.62L0.62,-0.74M0,-0.68V-0.84" stroke="#fff" strokeWidth={0.07} strokeLinecap="round" opacity={0} style={SCALING}>
            {loop('opacity', '0;0;1;0;0', 2, '0;0.4;0.48;0.7;1')}
          </path>
        )}
      </>
    )}
  />
);

const GHOST =
  'M-0.8,0.74V-0.06C-0.8,-1.18 0.8,-1.18 0.8,-0.06V0.74Q0.8,0.93 0.66,0.86L0.53,0.75Q0.44,0.66 0.35,0.75L0.23,0.86Q0.135,0.94 0.05,0.84Q0,0.77 -0.05,0.84Q-0.135,0.94 -0.23,0.86L-0.35,0.75Q-0.44,0.66 -0.53,0.75L-0.66,0.86Q-0.8,0.93 -0.8,0.74Z';

export const ghost = ({awaited = false}: DockLook = {}) => (
  <Shaded
    draw={(id) => (
      <>
        <defs>
          {dockLight(id)}
          {shade(id + 's', 'round', [
            [0, '#fff', 0.55],
            [1, '#fff', 0],
          ])}
        </defs>
        <g>
          {awaited && move('translate', '0 0.03;0 -0.09;0 0.03', 1.9)}
          {edge(GHOST, 0.07)}
          {lit(GHOST, DOCK, id)}
          <ellipse cx={-0.3} cy={-0.62} rx={0.36} ry={0.22} transform="rotate(-24 -0.3 -0.62)" fill={`url(#${id}s)`} />
          {[-0.31, 0.31].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy={-0.16} rx={0.22} ry={0.27} fill="#fff" />
              <g>
                {/* it looks out for the mower */}
                {awaited && move('translate', '0 0;0 0;-0.14 0;-0.14 0;0 0', 3.2, '0;0.4;0.5;0.85;1')}
                <ellipse cx={x + 0.07} cy={-0.11} rx={0.115} ry={0.15} fill="#1d2b8f" />
                <circle cx={x + 0.11} cy={-0.17} r={0.045} fill="#fff" />
              </g>
            </g>
          ))}
        </g>
      </>
    )}
  />
);

const CLOTH = 'M-0.56,-0.88C-0.3,-1.04 -0.06,-0.98 0.18,-0.86C0.44,-0.73 0.68,-0.76 0.92,-0.9V-0.16C0.68,-0.02 0.44,0 0.18,-0.13C-0.06,-0.25 -0.3,-0.3 -0.56,-0.14Z';
const POLE = 'M-0.67,-0.94H-0.55V0.95H-0.67Z';

// the cloth waving: the same points up and down along it
const WAVING = loop('d', [CLOTH, 'M-0.56,-0.88C-0.3,-0.8 -0.06,-0.76 0.18,-0.86C0.44,-0.98 0.68,-1 0.92,-0.84V-0.1C0.68,-0.26 0.44,-0.24 0.18,-0.13C-0.06,-0.02 -0.3,-0.06 -0.56,-0.14Z', CLOTH].join(';'), 1.3);

export const flag = ({awaited = false}: DockLook = {}) => (
  <Shaded
    draw={(id) => (
      <>
        <defs>
          {/* the folds */}
          {shade(id, 'along', [
            [0, '#000', 0.22],
            [0.22, '#fff', 0.3],
            [0.5, '#000', 0.2],
            [0.78, '#fff', 0.38],
            [1, '#000', 0.12],
          ])}
          {shade(id + 'p', 'along', [
            [0, '#7d858d'],
            [0.6, '#f4f6f8'],
            [1, '#b9c0c6'],
          ])}
        </defs>
        <ellipse cx={-0.61} cy={0.95} rx={0.3} ry={0.08} fill="#000" fillOpacity={0.35} />
        {edge(POLE, 0.03)}
        {edge(CLOTH, 0.05, awaited && WAVING)}
        <path d={POLE} fill={`url(#${id}p)`} />
        <circle cx={-0.61} cy={-0.98} r={0.1} fill="#ffd54f" stroke="#fff" strokeWidth={0.03} style={SCALING} />
        {lit(CLOTH, DOCK, id, awaited && WAVING)}
      </>
    )}
  />
);

const CABIN = 'M-0.76,-0.2L0,-0.8L0.76,-0.2V0.92H-0.76Z';
const EAVES = 'M-0.05,-0.97Q0,-1.01 0.05,-0.97L0.97,-0.22L0.86,-0.04L0,-0.72L-0.86,-0.04L-0.97,-0.22Z';

export const shed = ({awaited = false}: DockLook = {}) => (
  <Shaded
    draw={(id) => (
      <>
        <defs>
          {dockLight(id)}
          {shade(id + 'w', 'across', [
            [0, '#8a5a34'],
            [0.4, '#b98352'],
            [1, '#8f6038'],
          ])}
        </defs>
        {edge(CABIN, 0.04)}
        {edge(EAVES, 0.04)}
        <path d={CABIN} fill={`url(#${id}w)`} />
        {/* the boards */}
        <path d="M-0.57,-0.34V0.92M-0.38,-0.49V0.92M-0.19,-0.64V0.92M0,-0.79V0.92M0.19,-0.64V0.92M0.38,-0.49V0.92M0.57,-0.34V0.92" stroke="#6b4325" strokeWidth={0.03} strokeOpacity={0.75} style={SCALING} />
        <path d="M-0.76,-0.12L0,-0.72L0.76,-0.12V0.02L0,-0.58L-0.76,0.02Z" fill="#000" fillOpacity={0.25} />
        {lit(EAVES, DOCK, id)}
        <rect x={-0.25} y={0.16} width={0.5} height={0.76} fill="#5b3a20" />
        {/* the lantern over the door */}
        {awaited && (
          <>
            <circle cy={-0.12} r={0.3} fill="#ffe79a" opacity={0.3}>
              {loop('opacity', '0.25;0.6;0.25', 2.2)}
            </circle>
            <circle cy={-0.12} r={0.08} fill="#fff3c4" stroke="#5b3a20" strokeWidth={0.03} style={SCALING} />
          </>
        )}
        <g fill="none" stroke="#e8c79a" strokeWidth={0.05}>
          <path d="M-0.225,0.92V0.185H0.225V0.92M-0.225,0.54H0.225M-0.2,0.89L0.2,0.56M-0.2,0.51L0.2,0.21" style={SCALING} />
        </g>
        <circle cx={0.15} cy={0.6} r={0.04} fill="#ffd54f" />
        {[-0.66, 0.36].map((x) => (
          <g key={x}>
            <rect x={x} y={0.18} width={0.3} height={0.3} fill={pane(awaited, '#a9dcf5')} stroke="#f6e6cb" strokeWidth={0.055} style={SCALING} />
            <path d={`M${x + 0.15},0.18V0.48M${x},0.33H${x + 0.3}`} stroke="#f6e6cb" strokeWidth={0.035} style={SCALING} />
            <rect x={x - 0.03} y={0.5} width={0.36} height={0.09} rx={0.02} fill="#5b3a20" />
            <path d={`M${x + 0.03},0.5h0.01M${x + 0.15},0.49h0.01M${x + 0.27},0.5h0.01`} stroke="#ff6f91" strokeWidth={0.1} strokeLinecap="round" style={SCALING} />
          </g>
        ))}
      </>
    )}
  />
);

// beside a mower on the charger, never turned with it: right of it, left of a figure (upright), the z of the ones that
// sleep are on its right
export const charging = (upright?: boolean) => (
  <g transform={`translate(${upright ? -0.78 : 0.78} -0.78)`}>
    <circle r={0.34} fill="none" stroke="#46d160" strokeWidth={0.07} opacity={0} style={SCALING}>
      {loop('r', '0.32;0.56', 2.2)}
      {loop('opacity', '0.9;0', 2.2)}
    </circle>
    <circle r={0.36} fill="#fff" />
    <circle r={0.3} fill="#2fae4a" />
    <path d={BOLT} transform="scale(0.34)" fill="#fff" />
  </g>
);
