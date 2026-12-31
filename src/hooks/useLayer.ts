import {useEffect, useEffectEvent, type RefObject} from 'react';

// a layer over the page: the focus is on it while it's there and goes back then, Escape asks it to close
export function useLayer(layer: RefObject<HTMLElement | null>, onEscape: (at: number) => void) {
  const escape = useEffectEvent(onEscape);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') escape(e.timeStamp);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    const before = document.activeElement;
    layer.current?.focus();
    return () => {
      if (before instanceof HTMLElement) before.focus({preventScroll: true});
    };
  }, [layer]);
}
