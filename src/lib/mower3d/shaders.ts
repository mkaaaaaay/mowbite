// The shaders of the 3D view (GLSL ES 3.00). Shared by all: the light round the mower, the fog and the tone of the
// picture. ambient, sunColor: the light of the sky and the sun, sun: the way to it, exposure, wet, snow and fog: 0..1

// the middle of the lawn, ahead of the mower's point (m)
export const CENTER = 0.25;
const AHEAD = CENTER.toFixed(2);
const MIDDLE = `vec2(${AHEAD}, 0.)`;
// half the side of the square of lawn round the mower that's drawn cut (lib/mower3d/mown) (m)
export const MOWN_HALF = 2.25;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform vec3 ambient, sun, sunColor;
uniform float exposure, wet, snow, fog;

float noise(vec2 v) { return fract(sin(dot(v, vec2(12.9898, 78.233))) * 43758.5453); }

vec3 fogged(vec3 c, vec3 p) {
  return mix(c, (ambient + sunColor * .3) * vec3(.40, .43, .47), fog * (.07 + .07 * smoothstep(.22, .0, p.z)));
}

// what's seen in a direction, blurred by the roughness: ground, sky, the sun, a second lamp and a strip of light
vec3 surround(vec3 d, float rough) {
  vec3 c = mix(vec3(.10, .12, .10), vec3(.30, .34, .42), smoothstep(-.35 - rough * .4, .25 + rough * .4, d.z));
  c = mix(c, vec3(.55, .66, .88) * .9, smoothstep(.1, 1., d.z));
  float disc = smoothstep(.80 - rough * .55, .93 + rough * .05, dot(d, sun));
  float lamp = smoothstep(.86 - rough * .5, .95 + rough * .04, dot(d, normalize(vec3(-.75, -.55, .42))));
  float strip = smoothstep(.10 + rough * .3, .0, abs(d.z - .62)) * smoothstep(.2, .9, d.x * .6 - d.y * .5 + .3);
  c += vec3(.55, .70, 1.) * lamp * mix(3., .8, rough) + vec3(.8, .9, 1.) * strip * (1. - rough) * 1.2;
  return c * ambient + sunColor * disc * mix(5.2, 1., rough);
}

vec3 toned(vec3 c) {
  c *= exposure;
  c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14);
  return pow(clamp(c, 0., 1.), vec3(1. / 2.2));
}
`;

// the mower and its station. a material (part) of 2 is one of the light strips, its shade says which LED
export const SOLID_VERTEX =
  HEAD +
  `layout(location = 0) in vec3 point;
layout(location = 1) in vec4 normalShade;
layout(location = 2) in vec4 colorRough;
layout(location = 3) in float metal;
uniform mat4 view, model;
out vec3 at, normal, own;
out vec4 color;
out float shade, material;
void main() {
  own = point * 1.024;
  vec4 q = model * vec4(own, 1.);
  at = q.xyz;
  normal = mat3(model) * normalShade.xyz;
  shade = normalShade.w;
  color = colorRough;
  material = metal;
  gl_Position = view * q;
}`;

// tint: a color laid over the part by its alpha, mode: 0 as it is, 1 see-through, 2 the blade's disc at full speed
export const SOLID_FRAGMENT =
  HEAD +
  `in vec3 at, normal, own;
