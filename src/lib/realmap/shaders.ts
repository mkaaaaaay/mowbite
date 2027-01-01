import {FROM} from './light';
import {AREA, BALL, KIND, WHOSE} from './world';

// The realistic map's ground is drawn in steps, each into pictures of its own: whose ground it is, how far the next edge and
// the next cut are, then the color and the height of all of it, and the light on that. Everything goes by where a point is on
// the map (m), so the tiles fit together

// how far from an edge is told (m), and from a cut
export const EDGE_REACH = 1.2;
export const CUT_REACH = 0.1;
// what's high throws its shadow so far (m)
export const SHADOW = 3.4;
// the areas' numbers lie in rows of so many areas
export const ROW = 256;
// heights are kept from here up, over so many meters
const DEEP = 0.1;
const HIGH = 8;
const FROM_WAY = `vec2(${FROM.x}, ${FROM.y})`;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec4 box;
uniform float density;
float hash(ivec2 c, int s) {
  uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + uint(s) * 2147483647u;
  h = (h ^ (h >> 13)) * 1274126177u;
  h ^= h >> 16;
  h *= 2246822519u;
  h ^= h >> 13;
  return float(h & 0xffffffu) / 16777216.;
}
// how much of something so fine (per m) can be seen in this picture
float seen(float often) { return clamp(density / often * .8 - .5, 0., 1.); }
float plain(vec2 x, int s) {
  ivec2 i = ivec2(floor(x));
  vec2 f = fract(x);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i, s), hash(i + ivec2(1, 0), s), f.x), mix(hash(i + ivec2(0, 1), s), hash(i + ivec2(1, 1), s), f.x), f.y);
}
float noise(vec2 x, float often, int s) {
  float a = seen(often);
  return a > 0. ? mix(.5, plain(x * often, s), a) : .5;
}
float layers(vec2 x, float often, int s, int n) {
  float sum = 0., a = .5, all = 0.;
  x *= often;
  for (int i = 0; i < n; i++) {
    float shown = seen(often);
    sum += a * (shown > 0. ? mix(.5, plain(x, s + i), shown) : .5);
    all += a;
    a *= .5;
    often *= 2.;
    x = mat2(1.6, 1.2, -1.2, 1.6) * x;
  }
  return sum / all;
}
vec2 packed(float h) {
  float v = clamp((h + ${DEEP.toFixed(2)}) / ${HIGH.toFixed(1)}, 0., 1.) * 65535.;
  float top = floor(v / 256.);
  return vec2(top, v - 256. * top) / 255.;
}
float unpacked(vec2 p) { return (p.x * 65280. + p.y * 255.) / 65535. * ${HIGH.toFixed(1)} - ${DEEP.toFixed(2)}; }
`;

// an area, filled by turning the stencil over
export const SHAPE_VERTEX =
  HEAD +
  `layout(location = 0) in vec2 point;
void main() { gl_Position = vec4((point - box.xy) / box.zw * 2. - 1., 0., 1.); }`;
export const SHAPE_FRAGMENT =
  HEAD +
  `uniform float number;
out vec4 result;
void main() { result = vec4(floor(number / 256.) / 255., mod(number, 256.) / 255., 0., 1.); }`;

// a line with all that's within reach of it
export const LINE_VERTEX =
  HEAD +
  `layout(location = 0) in vec4 line;
