import {DOCK, type DockLook, driving, f, halting, loop, move, MOWER, pace, SCALING, Shaded, shade} from './iconArt';

// The animals to pick from for the mower with their docks. Seen from the side they stand on the ground at y 0.84 and only
// look left or right. Walking they step as fast as the mower drives, with the blade on they eat, on an emergency stop the
// sheep lies on its back and the hedgehog curls up. What has the picked color: the collar, the scarf, the barn.

// the dark line around a figure, so it stands out on any map
const contour = (d: string, wide = 0.07) => (
  <path d={d} fill="none" stroke="#22262a" strokeWidth={wide * 2} strokeLinejoin="round" style={SCALING} />
);
// a part of one in its color
const part = (d: string, fill: string, wide?: number) => (
  <>
    {contour(d, wide)}
    <path d={d} fill={fill} />
  </>
);
// a collar or a scarf, a line in the mower's color with the dark one around it
const band = (d: string, wide: number, around: number) =>
  [['#22262a', around] as const, [MOWER, wide] as const].map(([color, width]) => (
    <path key={color} d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" style={SCALING} />
  ));
// a leg or a paw from its hip at x, y, swinging while it walks
const limb = (x: number, y: number, swing: number, dur: number | undefined, drawn: React.ReactNode) => (
  <g transform={`translate(${x} ${y})`}>
    <g>
      {dur !== undefined && move('rotate', `${swing};${-swing};${swing}`, dur)}
      {drawn}
    </g>
  </g>
);

// grass in front of the mouth, bits of it flying
const grass = (x: number) => (
  <>
    <path
      d={`M${x - 0.16},0.86q0.02,-0.14 -0.05,-0.22M${x - 0.07},0.86q0,-0.18 0.02,-0.27M${x + 0.02},0.86q0.02,-0.16 0.09,-0.24M${x + 0.1},0.86q0.03,-0.1 0.11,-0.15`}
      fill="none"
      stroke="#b6e36b"
      strokeWidth={0.05}
      strokeLinecap="round"
      style={SCALING}
    />
    {['#7cb342', '#c5e87a', '#9ccc65'].map((c, i) => (
      <circle key={c} r={0.035} fill={c}>
        {move('translate', `${f(x)} 0.72;${f(x + 0.12 + i * 0.09)} ${f(0.36 - i * 0.05)};${f(x + 0.2 + i * 0.13)} 0.82`, 0.9, undefined, -i * 0.3)}
      </circle>
    ))}
  </>
);

// a woolly outline: arcs side by side around an ellipse
const wool = (cx: number, cy: number, rx: number, ry: number, n: number, from = 0) => {
  const at = (i: number) => {
    const a = ((i + from) / n) * 2 * Math.PI;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  };
  const [x0, y0] = at(0);
  let d = `M${f(x0)},${f(y0)}`;
  for (let i = 0; i < n; i++) {
    const [[ax, ay], [bx, by]] = [at(i), at(i + 1)];
    const r = f(Math.hypot(bx - ax, by - ay) * 0.56);
    d += `A${r},${r} 0 0 1 ${f(bx)},${f(by)}`;
  }
  return d + 'Z';
};

const FLEECE = wool(-0.16, 0.03, 0.6, 0.42, 11);
const TUFT = wool(0.52, -0.44, 0.15, 0.09, 6, 0.5);
const TAIL = wool(-0.84, -0.06, 0.1, 0.1, 5);
const FACE =
  'M0.42,-0.42C0.56,-0.52 0.76,-0.48 0.85,-0.3C0.92,-0.16 0.99,0 0.94,0.09C0.88,0.18 0.7,0.16 0.6,0.08C0.48,0 0.36,-0.1 0.36,-0.24C0.36,-0.32 0.38,-0.38 0.42,-0.42Z';
const SHEEP_LEG = 'M-0.08,-0.1H0.08L0.065,0.46Q0.065,0.5 0.03,0.5H-0.05Q-0.08,0.5 -0.075,0.46Z';

