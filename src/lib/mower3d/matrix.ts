// 4x4 matrices for WebGL, column by column. x is ahead, y left and z up, in m
export type Matrix = Float32Array;
export type Vec3 = readonly [number, number, number];

export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
// part of the way from a to b (0..1)
export const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
// how far x is from one to the other (0..1), starting and ending gently
export function smooth(from: number, to: number, x: number): number {
  const u = clamp((x - from) / (to - from));
  return u * u * (3 - 2 * u);
}
export const DEGREE = Math.PI / 180;
export const TURN = 2 * Math.PI;
export const mixed = (a: Vec3, b: Vec3, f: number): Vec3 => [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)];
// an angle from -π to π, the short way round
export const wrapped = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function times(a: Matrix, b: Matrix): Matrix {
  const out = new Float32Array(16);
  for (let c = 0; c < 16; c += 4) {
    for (let r = 0; r < 4; r++) out[c + r] = a[r] * b[c] + a[4 + r] * b[c + 1] + a[8 + r] * b[c + 2] + a[12 + r] * b[c + 3];
  }
  return out;
}

// one after the other, the last one is applied first
export const chain = (...all: Matrix[]): Matrix => all.reduce(times);

export const moved = (x: number, y: number, z: number): Matrix => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
export const scaled = (x: number, y: number, z: number): Matrix => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);

export function turnedX(a: number): Matrix {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
}

export function turnedY(a: number): Matrix {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
}

export function turnedZ(a: number): Matrix {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

// focal: the longer the narrower the view, aspect: width by height
export function perspective(focal: number, near: number, far: number, aspect: number): Matrix {
  const depth = near - far;
  return new Float32Array([focal / aspect, 0, 0, 0, 0, focal, 0, 0, 0, 0, (far + near) / depth, -1, 0, 0, (2 * far * near) / depth, 0]);
}

// a direction turned, a point turned and moved
export const turnBy = (m: Matrix, [x, y, z]: Vec3): Vec3 => [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
export function placeBy(m: Matrix, p: Vec3): Vec3 {
  const [x, y, z] = turnBy(m, p);
  return [x + m[12], y + m[13], z + m[14]];
}

// where a point is seen in a picture that wide and high, from its upper left corner
export function projected(view: Matrix, p: Vec3, width: number, height: number): [number, number] {
  const [x, y] = placeBy(view, p);
  const far = view[3] * p[0] + view[7] * p[1] + view[11] * p[2] + view[15];
  return [((x / far) * 0.5 + 0.5) * width, (0.5 - (y / far) * 0.5) * height];
}
