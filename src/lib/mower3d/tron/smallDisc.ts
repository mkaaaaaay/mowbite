import {chain, clamp, DEGREE, moved, placeBy, smooth, TURN, turnBy, turnedZ, wrapped, type Vec3} from '../matrix';
import type {Material, Part} from '../models';
import type {Corner} from '../shapes';

// The Tron's small blade disc by photos of its underside, which points down here. Measured on them in parts of its cut's radius

const ON_PHOTO = 1 / 455;
const px = (v: number) => v * ON_PHOTO;
// its rim, where the raised face ends and where it does in front of a blade, and the bulge round the hub
const [RIM, FACE, HOLLOW, BULGE] = [390, 372, 296, 172].map(px);
// the blades: where their screws are, how far they reach out and in from there, half as wide, and their cut off corners
const BLADES = [130, 10, -110].map((a) => a * DEGREE);
const [SCREW, TIP, BACK, HALF, CORNER, TAPER, GROUND] = [354, 100, 49, 36, 20, 38, 9].map(px);
const RINGS = [0, 60, 110, 130, 142, 152, 162, 172, 182, 192, 202, 216, 240, 280].map(px);
const STEPS = 144;
// heights (m)
const MM = 0.001;
const [EDGE, TOP, BLADE_TOP, BLADE_UNDER] = [-0.4 * MM, 2.4 * MM, -1 * MM, -1.7 * MM];
// from the face down to the rim
const SLOPE = 0.006;
const BLACK: Material = {color: [0.012, 0.012, 0.014], rough: 0.35};
const DOWN: Vec3 = [0, 0, -1];
const UP: Vec3 = [0, 0, 1];

// how far out the raised face goes that way, and how high it is there: a bulge round the hub, a step to the outside
function faceTo(a: number): number {
  const near = Math.min(...BLADES.map((b) => Math.abs(wrapped(a - b))));
  return HOLLOW + (FACE - HOLLOW) * smooth(0.16, 0.26, near);
}
const heightAt = (r: number) => (-1.5 - 3.4 * Math.exp(-(((r - BULGE) / px(24)) ** 2)) - 1.2 * clamp((r - px(200)) / px(110))) * MM;

