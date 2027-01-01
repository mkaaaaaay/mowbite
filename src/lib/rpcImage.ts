import {fromBase64, toBase64} from './base64';
import {callRpc} from './rpc';
import {sha256Hex} from './sha256';

export interface ImageRef {
  name: string;
  sha256: string;
  bytes: number;
}
// one whose checksum only comes with its pieces (alarm.photos.list), kept by its name
export type NamedImage = Omit<ImageRef, 'sha256'> & {sha256?: string};

// an image MowBite OS gives in pieces (setup.image, vision.obstacles.image, emergency.image, alarm.photos.image) as a data
// url, kept in memory only by its method and checksum, the last ones looked at, refused when the checksum, the type or the
// size doesn't fit
const images = new Map<string, Promise<string>>();
export const KEPT_IMAGES = 40;
const keyOf = (method: string, sha256: string) => `${method} ${sha256}`;
export function rpcImage(method: string, ref: NamedImage, type: string, piece: number, max: number): Promise<string> {
  const key = keyOf(method, ref.sha256 ?? ref.name);
  let p = images.get(key);
  if (p) images.delete(key);
  else {
    p = fetchImage(method, ref, type, piece, max);
    p.catch(() => images.get(key) === p && images.delete(key));
  }
  // (a map keeps its order: the one looked at last goes to the end, the first one is the oldest)
  images.set(key, p);
  if (images.size > KEPT_IMAGES) images.delete(images.keys().next().value!);
  return p;
}

// gone on the mower (an obstacle cleared): not kept here either
export const forgetImage = (method: string, sha256: string) => void images.delete(keyOf(method, sha256));
// all of a method gone on the mower (emergency photos switched off)
export const forgetImages = (method: string) => [...images.keys()].forEach((k) => k.startsWith(`${method} `) && images.delete(k));

async function fetchImage(method: string, ref: NamedImage, type: string, piece: number, max: number): Promise<string> {
  const what = `image ${ref.name}`;
  if (ref.bytes > max) throw new Error(`${what} too large`);
  const bytes = await rpcPieces(method, {name: ref.name}, {what, sha256: ref.sha256, piece, max, fits: (r) => r.type === type});
  return `data:${type};base64,${toBase64(bytes)}`;
}

interface Piece {
  data: string;
  // where it begins and how large the whole is
  offset?: number;
  size?: number;
  type?: string;
  sha256?: string;
}
// what MowBite OS gives in pieces, whole: refused when a piece is off, it's too large or its checksum doesn't fit (the
// one of the first piece where none is known before)
export async function rpcPieces(
  method: string,
  params: object,
  {what, sha256, piece, max, fits}: {what: string; sha256?: string; piece: number; max: number; fits?: (r: Piece) => boolean},
): Promise<Uint8Array> {
  const pieces: Uint8Array[] = [];
  let got = 0;
  let whole = sha256;
  for (;;) {
    const r = await callRpc<Piece>(method, {...params, offset: got, size: piece});
    if ((fits && !fits(r)) || (r.size ?? got) > max || (r.offset ?? got) !== got) throw new Error(`${what} unusable`);
    whole ??= r.sha256;
    const part = fromBase64(r.data);
    if (!part.length) break;
    pieces.push(part);
    got += part.length;
    if (got >= (r.size ?? Infinity)) break;
  }
  const bytes = new Uint8Array(got);
  let at = 0;
  for (const part of pieces) {
    bytes.set(part, at);
    at += part.length;
  }
  if ((await sha256Hex(bytes)) !== whole) throw new Error(`${what} damaged`);
  return bytes;
}