layout(location = 1) in float tag;
uniform float reach;
flat out vec4 ends;
flat out float value;
out vec2 at;
void main() {
  vec2 way = line.zw - line.xy;
  float far = length(way);
  way = far > 1e-6 ? way / far : vec2(1., 0.);
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  at = (corner.x < 0. ? line.xy : line.zw) + reach * (corner.x * way + corner.y * vec2(-way.y, way.x));
  ends = line;
  value = tag;
  gl_Position = vec4((at - box.xy) / box.zw * 2. - 1., 0., 1.);
}`;
const LINE = `flat in vec4 ends;
flat in float value;
in vec2 at;
out vec4 result;
float away() {
  vec2 way = ends.zw - ends.xy, p = at - ends.xy;
  return length(p - way * clamp(dot(p, way) / max(dot(way, way), 1e-9), 0., 1.));
}
`;
export const EDGE_FRAGMENT =
  HEAD +
  LINE +
  `void main() {
  float d = away() / ${EDGE_REACH.toFixed(2)};
  if (d > 1.) discard;
  result = vec4(value < ${WHOSE.lawn}.5 ? d : 1., value > ${WHOSE.lawn}.5 && value < ${WHOSE.obstacle}.5 ? d : 1., value > ${WHOSE.obstacle}.5 ? d : 1., 1.);
}`;
export const CUT_FRAGMENT =
  HEAD +
  LINE +
  `uniform float wide;
void main() {
  float d = away() - wide, soft = .6 / density;
  if (d > ${CUT_REACH.toFixed(2)}) discard;
  result = vec4(value * smoothstep(soft, -soft, d), value * clamp(1. - d / ${CUT_REACH.toFixed(2)}, 0., 1.), 0., 1.);
}`;

export const WHOLE_VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

// the color and the height of the ground
const RESULTS = `layout(location = 0) out vec4 color;
layout(location = 1) out vec4 high;
void put(vec3 c, float a, float h, float gloss, float over) {
  color = vec4(sqrt(max(c, 0.)), a);
  high = vec4(packed(h), gloss, over);
  gl_FragDepth = 1. - (h + ${DEEP.toFixed(2)}) / ${HIGH.toFixed(1)};
}
`;
export const GROUND_FRAGMENT =
  HEAD +
  RESULTS +
  `uniform sampler2D whose, edges, cuts, areas;