in vec4 color;
in float shade, material;
uniform vec3 eye, ledLight;
uniform vec4 tint;
uniform float mode, gray, reach, snowOn;
uniform sampler2D leds;
out vec4 result;
void main() {
  if (length(at.xy - ${MIDDLE}) > reach) discard;
  vec3 N = normalize(normal), E = normalize(eye - at);
  if (!gl_FrontFacing) N = -N;
  float facing = max(dot(N, E), 0.);

  if (material > 1.5) {
    vec3 e = texture(leds, vec2(shade, .5)).rgb;
    float s = max(e.r, max(e.g, e.b));
    vec3 off = vec3(.42, .45, .48) * (surround(N, 1.) * .75 + sunColor * max(dot(N, sun), 0.) * 1.2) * (1. - min(1., s * 1.15));
    result = vec4(toned(off + e * .62 + s * s * .05), mix(1., .9, mode));
    return;
  }
  if (mode > 1.5) {
    float turn = atan(own.y, own.x);
    result = vec4(vec3(.66, .69, .72) * (.75 + .5 * pow(.5 + .5 * cos(turn * 3.), 6.)), tint.a * (.30 + .45 * pow(.5 + .5 * cos(turn * 3.), 3.)));
    return;
  }
  if (mode > .5 && tint.a < .01) {
    float rim = pow(1. - facing, 2.2);
    result = vec4(mix(vec3(.16, .27, .44), vec3(.72, .90, 1.), rim) + color.rgb * .25, .13 + .75 * rim);
    return;
  }

  vec3 base = color.rgb * color.rgb;
  float rough = color.a, metal = clamp(material, 0., 1.);
  base = mix(base, tint.rgb * tint.rgb, tint.a);
  if (gray > 0.) base = mix(base, vec3(dot(base, vec3(.33))), gray);
  // the grain of the plastic, close by
  vec3 cell = floor(own * 900.);
  float grain = fract(sin(dot(cell, vec3(12.98, 78.23, 37.72))) * 43758.5);
  if (metal < .1 && color.r < .32) base *= 1. + (grain - .5) * .5 * smoothstep(1.6, .7, length(eye - at));

  // wet: darker and shinier, drops on what faces up
  if (wet > .01) {
    float up = smoothstep(.15, .75, N.z) * smoothstep(.35, .8, shade);
    base *= 1. - .22 * wet * (1. - metal);
    rough = mix(rough, rough * .45, wet * (.3 + .6 * up));
    vec2 q = own.xy * 115., c = floor(q);
    float h1 = noise(c), h2 = noise(c + 7.3);
    vec2 u = fract(q) - vec2(.3 + .4 * h1, .3 + .4 * h2);
    float size = .10 + .20 * h2, d = length(u);
    if (h1 < .5 * wet && d < size && N.z > .25 && length(eye - at) < 2.6) {
      N = normalize(N + vec3(u / size * .7, 0.));
      rough = .07;
      facing = max(dot(N, E), 0.);
    }
  }
  if (snow * snowOn > .01) {
    float s = smoothstep(.50, .86, N.z * (.52 + .42 * snow * snowOn) + noise(floor(own.xy * 260.)) * .13 + noise(floor(own.xy * 70.)) * .07) *
      smoothstep(.25, .7, shade) * .86;
    base = mix(base, vec3(.74, .78, .84), s);
    rough = mix(rough, .85, s);
    metal *= 1. - s;
  }

  vec3 diffuse = surround(N, 1.) * .72 * shade + sunColor * max(dot(N, sun), 0.) * 1.75 * smoothstep(.25, .85, shade);
  vec3 f0 = mix(vec3(.045), base, metal);
  vec3 fresnel = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - facing, 5.);
  vec3 shine = surround(reflect(-E, N), rough) * fresnel * mix(1., .55, rough) * mix(shade, 1., .25);
  vec3 H = normalize(sun + E);
  float a2 = pow(rough, 4.), nh = max(dot(N, H), 0.), dd = nh * nh * (a2 - 1.) + 1.;
  shine += sunColor * fresnel * min(a2 / (3.14 * dd * dd), 14.) * max(dot(N, sun), 0.) * .30 * shade;
  diffuse += ledLight * .16 * smoothstep(.34, .02, length(vec3(.52, 0., .13) - own)) * max(N.z * .6 + .4, 0.);
  // a lamp from below for the view from there
  diffuse += vec3(1., .97, .92) * (1.1 * facing + .25) * smoothstep(.05, -.25, E.z) * (.35 + .65 * shade);
  vec3 c = base * (1. - metal) * diffuse + shine + tint.rgb * tint.rgb * tint.a * .35;
  result = vec4(toned(fogged(c, at)), 1.);
  if (gray > 0.) result.rgb *= mix(1., .6, gray);
}`;

// shared by the grass and the ground under it. the way the mower takes: its bend (1/m), 1 ahead or -1 back, how much it
// shows and half its width, wayFrom: where it begins ahead and behind. x: between the lines, y: on them. mown: the strips
// cut round the mower
const LAWN =
  HEAD +
  `uniform vec4 track, dock;
uniform vec2 wayFrom;
uniform sampler2D contactShadow, sunShadow, mown;
uniform float sunShadowOn, gray, mownOn;
uniform vec3 ledLight;

