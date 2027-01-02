import type {ComponentProps, ReactNode} from 'react';
import styles from './Switch.module.css';

type Props = Omit<ComponentProps<'input'>, 'type' | 'role' | 'className' | 'onChange'> & {onChange: (on: boolean) => void};

// something on or off: it shows what's set (checked), a tap only asks for the other
export default function Switch({onChange, ...rest}: Props) {
  return <input type="checkbox" role="switch" className={styles.switch} {...rest} onChange={(e) => onChange(e.target.checked)} />;
}

// the words of it with the switch at the right end, all of the line to tap
export function SwitchLine({className, children, ...rest}: Props & {className?: string; children: ReactNode}) {
  return (
    <label className={[styles.line, className].filter(Boolean).join(' ')}>
      {children}
      <Switch {...rest} />
    </label>
  );
}