uniform vec2 size;
uniform float allCut, bare;
vec3 tinted(vec3 c, vec3 by, float a) { return mix(c, c * by, a); }
// tufts of blades, so many a meter
float tufts(vec2 x, float often, int s) {
  float shown = seen(often * 1.6);
  if (shown <= 0.) return .42;
  vec2 g = x * often;
  // from near no tuft is as round as the next, and its blades bend
  float near = seen(often * 7.), bent = 0.;
  if (near > 0.) {
    g += near * .55 * (vec2(plain(x * often * 2.3, s + 6), plain(x * often * 2.3, s + 7)) - .5);
    bent = near * 2.6 * (plain(x * often * 1.4, s + 8) - .5);
  }
  ivec2 i = ivec2(floor(g));
  float best = 0.;
  for (int q = -1; q <= 1; q++) for (int p = -1; p <= 1; p++) {
    ivec2 c = i + ivec2(p, q);
    vec2 o = g - vec2(c) - vec2(hash(c, s), hash(c, s + 1));
    float d = dot(o, o) / 1.2;
    if (d >= 1.) continue;
    float blades = plain(vec2((atan(o.y, o.x) + bent * sqrt(d)) * (3.6 + 2. * hash(c, s + 2)) + 20. * hash(c, s + 3), sqrt(d) * 1.6), c.x * 7 + c.y * 131 + s);
    best = max(best, (1. - d) * (.40 + .80 * blades) * (.55 + .55 * hash(c, s + 4)));
  }
  return mix(.42, best, shown);
}
void meadow(vec2 x, float fine, float blade, float wide, vec3 flower, out vec3 c, out float h) {
  float rough = layers(x + .4 * noise(x, 2., 41), 5., 40, 4), tuft = tufts(x, 17., 42);
  c = mix(vec3(.050, .080, .026), vec3(.110, .132, .048), clamp(rough * 1.25 - .12 + .5 * (wide - .5), 0., 1.));
  c *= (.62 + .5 * tuft + .35 * (fine - .3)) * (.66 + .3 * wide);
  h = .035 + .045 * rough + .036 * tuft + .010 * blade;
  float blooms = step(.001, flower.r);
  ivec2 g = ivec2(floor(x * 14.));
  float r = length(x * 14. - vec2(g) - .2 - .6 * vec2(hash(g, 44), hash(g, 45)));
  float open = step(hash(g, 43), blooms > 0. ? .22 : .03 * step(.45, wide)) * step(r, blooms > 0. ? .26 : .16) * seen(28.);
  c = mix(c, blooms > 0. ? mix(flower, vec3(.75, .70, .68), step(.5, hash(g, 46))) : vec3(.5, .46, .28), .7 * open);
}
void main() {
  vec2 x = box.xy + gl_FragCoord.xy / size * box.zw;
  float bend = .04 * (layers(x, 2.2, 5, 3) - .5);
  vec2 q = (x + vec2(bend, -bend) - box.xy) / box.zw;
  vec2 number = floor(texelFetch(whose, ivec2(clamp(q, 0., .9999) * size), 0).rg * 255. + .5);
  int area = int(number.x * 256. + number.y);
  vec3 edge = texture(edges, q).rgb * ${EDGE_REACH.toFixed(2)};
  float fine = noise(x, 95., 1), blade = noise(x + .06 * plain(x * 7., 8), 52., 2), clump = layers(x, 13., 3, 3);
  float patches = layers(x, 1.1, 4, 4), wide = layers(x + 24., .38, 6, 3);
  vec3 c;
  float h;
  if (area == 0) {
    if (bare > .5) { put(vec3(0.), 0., .03, 0., 0.); return; }
    meadow(x, fine, blade, wide, vec3(0.), c, h);
    float near = smoothstep(.09, 0., edge.r);
    c = mix(c, vec3(.05, .042, .025), near * .75);
    put(c, 1., h * (1. - .85 * near), .12, 0.);
    return;
  }
  ivec2 row = ivec2(${AREA / 4} * ((area - 1) % ${ROW}), (area - 1) / ${ROW});
  vec4 a = texelFetch(areas, row, 0), b = texelFetch(areas, row + ivec2(1, 0), 0), d = texelFetch(areas, row + ivec2(2, 0), 0);
  int kind = int(a.x + .5);
  vec2 way = a.zw;
  if (kind == ${KIND.lawn}) {
    vec2 frayed = (x + .02 * (vec2(noise(x, 30., 12), noise(x, 30., 13)) - .5) - box.xy) / box.zw;
    vec2 cut = b.a > .5 ? vec2(0.) : allCut > .5 ? vec2(1.) : texture(cuts, frayed).rg;
    float fresh = smoothstep(0., .9, cut.r), uncut = (1. - cut.g) * ${CUT_REACH.toFixed(2)};
    c = vec3(0.);
    h = 0.;
    if (fresh > 0.) {
      vec2 y = x + .006 * vec2(fine - .5, blade - .5);
      float off = min(edge.r, edge.g), lane = d.x, rounds = d.w + (d.z - .5) * lane;
      float v = d.z > .5 && off < rounds ? (off - d.w) / lane : (dot(y, vec2(-way.y, way.x)) - d.y) / lane;
      float side = clamp(cos(3.14159265 * v) * 2.6, -1., 1.) * .92 * seen(1. / lane) * smoothstep(.2, .9, cut.r);
      vec3 k = mix(vec3(.044, .092, .025), vec3(.112, .182, .050), .5 + .5 * side);
      k = tinted(k, vec3(1.32, 1.10, .95), smoothstep(.52, .78, patches) * .6);
      k = tinted(k, vec3(.72, .86, .9), smoothstep(.55, .7, 1. - patches) * .6);
      c = k * (.74 + .22 * blade + .20 * fine + .16 * clump) * (.90 + .20 * wide) * fresh;
      h = (.022 + .010 * blade + .008 * fine + .006 * clump) * fresh;
    }
    if (fresh < 1.) {
      vec3 k = mix(vec3(.058, .098, .026), vec3(.092, .135, .036), clump);
      k = tinted(k, vec3(1.32, 1.10, .95), smoothstep(.52, .78, patches) * .6);
      k = tinted(k, vec3(.72, .86, .9), smoothstep(.55, .7, 1. - patches) * .6);
      float tall = max(tufts(x, 19., 301), .85 * tufts(x + vec2(3.3, 1.7), 27., 321));
      float rise = .16 * smoothstep(0., .02, uncut) + .84 * smoothstep(.02, .09, uncut + .04 * (clump - .5) + .03 * (tall - .4));
      // lower to the lawn's edge, uneven like a verge
      rise *= smoothstep(.01, .16, edge.r + .05 * (clump - .5) + .04 * (tall - .4));
      k *= (.62 + .62 * tall + .22 * (fine - .5)) * (.92 + .16 * wide);
      k = tinted(k, vec3(1.16, 1.04, .80), smoothstep(.5, .85, tall));
      if (b.a > .5) k = mix(k, vec3(dot(k, vec3(.3, .6, .1))) * vec3(1.1, 1., .8), .45);
      c += k * (1. - fresh);
      h += (.026 + rise * (.022 + .034 * tall) + .008 * blade) * (1. - fresh);
    }
    float rim = smoothstep(.05, 0., edge.r), beside = smoothstep(.03, 0., min(edge.g, edge.b));
    c = mix(c, vec3(.045, .05, .02), max(rim * .7, beside * .45));
    put(c, 1., h - .02 * max(rim, .6 * beside), .12, 0.);
    return;
  }
  float gloss = .1;
  if (kind == ${KIND.meadow}) {
    meadow(x, fine, blade, wide, b.rgb, c, h);
  } else if (kind == ${KIND.soil}) {
    float lumps = layers(x, 34., 81, 3);
    c = mix(b.rgb * .42, b.rgb * 1.45, lumps) * (.8 + .5 * fine);
    h = .05 + .05 * lumps - .045 * smoothstep(.12, .03, min(edge.g, edge.b));
    gloss = .05;
  } else if (kind == ${KIND.gravel}) {
    float stone = 0., tone = .5;
    if (d.x > 0. && seen(d.x) > 0.) {
      vec2 g = x * d.x;
      ivec2 i = ivec2(floor(g));
      for (int r = -1; r <= 1; r++) for (int p = -1; p <= 1; p++) {
        ivec2 n = i + ivec2(p, r);
        vec2 o = g - vec2(n) - vec2(hash(n, 91), hash(n, 92));
        float s = 1. - dot(o, o) / (.35 + .5 * hash(n, 93));
        if (s > stone) { stone = s; tone = hash(n, 94); }
      }
      stone = mix(.5, sqrt(stone), seen(d.x));
      tone = mix(.5, tone, seen(d.x));
    }
    c = b.rgb * (d.x > 0. ? (.45 + .45 * tone + .4 * stone) : (.8 + .25 * fine + .2 * layers(x, 5., 95, 3)));
    h = d.x > 0. ? .025 + .022 * stone : .03 + .012 * layers(x, 6., 96, 3) + .004 * fine;
  } else if (kind == ${KIND.slabs}) {
    vec2 u = vec2(dot(x, way), dot(x, vec2(-way.y, way.x)));
    float line = floor(u.y / d.y);
    u.x += mod(line, 2.) * .5 * d.x;
    vec2 cell = vec2(floor(u.x / d.x), line), in_ = u - cell * d.xy;
    float joint = min(min(in_.x, d.x - in_.x), min(in_.y, d.y - in_.y));
    float gap = smoothstep(.011, .003, joint) * seen(min(1. / d.y * 2., 90.));
    float tone = hash(ivec2(cell), 97);
    c = b.rgb * mix(1., .72 + .56 * tone, .5) * (.82 + .2 * layers(x, 9., 98, 4) + .16 * fine) * (1. - .6 * gap);
    h = .055 + .004 * tone - .02 * gap + .002 * fine;
    gloss = .2;
  } else if (kind == ${KIND.water}) {
    float deep = smoothstep(0., .6, min(edge.g, edge.b));
    c = b.rgb * mix(1.5, .8, deep) * (.85 + .3 * layers(x, 1.5, 99, 3));
    h = .004 * layers(x, 6., 71, 3);
    gloss = .85;
  } else {
    put(vec3(0.), 0., .04, 0., 0.);
    return;
  }
  float near = smoothstep(.035, 0., min(edge.g, edge.b));
  if (b.a > .5) c = mix(c, vec3(dot(c, vec3(.3, .6, .1))), .5);
  put(c * (1. - .4 * near), 1., h - .012 * near, gloss, 0.);
}`;

// leaves as a ball of them, and a border's stones: every point as high as it is there
export const LEAF_VERTEX =
  HEAD +
  `layout(location = 0) in vec4 ball;