vec2 trackAt(vec2 p, float edge) {
  float bend = track.x;
  float d = abs(bend) < .02 ? p.y : 1. / bend - sign(bend) * length(vec2(p.x, p.y - 1. / bend));
  float on = track.y > 0. ? smoothstep(wayFrom.x, wayFrom.x + .12, p.x) : smoothstep(wayFrom.y, wayFrom.y - .12, p.x);
  on *= track.z * edge * edge;
  d = abs(d);
  float w = track.w;
  return vec2(smoothstep(w, w - .09, d) * .25 + smoothstep(w - .07, w, d) * step(d, w) * .75, smoothstep(.0075, .0025, abs(d - w))) * on;
}

float contactAt(vec2 p) {
  vec2 q = (p - vec2(-.45, -.7)) / 1.4;
  return mix(1., texture(contactShadow, q).r, step(0., q.x) * step(q.x, 1.) * step(0., q.y) * step(q.y, 1.));
}
float sunShadowAt(vec2 p) { return textureLod(sunShadow, (p - ${MIDDLE}) / 3.6 + .5, 1.4).r; }
// x: how much it's cut there, y: how light the way it was cut. from the middle of the lawn, by the compass
vec2 mownAt(vec2 p) { return texture(mown, p * ${(0.5 / MOWN_HALF).toFixed(5)} + .5).rg * vec2(mownOn, 1.); }
float stripeAt(vec2 world) { return mix(smoothstep(-.12, .12, sin(world.y * 9.)), .30, mownOn); }
vec3 grayed(vec3 c) { return mix(c, vec3(dot(c, vec3(.33))) * .6, gray); }
`;

// one blade of grass, drawn many times over: a field that passes by under the mower. offset: its middle (x, y) and the
// mower's heading, size: half the field, slope: the ground's, length: of the blades. prints: where the wheels stand, half
// the track and the front ones (ahead, to the side), box: the middle of the body, half as long and wide
export const GRASS_VERTEX =
  LAWN +
  `layout(location = 0) in vec4 seed;
layout(location = 1) in vec2 corner;
uniform mat4 view;
uniform vec3 offset, eye, prints, box;
uniform vec2 slope;
uniform float size, time, bladeLength, wind;
out vec3 color;
out float edge;
out vec2 ground;
void main() {
  float s = sin(offset.z), c = cos(offset.z), span = 2. * size;
  vec2 q = mod(seed.xy * span - offset.xy + size, span) - size;
  vec2 world = q + offset.xy;
  vec2 g = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
  float far = length(g);
  edge = smoothstep(size, size - .13, far);

  // pressed down by the wheels, short under the mower and on the way, none on the station's plate
  vec2 m = g + ${MIDDLE};
  float press = 1.;
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? 1. : -1.;
    press = min(press, smoothstep(.02, .055, length(max(abs(m - vec2(0., side * prints.x)) - vec2(.03, .02), 0.))));
    press = min(press, smoothstep(.015, .05, length(max(abs(m - vec2(prints.y, side * prints.z)) - vec2(.022, .02), 0.))));
  }
  float under = smoothstep(.03, -.02, max(abs(m.x - box.x) - box.y, abs(m.y) - box.z));
  vec2 way = trackAt(m, smoothstep(1., .42, far / size));
  vec2 dq = m - dock.xy;
  dq = vec2(cos(dock.z) * dq.x + sin(dock.z) * dq.y, -sin(dock.z) * dq.x + cos(dock.z) * dq.y);
  float plate = dock.w * smoothstep(.02, -.01, max(abs(dq.x + .04) - .185, abs(dq.y) - .252));
  vec2 cut = mownAt(q);
  float H = (1. - .93 * plate) * mix(1. + .32 * mownOn, .46, cut.x) * (.020 + .022 * seed.z) * mix(1., .62, max(way.x * .5, way.y)) * edge * bladeLength * mix(1., .55, under) * mix(.12, 1., press);

  float turn = seed.w * 6.283, tip2 = corner.y * corner.y;
  vec2 lean = vec2(cos(turn), sin(turn));
  float across = corner.x * .0030 * (1. - corner.y * .85) * (.5 + .5 * edge);
  vec2 sway = vec2(.5, .3) * sin(time * 1.7 + world.x * 7. + world.y * 5.) * .10 * wind * H * tip2;
  vec3 P = vec3(g + vec2(-lean.y, lean.x) * across + lean * (.35 + .5 * seed.z) * H * tip2 + sway, H * corner.y);
  P.z += dot(P.xy, slope);
  P.x += ${AHEAD};

  float contact = contactAt(P.xy);
  color = mix(vec3(.050, .115, .022), vec3(.085, .170, .034), stripeAt(world)) * (.75 + .6 * seed.z);
  color = mix(color, mix(vec3(.082, .160, .034), vec3(.135, .235, .060), cut.y) * (.85 + .4 * seed.z), cut.x);
  color *= mix(.38, 1.35, corner.y) * mix(.16, 1., contact * contact);
  color += vec3(.10, .13, .03) * tip2 * seed.z * contact;
  float wave = pow(.5 + .5 * cos(abs(g.x) * 7. - time * 2.6), 10.);
  color += vec3(.030, .085, .115) * way.x * (.35 + .65 * corner.y) * (1. + 1.1 * wave);
  color = mix(color, vec3(.42, .62, .80), way.y * .85);
  float lit = 1. - sunShadowOn * sunShadowAt(P.xy - sun.xy / max(sun.z, .2) * P.z);
  color = mix(color, vec3(.30, .325, .36) * mix(.4, 1., contact * contact), clamp(snow * (.05 + .85 * corner.y) * (.35 + .75 * seed.z), 0., .9)) * (1. - .20 * wet);
  float through = sunShadowOn * lit * .9 * tip2 * pow(max(dot(normalize(P - eye), sun), 0.), 3.);
  color *= ambient * .42 + sunColor * vec3(1., 1.06, 1.18) * (.58 * lit + through);
  color = fogged(color * 2.3, P) / 2.3;
  ground = P.xy;
  gl_Position = view * vec4(P, 1.);
}`;

export const GRASS_FRAGMENT =
  LAWN +
  `in vec3 color;
