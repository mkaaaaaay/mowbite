import {factFit, joinEscs, mainOf, wholeRows, type Fact, type FactFit} from '@/lib/factRows';
import {useLayoutEffect, useRef, useState} from 'react';
import styles from './StatusFacts.module.css';

const DIGITS = '0000000000';

// the first part of a value stands out, what follows after " · " (how good, time left) is plainer
function FactValue({value, short}: {value: string; short: boolean}) {
  const main = mainOf(value);
  return (
    <strong>
      {main}
      {!short && value.length > main.length && <small>{value.slice(main.length)}</small>}
    </strong>
  );
}

function Rows({items, fit}: {items: Fact[]; fit: FactFit}) {
  const whole = wholeRows(items, fit);
  return (
    <div className={styles.facts}>
      {items.map((f, i) => (
        <div key={f.key} className={[f.warn ? styles.warn : '', whole[i] ? styles.whole : ''].join(' ')}>
          <span>{f.label}</span>
          {f.parts ? (
            <div className={styles.parts}>
              {f.parts.map((p) => (
                <div key={p.key} className={p.warn ? styles.warn : ''}>
                  <span>{p.label}</span>
                  <strong>{p.value}</strong>
                </div>
              ))}
            </div>
          ) : (
            <FactValue value={f.value} short={fit === 'tight' && !whole[i]} />
          )}
          {f.extra}
        </div>
      ))}
    </div>
  );
}

// the values of the overview's status card. stopped: plainer while they're fresh, what's out of its limits keeps its
// color. stale: old ones. how they're laid out goes by the text as it's drawn: a phone's own text size scales it past
// the sizes in the styles
export default function StatusFacts({facts, temps, stopped, stale, className}: {facts: Fact[]; temps: Fact[]; stopped: boolean; stale: boolean; className?: string}) {
  const block = useRef<HTMLDivElement>(null);
  const digits = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState<FactFit>('full');
  const any = facts.length > 0 || temps.length > 0;
  useLayoutEffect(() => {
    const [b, d] = [block.current, digits.current];
    if (!b || !d) return;
    const measure = () => {
      const digit = d.getBoundingClientRect().width / DIGITS.length;
      // (nothing measured while the page is hidden)
      if (digit > 0 && b.clientWidth > 0) setFit(factFit(b.clientWidth, digit));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    ro.observe(d);
    return () => ro.disconnect();
  }, [any]);
  if (!any) return null;
  const rows = fit === 'tight' ? joinEscs(temps) : temps;
  return (
    <div
      ref={block}
      className={[styles.factBlock, stopped && !stale ? styles.quiet : '', stale ? styles.stale : '', className].filter(Boolean).join(' ')}
      data-fit={fit}
    >
      <span ref={digits} className={styles.digits} aria-hidden>
        {DIGITS}
      </span>
      {facts.length > 0 && <Rows items={facts} fit={fit} />}
      {rows.length > 0 && <Rows items={rows} fit={fit} />}
    </div>
  );
}
