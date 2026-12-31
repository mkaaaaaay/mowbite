'use client';

import type {ComponentType, ReactNode} from 'react';
import styles from './MowerCommands.module.css';

// a button for what the mower offers now, as the dashboard worked it out with its locks
export interface Command {
  id: string;
  label: string;
  // what it does in full, where the label is short for it
  name?: string;
  title?: string;
  Icon?: ComponentType<{size?: number}>;
  // the colour of the state it leads to
  tone: string;
  disabled: boolean;
  onTap: () => void;
}

// the row of them, on the dashboard (compact: a little lower) and in the 3D view (slim). children: what else stands at its end
export function CommandButtons({commands, slim, compact, className, children}: {
  commands: Command[];
  slim?: boolean;
  compact?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={[styles.commands, slim ? styles.slim : className, compact ? styles.compact : ''].join(' ')}>
      <div className={styles.row} data-count={commands.length}>
        {commands.map(({id, label, name, title, Icon, tone, disabled, onTap}) => (
          <button key={id} className={[styles.command, styles[`act-${tone}`]].join(' ')} aria-label={name} title={title} disabled={disabled} onClick={onTap}>
            {Icon && <Icon size={20} />}
            {label}
          </button>
        ))}
        {children}
      </div>
    </div>
  );
}
