import {compileAll, contextOf, freeContext} from './context';
import {chain, clamp, lerp, moved, projected, turnedY, type Matrix, type Vec3} from './matrix';
import {mapped, meshOf, packPart, packShape, textureOf, type Mesh, type Packed} from './meshes';
import {LOGOS, SHELL, type ExtraName, type LoadedModels, type Part, type PartName} from './models';
import {LIT} from './play';
import {LEDS, lookFrom, type Camera, type Tint} from './renderer';
import * as shaders from './shaders';
import {DUST, FLOOR_SIZE, onStage, PULSES} from './shaders';
import type {Corner} from './shapes';
import {faced} from './stageShapes';
import {STUDIO} from './surroundings';

// Draws the dark stage of the setup: a glass floor with a ring of light, the mower on it or over it and what belongs to the
// step, with its reflection and dust in the light. What's behind it all is the page's

// built up along a way, seen from the part's own point: solid up to there (m), a hologram or nothing beyond
export interface Scan {
  way: Vec3;
  to: number;
  // its front
  bright: number;
}
export type Glow = readonly [r: number, g: number, b: number, much: number];
export interface Thing {
  mesh: string;
  model: Matrix;
  // hologram: only light, body: glass with lines on it, light: a light in the color of its tint
  as?: 'hologram' | 'body' | 'light';
  // how much of the first two shows (0..1). into: only the edges of a hologram
  shown?: number;
  into?: boolean;
  // a light: only that much of it from its beginning (0..1, all of it without)
  share?: number;
  // a light seen through everything
  over?: boolean;
  // a light in the hull, only seen where nothing solid is in front of it
  inside?: boolean;
  tint?: Tint;
  glow?: Glow;
  scan?: Scan;
  // not in the floor
  alone?: boolean;
}
export interface MowerOnStage {
  hold: Matrix;
  // how much of the shadow under it is gone (0..1)
  raised: number;
  // built up to there, a hologram beyond. into: only the edges of that
  built?: Scan;
  into?: boolean;
  // its hull and its STOP button are glass beyond that. open: its drive wheels too. stopStays: the button as it is
  glass?: Scan;
  open?: boolean;
  stopStays?: boolean;
  // how much of its light strips is on, from their beginning (0..1, all of them without)
  lit?: number;
  wheels?: Glow;
  fronts?: Glow;
  // how much of those two is on the faces and on the edges, in place of the usual
  wheelsHow?: readonly [number, number];
  bumper?: Glow;
  // without a bumper of its own the hull's lower edge glows as that (lib/mower3d/glow)
  edge?: Vec3;
  stop?: Glow;
  // how far its drive wheels turned (rad), how far its STOP button and its bumper are pressed in (m)
  turned?: {left: number; right: number};
  press?: {stop: number; bumper: number};
  // the same mower as a hologram, held like that. into: only its edges
  ghost?: {hold: Matrix; shown: number; into?: boolean};
}
export interface Picture {
  // the mower moved by hand, null: there's none on it
  mower: MowerOnStage | null;
  things: Thing[];
  // how much of the floor shows (0..1), its middle, the ring's radius and how bright it and the marks round it are
  floor: number;
  center: readonly [number, number];
  ring: Vec3;
  // half as wide as the floor is (m, FLOOR_SIZE without), and where the mower's shadow is on it: its point and its heading
  size?: number;
  stands?: Vec3;
  color: Vec3;
  // how much there is of the light from the sky and the sun (0..1, all of it without)
  light?: number;
  // rings that run outwards: radius, width, strength
  pulses: Vec3[];
  // streaks of light on it: how far they ran along (m) and round the mower's point (rad), how much either shows, below 0 the
  // other way
  flow?: readonly [number, number, number, number];
  // how much is seen in the floor (0..1)
  mirror: number;
  // a lamp: the way to it, its light
  key: Vec3;
  keyColor: Vec3;
  // a sheet of light over the paint: across that way, how bright
  sheet: readonly [number, number, number, number];
}
export type View = Omit<Camera, 'field' | 'grass' | 'shift'>;
// what a device can take
export interface StageQuality {
  sharpness: number;
  mirror: boolean;
  dust: boolean;
}
// what else there is by name, made for it or a part out of a model
export type StageShapes = Record<string, Corner[] | Part>;
export interface StageRenderer {
  // what can stand on it from now on. models: the mower's, null for none, shapes: what else by name, without: the parts the
  // mower is drawn without
  load(models: LoadedModels | null, shapes: StageShapes, without?: readonly (PartName | ExtraName)[]): void;
  // time: s, 0 for a still picture
  draw(picture: Picture, view: View, quality: StageQuality, time: number): void;
  // where a point was drawn last, in css pixels
  project(p: Vec3): [number, number];
  free(): void;
}

