import type {ReactNode} from 'react';
import styles from './RadioBar.module.css';

// one of a few, side by side
export default function RadioBar<K extends string>({label, options, value, onChange}: {
  label: string;
  // title: said and shown on hover in place of a picture, or more than its word
  options: {key: K; label: ReactNode; title?: string; disabled?: boolean}[];
  value: K | undefined;
  onChange: (key: K) => void;
}) {
  return (
    <div className={styles.bar} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          aria-label={typeof o.label === 'string' ? undefined : o.title}
          title={o.title}
          disabled={o.disabled}
          onClick={() => onChange(o.key)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
