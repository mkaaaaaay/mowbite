import {fromBase64, toBase64} from './base64';
import {isApp, nativePlugin} from './native';

// a file for the user: a normal download in the browser, in the android app (where a webview ignores downloads)
// it goes to a folder in the app's cache and the app asks where to: the share sheet (drive, mail, a chat) or a place on
// the device in the system's save dialog. The folder is emptied on the next start, a file not handed on right away.
const SHARED = 'shared';
const shared = (name: string) => `${SHARED}/${name}`;

// the question where a file goes, shown by SaveChoice; one at a time, a second file gives up the first
export type SaveWay = 'share' | 'device';
export type SaveAsked = {name: string; answer: (way: SaveWay | null) => void};
let asked: SaveAsked | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
export const saveAsked = () => asked;
export const onSaveAsked = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function ask(name: string): Promise<SaveWay | null> {
  // nobody there to ask: the share sheet as before
  if (!listeners.size) return Promise.resolve('share');
  asked?.answer(null);
  return new Promise((done) => {
    const mine: SaveAsked = {
      name,
      answer: (way) => {
        if (asked !== mine) return;
        asked = null;
        changed();
        done(way);
      },
    };
    asked = mine;
    changed();
  });
}

// way: where it goes without asking; share in a browser is its share sheet with the file
export async function saveFile(name: string, data: string | Uint8Array, type = 'application/json', way?: SaveWay) {
  if (!isApp()) {
    const file = toFile(name, data, type);
    // (a share sheet left is no error)
    if (way === 'share')
      return navigator.share({files: [file]}).catch((e) => {
        if ((e as Error)?.name !== 'AbortError') throw e;
      });
    return download(name, file);
  }
  const {Filesystem, Directory, Encoding} = await import('@capacitor/filesystem');
  const file = {path: shared(name), directory: Directory.Cache, recursive: true};
  const {uri} = await (typeof data === 'string'
    ? Filesystem.writeFile({...file, data, encoding: Encoding.UTF8})
    : Filesystem.writeFile({...file, data: toBase64(data)}));
  return hand(name, uri, type, way);
}

const toFile = (name: string, data: string | Uint8Array, type: string) => new File([typeof data === 'string' ? data : (data as Uint8Array<ArrayBuffer>)], name, {type});
// whether a file can go to the share sheet: always in the app, in a browser where it shares files
export const canShareFiles = () => isApp() || (typeof navigator !== 'undefined' && !!navigator.canShare?.({files: [new File([''], 'x.json', {type: 'application/json'})]}));

// words for another app, with a picture (a jpeg in base64) where there is one
export const canShareText = () => isApp() || (typeof navigator !== 'undefined' && !!navigator.share);
export async function shareWords(text: string, picture?: {name: string; data: string}) {
  const left = (e: unknown) => {
    if ((e as Error)?.name !== 'AbortError' && !/cancel/i.test(String((e as Error)?.message))) throw e;
  };
  if (!isApp()) {
    const files = picture && [toFile(picture.name, fromBase64(picture.data), 'image/jpeg')];
    return navigator.share({text, ...(files && navigator.canShare?.({files}) && {files})}).catch(left);
  }
  const {Share} = await import('@capacitor/share');
  if (!picture) return void (await Share.share({text}).catch(left));
  const {Filesystem, Directory} = await import('@capacitor/filesystem');
  const {uri} = await Filesystem.writeFile({path: shared(picture.name), directory: Directory.Cache, recursive: true, data: picture.data});
  await Share.share({text, files: [uri]}).catch(left);
}

// a large file in base64 pieces as they come: in the app each piece is added to the file in the cache, so the whole
// file is never held at once; in the browser they make one blob
export async function savePieces(name: string, type: string, fill: (put: (base64: string) => Promise<void>) => Promise<void>) {
  if (isApp()) {
    const {Filesystem, Directory} = await import('@capacitor/filesystem');
    let first = true;
    const file = {path: shared(name), directory: Directory.Cache};
    // without an encoding the plugin takes base64
    await fill(async (data) => {
      await (first ? Filesystem.writeFile({...file, data, recursive: true}) : Filesystem.appendFile({...file, data}));
      first = false;
    });
    const {uri} = await Filesystem.getUri(file);
    return hand(name, uri, type);
  }
  const parts: Uint8Array<ArrayBuffer>[] = [];
  await fill(async (data) => void parts.push(fromBase64(data)));
  download(name, new Blob(parts, {type}));
}

// the files shared before, and those an older version left in the cache itself
export async function clearShared() {
  if (!isApp()) return;
  const {Filesystem, Directory} = await import('@capacitor/filesystem');
  await Filesystem.rmdir({path: SHARED, directory: Directory.Cache, recursive: true}).catch(() => {});
  const old = await Filesystem.readdir({path: '', directory: Directory.Cache}).catch(() => null);
  for (const f of old?.files ?? []) if (f.type === 'file' && f.name.startsWith('mowbite-')) await Filesystem.deleteFile({path: f.name, directory: Directory.Cache}).catch(() => {});
}

async function drop(name: string) {
  const {Filesystem, Directory} = await import('@capacitor/filesystem');
  await Filesystem.deleteFile({path: shared(name), directory: Directory.Cache}).catch(() => {});
}

// the written file goes the way the user picks; saved on the device or given up it is deleted right away
async function hand(name: string, uri: string, type: string, asked?: SaveWay) {
  const way = asked ?? (await ask(name));
  if (way === 'share') return share(name, uri);
  try {
    if (way === 'device') await toDevice(name, type);
  } finally {
    await drop(name);
  }
}

// a share given up is deleted right away; one shared stays until the next start, the app it went to may read it later
async function share(name: string, uri: string) {
  const {Share} = await import('@capacitor/share');
  try {
    await Share.share({title: name, files: [uri], dialogTitle: name});
  } catch (e) {
    await drop(name);
    if (!/cancel/i.test(String((e as Error)?.message))) throw e;
  }
}

// android/.../SavePlugin.java: the system's save dialog, then the copy to the place picked there. Leaving the dialog
// is no error
type Native = {save(o: {name: string; type: string}): Promise<{saved: boolean}>};
async function toDevice(name: string, type: string) {
  const {native} = await nativePlugin<Native>('MowbiteSave');
  await native.save({name, type});
}

function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  // some browsers only follow a link that's in the page
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
