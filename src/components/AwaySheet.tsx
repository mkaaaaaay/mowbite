'use client';

import {AskFrame} from './AskSheet';
import styles from './AwaySheet.module.css';

// a question about the way from away, its buttons one under the other
export function AwaySheet({title, onClose, children, buttons}: {title: string; onClose: () => void; children: React.ReactNode; buttons: React.ReactNode}) {
  return (
    <AskFrame title={title} onClose={onClose}>
      {children}
      <div className={styles.buttons}>{buttons}</div>
    </AskFrame>
  );
}
