// The shaders of the 3D view (GLSL ES 3.00). Shared by all: the light round the mower, the fog and the tone of the
// picture. ambient, sunColor: the light of the sky and the sun, sun: the way to it, exposure, wet, snow and fog: 0..1

// the middle of the lawn, ahead of the mower's point (m)
export const CENTER = 0.25;
const AHEAD = CENTER.toFixed(2);
const MIDDLE = `vec2(${AHEAD}, 0.)`;
// half the side of the square of lawn round the mower that's drawn cut (lib/mower3d/mown) (m)
export const MOWN_HALF = 2.25;
// how many lamps on the lawn at most (lib/mower3d/glow)
export const LAMPS = 8;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform vec3 ambient, sun, sunColor;
uniform float exposure, wet, snow, fog;
#ifdef STAGE
// a sheet of light that runs over the paint: across that way, how bright
uniform vec4 sheet;
#endif

float noise(vec2 v) { return fract(sin(dot(v, vec2(12.9898, 78.233))) * 43758.5453); }
// the same without squares to be seen, close up too
float softNoise(vec2 v) {
  vec2 i = floor(v), f = fract(v);
  f = f * f * (3. - 2. * f);
  return mix(mix(noise(i), noise(i + vec2(1., 0.)), f.x), mix(noise(i + vec2(0., 1.)), noise(i + 1.), f.x), f.y);
}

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
#ifdef STAGE
  c += vec3(.80, .92, 1.) * smoothstep(.05 + rough * .35, .0, abs(dot(d, sheet.xyz))) * sheet.w * (1. - rough * .75);
#endif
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
#ifdef STAGE
uniform float mirror;
#endif
out vec3 at, normal, own;
out vec4 color;
out float shade, material;
void main() {
  own = point * 1.024;
  vec4 q = model * vec4(own, 1.);
  at = q.xyz;
  shade = normalShade.w;
  color = colorRough;
  material = metal;
#ifdef STAGE
  // (what's made longer or wider keeps its normals upright on its faces)
  mat3 m = mat3(model);
  normal = m * (normalShade.xyz / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])));
  q.z *= mirror;
#else
  normal = mat3(model) * normalShade.xyz;
#endif
  gl_Position = view * q;
}`;

// tint: a color laid over the part by its alpha, mode: 0 as it is, 1 see-through, 2 the blade's disc at full speed, 3 a
// hologram (hologram: how much it shows, how far its lines ran and how far apart they are, in pixels), 4 a body of light on
// the stage, 5 nothing but light there: the tint's color by its alpha, as much as the corners' own says. glow: a light of its own
// over it by its alpha, as bright however dark the scene is (dim, a part of the exposure). glowHow: how much of it is on the faces
// and on the edges. glowEdge: only from this high up to where it's all and where it's none (0: everywhere)
export const SOLID_FRAGMENT =
  HEAD +
  `in vec3 at, normal, own;
