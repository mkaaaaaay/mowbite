import {swungBy} from '@/lib/mower3d/camera';
import {pressGone} from '@/lib/pointerPress';
import {useEffect, useRef, type RefObject} from 'react';

// Fingers and the mouse on the 3D view. In place of the page's own scrolling only once they turn or zoom it

interface Moves {
  // a finger or a button came down
  down?: () => void;
  // one finger (px)
  turn: (dx: number, dy: number) => void;
  // two fingers apart or a wheel, below 1 is closer
  zoom: (factor: number) => void;
  // two fingers along, or one with the right button or shift
  slide?: (dx: number, dy: number) => void;
  // turned or zoomed until now, swing: how fast one finger let go sideways (px/s), 0 after anything else
  done?: (swing: number) => void;
  tap?: () => void;
  doubleTap?: () => void;
}

// this far sideways a finger turns it, less is a tap or the page scrolling (px)
const TURNS = 6;
const DOUBLE_MS = 300;

// page: it's part of a page that scrolls up and down under one finger, so it turns only from a sideways move on and zooms
// with the wheel only with ctrl (a touchpad's two fingers)
export function usePinch(ref: RefObject<HTMLElement | null>, moves: Moves, page: boolean) {
  const latest = useRef(moves);
  useEffect(() => {
    latest.current = moves;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fingers = new Map<number, [number, number]>();
    let sideways = 0;
    let holds = false;
    // where one finger was when, null once it did more than turn
    let path: [number, number][] | null = null;
    let tapped = 0;
    const hold = (id: number) => {
      holds = true;
      // (a finger just lifted can't be held any more)
      if (el.isConnected) {
        try {
          el.setPointerCapture(id);
        } catch {}
      }
    };
    const down = (e: PointerEvent) => {
      latest.current.down?.();
      path = fingers.size ? null : [[e.timeStamp, e.clientX]];
      if (!fingers.size) {
        sideways = 0;
        holds = false;
      }
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (!page || fingers.size > 1) for (const id of fingers.keys()) hold(id);
      if (page || fingers.size > 1) return;
      if (e.timeStamp - tapped < DOUBLE_MS) latest.current.doubleTap?.();
      tapped = e.timeStamp;
    };
    const move = (e: PointerEvent) => {
      const from = fingers.get(e.pointerId);
      if (!from) return;
      if (pressGone(e)) return up(e);
      const to: [number, number] = [e.clientX, e.clientY];
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      fingers.set(e.pointerId, to);
      if (Math.abs(dx) + Math.abs(dy) > 3) tapped = 0;
      if (fingers.size > 1) {
        const other = [...fingers].find(([id]) => id !== e.pointerId)![1];
        const apart = (p: [number, number]) => Math.hypot(p[0] - other[0], p[1] - other[1]);
        if (apart(to) > 10) latest.current.zoom(apart(from) / apart(to));
        latest.current.slide?.(dx / 2, dy / 2);
        return;
      }
      if (latest.current.slide && (e.buttons & 2 || e.shiftKey)) {
        path = null;
        return latest.current.slide(dx, dy);
      }
      path?.push([e.timeStamp, to[0]]);
      sideways += Math.abs(dx);
      if (!holds && sideways > TURNS) hold(e.pointerId);
      if (holds) latest.current.turn(dx, dy);
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || !holds) return;
      latest.current.done?.(path && e.type === 'pointerup' ? swungBy(path, e.timeStamp) : 0);
    };
    // turned or zoomed, it wasn't a tap
    const click = (e: MouseEvent) => {
      // (0: by the keyboard)
      if (!holds || !e.detail) latest.current.tap?.();
      holds = false;
    };
    const touch = (e: TouchEvent) => {
      if ((e.touches.length > 1 || holds) && e.cancelable) e.preventDefault();
    };
    const wheel = (e: WheelEvent) => {
      if (page && !e.ctrlKey) return;
      e.preventDefault();
      latest.current.zoom(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.001)));
      latest.current.done?.(0);
    };
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('click', click);
    el.addEventListener('touchmove', touch, {passive: false});
    el.addEventListener('wheel', wheel, {passive: false});
    if (!page) el.addEventListener('contextmenu', menu);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('click', click);
      el.removeEventListener('touchmove', touch);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', menu);
    };
  }, [ref, page]);
}
