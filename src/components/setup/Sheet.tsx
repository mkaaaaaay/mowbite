'use client';

import {createPortal} from 'react-dom';
import {tr} from '@/lib/i18n';
import {CloseIcon} from '../icons';
import RemoteStop from '../RemoteStop';
import styles from './Sheet.module.css';

// a sheet from below over the page, closed by its own buttons or a tap beside it. read: one that is only read, with a ×
// by its title instead of buttons and more room at its sides on a wide screen
export function Sheet({title, sub, read, onClose, children}: {title: string; sub?: string; read?: boolean; onClose: () => void; children: React.ReactNode}) {
  return createPortal(
    <div className={styles.backdrop} onClick={onClose}>
      <div className={[styles.sheet, read ? styles.read : ''].filter(Boolean).join(' ')} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <span className={styles.grip} aria-hidden="true" />
        <div className={styles.head}>
          <h2>{title}</h2>
          {sub && <p>{sub}</p>}
          {read && (
            <button type="button" className={styles.close} data-flat="row" onClick={onClose} aria-label={tr('Close')}>
              <CloseIcon />
            </button>
          )}
        </div>
        {children}
      </div>
      <RemoteStop />
    </div>,
    document.body,
  );
}