in vec4 color;
in float shade, material;
uniform vec3 eye, ledLight;
uniform vec4 tint, glow;
uniform vec3 glowEdge;
uniform vec2 glowHow;
uniform float mode, gray, reach, snowOn, dim;
uniform vec3 hologram;
uniform sampler2D leds;
#ifdef STAGE
// mirror: -1 upside down under the floor, seen that much through it (fade). scan: built up along a way (by the part's own
// point) to scanTo.x, its front as bright as scanTo.y. key: the way to a lamp of the stage's own
uniform float mirror, fade;
uniform vec4 scan;
uniform vec2 scanTo;
uniform vec3 key, keyColor;
// the light on the edges from behind on both sides
const vec3 RIM_A = vec3(-.517, .775, .362), RIM_A_COLOR = vec3(.5, 1.1, 2.2);
const vec3 RIM_B = vec3(-.571, -.778, .259), RIM_B_COLOR = vec3(.75, .6, 1.9);
#endif
out vec4 result;
vec4 asHologram(vec3 c, float facing) {
  c = mix(c, vec3(.275, .647, 1.), .62) * 1.5 + vec3(.12, .30, .48) * pow(1. - facing, 3.);
  c *= 1. - .55 * step(mod(gl_FragCoord.y + hologram.y, hologram.z), hologram.z * .375);
#ifdef STAGE
  // below 0 it's looked into: only its edges
  if (hologram.x < 0.) c *= .11 + 1.25 * pow(1. - facing, 1.7);
#endif
  return vec4(min(c, 1.) * abs(hologram.x), 0.);
}
float onEdge() {
  return smoothstep(glowEdge.z, glowEdge.y, own.z) * smoothstep(glowEdge.x - .01, glowEdge.x, own.z);
}
void main() {
  vec3 N = normalize(normal), E = normalize(eye - at);
#ifdef STAGE
  if (gl_FrontFacing == (mirror < 0.)) N = -N;
  float facing = max(dot(N, E), 0.);
  // solid up to the scan, a hologram beyond
  float past = scan.w > .5 ? dot(own, scan.xyz) - scanTo.x : -1.;
  if (scan.w > .5 && (mode > 2.5 ? past < 0. : past > 0.)) discard;
  float front = scan.w > .5 ? exp(-abs(past) * 70.) * scanTo.y : 0.;
  if (mode > 4.5) {
    result = vec4(color.rgb * color.rgb * tint.rgb * tint.a, 0.);
    return;
  }
  if (mode > 3.5) {
    // a body of light: glass with a line every 5 cm
    vec2 grid = at.xy / .05, wide = max(fwidth(grid), vec2(1e-4));
    vec2 g = (1. - min(abs(fract(grid + .5) - .5) / wide, 1.)) * smoothstep(.55, .18, wide);
    float rim = pow(1. - facing, 2.);
    vec3 c = vec3(.16, .40, .80) * (.10 + .9 * rim) + vec3(.40, .74, 1.) * max(g.x, g.y) * (.26 + .5 * rim) + vec3(.7, .9, 1.) * front * 1.6;
    c += surround(reflect(-E, N), .3) * .07 * (.4 + .6 * rim);
    result = vec4(min(c, 1.4) * hologram.x, 0.);
    return;
  }
#else
  if (length(at.xy - ${MIDDLE}) > reach) discard;
  if (!gl_FrontFacing) N = -N;
  float facing = max(dot(N, E), 0.);
#endif

  if (material > 1.5) {
    vec3 e = texture(leds, vec2(shade, .5)).rgb;
    float s = max(e.r, max(e.g, e.b));
    vec3 off = vec3(.42, .45, .48) * (surround(N, 1.) * .75 + sunColor * max(dot(N, sun), 0.) * 1.2) * (1. - min(1., s * 1.15));
    result = vec4(toned(off + e * .62 + s * s * .05), mix(1., .9, mode));
    if (mode > 2.5) result = asHologram(result.rgb, facing);
#ifdef STAGE
    else if (mirror < 0.) result.a = fade * exp(-max(at.z, 0.) * 4.5);
#endif
    return;
  }
  if (mode > 1.5 && mode < 2.5) {
    float turn = atan(own.y, own.x);
    result = vec4(vec3(.66, .69, .72) * (.75 + .5 * pow(.5 + .5 * cos(turn * 3.), 6.)), tint.a * (.30 + .45 * pow(.5 + .5 * cos(turn * 3.), 3.)));
    return;
  }
  // what's quite black is only the dark behind its openings, there's none of it in glass and in a hologram
  bool glass = mode > .5 && mode < 1.5 && tint.a < .01;
  if ((glass || mode > 2.5) && material < .5 && max(color.r, max(color.g, color.b)) < .002) discard;
  if (glass) {
    float rim = pow(1. - facing, 2.2);
    result = vec4(mix(vec3(.16, .27, .44), vec3(.72, .90, 1.), rim) + color.rgb * .25, .13 + .75 * rim);
    if (glowEdge.z > 0.) result = mix(result, vec4(min(glow.rgb * (.85 + .5 * rim) + .25 * rim, 1.), .85 + .15 * rim), glow.a * onEdge());
    return;
  }

  vec3 base = color.rgb * color.rgb;
  float rough = color.a, metal = clamp(material, 0., 1.);
  base = mix(base, tint.rgb * tint.rgb, tint.a);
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
#ifdef STAGE
  float lamp = max(dot(N, key), 0.);
  diffuse += keyColor * lamp * (.4 + .6 * shade);
  float nk = max(dot(N, normalize(key + E)), 0.), dk = nk * nk * (a2 - 1.) + 1.;
  shine += keyColor * fresnel * min(a2 / (3.14 * dk * dk), 10.) * lamp * .35 * shade;
  shine += (RIM_A_COLOR * max(dot(N, RIM_A) + .25, 0.) + RIM_B_COLOR * max(dot(N, RIM_B) + .25, 0.)) * pow(1. - facing, 2.6) * (.3 + .7 * shade);
#endif
  vec3 c = base * (1. - metal) * diffuse + shine + tint.rgb * tint.rgb * tint.a * .35;
#ifdef STAGE
  c += vec3(.25, .62, 1.) * front * 2.2;
#endif
  c = fogged(c, at);
  if (glow.a > .001) {
    float rim = pow(1. - facing, 1.6), on = glow.a;
    if (glowEdge.z > 0.) on *= onEdge();
    vec3 lit = c * .35 * dim + glow.rgb * (glowHow.x + glowHow.y * rim + .16 * max(N.z, 0.)) + (glow.rgb + vec3(.22)) * pow(rim, 3.) * .8;
    c = mix(c, lit / dim, on);
  }
  result = vec4(toned(c), 1.);
  if (gray > 0.) result.rgb = mix(result.rgb, vec3(dot(result.rgb, vec3(.21, .72, .07)) * .62), gray);
#ifdef STAGE
  if (mode > 2.5) {
    result = asHologram(result.rgb + vec3(.4, .8, 1.) * front, facing);
    if (glowEdge.z > 0.) result.rgb += glow.rgb * glow.a * onEdge() * (.3 + .7 * pow(1. - facing, 1.6)) * abs(hologram.x);
  }
  else if (mirror < 0.) result.a = fade * exp(-max(at.z, 0.) * 4.5);
#else
  if (mode > 2.5) result = asHologram(result.rgb, facing);
#endif
}`;

// the shader for the dark stage of the setup (lib/mower3d/stageRenderer)
export const onStage = (source: string) => source.replace('\n', '\n#define STAGE\n');

// the stage's dark glass floor, corners from -1 to 1. ring: its radius, how bright it and the marks round it are. pulse:
// rings that run outwards (radius, width, strength). flow: how far it ran along under the wheels (m) and round them (rad), and
// how much either shows, below 0 the other way. size: half its width (m), stands: where the mower is on it and its heading
export const FLOOR_SIZE = 1.15;
export const PULSES = 3;
export const FLOOR_VERTEX =
  HEAD +
  `layout(location = 0) in vec2 corner;
