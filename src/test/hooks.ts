// A hook outside react: its state and refs kept between calls in the order it asks for them, like a component's. With
// vi.mock('react', async (orig) => ({...(await orig()), ...(await import('@/test/hooks')).react}))
const slots: unknown[] = [];
let at = 0;
const slot = (init: () => unknown) => {
  const i = at++;
  if (!(i in slots)) slots[i] = init();
  return i;
};
// (not run on their own, a test runs the ones it wants)
export const effects: (() => void | (() => void))[] = [];

export const react = {
  useState: (init: unknown) => {
    const i = slot(() => (typeof init === 'function' ? init() : init));
    return [slots[i], (v: unknown) => (slots[i] = typeof v === 'function' ? v(slots[i]) : v)];
  },
  useMemo: (make: () => unknown) => make(),
  useRef: (init: unknown) => slots[slot(() => ({current: init}))],
  useEffect: (run: () => void | (() => void)) => effects.push(run),
  useEffectEvent: (f: unknown) => f,
};
export function rendered<A extends unknown[], T>(hook: (...args: A) => T, ...args: A): T {
  at = 0;
  return hook(...args);
}
export function newPage() {
  slots.length = 0;
  effects.length = 0;
}