const CLEAR: Tint = [0, 0, 0, 0];
const MIDDLE: Vec3 = [0, 0, 0];
const LIGHT = {ambient: [0.42, 0.52, 0.8], sunColor: [1.05, 1.02, 1.1], exposure: 1.05};
// what's left of the light from the sky and the sun in the dark
const [SKY_LEFT, SUN_LEFT] = [0.35, 0.12];
// what a mower's light strips throw on it
const LED_LIGHT = [0.51, 0.7, 0.91];
// how much of a glow is on the faces and on the edges
const GLOWS = [0.1, 1.15] as const;
const WHEELS_GLOW = [0.45, 0.9] as const;
// a hologram's lines: how far apart (css px) and how fast they run (px/s)
const [LINES, RUN] = [2.5, 5];
// how much shows of the hologram of a mower that's built up
const TO_BUILD = 0.75;

const packed = new WeakMap<Part, Packed>();
function packOnce(part: Part): Packed {
  let p = packed.get(part);
  if (!p) packed.set(part, (p = packPart(part)));
  return p;
}

interface Piece {
  mesh: Mesh;
  place: Matrix;
  // it turns with that drive wheel
  turns?: 'left' | 'right';
}
type MowerParts = Record<'hull' | 'stop' | 'bumper' | 'lights' | 'drives' | 'fronts', Piece[]>;
function mowerOf({parts: {left, right, frontLeft, frontRight}, rollers}: LoadedModels, parts: Partial<Record<PartName | ExtraName, Mesh>>): MowerParts {
  const placed = ({place}: {place: Matrix}, ...names: (PartName | ExtraName)[]): Piece[] => names.flatMap((name) => parts[name] ?? []).map((mesh) => ({mesh, place}));
  const body = {place: moved(0, 0, 0)};
  // the wheels on their axles
  const front = ({place}: Part, name: 'frontLeft' | 'frontRight') => [...placed({place}, name), ...rollers[name].flatMap((r) => placed({place: chain(place, r.place)}, r.part))];
  return {
    hull: placed(body, ...SHELL, ...LOGOS),
    stop: placed(body, 'stop'),
    bumper: placed(body, 'bumper'),
    lights: placed(body, 'lights'),
    drives: [
      ...placed(left, 'left', 'capLeft').map((p): Piece => ({...p, turns: 'left'})),
      ...placed(right, 'right', 'capRight').map((p): Piece => ({...p, turns: 'right'})),
    ],
    fronts: [...front(frontLeft, 'frontLeft'), ...front(frontRight, 'frontRight')],
  };
}
const UNTOUCHED = {stop: 0, bumper: 0};
const NO_MOWER: MowerParts = {hull: [], stop: [], bumper: [], lights: [], drives: [], fronts: []};
// a scan of the whole mower by the own point of a piece that's placed there
function scanAt({way: [x, y, z], to, bright}: Scan, place: Matrix): Scan {
  const along = (c: number) => x * place[c] + y * place[c + 1] + z * place[c + 2];
  return {way: [along(0), along(4), along(8)], to: to - along(12), bright};
}
// a drive wheel that far round on its axle (rad), the right one's looks the other way
export const wheelAt = (place: Matrix, side: 'left' | 'right', angle: number) => chain(place, turnedY(side === 'left' ? angle : -angle));
const beyond = ({way: [x, y, z], to, bright}: Scan): Scan => ({way: [-x, -y, -z], to: -to, bright});

