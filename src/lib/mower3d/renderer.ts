import {contextOf, freeContext} from './context';
import {glowLights, type GlowLight} from './glow';
import {chain, clamp, lerp, moved, perspective, placeBy, scaled, turnBy, turnedX, turnedY, turnedZ, type Matrix, type Vec3} from './matrix';
import type {LoadedModels, Material, Part} from './models';
import type {Mower3d} from './mower';
import * as shaders from './shaders';
import {CENTER, LAMPS} from './shaders';
import {shapes, type Corner, type ShapeName} from './shapes';
import {STUDIO, type Surroundings} from './surroundings';

// Draws a mower on a round piece of lawn, with WebGL 2 and nothing else. Its point is under the middle of the rear
// axle, like the mower's pose

// how many LEDs a light strip is drawn with
export const LEDS = 14;
export type Rgb = readonly [number, number, number];
export type Tint = readonly [number, number, number, number];

export interface Scene {
  // the mower on the lawn, which passes by under it (m, rad)
  pose: {x: number; y: number; heading: number};
  // the ground's tilt, the nose down and the left side up (rad)
  pitch: number;
  roll: number;
  // off the ground (m), and how far its drive wheels are on the station's plate (0..1)
  lift: number;
  onPlate: number;
  // how far the wheels and the blade have turned (rad), casters: which way they point, and how much of the blade is a blur
  // (0..1)
  wheels: {left: number; right: number; frontLeft: number; frontRight: number};
  blade: number;
  blur: number;
  // the light strips from front to back
  leds: readonly Rgb[];
  // how see-through the body is (0..1), with the parts inside colored and the battery filled that far
  inside: number;
  tints: {left?: Tint; right?: Tint; blade?: Tint; battery?: Tint};
  charge: number;
  // the station seen from the mower: ahead, left (m) and turned (rad)
  dock: {x: number; y: number; turn: number} | null;
  // the way it takes: its bend (1/m), ahead or back, how much it shows (0..1)
  track: {bend: number; back: boolean; shown: number} | null;
  // the lawn cut round it (lib/mower3d/mown) and how much it shows (0..1)
  mown: {band: Float32Array; shown: number} | null;
  light: Surroundings;
  // no data: without color
  gray: boolean;
  // its maker's logo on it
  logo: boolean;
  // the parts that glow (lib/mower3d/glow), each 0..1, how bright they are at this moment, and what's left of the light round
  // them (1: all of it)
  glow: {lit: Readonly<Record<string, number>>; bright: number; dim: number};
}

export interface Camera {
  // round the mower and above it (rad), away from the target (m)
  yaw: number;
  pitch: number;
  distance: number;
  target: Vec3;
  // the piece of lawn, a factor on its size, and how long the grass on it is
  field: number;
  grass: number;
  // the picture moved aside, in halves of its width and height
  shift?: readonly [number, number];
}
// what a device can take: how many times three blades of grass and pixels per point at most, and what share of the rain and snow
export interface Quality {
  blades: number;
  sharpness: number;
  falling: number;
}

export interface Renderer {
  // time: s, what sways, falls and drifts goes by it, 0 for a still picture
  draw(scene: Scene, camera: Camera, quality: Quality, time: number): void;
  // where a point of the mower was drawn last, in css pixels of the canvas
  project(p: Vec3): [number, number];
  free(): void;
}

// how near a picture of these proportions (width by height) looks: narrower ones show more to the sides
export const focalOf = (aspect: number) => (aspect < 1 ? 2.5 * Math.max(aspect, 0.6) : 2.5);

// half the lawn at a field of 1
export const LAWN = 0.78;
// the station's plate lifts the drive wheels this much, the front wheels ahead of them stay on the lawn
const PLATE = 0.01;
const PART_SCALE = 1.024;
const CLEAR: Tint = [0, 0, 0, 0];
const EVERYWHERE: Vec3 = [0, 0, 0];
// a new shadow of the sun at most this often (ms)
const SHADOW_MS = 60;

