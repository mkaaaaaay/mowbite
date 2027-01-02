import {useSyncExternalStore} from 'react';

// What is shown over the whole screen right now (a camera's picture), null while nothing is: what has to stay in reach
// then is drawn in it, the browser's own full screen shows nothing else
let shown: HTMLElement | null = null;
const listeners = new Set<() => void>();

export function showWhole(el: HTMLElement | null) {
  if (shown === el) return;
  shown = el;
  listeners.forEach((l) => l());
}

// (only the one shown takes it back, another may have taken its place)
export const hideWhole = (el: HTMLElement | null) => void (shown === el && showWhole(null));

export const wholeShown = () => shown;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useWholeScreenBox = () =>
  useSyncExternalStore(
    subscribe,
    wholeShown,
    () => null,
  );