const sheepLeg = (x: number, swing: number, fill: string, dur?: number) =>
  limb(
    x,
    0.35,
    swing,
    dur,
    <>
      {part(SHEEP_LEG, fill, 0.04)}
      <path d="M-0.077,0.38H0.068L0.065,0.46Q0.065,0.5 0.03,0.5H-0.05Q-0.08,0.5 -0.075,0.46Z" fill="#17191b" />
    </>,
  );

export const sheep = halting(({speed, emergency, blades, charging: asleep}) => {
  const walking = driving(speed);
  const eating = blades && !asleep;
  const dur = emergency ? 0.5 : walking ? pace(speed, 0.35) : undefined;
  const swing = emergency ? 7 : 22;
  return (
    <Shaded
      draw={(id) => (
        <>
          <defs>
            {shade(id, 'across', [
              [0, '#ffffff'],
              [0.55, '#f3f0ea'],
              [1, '#cfc8bd'],
            ])}
          </defs>
          {eating && grass(0.7)}
          <g transform={emergency ? 'rotate(180 -0.05 0.16)' : asleep ? 'translate(0 0.34)' : undefined}>
            {asleep ? (
              // lying down, the front hooves tucked in
              <path d="M-0.1,0.42H0.42Q0.5,0.42 0.5,0.47T0.42,0.52H-0.1Z" fill="#544b47" stroke="#22262a" strokeWidth={0.06} strokeLinejoin="round" style={SCALING} />
            ) : (
              <>
                {sheepLeg(-0.46, -swing, '#3a3532', dur)}
                {sheepLeg(0.12, swing, '#3a3532', dur)}
                {sheepLeg(-0.32, swing, '#544b47', dur)}
                {sheepLeg(0.3, -swing, '#544b47', dur)}
              </>
            )}
            <g>
              {asleep && move('translate', '0 0;0 -0.025;0 0', 3.6)}
              {walking && move('translate', '0 0;0 -0.03;0 0', dur! / 2)}
              <g>
                {!asleep && move('rotate', '0 -0.74 -0.1;0 -0.74 -0.1;18 -0.74 -0.1;-12 -0.74 -0.1;0 -0.74 -0.1', 3.4, '0;0.8;0.87;0.94;1')}
                {part(TAIL, '#efeae2', 0.05)}
              </g>
              {part(FLEECE, `url(#${id})`)}
              <path
                d="M-0.5,-0.14a0.1,0.1 0 0 1 0.19,0.02M-0.2,-0.22a0.1,0.1 0 0 1 0.19,0.02M-0.4,0.14a0.1,0.1 0 0 1 0.19,0.02M-0.08,0.1a0.1,0.1 0 0 1 0.19,0.02M-0.62,0.06a0.08,0.08 0 0 1 0.13,0.02"
                fill="none"
                stroke="#b9b0a3"
                strokeWidth={0.035}
                strokeLinecap="round"
                style={SCALING}
              />
              {/* the head, down in the grass to eat */}
              <g transform={eating ? 'translate(0.14 0.27) rotate(52 0.42 -0.15)' : asleep ? 'translate(0.03 0.17) rotate(16 0.42 -0.15)' : undefined}>
                <g>
                  {eating && move('rotate', '0 0.42 -0.15;-7 0.42 -0.15;0 0.42 -0.15', 0.55)}
                  {band('M0.4,-0.47C0.27,-0.3 0.29,-0.07 0.5,0.08', 0.12, 0.2)}
                  {part(FACE, '#4b4340', 0.05)}
                  <path d="M0.76,0.13C0.68,0.1 0.7,-0.04 0.82,-0.08C0.9,-0.1 0.97,-0.02 0.94,0.09C0.9,0.16 0.82,0.16 0.76,0.13Z" fill="#6a5f5a" />
                  <path d="M0.8,0.095Q0.86,0.11 0.91,0.075" fill="none" stroke="#22262a" strokeWidth={0.025} strokeLinecap="round" style={SCALING} />
                  <circle cx={0.89} cy={-0.015} r={0.02} fill="#22262a" />
                  <g>
                    {!emergency && !asleep && move('rotate', '0 0.48 -0.32;0 0.48 -0.32;-14 0.48 -0.32;0 0.48 -0.32', 4.6, '0;0.9;0.95;1')}
                    <path d="M0.5,-0.36C0.38,-0.38 0.22,-0.32 0.18,-0.2C0.28,-0.16 0.44,-0.18 0.52,-0.27Z" fill="#3a3532" stroke="#22262a" strokeWidth={0.03} style={SCALING} />
                    <path d="M0.45,-0.33C0.37,-0.33 0.28,-0.29 0.25,-0.23C0.32,-0.21 0.42,-0.23 0.47,-0.28Z" fill="#c98f8a" />
                  </g>
                  {part(TUFT, '#fbf9f5', 0.045)}
                  {emergency ? (
                    <path d="M0.63,-0.3l0.12,0.12m0,-0.12l-0.12,0.12" stroke="#fff" strokeWidth={0.04} strokeLinecap="round" style={SCALING} />
                  ) : asleep ? (
                    <path d="M0.61,-0.24Q0.69,-0.16 0.77,-0.23" fill="none" stroke="#fff" strokeWidth={0.04} strokeLinecap="round" style={SCALING} />
                  ) : (
                    <>
                      <ellipse cx={0.69} cy={-0.23} rx={0.075} ry={0.085} fill="#fff">
                        {loop('ry', '0.085;0.085;0.008;0.085', 4.2, '0;0.94;0.97;1')}
                      </ellipse>
                      <ellipse cx={0.71} cy={-0.22} rx={0.04} ry={0.05} fill="#17191b">
                        {loop('ry', '0.05;0.05;0.004;0.05', 4.2, '0;0.94;0.97;1')}
                      </ellipse>
                    </>
                  )}
                  <circle cx={0.45} cy={0.12} r={0.075} fill="#ffcf40" stroke="#22262a" strokeWidth={0.03} style={SCALING} />
                  <circle cx={0.45} cy={0.145} r={0.02} fill="#22262a" />
                </g>
              </g>
            </g>
          </g>
          {emergency && dizzy(-0.72, 0.1)}
          {asleep && zzz(0.68, -0.3)}
        </>
      )}
    />
  );
});

