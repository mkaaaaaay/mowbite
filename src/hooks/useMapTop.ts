import {useLayoutEffect, useRef, type RefObject} from 'react';

function measure(card: HTMLElement | null) {
  if (!card) return;
  const top = `${Math.round(card.getBoundingClientRect().top + window.scrollY)}px`;
  if (card.style.getPropertyValue('--map-top') !== top) card.style.setProperty('--map-top', top);
}

// How far down the page a card begins (--map-top, px), for one that takes the rest of a phone's screen (on). it moves
// with whatever stands above it: looked at after every render, and when a card above changes its height by itself
export function useMapTop<T extends HTMLElement>(on: boolean): RefObject<T | null> {
  const card = useRef<T>(null);
  useLayoutEffect(() => {
    if (on) measure(card.current);
  });
  useLayoutEffect(() => {
    if (!on) return;
    const above = new ResizeObserver(() => measure(card.current));
    for (let el = card.current?.previousElementSibling; el; el = el.previousElementSibling) above.observe(el);
    return () => above.disconnect();
  }, [on]);
  return card;
}
