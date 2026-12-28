'use client';

import {memo, useState, type ReactNode} from 'react';
import styles from './page.module.css';

// open or not while the app runs: every start they're folded again
const opened = new Map<string, boolean>();

// what's in it stays as it was while it's on, however often the editor renders
export const Still = memo(
  function Still({children}: {on: boolean; children: ReactNode}) {
    return children;
  },
  (_, next) => next.on,
);

// A part of the editor that folds away, like the groups of the settings: its title and in a line under it what's inside.
// still: folded away it waits (Still)
export function Fold({id, title, hint, still = false, children}: {id: string; title: string; hint?: string; still?: boolean; children: ReactNode}) {
  const [open, setOpen] = useState(() => opened.get(id) ?? false);
  return (
    <details
      id={'fold-' + id}
      className={styles.fold}
      open={open}
      onToggle={(e) => {
        const now = (e.currentTarget as HTMLDetailsElement).open;
        if (now === open) return;
        setOpen(now);
        opened.set(id, now);
      }}
    >
      <summary>
        <span className={styles.foldTitle}>
          {title}
          {hint && <small>{hint}</small>}
        </span>
      </summary>
      <div>
        <Still on={still && !open}>{children}</Still>
      </div>
    </details>
  );
}
