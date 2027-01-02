import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {modelsFrom, withNewWheels, type LoadedModels, type ModelSize} from './models';
import {MOWERS} from './mowers';
import type {MowerKey} from './pick';

// a mower's models for the tests, out of their files

export const bytes = (url: URL): ArrayBuffer => {
  const b = readFileSync(fileURLToPath(url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
export async function loaded(key: MowerKey, size: ModelSize = 'small'): Promise<LoadedModels> {
  const {heads, files, look, newWheels} = MOWERS[key];
  const models = modelsFrom(await heads(), size, look, {mower: bytes(files[size]), station: bytes(files.station), shadow: bytes(files.shadow)});
  return newWheels ? withNewWheels(models, (await newWheels.heads())[size], bytes(newWheels.files[size])) : models;
}