uniform mat4 view;
uniform vec2 center;
uniform float size;
out vec2 at;
void main() {
  at = corner * size;
  gl_Position = view * vec4(at + center, 0., 1.);
}`;
export const FLOOR_FRAGMENT =
  HEAD +
  `in vec2 at;
uniform float shown, contactOff, size;
uniform vec2 center;
uniform vec3 ring, color, stands;
uniform vec3 pulse[${PULSES}];
uniform vec4 flow;
uniform sampler2D contactShadow;
out vec4 result;
// streaks of light, each in its lane and fading behind its head
float streaks(float across, float along, float seed) {
  float lane = across / .034, from = fract(sin(floor(lane) * 127.1 + seed) * 43758.5453);
  float u = fract(along + from), side = abs(fract(lane) - .5) * .034;
  return exp(-u * 6.5) * smoothstep(0., .015, u) * smoothstep(.0021 + fwidth(across), .0008, side) * (.45 + .55 * fract(from * 7.3));
}
float lineAt(float r, float to, float w) { return exp(-pow((r - to) / w, 2.)); }
void main() {
  float r = length(at), px = fwidth(r);
  vec2 b = at + center - stands.xy, turn = vec2(cos(stands.z), sin(stands.z));
  vec2 q = (vec2(dot(b, turn), dot(b, vec2(-turn.y, turn.x))) - vec2(-.45, -.7)) / 1.4;
  float contact = mix(1., texture(contactShadow, q).r, (1. - contactOff) * step(0., q.x) * step(q.x, 1.) * step(0., q.y) * step(q.y, 1.));
  vec3 c = mix(vec3(.030, .062, .125), vec3(.085, .165, .33), exp(-r * r * ${(5.5 * FLOOR_SIZE ** 2).toFixed(4)} / (size * size))) * mix(.12, 1., contact * contact);
  float a = .80 * smoothstep(size, size * .45, r);
  float w = max(.0032, px * 1.1);
  float on = lineAt(r, ring.x, w) + .42 * exp(-abs(r - ring.x) * 26.) * (r < ring.x ? 1. : .8);
  // a mark every 5 degrees, a long one every 30
  float n = atan(at.y, at.x) / 6.28318 * 72., off = abs(fract(n + .5) - .5) * 6.28318 / 72. * r;
  float big = step(abs(fract(n / 6. + .5 / 6.) - .5 / 6.), .5 / 6.);
  float marks = smoothstep(max(.0022, px), 0., off) * step(ring.x + .018, r) * step(r, ring.x + mix(.032, .05, big)) * mix(.35, .8, big);
  float thin = lineAt(r, ring.x + .075, w * .7) * .22 + lineAt(r, ring.x * .55, w * .6) * .10;
  float light = on * ring.y + (marks + thin) * ring.z;
  for (int i = 0; i < ${PULSES}; i++) light += pulse[i].z * (lineAt(r, pulse[i].x, pulse[i].y) + .35 * exp(-abs(r - pulse[i].x) * 14.) * step(r, pulse[i].x));
  if (flow.z != 0. || flow.w != 0.) {
    vec2 p = at + center;
    float within = 1.5 * smoothstep(ring.x - .015, ring.x - .14, r);
    light += within * abs(flow.z) * streaks(at.y, sign(flow.z) * (at.x + flow.x) / .62, 3.);
    light += within * abs(flow.w) * streaks(length(p), sign(flow.w) * (atan(p.y, p.x) + flow.y) / 2.0944, 9.);
  }
  vec3 lit = color * light;
  c = c * a + lit;
  a = max(a, min(max(lit.r, max(lit.g, lit.b)), 1.) * .9);
  result = vec4(c / max(a, .001), a * shown);
}`;

// the dust in the stage's light, points that rise by themselves
export const DUST = 34;
export const DUST_VERTEX =
  HEAD +
  `uniform float time, sharp, shown;