// null where the device can't (contextOf)
export function createStageRenderer(canvas: HTMLCanvasElement): StageRenderer | null {
  const gl = contextOf(canvas);
  if (!gl) return null;
  const {solid, floor, dust} = compileAll(gl, {
    solid: [onStage(shaders.SOLID_VERTEX), onStage(shaders.SOLID_FRAGMENT)],
    floor: [shaders.FLOOR_VERTEX, shaders.FLOOR_FRAGMENT],
    dust: [shaders.DUST_VERTEX, shaders.DUST_FRAGMENT],
  });
  let things: Record<string, Mesh> = {};
  let parts: Partial<Record<PartName | ExtraName, Mesh>> = {};
  let own = NO_MOWER;

  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);
  const nothing = gl.createVertexArray();
  gl.bindVertexArray(null);

  // unit 0: the shadow right under the mower, 1: the light strips
  let shadow: WebGLTexture | null = null;
  const strips = [gl.RGB8, gl.RGB] as const;
  textureOf(gl, 1, LEDS, 1, null, strips);

  // what stays the same in every picture
  const {at} = solid;
  gl.useProgram(solid.program);
  gl.uniform3fv(at.sun, STUDIO.sun);
  gl.uniform1f(at.exposure, LIGHT.exposure);
  gl.uniform1i(at.leds, 1);
  gl.uniform1f(at.dim, 1);
  gl.enable(gl.BLEND);
  const blendOver = () => gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const paint = (m: Mesh, model: Matrix, mode = 0, tint: Tint = CLEAR, share = 1) => {
    gl.uniformMatrix4fv(at.model, false, model);
    gl.uniform4fv(at.tint, tint);
    gl.uniform1f(at.mode, mode);
    gl.bindVertexArray(m.array);
    gl.drawElements(gl.TRIANGLES, 3 * Math.round((m.count / 3) * share), gl.UNSIGNED_SHORT, 0);
  };
  const scanned = (scan: Scan | undefined, work: () => void) => {
    if (!scan) return work();
    gl.uniform4f(at.scan, ...scan.way, 1);
    gl.uniform2f(at.scanTo, scan.to, scan.bright);
    work();
    gl.uniform4f(at.scan, 0, 0, 0, 0);
  };
  const glowing = (glow: Glow | undefined, how: readonly [number, number], work: () => void) => {
    if (!glow || glow[3] < 0.001) return work();
    gl.uniform4f(at.glow, ...glow);
    gl.uniform2f(at.glowHow, ...how);
    work();
    gl.uniform4fv(at.glow, CLEAR);
  };
  // only what's in front of it is seen of something that lets light through
  const frontOnly = (work: () => void, after: () => void = () => {}) => {
    gl.colorMask(false, false, false, false);
    work();
    gl.colorMask(true, true, true, true);
    gl.depthFunc(gl.LEQUAL);
    after();
    work();
    gl.depthFunc(gl.LESS);
    blendOver();
  };
  const onlyLight = (t: Thing) => {
    if (!t.tint || t.tint[3] < 0.005) return;
    gl.depthMask(false);
    if (t.over) gl.disable(gl.DEPTH_TEST);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    paint(things[t.mesh], t.model, 5, t.tint, t.share);
    blendOver();
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
  };
  const addLight = () => gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ZERO, gl.ONE);

  const load: StageRenderer['load'] = (models, shapes, without = []) => {
    for (const m of [...Object.values(things), ...Object.values(parts)]) m.free();
    things = mapped(shapes, (shape) => meshOf(gl, Array.isArray(shape) ? packShape(faced(shape)) : packOnce(shape)));
    const all = Object.entries(models?.parts ?? {}) as [PartName | ExtraName, Part][];
    parts = Object.fromEntries(all.filter(([name]) => !without.includes(name as PartName | ExtraName)).map(([name, part]) => [name, meshOf(gl, packOnce(part))]));
    own = models ? mowerOf(models, parts) : NO_MOWER;
    gl.deleteTexture(shadow);
    const dark = models?.shadow ?? new Uint8Array([255]);
    const side = Math.round(Math.sqrt(dark.length));
    shadow = textureOf(gl, 0, side, side, dark);
  };

  let shines = -1;
  const shine = (lit: number) => {
    if (lit === shines) return;
    shines = lit;
    gl.activeTexture(gl.TEXTURE1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LEDS, 1, strips[1], gl.UNSIGNED_BYTE, new Uint8Array(LIT.flatMap((led, i) => led.map((v) => 255 * v * clamp(lit * LEDS - i)))));
    gl.uniform3fv(at.ledLight, LED_LIGHT.map((v) => v * lit));
  };

  let seen: Matrix | null = null;
  const draw: StageRenderer['draw'] = ({mower, things: all, ...stage}, camera, quality, time) => {
    const sharp = Math.min(quality.sharpness, window.devicePixelRatio || 1);
    const [width, height] = [Math.round(canvas.clientWidth * sharp), Math.round(canvas.clientHeight * sharp)];
    if (!width || !height || gl.isContextLost()) return;
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    blendOver();
    const {view, eye} = lookFrom(camera, width / height);
    seen = view;

    if (quality.dust && time) {
      gl.useProgram(dust.program);
      gl.uniform1f(dust.at.time, time);
      gl.uniform1f(dust.at.sharp, sharp);
      gl.uniform1f(dust.at.shown, stage.floor);
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(nothing);
      gl.drawArrays(gl.POINTS, 0, DUST);
    }
    gl.enable(gl.DEPTH_TEST);

    const meshOfThing = ({mesh}: Thing) => things[mesh] ?? parts[mesh as PartName];
    const solids = all.filter((t) => !t.as && meshOfThing(t));
    const solidThing = (t: Thing) => scanned(t.scan, () => glowing(t.glow, GLOWS, () => paint(meshOfThing(t), t.model, 0, t.tint)));
    const pieces = (some: Piece[], scan?: Scan, mode = 0, hold = mower!.hold) => {
      for (const {mesh, place, turns} of some) {
        const at = turns && mower!.turned ? wheelAt(place, turns, mower!.turned[turns]) : place;
        scanned(scan && scanAt(scan, at), () => paint(mesh, chain(hold, at), mode));
      }
    };
    const open = mower?.open;
    const stays = mower?.stopStays;
    const clear = [...(open ? own.drives : []), ...(stays ? [] : own.stop)];
    // without a bumper of its own the hull's lower edge glows as that
    const hull = (scan?: Scan, mode = 0) => {
      const work = () => pieces(own.hull, scan, mode);
      if (!mower!.edge) return work();
      gl.uniform3fv(at.glowEdge, mower!.edge);
      glowing(mower!.bumper, GLOWS, work);
      gl.uniform3f(at.glowEdge, 0, 0, 0);
    };
    const solidMower = (glass?: Scan) => {
      if (!mower) return;
      const {built, press = UNTOUCHED} = mower;
      hull(built ?? glass);
      glowing(mower.stop, GLOWS, () => pieces(own.stop, built ?? (stays ? undefined : glass), 0, chain(mower.hold, moved(0, 0, -press.stop))));
      glowing(mower.bumper, GLOWS, () => pieces(own.bumper, built, 0, chain(mower.hold, moved(-press.bumper, 0, 0))));
      pieces(own.lights, built);
      glowing(mower.wheels, mower.wheelsHow ?? WHEELS_GLOW, () => pieces(own.drives, built ?? (open ? glass : undefined)));
      glowing(mower.fronts, mower.wheelsHow ?? WHEELS_GLOW, () => pieces(own.fronts, built));
    };
    const withSolid = () => {
      gl.useProgram(solid.program);
      gl.uniformMatrix4fv(at.view, false, view);
      gl.uniform3fv(at.eye, eye);
      gl.uniform1f(at.mirror, 1);
      gl.uniform4f(at.sheet, ...stage.sheet);
      gl.uniform3fv(at.key, stage.key);
      gl.uniform3fv(at.keyColor, stage.keyColor);
      const {light = 1} = stage;
      gl.uniform3fv(at.ambient, LIGHT.ambient.map((v) => v * lerp(SKY_LEFT, 1, light)));
      gl.uniform3fv(at.sunColor, LIGHT.sunColor.map((v) => v * lerp(SUN_LEFT, 1, light)));
      shine(mower?.lit ?? 1);
    };

    if (quality.mirror && stage.mirror > 0.01) {
      withSolid();
      gl.uniform1f(at.mirror, -1);
      gl.uniform1f(at.fade, stage.mirror * stage.floor);
      gl.uniform3f(at.eye, eye[0], eye[1], -eye[2]);
      frontOnly(() => {
        // (open it's glass in the floor as well, none of it is seen there then)
        solidMower(open ? mower?.glass : undefined);
        for (const t of solids) if (!t.alone) solidThing(t);
      });
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }

    gl.useProgram(floor.program);
    gl.uniformMatrix4fv(floor.at.view, false, view);
    gl.uniform1f(floor.at.shown, stage.floor);
    gl.uniform2f(floor.at.center, ...stage.center);
    gl.uniform1f(floor.at.size, stage.size ?? FLOOR_SIZE);
    gl.uniform3fv(floor.at.stands, stage.stands ?? MIDDLE);
    gl.uniform3fv(floor.at.ring, stage.ring);
    gl.uniform3fv(floor.at.color, stage.color);
    gl.uniform3fv(floor.at['pulse[0]'], Array.from({length: PULSES}, (_, i) => stage.pulses[i] ?? [0, 1, 0]).flat());
    gl.uniform4fv(floor.at.flow, stage.flow ?? CLEAR);
    gl.uniform1i(floor.at.contactShadow, 0);
    gl.uniform1f(floor.at.contactOff, mower?.raised ?? 1);
    gl.depthMask(false);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);

    withSolid();
    solidMower(mower?.glass);
    solids.forEach(solidThing);
    for (const t of all) if (t.inside && meshOfThing(t)) onlyLight(t);
    if (mower?.glass) {
      const rest = beyond(mower.glass);
      frontOnly(() => {
        hull(rest, 1);
        pieces(clear, rest, 1);
      });
    }
    const hologram = (shown: number, work: () => void) => {
      gl.uniform3f(at.hologram, shown, time * RUN * sharp, LINES * sharp);
      frontOnly(work, addLight);
    };
    const inHull = Object.entries(own).flatMap(([name, some]) => (name === 'hull' ? [] : some));
    const whole = [...own.hull, ...inHull];
    if (mower?.built) {
      hologram(mower.into ? -TO_BUILD : TO_BUILD, () => {
        hull(mower.built, 3);
        pieces(inHull, mower.built, 3);
      });
    }
    if (mower?.ghost && mower.ghost.shown > 0.01) {
      const {hold, shown, into} = mower.ghost;
      hologram(into ? -shown : shown, () => pieces(whole, undefined, 3, hold));
    }
    for (const t of all) {
      const {shown = 1} = t;
      if (!t.as || t.inside || !meshOfThing(t) || shown < 0.01) continue;
      if (t.as === 'light') {
        onlyLight(t);
        continue;
      }
      hologram(t.into ? -shown : shown, () => scanned(t.scan, () => paint(meshOfThing(t), t.model, t.as === 'body' ? 4 : 3)));
    }
    gl.bindVertexArray(null);
  };

  return {
    load,
    draw,
    project: (p) => (seen ? projected(seen, p, canvas.clientWidth, canvas.clientHeight) : [0, 0]),
    free: () => freeContext(gl),
  };
}
