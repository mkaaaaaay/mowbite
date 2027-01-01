'use client';

import {useState} from 'react';
import styles from './FoldCard.module.css';

// opened or closed by hand while the app runs, by the card's id
const toggled = new Map<string, boolean>();

// A card that folds to its title and a line on what's inside. open: how it starts until it's opened or closed by hand.
// warn: that line in the warning colour. lazy: what's inside is there only while it's open
export default function FoldCard({
  id,
  className,
  title,
  summary,
  warn,
  open: start = false,
  lazy,
  children,
}: {
  id: string;
  className?: string;
  title: React.ReactNode;
  summary?: string | null;
  warn?: boolean;
  open?: boolean;
  lazy?: boolean;
  children: React.ReactNode;
}) {
  const [byHand, setByHand] = useState(() => toggled.get(id));
  const open = byHand ?? start;
  return (
    <details
      id={id}
      className={[styles.card, className].filter(Boolean).join(' ')}
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open;
        if (now === open) return;
        toggled.set(id, now);
        setByHand(now);
      }}
    >
      <summary className={styles.summary}>
        <span className={styles.title}>
          {title}
          {!open && summary && <small className={warn ? styles.warn : undefined}>{summary}</small>}
        </span>
      </summary>
      <div className={styles.body}>{(open || !lazy) && children}</div>
    </details>
  );
}
