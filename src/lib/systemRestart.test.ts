import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {System} from './osUpdate';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const times = {expected_s: 60, guide_after_s: 180, battery_after_s: 1080, check_s: 600};
const kernel = (restart: System['restart']) => [{id: 'kernel' as const, times, restart}];
const kept = () => JSON.parse(store.get('systemRestart') ?? 'null');

describe('the restart into another kernel or base system', () => {
  // (the module keeps what it read, a page opened anew reads it again)
  let lib: typeof import('./systemRestart');
  beforeEach(async () => {
    store.clear();
    vi.resetModules();
    lib = await import('./systemRestart');
  });

  it('goes from back in a moment to the battery, by the times the mower gives', () => {
    const r = {id: 'kernel' as const, at: 5, fresh: true, heard: 1000, times};
    const at = (s: number) => lib.restartStage(r, 1000 + s);
    expect([0, 59, 60, 179, 180, 1079, 1080].map(at)).toEqual(['soon', 'soon', 'late', 'late', 'wait', 'wait', 'battery']);
  });

  it('counts from when it came in, not again when the same one is told once more', () => {
    lib.tellRestart(kernel({at: 5003, fresh: true}), 1000);
    lib.tellRestart(kernel({at: 5003, fresh: true}), 1100);
    expect(kept()).toEqual({id: 'kernel', at: 5003, fresh: true, heard: 1000, times});
    // back to the kernel before: a restart of its own
    lib.tellRestart(kernel({at: 5700, fresh: false}), 1700);
    expect(kept()).toMatchObject({fresh: false, heard: 1700});
  });

  it('is told by the one that restarts, the other one has none', () => {
    const base = {id: 'base' as const, times: {...times, expected_s: 90}, restart: {at: 5003, fresh: true}};
    lib.tellRestart([base, ...kernel(null)], 1000);
    expect(kept()).toEqual({id: 'base', at: 5003, fresh: true, heard: 1000, times: base.times});
  });

  it('is over with a status without one, also of a mower that has none to tell of', () => {
    for (const after of [kernel(null), []]) {
      lib.tellRestart(kernel({at: 5003, fresh: true}), 1000);
      expect(kept()).not.toBeNull();
      lib.tellRestart(after, 1050);
      expect(kept()).toBeNull();
    }
  });

  it('goes on counting on a page opened anew, one from days ago is left out', async () => {
    const now = Date.now() / 1000;
    lib.tellRestart(kernel({at: 5003, fresh: true}), now - 100);
    vi.resetModules();
    lib = await import('./systemRestart');
    lib.tellRestart(kernel({at: 5003, fresh: true}), now);
    expect(kept().heard).toBe(now - 100);
    store.set('systemRestart', JSON.stringify({...kept(), heard: now - 3 * 86400}));
    vi.resetModules();
    lib = await import('./systemRestart');
    lib.tellRestart(kernel({at: 5003, fresh: true}), now);
    expect(kept().heard).toBe(now);
  });
});