interface Program {
  program: WebGLProgram;
  at: Record<string, WebGLUniformLocation | null>;
}
interface Mesh {
  array: WebGLVertexArrayObject;
  count: number;
}

// all of them started before one is waited for, the device works on them side by side
function compileAll<K extends string>(gl: WebGL2RenderingContext, sources: Record<K, [vertex: string, fragment: string]>): Record<K, Program> {
  const started = (Object.entries(sources) as [K, [string, string]][]).map(([name, [vertex, fragment]]) => {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    return [name, program] as const;
  });
  const done = started.map(([name, program]) => {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`shader: ${gl.getProgramInfoLog(program)}`);
    const at: Program['at'] = {};
    const count = (gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number | null) ?? 0;
    for (let i = 0; i < count; i++) {
      const uniform = gl.getActiveUniform(program, i)!.name;
      at[uniform] = gl.getUniformLocation(program, uniform);
    }
    return [name, {program, at}];
  });
  return Object.fromEntries(done) as Record<K, Program>;
}

// a corner in 16 bytes: the point as 3 x int16, the kind of material, the normal as 3 x int8 with the shade of the
// corners in it, the color (its root) and how rough
const BYTES = 16;
const KIND = {metal: 1, frontLight: 2, rearLight: 2};
// a material's last bytes: its color, how rough, its kind
const lookOf = ({color, rough, kind}: Material) => ({
  color: color.map((v) => Math.round(255 * Math.sqrt(v))),
  rough: Math.round(rough * 255),
  kind: kind ? KIND[kind] : 0,
});
function pack(count: number, corner: (i: number) => {at: Vec3; normal: Vec3; shade: number; look: ReturnType<typeof lookOf>}): ArrayBuffer {
  const out = new ArrayBuffer(count * BYTES);
  const view = new DataView(out);
  for (let i = 0; i < count; i++) {
    const {at, normal, shade, look} = corner(i);
    const o = i * BYTES;
    for (let k = 0; k < 3; k++) {
      view.setInt16(o + 2 * k, Math.round((at[k] / PART_SCALE) * 32767), true);
      view.setInt8(o + 8 + k, Math.round(normal[k] * 127));
      view.setUint8(o + 12 + k, look.color[k]);
    }
    view.setUint8(o + 6, look.kind);
    view.setInt8(o + 11, Math.round(shade * 127));
    view.setUint8(o + 15, look.rough);
  }
  return out;
}

function packPart(part: Part): ArrayBuffer {
  const looks = part.materials.map(lookOf);
  return pack(part.points, (i) => ({at: part.at(i), normal: part.normal(i), shade: part.shade[i] / 255, look: looks[part.material[i]]}));
}
const packShape = (corners: Corner[]) => pack(corners.length, (i) => ({at: corners[i].at, normal: corners[i].normal, shade: 1, look: lookOf(corners[i])}));

// where each LED sits and looks to, for its glow: the middle of the points of the strip that belong to it
interface Led {
  index: number;
  at: Vec3;
  normal: Vec3;
  front: boolean;
}
function ledsOf(part: Part): Led[] {
  const out: Led[] = [];
  for (const kind of ['frontLight', 'rearLight']) {
    for (const side of [1, -1]) {
      for (let index = 0; index < LEDS; index++) {
        const at = [0, 0, 0];
        const normal = [0, 0, 0];
        let n = 0;
        for (let i = 0; i < part.points; i++) {
          const p = part.at(i);
          if (part.materials[part.material[i]].kind !== kind || p[1] * side <= 0) continue;
          if (Math.abs(part.shade[i] / 255 - (index + 0.5) / LEDS) >= 0.09) continue;
          const to = part.normal(i);
          for (let k = 0; k < 3; k++) {
            at[k] += p[k];
            normal[k] += to[k];
          }
          n++;
        }
        if (!n) continue;
        const length = Math.hypot(...normal) || 1;
        out.push({index, at: [at[0] / n, at[1] / n, at[2] / n], normal: [normal[0] / length, normal[1] / length, normal[2] / length], front: kind === 'frontLight'});
      }
    }
  }
  return out;
}

