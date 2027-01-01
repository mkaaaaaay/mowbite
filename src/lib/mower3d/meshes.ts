import type {Vec3} from './matrix';
import type {Material, Part} from './models';
import type {Corner} from './shapes';

// Triangles the way the device takes them

export const PART_SCALE = 1.024;

export interface Mesh {
  array: WebGLVertexArrayObject;
  count: number;
  free(): void;
}
export type Packed = [corners: ArrayBuffer, order: Uint16Array];

export const mapped = <K extends string, A, B>(from: Record<K, A>, to: (a: A) => B) => Object.fromEntries(Object.entries(from).map(([k, v]) => [k, to(v as A)])) as Record<K, B>;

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

export function packPart(part: Part): Packed {
  const looks = part.materials.map(lookOf);
  return [pack(part.points, (i) => ({at: part.at(i), normal: part.normal(i), shade: part.shade[i] / 255, look: looks[part.material[i]]})), part.order];
}
export const packShape = (corners: Corner[]): Packed => [
  pack(corners.length, (i) => ({at: corners[i].at, normal: corners[i].normal, shade: 1, look: lookOf(corners[i])})),
  Uint16Array.from(corners, (_, i) => i),
];

export function meshOf(gl: WebGL2RenderingContext, [corners, order]: Packed): Mesh {
  const array = gl.createVertexArray();
  const buffers = [gl.createBuffer(), gl.createBuffer()];
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
  gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 3, gl.SHORT, true, BYTES, 0);
  gl.vertexAttribPointer(1, 4, gl.BYTE, true, BYTES, 8);
  gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, BYTES, 12);
  gl.vertexAttribPointer(3, 1, gl.UNSIGNED_BYTE, false, BYTES, 6);
  for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[1]);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return {
    array,
    count: order.length,
    free() {
      gl.deleteVertexArray(array);
      buffers.forEach((b) => gl.deleteBuffer(b));
    },
  };
}

// a smooth texture on its unit, one byte a point unless told. null: to draw into
export function textureOf(gl: WebGL2RenderingContext, unit: number, width: number, height: number, data: Uint8Array | null, [kept, sent]: readonly [number, number] = [gl.R8, gl.RED]): WebGLTexture {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, kept, width, height, 0, sent, gl.UNSIGNED_BYTE, data);
  for (const how of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, how, gl.LINEAR);
  for (const how of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, how, gl.CLAMP_TO_EDGE);
  return t;
}
