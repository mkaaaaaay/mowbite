import type {Matrix, Vec3} from './matrix';
import {mapped} from './meshes';
import type {Mower3d} from './mower';

// A mower and its station as triangles: its models.json says what's where in the .bin files. The large one is for the
// whole screen, the small one for the dashboard. Loaded once, when the view is first opened
export type PartName = 'body' | 'left' | 'right' | 'frontLeft' | 'frontRight' | 'blade' | 'stop';
// the small ones round a front wheel, two kinds on some
export type RollerName = 'roller' | 'roller2';
// what not every mower has. caps: on the drive wheels
export type ExtraName = 'bumper' | 'lights' | RollerName | 'antenna' | 'skull' | 'panel' | 'panel2' | 'bar' | 'logo' | 'logo2' | 'capLeft' | 'capRight';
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
export type WheelName = 'left' | 'right' | 'frontLeft' | 'frontRight';
// the wheels of a mower, and where which of the small ones sit round a front one
export interface Wheels {
  parts: Record<WheelName, Part> & Partial<Record<RollerName, Part>>;
  rollers: Rollers<{part: RollerName; place: Matrix}>;
}
export type WheelSetId = 'old' | 'new';
export interface LoadedModels {
  parts: Parts<Part>;
  rollers: Wheels['rollers'];
  // a mower with its new wheels: those and the ones it came with
  wheelSets?: Record<WheelSetId, Wheels>;
  // casters in front: how far a wheel trails the point it swings round (m)
  trail?: number;
  station: Part[];
  // the shadow right under the mower, from above
  shadow: Uint8Array;
}

// how far its front wheels' axles are ahead of the drive wheels' (m)
export const axlesOf = ({parts, trail}: LoadedModels) => parts.frontLeft.place[12] - (trail ?? 0);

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

// the wheels.json of new wheels, which are of the materials of the mower's own file. front: the same on both sides
export type WheelHeads = Record<ModelSize, {parts: Record<'left' | 'right' | 'front' | RollerName, Head>; rollers: Record<RollerName, number[][]>}>;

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

const placed = (all: number[][] = []) => all.map((m) => new Float32Array(m));
export const WHEELS: readonly WheelName[] = ['left', 'right', 'frontLeft', 'frontRight'];

// a mower in one of its looks out of its files
export function modelsFrom(heads: Heads, size: ModelSize, look: string, bin: {mower: ArrayBuffer; station: ArrayBuffer; shadow: ArrayBuffer}): LoadedModels {
  const {materials, parts, rollers} = heads[size];
  const known = (names: string[]) => names.map((name) => ({...heads.looks[look][name], name}));
  const only: Record<string, string[]> = heads.only ?? {};
  const special = Object.values(only).flat();
  const seen = (all: object) => (Object.entries(all) as [string, Head][]).filter(([name]) => !special.includes(name) || only[look]?.includes(name));
  const ring = (all?: number[][]) => placed(all).map((place) => ({part: 'roller' as const, place}));
  return {
    parts: Object.fromEntries(seen(parts).map(([name, h]) => [name, readPart(bin.mower, h, known(materials))])) as Parts<Part>,
    rollers: {frontLeft: ring(rollers?.frontLeft), frontRight: ring(rollers?.frontRight)},
    trail: heads.trail,
    station: seen(heads.station.parts).map(([, h]) => readPart(bin.station, h, known(heads.station.materials))),
    shadow: new Uint8Array(bin.shadow),
  };
}

// the same mower with its new wheels
export function withNewWheels(models: LoadedModels, heads: WheelHeads[ModelSize], bin: ArrayBuffer): LoadedModels {
  const {parts, rollers} = models;
  const {front, left, right, roller, roller2} = mapped(heads.parts, (h) => readPart(bin, h, parts.left.materials));
  const around = (['roller', 'roller2'] as const).flatMap((part) => placed(heads.rollers[part]).map((place) => ({part, place})));
  const own: Wheels = {
    parts: {left, right, frontLeft: {...front, place: parts.frontLeft.place}, frontRight: {...front, place: parts.frontRight.place}, roller, roller2},
    rollers: {frontLeft: around, frontRight: around},
  };
  const old = Object.fromEntries([...WHEELS, 'roller' as const].map((name) => [name, parts[name]])) as Wheels['parts'];
  return {...models, parts: {...parts, ...own.parts}, rollers: own.rollers, wheelSets: {old: {parts: old, rollers}, new: own}};
}

export async function loadModels({heads, files, look, newWheels}: Mower3d, size: ModelSize): Promise<LoadedModels> {
  const [head, mower, station, shadow, wheels] = await Promise.all([
    heads(),
    file(files[size]),
    file(files.station),
    file(files.shadow),
    newWheels && Promise.all([newWheels.heads(), file(newWheels.files[size])]),
  ]);
  const models = modelsFrom(head, size, look, {mower, station, shadow});
  return wheels ? withNewWheels(models, wheels[0][size], wheels[1]) : models;
}
