import {fromBase64, toBase64} from './base64';
import {isApp} from './native';

// a file for the user: a normal download in the browser, in the android app (where a webview ignores downloads)
// it goes to a folder in the app's cache and the share sheet comes up, from there it can be saved to downloads, drive,
// mail etc. The folder is emptied on the next start, a file not shared after all right away.
const SHARED = 'shared';
const shared = (name: string) => `${SHARED}/${name}`;

export async function saveFile(name: string, data: string | Uint8Array, type = 'application/json') {
  if (isApp()) {
    const {Filesystem, Directory, Encoding} = await import('@capacitor/filesystem');
    const file = {path: shared(name), directory: Directory.Cache, recursive: true};
    const {uri} = await (typeof data === 'string'
      ? Filesystem.writeFile({...file, data, encoding: Encoding.UTF8})
      : Filesystem.writeFile({...file, data: toBase64(data)}));
    return share(name, uri);
  }
  download(name, new Blob([typeof data === 'string' ? data : (data as Uint8Array<ArrayBuffer>)], {type}));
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
    return share(name, uri);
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

// a share given up is deleted right away; one shared stays until the next start, the app it went to may read it later
async function share(name: string, uri: string) {
  const {Share} = await import('@capacitor/share');
  try {
    await Share.share({title: name, files: [uri], dialogTitle: name});
  } catch (e) {
    const {Filesystem, Directory} = await import('@capacitor/filesystem');
    await Filesystem.deleteFile({path: shared(name), directory: Directory.Cache}).catch(() => {});
    if (!/cancel/i.test(String((e as Error)?.message))) throw e;
  }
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
