'use client';

import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {tr} from '@/lib/i18n';
import styles from './InfoTip.module.css';

// wide enough for a few sentences, narrower on small phones
const MAX_WIDTH = 320;
// over a layout across the whole screen held sideways: fewer lines, less height
const WIDE = 480;

type Place = {left: number; width: number; top?: number; bottom?: number; into: HTMLElement | null};

// small (i) with an explanation, hover on desktop, tap on touch (title tooltips don't work there).
// rendered into body, the panels scroll and use backdrop-filter which would clip it, on the side of the (i) with more room.
// inside `within` (a layout over the whole screen, maybe drawn turned) it goes there instead, by that one's own coordinates, wider.
// with `within` it lies over controls: a tap on it only closes it, nothing under it gets the tap. onOpen: told when the
// bubble opens and closes. big: with more room for a finger
export default function InfoTip({
  children,
  className,
  big = false,
  within,
  onOpen,
}: {
  children: React.ReactNode;
  className?: string;
  big?: boolean;
  within?: React.RefObject<HTMLElement | null>;
  onOpen?: (open: boolean) => void;
}) {
  const [pos, setPos] = useState<Place | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  });
  const isOpen = pos !== null;
  useEffect(() => {
    if (!isOpen) return;
    onOpenRef.current?.(true);
    return () => onOpenRef.current?.(false);
  }, [isOpen]);

  const show = () => {
    const b = ref.current;
    if (!b) return;
    const root = within?.current;
    if (root?.contains(b)) {
      let x = 0;
      let y = 0;
      for (let e: HTMLElement | null = b; e && e !== root; e = e.offsetParent as HTMLElement | null) {
        x += e.offsetLeft;
        y += e.offsetTop;
      }
      const [w, h] = [root.clientWidth, root.clientHeight];
      const width = Math.min(WIDE, w - 16);
      const left = Math.min(w - width - 8, Math.max(8, x + b.offsetWidth / 2 - width / 2));
      const below = y + b.offsetHeight;
      setPos(y > h - below ? {left, width, bottom: h - y + 6, into: root} : {left, width, top: below + 6, into: root});
      return;
    }
    const r = b.getBoundingClientRect();
    const width = Math.min(MAX_WIDTH, window.innerWidth - 16);
    const left = Math.min(window.innerWidth - width - 8, Math.max(8, r.left + r.width / 2 - width / 2));
    const h = window.innerHeight;
    setPos(r.top > h - r.bottom ? {left, width, bottom: h - r.top + 6, into: null} : {left, width, top: r.bottom + 6, into: null});
  };

  useEffect(() => {
    if (!pos) return;
    const close = (e: Event) => {
      // (a tap on the bubble closes it with its own click, else the click went to what's under it once it's gone)
      if (e.target !== ref.current && !bubble.current?.contains(e.target as Node)) setPos(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [pos]);

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={[styles.icon, big ? styles.big : '', className].filter(Boolean).join(' ')}
        aria-label={tr('More info')}
        onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setPos(null)}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (pos) setPos(null);
          else show();
        }}
      >
        i
      </button>
      {pos &&
        createPortal(
          <span
            ref={bubble}
            role="tooltip"
            className={styles.bubble}
            style={{
              left: pos.left,
              top: pos.top,
              bottom: pos.bottom,
              width: pos.width,
              position: pos.into ? 'absolute' : undefined,
              pointerEvents: within ? 'auto' : undefined,
            }}
            onClick={() => setPos(null)}
          >
            {children}
          </span>,
          pos.into ?? document.body,
        )}
    </>
  );
}
