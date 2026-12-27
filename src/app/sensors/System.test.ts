import type {SystemInfo} from '@/lib/system';
import {isValidElement, type ReactNode} from 'react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

// the page outside react: states and refs kept between renders, effects run after a render whose deps changed
const now = vi.hoisted(() => ({
  slots: [] as unknown[],
  at: 0,
  effects: [] as (() => void)[],
  connected: false,
  asks: [] as ((s: unknown) => void)[],
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: (init: unknown) => {
    const i = now.at++;
    if (!(i in now.slots)) now.slots[i] = init;
    return [now.slots[i], (v: unknown) => void (now.slots[i] = typeof v === 'function' ? v(now.slots[i]) : v)];
  },
  useRef: (init: unknown) => (now.slots[now.at++] ??= {current: init}),
  useEffect: (run: () => void | (() => void), deps?: unknown[]) => {
    const i = now.at++;
    const was = now.slots[i] as {deps?: unknown[]; cleanup?: void | (() => void)} | undefined;
    if (was && deps?.every((d, n) => Object.is(d, was.deps?.[n]))) return;
    now.effects.push(() => {
      was?.cleanup?.();
      now.slots[i] = {deps, cleanup: run()};
    });
  },
}));
vi.mock('@/hooks/useMowerState', () => ({useMowerStateValue: (select: (l: {connected: boolean}) => unknown) => select(now)}));
vi.mock('@/hooks/useRpcMethods', () => ({useRpcMethods: () => undefined}));
vi.mock('@/lib/system', () => ({loadSystem: () => new Promise((done) => now.asks.push(done))}));

const {default: System} = await import('./System');

const words = (n: ReactNode): string =>
  Array.isArray(n) ? n.map(words).join(' ') : isValidElement<{children?: ReactNode}>(n) ? words(n.props.children) : typeof n === 'string' ? n : '';
// as it's drawn once it settles: a state set in an effect draws again
const page = (connected = now.connected) => {
  now.connected = connected;
  let text = '';
  for (let n = 0; n < 5; n++) {
    now.at = 0;
    now.effects = [];
    text = words(System({history: {}}));
    now.effects.forEach((run) => run());
  }
  return text;
};
const answer = async (ask: number, s: Partial<SystemInfo> | null) => {
  now.asks[ask](s);
  await Promise.resolve();
};

describe('the system of the sensors page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(now, {slots: [], connected: false, asks: []});
  });
  afterEach(() => vi.useRealTimers());

  it('is asked at once when the connection comes, and loading until then instead of not served', async () => {
    page();
    await answer(0, null);
    expect(page()).toContain('Only when MowBite runs as a container on the mower.');
    expect(page(true)).toBe('loading…');
    expect(now.asks).toHaveLength(2);
    await answer(1, {memTotal: 4e9, memAvailable: 3e9});
    expect(page()).toContain('Memory');
  });

  it('asks nothing more when the connection goes and keeps what it had', async () => {
    page(true);
    await answer(0, {memTotal: 4e9, memAvailable: 3e9});
    expect(page(false)).toContain('Memory');
    expect(now.asks).toHaveLength(1);
  });

  it("doesn't take an answer from before the connection for none", async () => {
    page();
    page(true);
    await answer(0, null);
    expect(page()).toBe('loading…');
  });
});