// asleep: z after z rising from the head
const zzz = (x: number, y: number) =>
  [0, 1, 2].map((i) => (
    <g key={i} opacity={0}>
      {loop('opacity', '0;1;1;0', 3.6, '0;0.2;0.65;1', i * 1.2)}
      {move('translate', `${x} ${y};${f(x + 0.12)} ${f(y - 0.2)};${f(x + 0.08)} ${f(y - 0.4)};${f(x + 0.24)} ${f(y - 0.62)}`, 3.6, undefined, i * 1.2)}
      <path d="M-0.1,-0.1H0.1L-0.1,0.1H0.1" fill="none" stroke="#22262a" strokeWidth={0.13} strokeLinecap="round" strokeLinejoin="round" style={SCALING} />
      <path d="M-0.1,-0.1H0.1L-0.1,0.1H0.1" fill="none" stroke="#fff" strokeWidth={0.065} strokeLinecap="round" strokeLinejoin="round" style={SCALING} />
    </g>
  ));

// little stars circling over the head
const dizzy = (cx: number, cy: number) =>
  [0, 1, 2].map((k) => {
    const round = Array.from({length: 13}, (_, i) => {
      const a = ((i / 12 + k / 3) % 1) * 2 * Math.PI;
      return `${f(cx + f(0.27 * Math.cos(a)))} ${f(cy + f(0.09 * Math.sin(a)))}`;
    });
    return (
      <path
        key={k}
        d="M0,-0.1L0.03,-0.035L0.1,-0.03L0.045,0.015L0.062,0.085L0,0.048L-0.062,0.085L-0.045,0.015L-0.1,-0.03L-0.03,-0.035Z"
        fill="#ffd54f"
        stroke="#22262a"
        strokeWidth={0.02}
        style={SCALING}
      >
        {move('translate', round.join(';'), 1.8)}
      </path>
    );
  });