// the triangles as the device takes them, worked out once: the dashboard makes a new renderer each time it's opened
type Packed = [corners: ArrayBuffer, order: Uint16Array];
interface Ready {
  mower: Record<string, Packed>;
  station: Packed | null;
  shape: Record<ShapeName, Packed>;
  leds: Led[];
  glow: Record<string, () => GlowLight>;
}
const known = new WeakMap<LoadedModels, Ready>();
function readyOf(models: LoadedModels, mower: Mower3d): Ready {
  let ready = known.get(models);
  if (!ready) {
    const {parts, station} = models;
    const packed = (p: Part): Packed => [packPart(p), p.order];
    ready = {
      mower: mapped(parts as Record<string, Part>, packed),
      station: station && packed(station),
      shape: mapped(shapes(mower.disc), (corners) => [packShape(corners), Uint16Array.from(corners, (_, i) => i)]),
      leds: parts.lights ? ledsOf(parts.lights) : [],
      glow: glowLights(mower, models),
    };
    known.set(models, ready);
  }
  return ready;
}
const mapped = <K extends string, A, B>(from: Record<K, A>, to: (a: A) => B) => Object.fromEntries(Object.entries(from).map(([k, v]) => [k, to(v as A)])) as Record<K, B>;

// the same numbers every time, so the lawn looks the same
function random(count: number): Float32Array {
  let seed = 7;
  return new Float32Array(count).map(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
}

const QUAD = [-1, -1, 1, -1, -1, 1, 1, 1];
// three blades of grass as one strip, each 4 further to the side for the shader to tell them apart: from one to the next
// over corners that are there twice
const BLADES = [0, 4, 8].flatMap((x, i, all) => {
  const blade = [[-1, 0], [1, 0], [-0.86, 0.4], [0.86, 0.4], [-0.55, 0.75], [0.55, 0.75], [0, 1]].map(([side, up]) => [x + side, up]);
  return [...(i ? [blade[0]] : []), ...blade, ...(i < all.length - 1 ? [blade[blade.length - 1]] : [])].flat();
});

// null where the device can't (contextOf). fine: the whole screen's, with a sharper shadow and more rain
export function createRenderer(canvas: HTMLCanvasElement, kind: Mower3d, models: LoadedModels, {blades, fine}: {blades: number; fine: boolean}): Renderer | null {
  const gl = contextOf(canvas);
  if (!gl) return null;

  const {solid, grass, ground, shadow, mown, air, glow} = compileAll(gl, {
    solid: [shaders.SOLID_VERTEX, shaders.SOLID_FRAGMENT],
    grass: [shaders.GRASS_VERTEX, shaders.GRASS_FRAGMENT],
    ground: [shaders.GROUND_VERTEX, shaders.GROUND_FRAGMENT],
    shadow: [shaders.SHADOW_VERTEX, shaders.SHADOW_FRAGMENT],
    mown: [shaders.MOWN_VERTEX, shaders.MOWN_FRAGMENT],
    air: [shaders.AIR_VERTEX, shaders.AIR_FRAGMENT],
    glow: [shaders.GLOW_VERTEX, shaders.GLOW_FRAGMENT],
  });

  const mesh = ([corners, order]: Packed): Mesh => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 3, gl.SHORT, true, BYTES, 0);
    gl.vertexAttribPointer(1, 4, gl.BYTE, true, BYTES, 8);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, BYTES, 12);
    gl.vertexAttribPointer(3, 1, gl.UNSIGNED_BYTE, false, BYTES, 6);
    for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return {array, count: order.length};
  };
  const {parts, rollers} = models;
  const ready = readyOf(models, kind);
  const mower = mapped(ready.mower, mesh);
  // the ones of these it has
  const some = (...names: (keyof LoadedModels['parts'])[]) => names.flatMap((name) => mower[name] ?? []);
  // what moves as one, and what's see-through with the parts inside to see
  const [shell, onLeft, onRight] = [some('body', 'antenna', 'skull', 'panel', 'panel2', 'bar'), some('left', 'capLeft'), some('right', 'capRight')];
  const withLogo = [...shell, ...some('logo', 'logo2')];
  const [bumper, lights] = [some('bumper'), some('lights')];
  const station = ready.station && mesh(ready.station);
  const shape = mapped(ready.shape, mesh);
  const strip = ready.leds;

  // a flat thing drawn many times over: seeds are four random numbers for each
  const many = (count: number, corners: number[]) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, random(count * 4), gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(1);
    gl.bindVertexArray(null);
    return array;
  };
  const lawn = many(blades, BLADES);
  const drops = fine ? 320 : 130;
  const falling = many(drops, QUAD);
  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(QUAD), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);
  const band = gl.createVertexArray();
  gl.bindVertexArray(band);
  const bandCorners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bandCorners);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);
  gl.bindVertexArray(null);

  // unit 0: the shadow right under the mower, 1: the LEDs, 2: the sun's shadow, 3: the lawn cut
  const texture = (unit: number, width: number, height: number, data: Uint8Array | null, [kept, sent]: readonly [number, number] = [gl.R8, gl.RED]) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, kept, width, height, 0, sent, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const SHADOW_SIDE = Math.round(Math.sqrt(models.shadow.length));
  const underMower = texture(0, SHADOW_SIDE, SHADOW_SIDE, models.shadow);
  const noShadow = texture(0, 1, 1, new Uint8Array([255]));
  const ledColors = new Uint8Array(LEDS * 3);
  texture(1, LEDS, 1, ledColors, [gl.RGB8, gl.RGB]);
  // of the textures drawn into
  const side = fine ? 512 : 256;
  const mownSide = 512;
  const sunShadow = texture(2, side, side, null);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const mownLawn = texture(3, mownSide, mownSide, null, [gl.RG8, gl.RG]);
  const frameOf = (t: WebGLTexture) => {
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return frame;
  };
  const sunFrame = frameOf(sunShadow);
  const mownFrame = frameOf(mownLawn);

  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  const blendOver = () => gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  blendOver();

  // draws into one of the textures, from above
  const into = (unit: number, to: WebGLTexture, frame: WebGLFramebuffer, px: number, work: () => void) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, px, px);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    work();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, to);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  // the strips and the middle of the lawn they were drawn for last
  let bandOf: Float32Array | null = null;
  let bandAt = [0, 0];
  let shadowOf = '';
  let shadowAt = 0;
  // what the last picture was drawn with, for project()
  let seen: {view: Matrix; mower: Matrix} | null = null;

  const draw: Renderer['draw'] = (scene, camera, quality, time) => {
    const sharp = Math.min(quality.sharpness, window.devicePixelRatio || 1);
    const width = Math.round(canvas.clientWidth * sharp);
    const height = Math.round(canvas.clientHeight * sharp);
    if (!width || !height || gl.isContextLost()) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const {light} = scene;
    const aspect = width / height;
    const focal = focalOf(aspect);
    const {target, distance} = camera;
    const flat = distance * Math.cos(camera.pitch);
    const eye: Vec3 = [target[0] + flat * Math.cos(camera.yaw), target[1] + flat * Math.sin(camera.yaw), target[2] + distance * Math.sin(camera.pitch)];
    const below = camera.pitch < 0.02;
    const view = chain(
      moved(camera.shift?.[0] ?? 0, camera.shift?.[1] ?? 0, 0),
      perspective(focal, 0.05, 20, aspect),
      moved(0, 0, -distance),
      turnedX(camera.pitch - Math.PI / 2),
      turnedZ(-camera.yaw - Math.PI / 2),
      moved(-target[0], -target[1], -target[2]),
    );
    const slope = chain(moved(CENTER, 0, 0), turnedY(scene.pitch), turnedX(scene.roll), moved(-CENTER, 0, 0));
    const body = chain(slope, moved(0, 0, scene.lift + scene.onPlate * PLATE), turnedY(scene.onPlate * Math.atan2(PLATE, parts.frontLeft.place[12])));
    seen = {view, mower: body};
    const {dock} = scene;
    const stationAt = dock && station && chain(slope, moved(dock.x, dock.y, PLATE), turnedZ(dock.turn));

    // the sun goes by the compass, the picture by the mower: turned against its heading. the light of the studio stays
    const turn = light === STUDIO ? 0 : scene.pose.heading;
    const [sx, sy, sz] = light.sun;
    const sun: Vec3 = [Math.cos(turn) * sx + Math.sin(turn) * sy, -Math.sin(turn) * sx + Math.cos(turn) * sy, sz];
    const sunShadowOn = below ? 0 : light.shadow;

    const mean = [0, 0, 0];
    scene.leds.forEach((c, i) => {
      for (let k = 0; k < 3; k++) {
        ledColors[i * 3 + k] = Math.round(255 * Math.min(1, c[k]));
        mean[k] += c[k] / LEDS;
      }
    });
    gl.activeTexture(gl.TEXTURE1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LEDS, 1, gl.RGB, gl.UNSIGNED_BYTE, ledColors);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.lift > 0.02 ? noShadow : underMower);
    const ledLight = mean.map((x) => x * x * (1.1 - 0.35 * light.night)) as [number, number, number];
    const gray = scene.gray ? 1 : 0;
    const {lit, bright, dim} = scene.glow;
    const glowing = Object.keys(ready.glow).filter((part) => lit[part] > 0.01).map((part) => {
      const {color, halos, lamps} = ready.glow[part]();
      return {halos, lamps, color: color.map((v) => v * lit[part] * bright)};
    });
    const size = LAWN * camera.field;
    const {x, y, heading} = scene.pose;
    // the middle of the lawn on the map
    const lawnAt = [x + CENTER * Math.cos(heading), y + CENTER * Math.sin(heading), heading] as const;

    const run = (p: Program) => {
      gl.useProgram(p.program);
      const {at} = p;
      gl.uniform3fv(at.ambient, light.sky);
      gl.uniform3fv(at.sunColor, light.sunColor);
      gl.uniform3fv(at.sun, sun);
      gl.uniform1f(at.exposure, light.exposure * dim);
      gl.uniform1f(at.wet, light.wet);
      gl.uniform1f(at.snow, light.snow);
      gl.uniform1f(at.fog, light.fog);
      gl.uniformMatrix4fv(at.view, false, view);
      gl.uniform3fv(at.eye, eye);
      gl.uniform3fv(at.ledLight, ledLight);
      gl.uniform1f(at.gray, gray);
      return at;
    };
    // (the lawn's shaders darken them again)
    const lamps = glowing.flatMap(({lamps, color}) => lamps.map((l) => ({...l, color: color.map((v) => (v * l.strength) / dim)}))).slice(0, LAMPS);
    const withLawn = (p: Program) => {
      const at = run(p);
      gl.uniform1i(at.contactShadow, 0);
      gl.uniform1i(at.sunShadow, 2);
      gl.uniform1f(at.sunShadowOn, sunShadowOn);
      gl.uniform1f(at.size, size);
      gl.uniform3f(at.offset, ...lawnAt);
      gl.uniform1i(at.mown, 3);
      gl.uniform1f(at.mownOn, cut?.shown ?? 0);
      gl.uniform2f(at.slope, -Math.tan(scene.pitch), Math.tan(scene.roll));
      const {track} = scene;
      gl.uniform4f(at.track, track?.bend ?? 0, track?.back ? -1 : 1, track?.shown ?? 0, kind.halfWay);
      gl.uniform2f(at.wayFrom, ...kind.wayFrom);
      gl.uniform4f(at.dock, dock?.x ?? 0, dock?.y ?? 0, dock?.turn ?? 0, dock ? 1 : 0);
      gl.uniform1i(at.lamps, lamps.length);
      if (lamps.length) {
        gl.uniform4fv(at['lampAt[0]'], lamps.flatMap((l) => [...l.at, ...l.narrow]));
        gl.uniform3fv(at['lampLight[0]'], lamps.flatMap((l) => l.color));
      }
      return at;
    };

    const {wheels} = scene;
    // a wheel or the blade on its axle, turned
    const wheel = (name: 'left' | 'right' | 'frontLeft' | 'frontRight', a: number) => chain(body, parts[name].place, turnedY(a));
    const left = wheel('left', wheels.left);
    const right = wheel('right', -wheels.right);
    const caster = (name: 'frontLeft' | 'frontRight') => chain(body, parts[name].place, turnedZ(wheels[name]));
    const front =
      models.trail !== undefined
        ? {frontLeft: caster('frontLeft'), frontRight: caster('frontRight')}
        : {frontLeft: wheel('frontLeft', wheels.frontLeft), frontRight: wheel('frontRight', -wheels.frontRight)};

    if (sunShadowOn > 0.02) {
      const now = performance.now();
      const of = [...sun, dock?.x, dock?.y, dock?.turn, scene.lift, scene.pitch, scene.roll].map((x) => (x ?? 9).toFixed(2)).join();
      if (of !== shadowOf && (!shadowOf || now - shadowAt > SHADOW_MS)) {
        shadowOf = of;
        shadowAt = now;
        into(2, sunShadow, sunFrame, side, () => {
          const at = run(shadow);
          const cast = (all: Mesh[], model: Matrix) => {
            gl.uniformMatrix4fv(at.model, false, model);
            for (const m of all) {
              gl.bindVertexArray(m.array);
              gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
            }
          };
          cast([...shell, ...bumper], body);
          cast(onLeft, left);
          cast(onRight, right);
          cast([mower.frontLeft], front.frontLeft);
          cast([mower.frontRight], front.frontRight);
          if (stationAt) cast([station], stationAt);
        });
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.activeTexture(gl.TEXTURE0);
      }
    }

    const cut = below ? null : scene.mown;
    if (cut) {
      const fresh = cut.band !== bandOf;
      if (fresh) {
        bandOf = cut.band;
        gl.bindBuffer(gl.ARRAY_BUFFER, bandCorners);
        gl.bufferData(gl.ARRAY_BUFFER, bandOf, gl.DYNAMIC_DRAW);
      }
      if (fresh || bandAt[0] !== lawnAt[0] || bandAt[1] !== lawnAt[1]) {
        bandAt = [lawnAt[0], lawnAt[1]];
        into(3, mownLawn, mownFrame, mownSide, () => {
          gl.uniform3f(run(mown).offset, ...lawnAt);
          gl.bindVertexArray(band);
          gl.drawArrays(gl.TRIANGLES, 0, cut.band.length / 3);
        });
        gl.activeTexture(gl.TEXTURE0);
      }
    }

    // the mower and its station
    const {at} = solid;
    const withSolid = () => {
      run(solid);
      gl.uniform1i(at.leds, 1);
      gl.uniform1f(at.reach, Math.max(0.75, size * 0.97));
      gl.uniform1f(at.snowOn, 1);
      gl.uniform1f(at.dim, dim);
      gl.uniform4fv(at.glow, CLEAR);
    };
    const paint = (m: Mesh, model: Matrix, tint: Tint = CLEAR, mode = 0) => {
      gl.uniformMatrix4fv(at.model, false, model);
      gl.uniform4fv(at.tint, tint);
      gl.uniform1f(at.mode, mode);
      gl.bindVertexArray(m.array);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
    };
    const paintAll = (all: Mesh[], model: Matrix, mode = 0) => all.forEach((m) => paint(m, model, CLEAR, mode));
    // what's painted meanwhile glows as much as the part does
    const glowAs = (part: string, work: () => void) => {
      if (!(lit[part] > 0.01)) return work();
      const {color, how, edge = EVERYWHERE} = ready.glow[part]();
      const [r, g, b] = color.map((v) => v * bright);
      gl.uniform4f(at.glow, r, g, b, lit[part]);
      gl.uniform2f(at.glowHow, ...how);
      gl.uniform3fv(at.glowEdge, edge);
      work();
      gl.uniform4fv(at.glow, CLEAR);
    };
    withSolid();
    const seeThrough = scene.inside > 0.02;
    const {tints} = scene;
    const hull = scene.logo ? withLogo : shell;
    // (without a bumper of its own the hull's lower edge glows in its place)
    glowAs('bumper', () => paintAll(bumper, body));
    if (!seeThrough) {
      if (bumper.length) paintAll(hull, body);
      else glowAs('bumper', () => paintAll(hull, body));
    }
    paintAll(lights, body);
    glowAs('stop', () => paint(mower.stop, body));
    // (hardly any snow stays on what turns)
    gl.uniform1f(at.snowOn, 0.1);
    // a wheel's motor in place of the wheel where it's colored or glows
    for (const [side, all, model] of [['left', onLeft, left], ['right', onRight, right]] as const)
      if (seeThrough && (tints[side] || lit[side] > 0.01)) glowAs(side, () => paint(shape.motor, wheel(side, 0), tints[side]));
      else glowAs('wheels', () => paintAll(all, model));
    glowAs('wheels', () => {
      for (const name of ['frontLeft', 'frontRight'] as const) {
        paint(mower[name], front[name]);
        for (const r of rollers[name]) paint(mower.roller, chain(front[name], r));
      }
    });
    paint(mower.blade, chain(body, parts.blade.place, turnedZ(scene.blade)));
    gl.uniform1f(at.snowOn, 1);
    if (seeThrough) {
      glowAs('blade', () => paint(shape.bladeMotor, chain(body, moved(parts.blade.place[12], 0, 0)), tints.blade ?? [0.6, 0.64, 0.7, 0.8]));
      const {from, to, along} = kind.battery;
      const cell = (start: number, long: number) => {
        const size = from.map((v, k) => (to[k] - v) * (k === along ? long : 1));
        const [x, y, z] = from.map((v, k) => (k === along ? lerp(v, to[k], start) : v));
        return chain(body, moved(x, y, z), scaled(size[0], size[1], size[2]));
      };
      glowAs('battery', () => {
        paint(shape.battery, cell(0, scene.charge), tints.battery ?? [0.3, 0.75, 0.45, 1]);
        paint(shape.batteryRest, cell(scene.charge, 1 - scene.charge));
      });
    }
    if (stationAt) paint(station, stationAt);

    // the lawn, from below only as a hint
    gl.depthMask(!below);
    const g = withLawn(ground);
    gl.uniform1f(g.below, below ? 1 : 0);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);
    if (!below) {
      const l = withLawn(grass);
      gl.uniform1f(l.time, time);
      gl.uniform1f(l.wind, light.wind);
      gl.uniform1f(l.bladeLength, camera.grass);
      gl.uniform3f(l.prints, kind.halfTrack, parts.frontLeft.place[12] - (models.trail ?? 0), parts.frontLeft.place[13]);
      gl.uniform3f(l.box, ...kind.under);
      gl.bindVertexArray(lawn);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, BLADES.length / 2, Math.min(blades, quality.blades));
    }

    // over it what lets it through: the blade's disc, the body over what's inside
    withSolid();
    if (scene.blur > 0.02) {
      gl.depthMask(false);
      for (const z of [-0.0022, 0.0086]) paint(shape.disc, chain(body, parts.blade.place, moved(0, 0, z), turnedZ(scene.blade)), [1, 1, 1, scene.blur], 2);
      gl.depthMask(true);
    }
    if (seeThrough) {
      const outside = () => {
        paintAll(hull, body, 1);
        paintAll(onLeft, left, 1);
        paintAll(onRight, right, 1);
      };
      gl.colorMask(false, false, false, false);
      outside();
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.EQUAL);
      outside();
      gl.depthFunc(gl.LESS);
    }

    // rain, snow and fog
    const inAir = (kind: number, count: number) => {
      const a = run(air);
      const to = (light.windTo * Math.PI) / 180 - turn;
      const speed = 0.15 + light.wind * 0.3;
      gl.uniform2f(a.drift, Math.cos(to) * speed, Math.sin(to) * speed);
      gl.uniform1f(a.kind, kind);
      gl.uniform1f(a.size, size);
      gl.uniform1f(a.time, time);
      gl.uniform1f(a.aspect, 1 / aspect);
      gl.depthMask(false);
      gl.bindVertexArray(falling);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round(count));
      gl.depthMask(true);
    };
    if (!below && !gray) {
      if (time && light.flakes > 0.02) inAir(1, drops * 0.55 * light.flakes * quality.falling);
      else if (time && light.rain > 0.02) inAir(0, drops * light.rain * quality.falling);
      if (light.fog > 0.05) inAir(2, 26 * light.fog);
    }

    // the glow of the LEDs, small, and of the parts over everything
    if (!gray) {
      const h = run(glow);
      gl.bindVertexArray(quad);
      gl.depthMask(false);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.uniformMatrix4fv(h.model, false, body);
      // how much something at a place, looking that way, is turned to the eye (-1..1)
      const facing = (at: Vec3, to: Vec3) => {
        const from = placeBy(body, at);
        const n = turnBy(body, to);
        const d = [eye[0] - from[0], eye[1] - from[1], eye[2] - from[2]];
        return (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / Math.hypot(...d);
      };
      for (const led of strip) {
        const c = scene.leds[led.index];
        const s = Math.max(...c);
        if (s < 0.02) continue;
        const seenBy = facing(led.at, led.normal) + 0.15;
        if (seenBy <= 0) continue;
        const big = (led.front ? 0.034 : 0.022) * focal;
        gl.uniform3f(h.center, led.at[0] + led.normal[0] * 0.012, led.at[1] + led.normal[1] * 0.012, led.at[2] + led.normal[2] * 0.012);
        gl.uniform3f(h.color, c[0] * c[0] * 0.5 + s * s * 0.03, c[1] * c[1] * 0.5 + s * s * 0.03, c[2] * c[2] * 0.5 + s * s * 0.03);
        gl.uniform2f(h.extent, big / aspect, big);
        gl.uniform1f(h.strength, Math.min(1, seenBy * 1.4) * (0.07 + 0.05 * light.night));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.disable(gl.DEPTH_TEST);
      for (const {halos, color} of glowing) {
        gl.uniform3f(h.color, color[0], color[1], color[2]);
        for (const {at, to, size, strength} of halos) {
          const seenBy = to ? clamp(facing(at, to) + 0.6) : 1;
          if (!seenBy) continue;
          gl.uniform3f(h.center, ...at);
          gl.uniform2f(h.extent, (size * focal) / aspect, size * focal);
          gl.uniform1f(h.strength, strength * seenBy);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      }
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      blendOver();
    }
    gl.bindVertexArray(null);
  };

  return {
    draw,
    project(p) {
      if (!seen) return [0, 0];
      const m = chain(seen.view, seen.mower, moved(...p));
      return [((m[12] / m[15]) * 0.5 + 0.5) * canvas.clientWidth, (0.5 - (m[13] / m[15]) * 0.5) * canvas.clientHeight];
    },
    free: () => freeContext(gl),
  };
}
