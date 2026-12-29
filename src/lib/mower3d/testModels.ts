import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {modelsFrom, type LoadedModels, type ModelSize} from './models';
import {MOWERS} from './mowers';
import type {MowerKey} from './pick';

// a mower's models for the tests, out of their files

export const bytes = (url: URL): ArrayBuffer => {
  const b = readFileSync(fileURLToPath(url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
export async function loaded(key: MowerKey, size: ModelSize = 'small'): Promise<LoadedModels> {
  const {heads, files, look} = MOWERS[key];
  return modelsFrom(await heads(), size, look, {mower: bytes(files[size]), station: files.station ? bytes(files.station) : null, shadow: bytes(files.shadow)});
}