// spines along an ellipse from one angle to another (degrees, clockwise from the front), out and back in
const spines = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, n: number, out: number) =>
  Array.from({length: 2 * n + 1}, (_, i) => {
    const a = ((from + ((to - from) * i) / (2 * n)) * Math.PI) / 180;
    const k = i % 2 ? out : 1;
    return `${f(cx + rx * k * Math.cos(a))},${f(cy + ry * k * Math.sin(a))}`;
  }).join('L');
// rows of light tips
const tips = (cx: number, cy: number, rows: readonly (readonly [number, number, number, number, number])[]) =>
  rows
    .flatMap(([rx, ry, from, to, n]) =>
      Array.from({length: n}, (_, i) => {
        const a = ((from + ((to - from) * i) / (n - 1)) * Math.PI) / 180;
        const [x, y] = [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
        return `M${f(x)},${f(y)}l${f(0.1 * Math.cos(a) - 0.04)},${f(0.1 * Math.sin(a))}`;
      }),
    )
    .join('');

const COAT = `M${spines(-0.17, 0.4, 0.66, 0.86, 176, 322, 11, 1.17)}L0.2,0.02L0.27,0.14L0.12,0.24L0.17,0.38L0.02,0.46L0.04,0.59L-0.12,0.64L-0.26,0.59L-0.42,0.64L-0.56,0.59L-0.7,0.62Z`;
const COAT_TIPS = tips(-0.17, 0.42, [
  [0.52, 0.68, 188, 312, 8],
  [0.38, 0.46, 192, 312, 6],
  [0.22, 0.24, 196, 330, 4],
]);
const SNOUT =
  'M0.12,-0.2C0.4,-0.24 0.6,-0.04 0.72,0.12C0.8,0.22 0.93,0.24 0.97,0.32C0.98,0.42 0.84,0.46 0.74,0.52C0.62,0.62 0.44,0.68 0.22,0.69H-0.5C-0.66,0.68 -0.74,0.6 -0.7,0.46Z';
const PAW = 'M-0.08,-0.08H0.07L0.075,0.07Q0.17,0.08 0.165,0.14Q0.16,0.18 0.12,0.18H-0.04Q-0.09,0.18 -0.085,0.13Z';
const BALL = `M${spines(0, 0.2, 0.55, 0.55, 0, 360, 20, 1.18)}Z`;
const BALL_TIPS = tips(0, 0.2, [
  [0.42, 0.42, 130, 395, 13],
  [0.27, 0.27, 140, 390, 8],
]);

const paw = (x: number, swing: number, fill: string, dur?: number) => limb(x, 0.66, swing, dur, part(PAW, fill, 0.035));

export const hedgehog = halting(({speed, emergency, blades, charging: asleep}) => {
  const walking = driving(speed);
  const dur = walking ? pace(speed, 0.22) : undefined;
  return (
    <Shaded
      draw={(id) => (
        <>
          <defs>
            {shade(id, 'across', [
              [0, '#8a6244'],
              [0.5, '#6a4830'],
              [1, '#442c1c'],
            ])}
            {shade(id + 's', 'across', [
              [0, '#f3d3a6'],
              [1, '#d3a877'],
            ])}
          </defs>
          {emergency || asleep ? (
            // curled up, trembling with only the eyes looking out, or asleep
            <g>
              {asleep ? move('translate', '0 0;0 -0.02;0 0', 3.6) : move('translate', '0 0;0.018 0;-0.018 0;0 0', 0.18)}
              {part(BALL, `url(#${id})`, 0.05)}
              <path d={BALL_TIPS} fill="none" stroke="#d9b48c" strokeWidth={0.045} strokeLinecap="round" style={SCALING} />
              <path d="M0.02,0.42C0.02,0.24 0.14,0.16 0.27,0.18C0.42,0.2 0.5,0.32 0.47,0.46C0.43,0.6 0.3,0.66 0.18,0.62C0.08,0.58 0.02,0.52 0.02,0.42Z" fill={`url(#${id}s)`} stroke="#3a2618" strokeWidth={0.04} style={SCALING} />
              {asleep ? (
                <path d="M0.1,0.35Q0.16,0.41 0.22,0.35M0.29,0.35Q0.35,0.41 0.41,0.35" fill="none" stroke="#17191b" strokeWidth={0.035} strokeLinecap="round" style={SCALING} />
              ) : (
                [0.16, 0.34].map((x) => (
                  <g key={x}>
                    <circle cx={x} cy={0.35} r={0.065} fill="#fff" />
                    <circle cx={x + 0.01} cy={0.36} r={0.038} fill="#17191b" />
                  </g>
                ))
              )}
              <circle cx={0.26} cy={0.48} r={0.05} fill="#17191b" />
              <path d="M-0.42,0.66C-0.2,0.84 0.2,0.84 0.42,0.66L0.36,0.58C0.16,0.72 -0.16,0.72 -0.36,0.58Z" fill={MOWER} stroke="#22262a" strokeWidth={0.03} style={SCALING} />
              {asleep && zzz(0.4, -0.02)}
            </g>
          ) : (
            <>
              {blades && grass(0.86)}
              {paw(-0.4, -24, '#a87a50', dur)}
              {paw(0.34, 24, '#a87a50', dur)}
              <g>
                {walking && move('rotate', '-1.5 -0.1 0.8;1.5 -0.1 0.8;-1.5 -0.1 0.8', dur!)}
                <g>
                  {/* the nose always sniffs, in the grass it goes up and down */}
                  {blades ? move('rotate', '6 0 0.5;13 0 0.5;6 0 0.5', 0.5) : move('rotate', '0 0 0.5;0 0 0.5;-3 0 0.5;0 0 0.5;-3 0 0.5;0 0 0.5', 3.6, '0;0.7;0.77;0.84;0.92;1')}
                  {part(SNOUT, `url(#${id}s)`, 0.06)}
                  <circle cx={0.44} cy={0.0} r={0.1} fill="#c99a69" stroke="#3a2618" strokeWidth={0.03} style={SCALING} />
                  <circle cx={0.45} cy={0.01} r={0.052} fill="#e3a79b" />
                  <ellipse cx={0.56} cy={0.35} rx={0.085} ry={0.05} fill="#ee9a86" fillOpacity={0.7} />
                  <ellipse cx={0.6} cy={0.15} rx={0.055} ry={0.07} fill="#17191b">
                    {loop('ry', '0.07;0.07;0.006;0.07', 3.8, '0;0.93;0.965;1')}
                  </ellipse>
                  <circle cx={0.62} cy={0.12} r={0.02} fill="#fff" />
                  <path d="M0.72,0.42Q0.79,0.44 0.84,0.4" fill="none" stroke="#3a2618" strokeWidth={0.03} strokeLinecap="round" style={SCALING} />
                  <circle cx={0.95} cy={0.29} r={0.085} fill="#17191b" />
                  <circle cx={0.93} cy={0.26} r={0.025} fill="#fff" fillOpacity={0.8} />
                </g>
                {/* the scarf round the neck, its end behind */}
                {band('M0.24,-0.16C0.34,0.1 0.3,0.4 0.12,0.62', 0.15, 0.22)}
                <path d="M0.255,0.02L0.35,0M0.25,0.26L0.34,0.28M0.17,0.46L0.25,0.52" stroke="#000" strokeOpacity={0.25} strokeWidth={0.04} style={SCALING} />
                {part(COAT, `url(#${id})`, 0.05)}
                <path d={COAT_TIPS} fill="none" stroke="#d9b48c" strokeWidth={0.045} strokeLinecap="round" style={SCALING} />
                {/* a leaf caught on the spines */}
                <path d="M-0.42,-0.3C-0.4,-0.46 -0.28,-0.54 -0.12,-0.52C-0.14,-0.36 -0.26,-0.26 -0.42,-0.3Z" fill="#e58a2b" stroke="#5b3010" strokeWidth={0.025} style={SCALING} />
                <path d="M-0.46,-0.24L-0.18,-0.47" stroke="#5b3010" strokeWidth={0.025} strokeLinecap="round" style={SCALING} />
              </g>
              {paw(-0.56, 24, '#c9986a', dur)}
              {paw(0.14, -24, '#c9986a', dur)}
            </>
          )}
        </>
      )}
    />
  );
});

const LAMB = wool(0, 0.3, 0.15, 0.09, 7, 0.5);
// the dark inside, a lamp in it while the mower is on its way
const inside = (awaited: boolean) => (awaited ? '#7a4a16' : '#2b1c12');
const BARN = 'M-0.76,0.9V-0.1L-0.52,-0.56L0,-0.84L0.52,-0.56L0.76,-0.1V0.9Z';
const BARN_ROOF = 'M-0.9,-0.02L-0.6,-0.63L0,-0.95L0.6,-0.63L0.9,-0.02';

export const barn = ({awaited = false}: DockLook = {}) => (
  <Shaded
    draw={(id) => (
      <>
        <defs>
          {shade(id, 'across', [
            [0, '#fff', 0.25],
            [0.45, '#fff', 0],
            [1, '#000', 0.24],
          ])}
          {shade(id + 'h', 'across', [
            [0, '#ffe08a'],
            [1, '#e0a52c'],
          ])}
        </defs>
        <path d={BARN_ROOF} fill="none" stroke="#000" strokeOpacity={0.3} strokeWidth={0.32} strokeLinejoin="round" strokeLinecap="round" style={SCALING} />
        <path d={BARN} fill="none" stroke="#000" strokeOpacity={0.3} strokeWidth={0.2} strokeLinejoin="round" style={SCALING} />
        <path d={BARN} fill={DOCK} stroke="#fff" strokeWidth={0.1} strokeLinejoin="round" style={SCALING} />
        <path d={BARN} fill={`url(#${id})`} />
        <path d="M-0.58,-0.4V0.9M-0.4,-0.58V0.9M-0.2,-0.7V0.9M0,-0.8V0.9M0.2,-0.7V0.9M0.4,-0.58V0.9M0.58,-0.4V0.9" stroke="#000" strokeOpacity={0.2} strokeWidth={0.025} style={SCALING} />
        <path d={BARN_ROOF} fill="none" stroke="#fff" strokeWidth={0.23} strokeLinejoin="round" strokeLinecap="round" style={SCALING} />
        <path d={BARN_ROOF} fill="none" stroke="#4d565f" strokeWidth={0.14} strokeLinejoin="round" strokeLinecap="round" style={SCALING} />
        <path d="M-0.86,-0.06L-0.57,-0.65L0,-0.955L0.57,-0.65L0.86,-0.06" fill="none" stroke="#8a949e" strokeWidth={0.035} strokeLinejoin="round" strokeLinecap="round" style={SCALING} />
        {/* the loft with the hay */}
        <path d="M-0.2,-0.12V-0.36Q-0.2,-0.54 0,-0.54T0.2,-0.36V-0.12Z" fill={inside(awaited)} stroke="#fff" strokeWidth={0.06} style={SCALING} />
        <path d="M-0.19,-0.13Q-0.17,-0.31 -0.06,-0.28Q0.02,-0.38 0.09,-0.27Q0.18,-0.28 0.19,-0.13L0.24,-0.02L0.14,-0.08L0.08,0.01L0,-0.08L-0.09,0.02L-0.13,-0.08L-0.23,-0.03Z" fill={`url(#${id}h)`} />
        {/* the door: the upper half open, the lower one with its cross, straw before it */}
        <path d="M-0.36,0.9V0.12H0.36V0.9Z" fill={inside(awaited)} />
        {/* the lamp, a sheep looking out for the mower */}
        {awaited && (
          <>
            <circle cx={0.24} cy={0.24} r={0.05} fill="#fff1b0">
              {loop('r', '0.045;0.075;0.045', 2.2)}
            </circle>
            <g>
              {move('translate', '0 0.4;0 0.4;0 0;0 0;0 0.4', 4, '0;0.1;0.22;0.88;1')}
              <path d={LAMB} fill="#fbf9f5" stroke="#22262a" strokeWidth={0.03} style={SCALING} />
              <path d="M-0.11,0.32C-0.11,0.24 0.11,0.24 0.11,0.32L0.08,0.5H-0.08Z" fill="#4b4340" />
              <path d="M-0.1,0.31L-0.24,0.35L-0.1,0.38ZM0.1,0.31L0.24,0.35L0.1,0.38Z" fill="#4b4340" />
              <circle cx={-0.045} cy={0.36} r={0.028} fill="#fff" />
              <circle cx={0.055} cy={0.36} r={0.028} fill="#fff" />
            </g>
          </>
        )}
        <path d="M-0.36,0.9V0.46H0.36V0.9Z" fill={DOCK} />
        <path d="M-0.36,0.9V0.46H0.36V0.9Z" fill="#000" fillOpacity={0.18} />
        <path d="M-0.36,0.9V0.12H0.36V0.9M-0.36,0.47H0.36M-0.33,0.5L0.33,0.87M0.33,0.5L-0.33,0.87" fill="none" stroke="#fff" strokeWidth={0.07} strokeLinejoin="round" style={SCALING} />
        <path d="M-0.55,0.93L-0.46,0.8L-0.38,0.88L-0.29,0.78L-0.2,0.88L-0.1,0.81L0,0.89L0.12,0.8L0.2,0.88L0.31,0.79L0.39,0.88L0.47,0.81L0.55,0.93Z" fill={`url(#${id}h)`} />
      </>
    )}
  />
);

// a leaf, its tip up before it's turned
const leaf = (x: number, y: number, size: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  const p = (u: number, v: number) => `${f(x + size * (u * Math.cos(a) - v * Math.sin(a)))},${f(y + size * (u * Math.sin(a) + v * Math.cos(a)))}`;
  return {
    shape: `M${p(0, -1)}C${p(0.55, -0.6)} ${p(0.65, 0.3)} ${p(0, 0.9)}C${p(-0.65, 0.3)} ${p(-0.55, -0.6)} ${p(0, -1)}Z`,
    rib: `M${p(0, -0.65)}L${p(0, 1.2)}`,
  };
};
const AUTUMN = '#ffb300';
const drawLeaf = ({shape, rib}: ReturnType<typeof leaf>, tint?: React.ReactNode) => (
  <>
    <path d={shape} fill={AUTUMN} stroke="#4a260c" strokeOpacity={0.55} strokeWidth={0.03} style={SCALING} />
    {tint}
    <path d={rib} stroke="#4a260c" strokeOpacity={0.5} strokeWidth={0.025} strokeLinecap="round" style={SCALING} />
  </>
);
const HEAP = 'M-0.97,0.88C-1.0,0.5 -0.84,0.16 -0.56,-0.08C-0.38,-0.24 -0.2,-0.32 0.02,-0.32C0.24,-0.32 0.44,-0.22 0.6,-0.06C0.86,0.18 1.0,0.52 0.97,0.88Z';
// one blowing off
const LOOSE = leaf(0, 0, 0.17, 30);
// in rows from the top down, each over the one above it, turned this way and that
const LEAVES = [-0.3, -0.12, 0.1, 0.32, 0.54, 0.76].flatMap((y, row) => {
  const half = 0.9 * Math.sqrt(1 - ((y - 0.95) / 1.32) ** 2);
  const n = Math.max(2, Math.round(half / 0.13));
  return Array.from({length: n}, (_, i) => leaf(-half + (2 * half * (i + (row % 2 ? 0.35 : 0.6))) / n, y + 0.05 * Math.sin(i * 2.4 + row), 0.2, (i * 137 + row * 61) % 360));
});
// what lies over the leaves' color: every other leaf darker, lighter, brown or red
const TINTS = [
  ['#fff', 0.22],
  ['#7a3b12', 0.55],
  ['#000', 0.16],
  ['#c8331f', 0.62],
  ['#fff', 0.05],
] as const;

export const leafHeap = ({awaited = false}: DockLook = {}) => (
  <>
    <path d={HEAP} fill="none" stroke="#000" strokeOpacity={0.3} strokeWidth={0.14} strokeLinejoin="round" style={SCALING} />
    <path d={HEAP} fill="#6b3c16" />
    {LEAVES.map((l, i) => {
      const [tint, opacity] = TINTS[(i * 3) % TINTS.length];
      return (
        <g key={i}>
          {drawLeaf(l, <path d={l.shape} fill={tint} fillOpacity={opacity} />)}
        </g>
      );
    })}
    {/* the way in */}
    <path d="M-0.29,0.88C-0.32,0.52 -0.18,0.34 0,0.34S0.32,0.52 0.29,0.88Z" fill="#24140a" stroke="#4a260c" strokeWidth={0.05} style={SCALING} />
    <path d="M-0.18,0.88C-0.18,0.62 -0.1,0.5 0,0.5S0.18,0.62 0.18,0.88Z" fill="#000" fillOpacity={0.45} />
    {/* eyes in the dark looking out for the mower, a leaf blowing off */}
    {awaited && (
      <>
        {[-0.09, 0.09].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy={0.62} rx={0.062} ry={0.075} fill="#fff">
              {loop('ry', '0.075;0.075;0.006;0.075;0.006;0.075;0.075', 3, '0;0.7;0.75;0.8;0.85;0.9;1')}
            </ellipse>
            <circle cx={x} cy={0.63} r={0.032} fill="#17191b">
              {loop('r', '0.032;0.032;0.004;0.032;0.004;0.032;0.032', 3, '0;0.7;0.75;0.8;0.85;0.9;1')}
            </circle>
          </g>
        ))}
        {[0, 1.4].map((begin, i) => (
          <g key={begin} opacity={0}>
            {loop('opacity', '0;1;1;0', 2.8, '0;0.15;0.7;1', begin)}
            {move('translate', i ? '-0.3 -0.2;-0.1 -0.62;0.4 -0.7;0.95 -0.4' : '0.2 -0.3;0.4 -0.72;0.8 -0.6;1.2 -0.1', 2.8, undefined, begin)}
            <g>
              {move('rotate', '0;160;300', 2.8, undefined, begin)}
              <path d={LOOSE.shape} fill={AUTUMN} stroke="#4a260c" strokeOpacity={0.7} strokeWidth={0.03} style={SCALING} />
              <path d={LOOSE.rib} stroke="#4a260c" strokeOpacity={0.6} strokeWidth={0.025} style={SCALING} />
            </g>
          </g>
        ))}
      </>
    )}
    {[leaf(-0.24, 0.84, 0.15, 70), leaf(0.2, 0.86, 0.14, -75)].map((l, i) => (
      <g key={i}>{drawLeaf(l)}</g>
    ))}
  </>
);