in float edge;
in vec2 ground;
out vec4 result;
void main() {
  float d = length((ground - vec2(.62, 0.)) * vec2(1., .8));
  vec3 c = color * 2.3 + ledLight * (color * .55) * smoothstep(.30, .0, d) * smoothstep(.46, .60, ground.x);
  result = vec4(toned(grayed(c)), smoothstep(0., .35, edge));
}`;

export const GROUND_VERTEX =
  HEAD +
  `layout(location = 0) in vec2 corner;
uniform mat4 view;
uniform vec3 offset;
uniform vec2 slope;
uniform float size;
out vec2 disc, world;
void main() {
  disc = corner;
  vec3 P = vec3(corner * size, 0.);
  float s = sin(offset.z), c = cos(offset.z);
  world = offset.xy + vec2(c * P.x - s * P.y, s * P.x + c * P.y);
  P.z = dot(P.xy, slope);
  P.x += ${AHEAD};
  gl_Position = view * vec4(P, 1.);
}`;

// below: seen from under the lawn, it lets the mower through
export const GROUND_FRAGMENT =
  LAWN +
  `in vec2 disc, world;
uniform vec3 offset;
uniform float size, below;
out vec4 result;
void main() {
  float r = length(disc);
  vec2 P = disc * size + ${MIDDLE};
  float contact = contactAt(P), light = mix(.4, 1., contact * contact);
  float grain = .8 + .4 * noise(floor(world * 240.));
  vec2 cut = mownAt(world - offset.xy);
  vec3 c = mix(vec3(.030, .062, .014), vec3(.044, .088, .020), stripeAt(world)) * grain;
  c = mix(c, mix(vec3(.060, .118, .026), vec3(.098, .172, .046), cut.y) * grain, cut.x);
  c *= mix(.2, 1., contact * contact);
  c = mix(c, vec3(.20, .215, .24) * light, snow * .30 * (.55 + .45 * noise(floor(world * 420.))));
  c *= (1. - .20 * wet) * (ambient * .42 + sunColor * vec3(1., 1.06, 1.18) * .58 * (1. - sunShadowOn * sunShadowAt(P)));
  vec2 way = trackAt(P, smoothstep(1., .42, r));
  c += vec3(.010, .032, .046) * way.x;
  c = mix(c, vec3(.34, .52, .70), way.y * .9);
  c = fogged(c * 1.5, vec3(P, 0.)) + ledLight * c * .35 * smoothstep(.30, 0., length(P - vec2(.62, 0.))) * smoothstep(.46, .60, P.x);
  result = vec4(toned(grayed(c)), smoothstep(1., .86, r) * mix(1., .14, below));
}`;

// the sun's shadow on the ground, seen from above
export const SHADOW_VERTEX =
  HEAD +
  `layout(location = 0) in vec3 point;
