import {beforeEach, describe, expect, it, vi} from 'vitest';

const mower = vi.hoisted(() => ({api: null as number | null, login: false}));
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k)});
vi.stubGlobal('window', {});
vi.mock('react', () => ({
  useEffect: (f: () => void) => f(),
  useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
}));
vi.mock('@/lib/mowerOs', () => ({useKnownOsApi: () => mower.api}));
vi.mock('@/lib/auth/ui', () => ({useAuth: () => ({status: mower.login ? {} : null})}));

const {useToolsLeft} = await import('./useToolsLeft');
const OPENMOWER = 0;
// eslint-disable-next-line react-hooks/rules-of-hooks -- react is replaced above, each call is one render
const left = (api: number | null, login = false) => (Object.assign(mower, {api, login}), useToolsLeft());

describe("the side of the map's buttons", () => {
  beforeEach(() => stored.clear());

  it('is the left one with the stop in the app, by the api or by a login, also while this device is not signed in', () => {
    expect(left(OPENMOWER)).toBe(false);
    expect(left(76)).toBe(false);
    expect(left(77)).toBe(true);
    stored.clear();
    expect(left(null, true)).toBe(true);
  });

  it('is the right one for a mower never asked, then the one it had last time until the mower answers', () => {
    expect(left(null)).toBe(false);
    left(119);
    expect(left(null)).toBe(true);
    // back on OpenMower: the side kept goes along
    expect(left(OPENMOWER)).toBe(false);
    expect(left(null)).toBe(false);
  });
});