layout(location = 1) in vec4 tint;
layout(location = 2) in vec4 bloom;
layout(location = 3) in vec3 more;
flat out vec4 middle, leaf, flower;
flat out vec3 stone;
out vec2 at;
void main() {
  middle = ball;
  leaf = tint;
  flower = bloom;
  stone = more;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  at = ball.xy + corner * ${BALL} * ball.w;
  gl_Position = vec4((at - box.xy) / box.zw * 2. - 1., 0., 1.);
}`;
export const LEAF_FRAGMENT =
  HEAD +
  RESULTS +
  `flat in vec4 middle, leaf, flower;
flat in vec3 stone;
in vec2 at;
void main() {
  vec2 off = at - middle.xy;
  int s = int(leaf.a);
  if (flower.a < .5) {
    vec2 u = abs(vec2(dot(off, vec2(cos(stone.x), sin(stone.x))), dot(off, vec2(-sin(stone.x), cos(stone.x)))));
    float in_ = min(middle.w - u.x, stone.y - u.y);
    if (in_ < 0.) discard;
    put(leaf.rgb * (.7 + .5 * layers(at, 24., 84, 3)), 1., middle.z - .05 * smoothstep(.014, 0., in_), .3, 0.);
    return;
  }
  float often = flower.a;
  float d = length(off) / middle.w + .5 * (layers(at, often * .45, s, 3) - .5);
  if (d >= 1.) discard;
  float l = layers(at, often, s + 9, 2), f = noise(at, often * 2.3, s + 31);
  if (l < .20 + .20 * d * d && d > .7) discard;
  float z = middle.z + middle.w * (sqrt(1. - d * d) * .9 + (l - .5) * .24 + (f - .5) * .08);
  vec3 c = leaf.rgb * (.88 + .62 * l);
  c = mix(c, c * vec3(1.5, 1.25, .7), f * .6);
  if (flower.r + flower.g + flower.b > 0.) {
    // the flowers of a tree as big as its leaves are coarse
    float often_ = min(26., often);
    vec2 g = at * often_;
    ivec2 i = ivec2(floor(g));
    vec2 o = g - vec2(i) - .35 - .3 * vec2(hash(i, 77), hash(i, 78));
    float petals = length(o) * (1. - .16 * cos(5. * atan(o.y, o.x) + 9. * hash(i, 81)));
    float open = step(hash(i, s), .66) * step(petals, .28 + .14 * hash(i, 79)), shown = seen(often_ * 1.5);
    c = mix(c, flower.rgb * (.75 + .5 * hash(i, 80)), mix(.24, open, shown));
    z += .02 * open * shown;
  }
  put(c, 1., z, .25, stone.z);
}`;

// the light on it. crowns: only what's over the mower
export const LIGHT_FRAGMENT =
  HEAD +
  `uniform sampler2D colors, heights, talls;