// part: the model's own disc, whose steel it's made of
export function smallDisc({materials}: Part, across: number): Corner[] {
  const size = across / 2;
  const lookOf = (name: string) => materials.find((m) => m.name === name) ?? materials[0];
  const [pan, steel] = [lookOf('pan'), lookOf('blade')];
  const out: Corner[] = [];
  const corner = (at: Vec3, normal: Vec3, {color, rough, kind}: Material): Corner => ({at, normal, color, rough, kind});
  const triangle = (a: Vec3, b: Vec3, c: Vec3, look: Material, normal?: Vec3) => {
    const [u, v] = [b, c].map((p) => p.map((n, k) => n - a[k]));
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const long = Math.hypot(...n);
    if (long < 1e-12) return;
    const way: Vec3 = normal ?? [n[0] / long, n[1] / long, n[2] / long];
    out.push(corner(a, way, look), corner(b, way, look), corner(c, way, look));
  };
  const four = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, look: Material, normal?: Vec3) => {
    triangle(a, b, c, look, normal);
    triangle(a, c, d, look, normal);
  };
  const point = (r: number, a: number, z: number): Vec3 => [size * r * Math.cos(a), size * r * Math.sin(a), z];

  // the pan
  const smoothAt = (r: number, a: number) => {
    const e = 0.002;
    const rise = (heightAt(r + e) - heightAt(r - e)) / (2 * e * size);
    const long = Math.hypot(rise, 1);
    return corner(point(r, a, heightAt(r)), [(rise * Math.cos(a)) / long, (rise * Math.sin(a)) / long, -1 / long], pan);
  };
  for (let i = 0; i < STEPS; i++) {
    const [a, b] = [(i / STEPS) * TURN, ((i + 1) / STEPS) * TURN];
    const [ends, next] = [faceTo(a), faceTo(b)];
    const band = (from: number, toA: number, toB: number) =>
      out.push(smoothAt(from, a), smoothAt(from, b), smoothAt(toB, b), smoothAt(from, a), smoothAt(toB, b), smoothAt(toA, a));
    for (let k = 0; k + 1 < RINGS.length; k++) band(RINGS[k], RINGS[k + 1], RINGS[k + 1]);
    band(RINGS[RINGS.length - 1], ends, next);
    four(point(ends, a, heightAt(ends)), point(next, b, heightAt(next)), point(next + SLOPE, b, EDGE), point(ends + SLOPE, a, EDGE), pan);
    four(point(ends + SLOPE, a, EDGE), point(next + SLOPE, b, EDGE), point(RIM, b, EDGE), point(RIM, a, EDGE), pan, DOWN);
    const middle = (a + b) / 2;
    four(point(RIM, a, EDGE), point(RIM, b, EDGE), point(RIM, b, TOP), point(RIM, a, TOP), pan, [Math.cos(middle), Math.sin(middle), 0]);
    triangle([0, 0, TOP], point(RIM, a, TOP), point(RIM, b, TOP), pan, UP);
  }

  // a flat head at a point, that far down from it. r and deep: in m
  const head = ([x, y, z]: Vec3, r: number, deep: number, look: Material) => {
    const sides = 20;
    const at = (far: number, i: number, down: number): Vec3 => [x + far * Math.cos((i / sides) * TURN), y + far * Math.sin((i / sides) * TURN), z - down];
    for (let i = 0; i < sides; i++) {
      four(at(r, i, 0), at(r, i + 1, 0), at(r * 0.86, i + 1, deep), at(r * 0.86, i, deep), look);
      triangle([x, y, z - deep * 1.15], at(r * 0.86, i, deep), at(r * 0.86, i + 1, deep), look);
    }
  };
  const ground: Material = {...steel, rough: 0.12, color: brighter(steel.color, 1.6)};
  const [back, tip] = [SCREW - BACK, SCREW + TIP];
  const outline = [[back, CORNER - HALF], [back, HALF - CORNER], [back + TAPER, HALF], [tip, HALF], [tip, -HALF], [back + TAPER, -HALF]] as const;
  for (const a of BLADES) {
    const turn = turnedZ(a);
    const on = (x: number, y: number, z: number) => turnBy(turn, [size * x, size * y, z]);
    outline.forEach(([x, y], i) => {
      const [u, v] = outline[(i + 1) % outline.length];
      triangle(on(SCREW, 0, BLADE_UNDER), on(x, y, BLADE_UNDER), on(u, v, BLADE_UNDER), steel, DOWN);
      triangle(on(SCREW, 0, BLADE_TOP), on(x, y, BLADE_TOP), on(u, v, BLADE_TOP), steel, UP);
      four(on(x, y, BLADE_TOP), on(u, v, BLADE_TOP), on(u, v, BLADE_UNDER), on(x, y, BLADE_UNDER), steel);
    });
    // ground on both sides
    const under = BLADE_UNDER - 0.05 * MM;
    for (const s of [-1, 1])
      four(on(back + TAPER, s * HALF, under), on(tip, s * HALF, under), on(tip, s * (HALF - GROUND), under), on(back + TAPER, s * (HALF - GROUND), under), ground, DOWN);
    // its screw, one of the three at the hub and a hole in the pan
    const beside = (r: number, by: number, z: number) => placeBy(chain(turnedZ(a + by), moved(size * r, 0, 0)), [0, 0, z]);
    head(beside(SCREW, 0, BLADE_UNDER), size * px(15), 1.9 * MM, BLACK);
    head(beside(px(50), -0.17, heightAt(px(50))), size * px(18), 2.2 * MM, BLACK);
    head(beside(px(270), -0.05, heightAt(px(270))), size * px(14), 0.5 * MM, {...pan, color: brighter(pan.color, 0.6)});
  }
  head([0, 0, heightAt(0)], size * px(22), 0.9 * MM, pan);
  return out;
}
const brighter = ([r, g, b]: Vec3, by: number): Vec3 => [Math.min(1, r * by), Math.min(1, g * by), Math.min(1, b * by)];
