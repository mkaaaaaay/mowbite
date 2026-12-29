import Sparkline from '@/components/Sparkline';
import type {Sample} from '@/hooks/useSensorHistory';
import {useState, type ReactNode} from 'react';
import styles from './SensorRows.module.css';

export interface SensorRow {
  id: string;
  label: string;
  value: string;
  // past its limit
  out?: boolean;
  note?: string;
  // its history as a small line beside the value
  line?: Sample[];
  // what a tap on the row opens
  more?: ReactNode;
}

function Row({row: {id, label, value, out, note, line, more}}: {row: SensorRow}) {
  const [open, setOpen] = useState(false);
  const head = (
    <>
      <span>{label}</span>
      <span className={styles.value}>
        {line && (
          <span className={styles.line}>
            <Sparkline samples={line} bare />
          </span>
        )}
        <strong className={out ? styles.out : undefined}>{value}</strong>
      </span>
      {note && <span className={styles.note}>{note}</span>}
    </>
  );
  if (!more)
    return (
      <div className={styles.row} data-row={id}>
        <div className={styles.head}>{head}</div>
      </div>
    );
  return (
    <details className={styles.row} data-row={id} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={styles.head}>{head}</summary>
      {open && more}
    </details>
  );
}

// a list of names with their values, for what a row opens
export function Facts({facts}: {facts: [string, string][]}) {
  return (
    <dl className={styles.facts}>
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// sensors that belong together in one card, a row each like the temperatures
export default function SensorRows({rows, card, className}: {rows: SensorRow[]; card: string; className?: string}) {
  return (
    <div className={[styles.card, className].filter(Boolean).join(' ')} data-card={card}>
      {rows.map((r) => (
        <Row key={r.id} row={r} />
      ))}
    </div>
  );
}