uniform vec3 sun, sky;
uniform float slope, tall, crowns;
uniform vec4 tallBox;
uniform vec2 tallSize;
uniform int apron;
out vec4 result;
float heightAt(ivec2 p) { return unpacked(texelFetch(heights, p, 0).rg); }
float round_(ivec2 p, float r) {
  float sum = 0.;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * .7854 + .3;
    sum += heightAt(p + ivec2(round(vec2(cos(a), sin(a)) * r * ((i & 1) == 0 ? 1. : .55))));
  }
  return sum / 8.;
}
// a crown has air under it, the light gets through there
bool under(vec4 at, float up) { return at.a > .5 && up < .5 * unpacked(at.rg); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) + apron;
  vec4 c = texelFetch(colors, p, 0), more = texelFetch(heights, p, 0);
  if (crowns > .5 && more.a < .5) { result = vec4(0.); return; }
  float h = unpacked(more.rg), gloss = more.b;
  vec2 rise = vec2(heightAt(p + ivec2(1, 0)) - heightAt(p - ivec2(1, 0)), heightAt(p + ivec2(0, 1)) - heightAt(p - ivec2(0, 1)));
  vec3 n = normalize(vec3(-clamp(rise * density * .5, -2.2, 2.2) * .62, 1.));
  vec3 s = normalize(vec3(${FROM_WAY}, slope));
  // the shadow of what's high has a wider edge on the imagery, the leaves would show in it as streaks there
  float wider = c.a < .5 ? .5 : 0.;
  float lit = 1., from = h + .012, jitter = hash(p + ivec2(round(box.xy * density)), 200);
  float reach = float(apron) * 1.3;
  for (float t = 1.5 + jitter; t < reach; t = t * 1.13 + .7) {
    float up = from + t / density * slope;
    vec4 o = texelFetch(heights, p + ivec2(round(${FROM_WAY} * t)), 0);
    if (under(o, up)) continue;
    float e = (up - unpacked(o.rg)) / (t / density * .055 + .006 + wider * smoothstep(.3, 1., unpacked(o.rg)));
    lit = min(lit, .5 + .5 * e);
    if (lit <= 0.) break;
  }
  if (tall > .5 && lit > 0. && reach / density < ${SHADOW}) {
    vec2 x = box.xy + (vec2(p) + .5) / density;
    float first = max(reach / density * .8, .04);
    for (int i = 0; i < 16; i++) {
      float t = first * pow(${SHADOW} / first, (float(i) + jitter) / 16.);
      vec2 q = (x + ${FROM_WAY} * t - tallBox.xy) / tallBox.zw;
      if (q.x < 0. || q.y > 1.) break;
      vec4 o = texelFetch(talls, ivec2(q * tallSize), 0);
      float up = h + .05 + t * slope;
      if (under(o, up)) continue;
      float e = (up - unpacked(o.rg)) / (t * .09 + .03 + wider * smoothstep(.3, 1., unpacked(o.rg)));
      lit = min(lit, .5 + .5 * e);
    }
  }
  lit = clamp(lit, 0., 1.);
  float most = float(apron) - 4.;
  float broad = round_(p, min(.16 * density, most)) - h, close = round_(p, min(.035 * density, most)) - h;
  float open = clamp(1. - 1.5 * broad / (.16 + abs(broad)), .32, 1.12) * clamp(1. - 1.3 * close / .10, .45, 1.15);
  if (c.a < .5) {
    // see-through, so the pixel that lies over the next tile is left to that one
    ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(colors, 0) - 2 * apron - 1;
    bool own = all(greaterThan(at, ivec2(0))) && all(lessThan(at, last));
    result = vec4(0., 0., 0., own ? .5 * (1. - lit) : 0.);
    return;
  }
  vec3 k = c.rgb * c.rgb * (sun * max(0., dot(n, s)) * lit + sky * open * (.6 + .4 * n.z));
  vec3 half_ = normalize(s + vec3(0., 0., 1.));
  k += sun * .33 * pow(max(0., dot(n, half_)), mix(14., 38., step(.8, gloss))) * gloss * .32 * lit;
  k += sky * .09 * step(.8, gloss) * n.z;
  float gray = dot(k, vec3(.3, .6, .1));
  k = (gray + (k - gray) * .9) * .8;
  k = k * (2.51 * k + .03) / (k * (2.43 * k + .59) + .14);
  result = vec4(pow(clamp(k, 0., 1.), vec3(1. / 2.2)), 1.);
}`;