out float bright;
float seed(float n) { return fract(sin(float(gl_VertexID) * 127.1 + n * 311.7) * 43758.5453); }
void main() {
  float y = fract(seed(1.) - time * (.012 + .02 * seed(2.))), i = float(gl_VertexID);
  float x = seed(3.) + sin(time * .3 + i) * .015;
  bright = (.12 + .35 * seed(4.)) * sin(y * 3.14159) * shown * (.7 + .3 * sin(time * 1.3 + i * 2.1));
  gl_PointSize = (1.2 + 2.2 * seed(5.)) * sharp + 1.;
  gl_Position = vec4(x * 2. - 1., 1. - y * 2., 0., 1.);
}`;
export const DUST_FRAGMENT =
  HEAD +
  `in float bright;
out vec4 result;
void main() {
  result = vec4(vec3(.75, .86, 1.) * bright * smoothstep(1., .55, length(gl_PointCoord * 2. - 1.)), 0.);
}`;

// shared by the grass and the ground under it. the way the mower takes: its bend (1/m), 1 ahead or -1 back, how much it
// shows and half its width, wayFrom: where it begins ahead and behind. x: between the lines, y: on them. mown: the strips
// cut round the mower. lampAt: the lamps' places and how narrow they are, lampLight: their light
const LAWN =
  HEAD +
  `uniform vec4 track, dock;
uniform vec2 wayFrom;
uniform vec3 plate;
uniform sampler2D contactShadow, sunShadow, mown;
uniform float sunShadowOn, gray, mownOn;
uniform vec3 ledLight;
uniform int lamps;
uniform vec4 lampAt[${LAMPS}];
uniform vec3 lampLight[${LAMPS}];

