import {beforeEach, describe, expect, it, vi} from 'vitest';

const now = vi.hoisted(() => ({ref: undefined as {current: unknown} | undefined, forgot: 0, asked: 0}));
vi.mock('react', () => ({
  useState: (init: unknown) => [init, () => {}],
  useRef: (init: unknown) => (now.ref ??= {current: init}),
  useEffect: (run: () => void | (() => void)) => run()?.(),
}));
vi.mock('@/lib/history', () => ({
  historyDays: () => (now.asked++, Promise.resolve([])),
  eventsOfDay: () => Promise.resolve({events: [], where: new Map()}),
  daysBefore: () => [],
  fileDay: () => '20261223',
  forgetToday: () => void now.forgot++,
  onEventsDeleted: () => {},
}));
vi.mock('@/lib/mowerOs', () => ({systemInfo: () => Promise.resolve(null), isMowbiteOs: () => true}));

const {useRecentRuns} = await import('./useRecentRuns');

describe('useRecentRuns', () => {
  beforeEach(() => Object.assign(now, {ref: undefined, forgot: 0, asked: 0}));

  it("isn't asked while it's switched off, back in the dock no answer from before the drive counts", () => {
    useRecentRuns('IDLE', true);
    expect(now).toMatchObject({asked: 1, forgot: 0});
    useRecentRuns('MOWING', false);
    expect(now.asked).toBe(1);
    useRecentRuns('IDLE', true);
    expect(now.asked).toBe(2);
    expect(now.forgot).toBeGreaterThan(0);
  });
});