uniform mat4 model;
void main() {
  vec4 q = model * vec4(point * 1.024, 1.);
  vec2 s = q.xy - sun.xy / max(sun.z, .2) * max(q.z, 0.);
  gl_Position = vec4((s - ${MIDDLE}) / 1.8, 0., 1.);
}`;
export const SHADOW_FRAGMENT = `#version 300 es
precision mediump float;
out vec4 result;
void main() { result = vec4(1.); }`;

// the strips cut on the lawn, seen from above
export const MOWN_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 corner;
uniform vec3 offset;
out float light;
void main() {
  light = corner.z;
  gl_Position = vec4((corner.xy - offset.xy) / ${MOWN_HALF.toFixed(2)}, 0., 1.);
}`;
export const MOWN_FRAGMENT = `#version 300 es
precision mediump float;
in float light;
out vec4 result;
void main() { result = vec4(1., light, 0., 1.); }`;

// what falls or drifts over the lawn, kind 0: rain as fine lines, 1: snow as soft flakes, 2: a few banks of fog just over
// the grass. drift: with the wind, aspect: height by width of the picture
export const AIR_VERTEX =
  HEAD +
  `layout(location = 0) in vec4 seed;
layout(location = 1) in vec2 corner;
uniform mat4 view;
uniform vec2 drift;
uniform float kind, size, time, aspect;
out vec2 at;
out float strength;
void main() {
  at = corner;
  float turn = seed.x * 6.2832;
  if (kind > 1.5) {
    float a = turn + time * (.012 + .014 * seed.w), r = sqrt(seed.y) * size * .74;
    vec4 q = view * vec4(${AHEAD} + cos(a) * r, sin(a) * r * .92, .035 + .085 * seed.z, 1.);
    q.xy += corner * vec2((.34 + .26 * seed.w) * aspect, .060 + .055 * seed.z) * 1.9;
    strength = .15 + .09 * seed.x;
    gl_Position = q;
    return;
  }
  float speed = kind > .5 ? .30 + .25 * seed.w : 3.6 + 1.2 * seed.w, top = .95;
  float z = fract(seed.z - time * speed / top);
  vec3 P = vec3(vec2(cos(turn), sin(turn)) * sqrt(seed.y) * size * .92 + ${MIDDLE} + drift * (1. - z) * .35, z * top);
  float shown = smoothstep(1., .72, z) * smoothstep(0., .03, z);
  if (kind > .5) {
    P.xy += vec2(sin(time * 1.1 + seed.w * 40.), cos(time * .9 + seed.x * 40.)) * .03;
    vec4 q = view * vec4(P, 1.);
    q.xy += corner * (.0065 + .0070 * seed.w) * vec2(aspect, 1.);
    strength = .92 * shown;
    gl_Position = q;
  } else {
    vec4 q0 = view * vec4(P, 1.), q1 = view * vec4(P + vec3(-drift * .022, .040 + .035 * seed.w), 1.), q = mix(q0, q1, corner.y * .5 + .5);
    vec2 along = normalize((q1.xy / q1.w - q0.xy / q0.w) * vec2(1. / aspect, 1.) + 1e-5);
    q.xy += vec2(-along.y * aspect, along.x) * corner.x * .0019 * q.w;
    strength = (.27 + .22 * seed.w) * shown;
    gl_Position = q;
  }
}`;
export const AIR_FRAGMENT =
  HEAD +
  `in vec2 at;
in float strength;
uniform float kind;
out vec4 result;
void main() {
  float a = kind > 1.5 ? max(0., exp(-3.6 * dot(at, at)) - .027)
    : kind > .5 ? smoothstep(1., .2, length(at))
    : (1. - at.x * at.x) * smoothstep(-1., .3, at.y) * smoothstep(1., .5, at.y);
  result = vec4(toned(vec3(.55, .62, .72) * (ambient * .8 + sunColor * .4) + .05), a * strength);
}`;

// the glow round an LED
export const GLOW_VERTEX =
  HEAD +
  `layout(location = 0) in vec2 corner;
uniform mat4 view, model;
uniform vec3 center;
uniform vec2 extent;
out vec2 at;
void main() {
  at = corner;
  vec4 q = view * model * vec4(center, 1.);
  q.xy += corner * extent;
  q.z -= .002 * q.w;
  gl_Position = q;
}`;
export const GLOW_FRAGMENT =
  HEAD +
  `in vec2 at;
uniform vec3 color;
uniform float strength;
out vec4 result;
void main() {
  float a = exp(-dot(at, at) * 5.) - .0067;
  result = vec4(color * max(a, 0.) * strength, 0.);
}`;
