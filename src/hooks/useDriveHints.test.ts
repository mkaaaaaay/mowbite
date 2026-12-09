import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

// the hook outside react: state, refs and effects kept between renders in the order it asks for them, effects run after
// a render whose deps changed, a state set during a render renders again
const hooks = vi.hoisted(() => ({
  slots: [] as unknown[],
  at: 0,
  effects: [] as {run: () => void | (() => void); deps?: unknown[]; at: number}[],
  dirty: false,
}));
vi.mock('react', () => ({
  useState: (init: unknown) => {
    const i = hooks.at++;
    if (!(i in hooks.slots)) hooks.slots[i] = typeof init === 'function' ? (init as () => unknown)() : init;
    return [
      hooks.slots[i],
      (v: unknown) => {
        const next = typeof v === 'function' ? (v as (p: unknown) => unknown)(hooks.slots[i]) : v;
        if (next !== hooks.slots[i]) hooks.dirty = true;
        hooks.slots[i] = next;
      },
    ];
  },
  useRef: (init: unknown) => {
    const i = hooks.at++;
    if (!(i in hooks.slots)) hooks.slots[i] = {current: init};
    return hooks.slots[i];
  },
  useEffect: (run: () => void | (() => void), deps?: unknown[]) => {
    hooks.effects.push({run, deps, at: hooks.at++});
  },
}));
const {useDriveHints, HINT_MS, OK_MS, ANSWER_MS} = await import('./useDriveHints');

type Props = Parameters<typeof useDriveHints>[0];
const kept = new Map<number, {deps?: unknown[]; cleanup?: () => void}>();
let props: Props;
let out: ReturnType<typeof useDriveHints>;
const render = (p: Partial<Props> = {}) => {
  props = {...props, ...p};
  for (let n = 0; n < 20; n++) {
    hooks.at = 0;
    hooks.effects = [];
    hooks.dirty = false;
    // eslint-disable-next-line react-hooks/rules-of-hooks -- react is replaced above, each call is one render
    out = useDriveHints(props);
    if (hooks.dirty) continue;
    for (const e of hooks.effects) {
      const was = kept.get(e.at);
      if (was && e.deps && was.deps && e.deps.length === was.deps.length && e.deps.every((d, i) => Object.is(d, was.deps![i]))) continue;
      was?.cleanup?.();
      const cleanup = e.run();
      kept.set(e.at, {deps: e.deps, cleanup: cleanup || undefined});
    }
    if (!hooks.dirty) return out;
  }
  throw new Error('renders without end');
};
// a timer or an event set state: the component renders again
const after = (ms: number) => {
  vi.advanceTimersByTime(ms);
  return render();
};
const tap = () => {
  window.dispatchEvent(new Event('pointerdown'));
  return render();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
  hooks.slots = [];
  kept.clear();
  props = {step: 'a', ok: false, answer: null, redo: false};
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the drive view says what to do only for a moment', () => {
  it('shows the hint on opening for 5 s', () => {
    expect(render().say).toBe(true);
    expect(after(HINT_MS - 100).say).toBe(true);
    expect(after(100).say).toBe(false);
  });

  it('takes it away once the stick moves, a new step or the pill brings it back', () => {
    render();
    out.moved();
    expect(render().say).toBe(false);
    expect(render({step: 'b'}).say).toBe(true);
    expect(after(HINT_MS).say).toBe(false);
    out.show();
    expect(render().say).toBe(true);
    expect(after(HINT_MS - 100).say).toBe(true);
    expect(after(100).say).toBe(false);
  });

  it('keeps it while the (i) is open, then 5 s from its closing', () => {
    render();
    after(HINT_MS - 1000);
    out.hold(true);
    render();
    expect(after(HINT_MS * 3).say).toBe(true);
    out.hold(false);
    render();
    expect(after(HINT_MS - 100).say).toBe(true);
    expect(after(100).say).toBe(false);
  });

  it('shows green for 3 s once it is right', () => {
    render();
    expect(render({ok: true}).ok).toBe(true);
    expect(after(OK_MS - 100).ok).toBe(true);
    expect(after(100).ok).toBe(false);
    // right again after it wasn't
    render({ok: false});
    expect(render({ok: true}).ok).toBe(true);
  });

  it('keeps an answer until the next tap, at most 10 s', () => {
    render();
    expect(render({answer: 'Refused'}).answer).toBe(true);
    expect(after(ANSWER_MS - 100).answer).toBe(true);
    expect(after(100).answer).toBe(false);
    // another answer comes again, the next tap ends it
    expect(render({answer: 'Refused again'}).answer).toBe(true);
    expect(tap().answer).toBe(false);
    // as does driving
    expect(render({answer: 'Third'}).answer).toBe(true);
    out.moved();
    expect(render().answer).toBe(false);
  });

  it('keeps what to do better until the stick moves, at most 10 s', () => {
    render();
    expect(after(HINT_MS).say).toBe(false);
    expect(render({redo: true}).redo).toBe(true);
    expect(after(ANSWER_MS - 100).redo).toBe(true);
    expect(after(100).redo).toBe(false);
    render({redo: false});
    expect(render({redo: true}).redo).toBe(true);
    out.moved();
    expect(render().redo).toBe(false);
  });
});
