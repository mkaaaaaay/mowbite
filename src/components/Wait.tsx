import type {ReactNode} from 'react';
import styles from './Wait.module.css';

// a turning ring beside what is waited for, a <small> in it on a line of its own
export const Wait = ({children}: {children: ReactNode}) => (
  <div className={styles.wait} role="status">
    <i />
    <span>{children}</span>
  </div>
);