vec3 lampsAt(vec2 p) {
  vec3 c = vec3(0.);
  for (int i = 0; i < lamps; i++) {
    vec2 d = (p - lampAt[i].xy) * lampAt[i].zw;
    c += lampLight[i] * exp(-dot(d, d));
  }
  return c;
}

vec2 trackAt(vec2 p, float edge) {
  float bend = track.x;
  float d = abs(bend) < .02 ? p.y : 1. / bend - sign(bend) * length(vec2(p.x, p.y - 1. / bend));
  float on = track.y > 0. ? smoothstep(wayFrom.x, wayFrom.x + .12, p.x) : smoothstep(wayFrom.y, wayFrom.y - .12, p.x);
  on *= track.z * edge * edge;
  d = abs(d);
  float w = track.w;
  return vec2(smoothstep(w, w - .09, d) * .25 + smoothstep(w - .07, w, d) * step(d, w) * .75, smoothstep(.0075, .0025, abs(d - w))) * on;
}

uniform float contactOff;
float contactAt(vec2 p) {
  vec2 q = (p - vec2(-.45, -.7)) / 1.4;
  return mix(1., texture(contactShadow, q).r, (1. - contactOff) * step(0., q.x) * step(q.x, 1.) * step(0., q.y) * step(q.y, 1.));
}
float sunShadowAt(vec2 p) { return textureLod(sunShadow, (p - ${MIDDLE}) / 3.6 + .5, 1.4).r; }
// x: how much it's cut there, y: how light the way it was cut. from the middle of the lawn, by the compass
vec2 mownIn(vec2 p) { return texture(mown, p * ${(0.5 / MOWN_HALF).toFixed(5)} + .5).rg; }
vec2 mownOf(vec2 t) { return vec2(t.x * mownOn, t.y / max(t.x, .01)); }
vec2 mownAt(vec2 p) { return mownOf(mownIn(p)); }
// with a soft edge
vec2 mownSoft(vec2 p) {
  const vec2 d = vec2(.007, -.007);
  return mownOf((mownIn(p + d.xx) + mownIn(p + d.xy) + mownIn(p + d.yx) + mownIn(p + d.yy)) * .25);
}
// of the blades and the ground under them, a bit different from place to place
vec3 lawnColor(vec2 world, vec2 cut) {
  float wide = softNoise(world * 5.), narrow = softNoise(world * 17. + 9.);
  vec3 tall = mix(vec3(.030, .084, .016), vec3(.058, .122, .024), wide * .6 + narrow * .4);
  vec3 low = mix(vec3(.074, .146, .034), vec3(.112, .200, .054), cut.y) * (.90 + .20 * (wide * .4 + narrow * .6));
  return mix(tall, low, cut.x);
}
vec3 grayed(vec3 c) { return mix(c, vec3(dot(c, vec3(.33))) * .6, gray); }
`;

// three blades of grass (BLADES), drawn many times over: a field that passes by under the mower. offset: its middle (x, y) and the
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
out vec3 color, lamplight;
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
  float bare = dock.w * smoothstep(.02, -.01, max(abs(dq.x - plate.x) - plate.y, abs(dq.y) - plate.z));
  vec2 cut = mownAt(q);
  // which of the three it is, and what's its own
  float k = floor((corner.x + 1.5) / 4.), side = corner.x - 4. * k;
  vec4 own = fract(seed.zwxy * vec4(7.31, 5.17, 3.71, 9.13) + k * vec4(.381, .617, .271, .733));
  float H = (1. - .93 * bare) * mix(1. + .10 * mownOn, .50, cut.x) * (.019 + .022 * own.x) * mix(1., .62, max(way.x * .5, way.y)) * edge * bladeLength * mix(1., .55, under) * mix(.12, 1., press);

  float turn = own.y * 6.283, tip2 = corner.y * corner.y;
  vec2 lean = vec2(cos(turn), sin(turn));
  g += vec2(cos(k * 2.1 + seed.w * 6.3), sin(k * 2.1 + seed.w * 6.3)) * .011;
  float across = side * (.0021 + .0010 * own.z) * (.5 + .5 * edge);
  vec2 sway = vec2(.5, .3) * sin(time * 1.7 + world.x * 7. + world.y * 5.) * .10 * wind * H * tip2;
  vec3 P = vec3(g + vec2(-lean.y, lean.x) * across + lean * (.30 + .65 * own.w) * H * tip2 + sway, H * corner.y * (1. - .16 * own.w * corner.y));
  P.z += dot(P.xy, slope);
  P.x += ${AHEAD};

  float contact = contactAt(P.xy);
  color = lawnColor(world, cut) * (.82 + .46 * own.x);
  color = mix(color, color * vec3(1.35, 1.12, .75), step(.80, own.z) * .7);
  color *= mix(.42, 1.32, corner.y) * mix(.16, 1., contact * contact);
  color += vec3(.040, .062, .016) * tip2 * own.x * contact;
  float wave = pow(.5 + .5 * cos(abs(g.x) * 7. - time * 2.6), 10.);
  color += vec3(.030, .085, .115) * way.x * (.35 + .65 * corner.y) * (1. + 1.1 * wave);
  color = mix(color, vec3(.42, .62, .80), way.y * .85);
  float lit = 1. - sunShadowOn * sunShadowAt(P.xy - sun.xy / max(sun.z, .2) * P.z);
  color = mix(color, vec3(.30, .325, .36) * mix(.4, 1., contact * contact), clamp(snow * (.05 + .85 * corner.y) * (.35 + .75 * seed.z), 0., .9)) * (1. - .20 * wet);
  float through = sunShadowOn * lit * .9 * tip2 * pow(max(dot(normalize(P - eye), sun), 0.), 3.);
  color *= ambient * .42 + sunColor * vec3(1., 1.06, 1.18) * (.58 * lit + through);
  color = fogged(color * 2.3, P) / 2.3;
  lamplight = lampsAt(P.xy) * (.15 + color.g * 3.);
  ground = P.xy;
  gl_Position = view * vec4(P, 1.);
}`;

