import {beforeEach, describe, expect, it, vi} from 'vitest';

// the android app's way of a file: written to the cache, then the question where it goes
const app = vi.hoisted(() => ({
  written: [] as string[],
  deleted: [] as string[],
  shared: [] as string[],
  saved: [] as {name: string; type: string}[],
  shareError: null as Error | null,
  saveError: null as Error | null,
}));

vi.mock('./native', async (original) => ({...(await original<typeof import('./native')>()), isApp: () => true}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: {Cache: 'CACHE'},
  Encoding: {UTF8: 'utf8'},
  Filesystem: {
    writeFile: async ({path}: {path: string}) => (app.written.push(path), {uri: `file:///cache/${path}`}),
    appendFile: async () => {},
    getUri: async ({path}: {path: string}) => ({uri: `file:///cache/${path}`}),
    deleteFile: async ({path}: {path: string}) => void app.deleted.push(path),
  },
}));
vi.mock('@capacitor/share', () => ({
  Share: {
    share: async ({files}: {files: string[]}) => {
      if (app.shareError) throw app.shareError;
      app.shared.push(...files);
    },
  },
}));
vi.mock('@capacitor/core', () => ({
  registerPlugin: (name: string) => ({
    save: async (o: {name: string; type: string}) => {
      expect(name).toBe('MowbiteSave');
      if (app.saveError) throw app.saveError;
      app.saved.push(o);
      return {saved: true};
    },
  }),
}));

import {onSaveAsked, saveAsked, saveFile, savePieces, type SaveWay} from './saveFile';

// answers the next question like a user at the sheet
function answerWith(way: SaveWay | null) {
  const off = onSaveAsked(() => {
    const asked = saveAsked();
    if (!asked) return;
    off();
    asked.answer(way);
  });
}

beforeEach(() => {
  app.written = [];
  app.deleted = [];
  app.shared = [];
  app.saved = [];
  app.shareError = null;
  app.saveError = null;
});

describe('a file in the app', () => {
  it('goes to the share sheet when nobody is there to ask', async () => {
    await saveFile('a.json', '{}');
    expect(app.shared).toEqual(['file:///cache/shared/a.json']);
    expect(app.deleted).toEqual([]);
  });

  it('is shared and kept when the user picks sharing', async () => {
    answerWith('share');
    await saveFile('a.json', '{}');
    expect(app.shared).toEqual(['file:///cache/shared/a.json']);
    expect(app.saved).toEqual([]);
    expect(app.deleted).toEqual([]);
    expect(saveAsked()).toBeNull();
  });

  it('goes to the save dialog with its name and type, and leaves the cache after', async () => {
    answerWith('device');
    await saveFile('p.zip', new Uint8Array([1, 2]), 'application/zip');
    expect(app.saved).toEqual([{name: 'p.zip', type: 'application/zip'}]);
    expect(app.shared).toEqual([]);
    expect(app.deleted).toEqual(['shared/p.zip']);
  });

  it('is deleted when the user gives it up', async () => {
    answerWith(null);
    await saveFile('a.json', '{}');
    expect(app.shared).toEqual([]);
    expect(app.saved).toEqual([]);
    expect(app.deleted).toEqual(['shared/a.json']);
  });

  it('is deleted and says why when the save dialog fails', async () => {
    app.saveError = new Error("can't write there");
    answerWith('device');
    await expect(saveFile('a.json', '{}')).rejects.toThrow("can't write there");
    expect(app.deleted).toEqual(['shared/a.json']);
  });

  it('is deleted without an error when the share sheet is left', async () => {
    app.shareError = new Error('Share canceled');
    answerWith('share');
    await saveFile('a.json', '{}');
    expect(app.deleted).toEqual(['shared/a.json']);
  });

  it('gives up the first file when a second one asks', async () => {
    const off = onSaveAsked(() => {});
    const first = saveFile('a.json', '{}');
    await vi.waitFor(() => expect(saveAsked()?.name).toBe('a.json'));
    const stale = saveAsked()!;
    const second = saveFile('b.json', '{}');
    await first;
    expect(app.deleted).toEqual(['shared/a.json']);
    await vi.waitFor(() => expect(saveAsked()?.name).toBe('b.json'));
    // the first sheet's answer no longer counts
    stale.answer('share');
    expect(saveAsked()?.name).toBe('b.json');
    saveAsked()!.answer('device');
    await second;
    off();
    expect(app.saved).toEqual([{name: 'b.json', type: 'application/json'}]);
    expect(app.shared).toEqual([]);
  });

  it('asks for a file written in pieces too', async () => {
    answerWith('device');
    await savePieces('i.tar', 'application/x-tar', async (put) => {
      await put('AAAA');
      await put('BBBB');
    });
    expect(app.written).toEqual(['shared/i.tar']);
    expect(app.saved).toEqual([{name: 'i.tar', type: 'application/x-tar'}]);
  });
});
