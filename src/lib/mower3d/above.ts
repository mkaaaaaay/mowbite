import {compileAll, contextOf, freeContext} from './context';
import {chain, placeBy, turnBy, type Matrix, type Vec3} from './matrix';
import type {LoadedModels, Part} from './models';

// A mower's model as a picture from right above, for the map. Drawn once and kept as an image, no context stays for it

export interface Above {
  body: string;
  // its shadow, soft, on a picture this much larger to every side (of half the mower)
  shadow: string;
  room: number;
  // the stop button on it: the middle, half as long and wide, all of half the mower
  stop: {x: number; y: number; rx: number; ry: number};
}
export interface AboveLight {
  sun: Vec3;
  sky: Vec3;
}

const LONG = 512;
const ROOM = 0.25;
const VERTEX = `#version 300 es
layout(location = 0) in vec3 at;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 color;
uniform vec3 middle, size;
out vec3 n;
out vec4 c;
void main() {
  gl_Position = vec4((at - middle) / size * vec3(1., 1., -.9), 1.);
  n = normal;
  c = color;
}`;
// the light from above, as the picture turns with the mower
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 n;
in vec4 c;
uniform vec3 sun, sky;
out vec4 result;
void main() {
  float up = max(0., normalize(n).z);
  vec3 k = c.rgb * (sun * (.25 + .75 * up * up) + sky * (.6 + .4 * up)) * (.35 + .65 * c.a);
  k += (sun * .02 + sky * .03) * pow(up, 24.);
  k = k * (2.51 * k + .03) / (k * (2.43 * k + .59) + .14);
  result = vec4(pow(clamp(k, 0., 1.), vec3(1. / 2.2)), 1.);
}`;

const NUMBERS = 10;
// all of it as triangles, and how far it goes
export function seenFromAbove({parts, rollers}: LoadedModels, logo: boolean) {
  const corners: number[] = [];
  const order: number[] = [];
  const add = (part: Part, place: Matrix | null) => {
    const from = corners.length / NUMBERS;
    for (let i = 0; i < part.points; i++) {
      const [at, normal] = [part.at(i), part.normal(i)];
      corners.push(...(place ? placeBy(place, at) : at), ...(place ? turnBy(place, normal) : normal), ...part.materials[part.material[i]].color, part.shade[i] / 255);
    }
    for (const i of part.order) order.push(from + i);
  };
  const turning = ['left', 'right', 'frontLeft', 'frontRight'] as const;
  const wheelOf = {capLeft: 'left', capRight: 'right'} as const;
  for (const [name, part] of Object.entries(parts)) {
    if (name === 'blade' || name === 'roller' || (!logo && name.startsWith('logo'))) continue;
    const on = name in wheelOf ? wheelOf[name as keyof typeof wheelOf] : turning.find((w) => w === name);
    add(part, on ? parts[on].place : null);
  }
  if (parts.roller) for (const name of ['frontLeft', 'frontRight'] as const) for (const r of rollers[name]) add(parts.roller, chain(parts[name].place, r));
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < corners.length; i += NUMBERS)
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], corners[i + k]);
      high[k] = Math.max(high[k], corners[i + k]);
    }
  const middle = low.map((v, k) => (v + high[k]) / 2);
  const size = low.map((v, k) => (high[k] - v) / 2);
  const stop = {low: [Infinity, Infinity], high: [-Infinity, -Infinity]};
  for (let i = 0; i < parts.stop.points; i++) {
    const at = parts.stop.at(i);
    for (let k = 0; k < 2; k++) {
      stop.low[k] = Math.min(stop.low[k], at[k]);
      stop.high[k] = Math.max(stop.high[k], at[k]);
    }
  }
  const of = (k: 0 | 1) => [((stop.low[k] + stop.high[k]) / 2 - middle[k]) / size[k], (stop.high[k] - stop.low[k]) / 2 / size[k]];
  const [[x, rx], [y, ry]] = [of(0), of(1)];
  // (a picture's y points down)
  return {corners: new Float32Array(corners), order: new Uint32Array(order), middle, size, stop: {x, y: -y, rx, ry}};
}

// null where the device can't (contextOf)
export function drawAbove(models: LoadedModels, logo: boolean, light: AboveLight): Above | null {
  const {corners, order, middle, size, stop} = seenFromAbove(models, logo);
  const canvas = document.createElement('canvas');
  canvas.width = LONG;
  canvas.height = Math.round((LONG * size[1]) / size[0]);
  const gl = contextOf(canvas);
  if (!gl) return null;
  const {picture} = compileAll(gl, {picture: [VERTEX, FRAGMENT]});
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
  [3, 3, 4].forEach((n, i, all) => {
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, NUMBERS * 4, 4 * all.slice(0, i).reduce((a, b) => a + b, 0));
    gl.enableVertexAttribArray(i);
  });
  gl.useProgram(picture.program);
  gl.uniform3fv(picture.at.middle, middle);
  gl.uniform3fv(picture.at.size, size);
  gl.uniform3fv(picture.at.sun, light.sun);
  gl.uniform3fv(picture.at.sky, light.sky);
  gl.enable(gl.DEPTH_TEST);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.drawElements(gl.TRIANGLES, order.length, gl.UNSIGNED_INT, 0);

  const flat = document.createElement('canvas');
  const c = flat.getContext('2d');
  // (read before anything else is done, the drawn picture isn't kept)
  const body = canvas.toDataURL();
  const lost = gl.isContextLost() || !c;
  if (c) {
    const [w, h] = [canvas.width / 4, canvas.height / 4];
    flat.width = w * (1 + ROOM);
    flat.height = h * (1 + ROOM);
    // only the shadow of what's drawn beside the picture
    c.shadowColor = '#000';
    c.shadowBlur = w * 0.07;
    c.shadowOffsetX = 2 * flat.width;
    c.drawImage(canvas, (w * ROOM) / 2 - 2 * flat.width, (h * ROOM) / 2, w, h);
  }
  const shadow = flat.toDataURL();
  freeContext(gl);
  return lost ? null : {body, shadow, room: ROOM, stop};
}
