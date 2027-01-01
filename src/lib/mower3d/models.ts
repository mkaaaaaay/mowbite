import type {Matrix, Vec3} from './matrix';
import type {Mower3d} from './mower';

// A mower and its station as triangles: its models.json says what's where in the .bin files. The large one is for the
// whole screen, the small one for the dashboard. Loaded once, when the view is first opened
export type PartName = 'body' | 'left' | 'right' | 'frontLeft' | 'frontRight' | 'blade' | 'stop';
// what not every mower has. caps: on the drive wheels
export type ExtraName = 'bumper' | 'lights' | 'roller' | 'antenna' | 'skull' | 'panel' | 'panel2' | 'bar' | 'logo' | 'logo2' | 'capLeft' | 'capRight';
export type ModelSize = 'large' | 'small';
// what's drawn as the hull, and the logos on it
export const SHELL: readonly (PartName | ExtraName)[] = ['body', 'antenna', 'skull', 'panel', 'panel2', 'bar'];
export const LOGOS: readonly ExtraName[] = ['logo', 'logo2'];
type Parts<T> = Record<PartName, T> & Partial<Record<ExtraName, T>>;

export interface Part {
  points: number;
  // where the part's own point is on the mower
  place: Matrix;
  // which of the materials a point is of, and how much light gets there (0..255; on a light strip: how far along it)
  materials: Material[];
  material: Uint8Array;
  shade: Uint8Array;
  // the points of the triangles, three each
  order: Uint16Array;
  at(i: number): Vec3;
  normal(i: number): Vec3;
}

// the color (linear), how rough and whether it's metal. the light strips' color comes from the LEDs
export interface Material {
  name?: string;
  color: Vec3;
  rough: number;
  kind?: 'metal' | 'frontLight' | 'rearLight';
}

type Rollers<T> = Record<'frontLeft' | 'frontRight', T[]>;
export interface LoadedModels {
  parts: Parts<Part>;
  // where the small ones sit round a front wheel
  rollers: Rollers<Matrix>;
  // casters in front: how far a wheel trails the point it swings round (m)
  trail?: number;
  station: Part[];
  // the shadow right under the mower, from above
  shadow: Uint8Array;
}

interface Head {
  points: number;
  corners: number;
  from: number;
  place: number[];
}
interface SizeHead {
  materials: string[];
  parts: Parts<Head>;
  rollers?: Rollers<number[]>;
}
// a mower's models.json. looks: its materials by look, only: the parts not all of them have, by look
export interface Heads extends Record<ModelSize, SizeHead> {
  // its place: on the contacts, seen from the mower standing on them
  station: {materials: string[]; parts: {box: Head; skull?: Head}};
  trail?: number;
  only?: Record<string, ExtraName[]>;
  looks: Record<string, Record<string, Material>>;
}

// points in 1/32000 m, normals in 1/127
const POINT = 32000;
const NORMAL = 127;

// a part out of its file: the points, their normals, shades and materials, then the triangles, each from a multiple of 4
export function readPart(file: ArrayBuffer, head: Head, materials: Material[]): Part {
  let from = head.from;
  const next = (bytes: number) => {
    const at = from;
    from += Math.ceil(bytes / 4) * 4;
    return at;
  };
  const n = head.points;
  const points = new Int16Array(file, next(n * 6), n * 3);
  const normals = new Int8Array(file, next(n * 3), n * 3);
  const shade = new Uint8Array(file, next(n), n);
  const material = new Uint8Array(file, next(n), n);
  const order = new Uint16Array(file, next(head.corners * 2), head.corners);
  return {
    points: n,
    place: new Float32Array(head.place),
    materials,
    material,
    shade,
    order,
    at: (i) => [points[3 * i] / POINT, points[3 * i + 1] / POINT, points[3 * i + 2] / POINT],
    normal: (i) => [normals[3 * i] / NORMAL, normals[3 * i + 1] / NORMAL, normals[3 * i + 2] / NORMAL],
  };
}

const files = new Map<string, Promise<ArrayBuffer>>();
function file(url: URL): Promise<ArrayBuffer> {
  let loading = files.get(url.href);
  if (!loading) {
    loading = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`model ${r.status}`);
      return r.arrayBuffer();
    });
    // one that failed is asked for again the next time
    loading.catch(() => files.delete(url.href));
    files.set(url.href, loading);
  }
  return loading;
}

// a mower in one of its looks out of its files
export function modelsFrom(heads: Heads, size: ModelSize, look: string, bin: {mower: ArrayBuffer; station: ArrayBuffer; shadow: ArrayBuffer}): LoadedModels {
  const {materials, parts, rollers} = heads[size];
  const known = (names: string[]) => names.map((name) => ({...heads.looks[look][name], name}));
  const only: Record<string, string[]> = heads.only ?? {};
  const special = Object.values(only).flat();
  const seen = (all: object) => (Object.entries(all) as [string, Head][]).filter(([name]) => !special.includes(name) || only[look]?.includes(name));
  const placed = (all: number[][] = []) => all.map((m) => new Float32Array(m));
  return {
    parts: Object.fromEntries(seen(parts).map(([name, h]) => [name, readPart(bin.mower, h, known(materials))])) as Parts<Part>,
    rollers: {frontLeft: placed(rollers?.frontLeft), frontRight: placed(rollers?.frontRight)},
    trail: heads.trail,
    station: seen(heads.station.parts).map(([, h]) => readPart(bin.station, h, known(heads.station.materials))),
    shadow: new Uint8Array(bin.shadow),
  };
}

export async function loadModels({heads, files, look}: Mower3d, size: ModelSize): Promise<LoadedModels> {
  const [head, mower, station, shadow] = await Promise.all([heads(), file(files[size]), file(files.station), file(files.shadow)]);
  return modelsFrom(head, size, look, {mower, station, shadow});
}
