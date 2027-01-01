import {TURN, type Vec3} from './matrix';
import type {Material} from './models';

// The simple shapes the model doesn't have: what's shown inside the mower (wheel motors, blade motor, battery) and the
// blade's disc at full speed. A corner of a triangle each, in m
export interface Corner {
  at: Vec3;
  normal: Vec3;
  color: Vec3;
  rough: number;
  kind?: Material['kind'];
}
export type ShapeName = 'motor' | 'bladeMotor' | 'battery' | 'batteryRest' | 'disc';

const METAL: Vec3 = [0.303, 0.336, 0.384];
const asIs = (p: Vec3) => p;

// a profile turned round z: [height, radius] from bottom to top
export function turned(profile: readonly (readonly [number, number])[], steps: number, color: Vec3, rough: number, place: (p: Vec3) => Vec3 = asIs, kind?: Corner['kind']): Corner[] {
  const out: Corner[] = [];
  for (let k = 0; k + 1 < profile.length; k++) {
    const [z0, r0] = profile[k];
    const [z1, r1] = profile[k + 1];
    const length = Math.hypot(z1 - z0, r1 - r0) || 1;
    const corner = (z: number, r: number, a: number): Corner => ({
      at: place([r * Math.cos(a), r * Math.sin(a), z]),
      normal: place([((z1 - z0) / length) * Math.cos(a), ((z1 - z0) / length) * Math.sin(a), -(r1 - r0) / length]),
      color,
      rough,
      kind,
    });
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * TURN;
      const b = ((i + 1) / steps) * TURN;
      out.push(corner(z0, r0, a), corner(z0, r0, b), corner(z1, r1, b), corner(z0, r0, a), corner(z1, r1, b), corner(z1, r1, a));
    }
  }
  return out;
}

export function box(from: Vec3, to: Vec3, color: Vec3, rough = 0.4, kind?: Corner['kind']): Corner[] {
  const out: Corner[] = [];
  for (let axis = 0; axis < 3; axis++) {
    const [b, c] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const end of [from, to]) {
      const normal: [number, number, number] = [0, 0, 0];
      normal[axis] = end === to ? 1 : -1;
      const corner = (i: Vec3, j: Vec3): Corner => {
        const at: [number, number, number] = [0, 0, 0];
        at[axis] = end[axis];
        at[b] = i[b];
        at[c] = j[c];
        return {at, normal, color, rough, kind};
      };
      const [p, q, r, s] = [corner(from, from), corner(to, from), corner(to, to), corner(from, to)];
      out.push(p, q, r, p, r, s);
    }
  }
  return out;
}

function flatRing(r0: number, r1: number, color: Vec3): Corner[] {
  return turned([[0, r1], [0, r0]], 96, color, 1);
}

// disc: the ring the blade blurs to (m). (the battery is a cube of 1 m here and drawn as big as it's full, batteryRest is
// what's missing)
export const shapes = (disc: readonly [number, number]): Record<ShapeName, Corner[]> => ({
  motor: turned([[-0.026, 0], [-0.026, 0.058], [-0.022, 0.062], [0.022, 0.062], [0.026, 0.058], [0.026, 0]], 32, METAL, 0.35, ([x, y, z]) => [x, z, y]),
  bladeMotor: [
    ...turned([[0.058, 0], [0.058, 0.04], [0.062, 0.044], [0.105, 0.044], [0.11, 0.04], [0.11, 0.012]], 32, METAL, 0.35),
    ...turned([[0, 0.008], [0.058, 0.008]], 16, [0.49, 0.518, 0.563], 0.3),
  ],
  battery: box([0, 0, 0], [1, 1, 1], [0.25, 0.25, 0.25]),
  batteryRest: box([0, 0, 0], [1, 1, 1], [0.09, 0.109, 0.137]),
  disc: flatRing(...disc, [0.36, 0.36, 0.36]),
});
