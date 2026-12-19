import {fromBase64, toBase64} from './base64';
import {callRpc} from './rpc';
import {sha256Hex} from './sha256';

export interface ImageRef {
  name: string;
  sha256: string;
  bytes: number;
}

// an image MowBite OS gives in pieces (setup.image, vision.obstacles.image, emergency.image) as a data url, kept in
// memory only by its method and checksum, the last ones looked at, refused when the checksum, the type or the size
// doesn't fit
const images = new Map<string, Promise<string>>();
export const KEPT_IMAGES = 20;
const keyOf = (method: string, sha256: string) => `${method} ${sha256}`;
export function rpcImage(method: string, ref: ImageRef, type: string, piece: number, max: number): Promise<string> {
  const key = keyOf(method, ref.sha256);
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

async function fetchImage(method: string, ref: ImageRef, type: string, piece: number, max: number): Promise<string> {
  if (ref.bytes > max) throw new Error(`image ${ref.name} too large`);
  const pieces: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const r = await callRpc<{size: number; offset: number; data: string; sha256: string; type: string}>(method, {name: ref.name, offset: got, size: piece});
    if (r.type !== type || r.size > max || r.offset !== got) throw new Error(`image ${ref.name} unusable`);
    const part = fromBase64(r.data);
    if (!part.length) break;
    pieces.push(part);
    got += part.length;
    if (got >= r.size) break;
  }
  const bytes = new Uint8Array(got);
  let at = 0;
  for (const part of pieces) {
    bytes.set(part, at);
    at += part.length;
  }
  if ((await sha256Hex(bytes)) !== ref.sha256) throw new Error(`image ${ref.name} damaged`);
  return `data:${type};base64,${toBase64(bytes)}`;
}
