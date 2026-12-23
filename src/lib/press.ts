import type {PointerEvent} from 'react';

// how far beside the button a finger may lift and still count, for one that slipped (px)
const SLIP = 24;

// The handlers of a button that stops the mower or its blade, for any finger: a browser makes no click of one while
// another is down (the hand that drives), nor of one that slips. now: as it touches, for the controls right beside the
// stick, else as it lifts on the button, so a scroll that begins there presses nothing (its touch-action is none). A
// second finger always counts as it touches. The mouse, the keys and screen readers click as ever
export function press(act: () => void, now = false) {
  return {
    onClick: () => act(),
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      const button: HTMLButtonElement = e.currentTarget;
      if (e.pointerType !== 'touch' || button.disabled) return;
      const id = e.pointerId;
      const over = new AbortController();
      const on = {signal: over.signal};
      // no click after it: it would press twice, or what's there by then
      button.addEventListener('touchend', (t) => t.cancelable && t.preventDefault(), {once: true});
      if (now || !e.isPrimary) return act();
      button.addEventListener('pointercancel', (gone) => gone.pointerId === id && over.abort(), on);
      button.addEventListener(
        'pointerup',
        (up) => {
          if (up.pointerId !== id) return;
          over.abort();
          const r = button.getBoundingClientRect();
          const beside = Math.max(r.left - up.clientX, up.clientX - r.right, r.top - up.clientY, up.clientY - r.bottom);
          if (beside <= SLIP && !button.disabled) act();
        },
        on,
      );
    },
  };
}