export const GRASS_FRAGMENT =
  LAWN +
  `in vec3 color, lamplight;
in float edge;
in vec2 ground;
out vec4 result;
void main() {
  float d = length((ground - vec2(.62, 0.)) * vec2(1., .8));
  vec3 c = color * 2.3 + ledLight * (color * .55) * smoothstep(.30, .0, d) * smoothstep(.46, .60, ground.x) + lamplight;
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
// smooth where it's finer than the picture, it would flicker on the way
float fine(vec2 v) {
  vec2 pixel = fwidth(v);
  return mix(softNoise(v), .5, smoothstep(.5, 1.2, max(pixel.x, pixel.y)));
}
void main() {
  float r = length(disc);
  vec2 P = disc * size + ${MIDDLE};
  float contact = contactAt(P), light = mix(.4, 1., contact * contact);
  vec2 cut = mownSoft(world - offset.xy);
  // short blades lying about
  vec2 one = mat2(.92, .39, -.39, .92) * world, other = mat2(.80, -.60, .60, .80) * world;
  float grain = fine(one * vec2(120., 420.)) * .36 + fine(other * vec2(420., 130.)) * .36 + fine(world * 520.) * .28;
  grain = mix(.46, .58, cut.x) + smoothstep(.2, .8, grain) * mix(.62, .56, cut.x);
  vec3 c = lawnColor(world, cut) * grain * 1.12;
  c *= mix(.2, 1., contact * contact);
  c = mix(c, vec3(.20, .215, .24) * light, snow * .30 * (.55 + .45 * softNoise(world * 420.)));
  c *= (1. - .20 * wet) * (ambient * .42 + sunColor * vec3(1., 1.06, 1.18) * .58 * (1. - sunShadowOn * sunShadowAt(P)));
  vec2 way = trackAt(P, smoothstep(1., .42, r));
  c += vec3(.010, .032, .046) * way.x;
  c = mix(c, vec3(.34, .52, .70), way.y * .9);
  c = fogged(c * 1.5, vec3(P, 0.)) + ledLight * c * .35 * smoothstep(.30, 0., length(P - vec2(.62, 0.))) * smoothstep(.46, .60, P.x) + lampsAt(P) * (.10 + c.g * 1.6);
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

// the glow round an LED or a part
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
