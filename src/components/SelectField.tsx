'use client';

import {deviceOs} from '@/lib/native';
import {useRef, useState, type ComponentProps} from 'react';
import styles from './SelectField.module.css';
import {CheckIcon} from './icons';
import {Sheet} from './setup/Sheet';

// one function for every render: a new one each time would scroll a long list back to the picked row again and again
const reveal = (row: HTMLButtonElement | null) => row?.scrollIntoView({block: 'nearest'});

// A <select> that opens a sheet under a finger instead of the system's own dialog. A mouse, the keys and a screen reader
// keep the browser's list, Apple's devices too: a tap can't be kept from opening it there.
// title: over the sheet, and the field's name without an aria-label
export default function SelectField({title, className, ...rest}: Omit<ComponentProps<'select'>, 'title' | 'ref'> & {title: string}) {
  const field = useRef<HTMLSelectElement>(null);
  const finger = useRef(false);
  // the options as they were when it opened
  const [options, setOptions] = useState<Pick<HTMLOptionElement, 'value' | 'text' | 'selected' | 'disabled'>[] | null>(null);
  const pick = (value: string) => {
    setOptions(null);
    const el = field.current;
    if (!el || el.disabled || value === el.value) return;
    el.value = value;
    el.dispatchEvent(new Event('change', {bubbles: true}));
  };
  return (
    <>
      <select
        aria-label={title}
        {...rest}
        ref={field}
        className={[styles.field, className].filter(Boolean).join(' ')}
        onPointerDown={(e) => {
          finger.current = e.pointerType !== 'mouse' && !['iOS', 'macOS'].includes(deviceOs());
        }}
        onMouseDown={(e) => finger.current && e.preventDefault()}
        onClick={(e) => {
          if (finger.current) setOptions([...e.currentTarget.options].map(({value, text, selected, disabled}) => ({value, text, selected, disabled})));
          finger.current = false;
        }}
      />
      {options && (
        <Sheet title={title} onClose={() => setOptions(null)}>
          <div className={styles.rows} role="radiogroup" aria-label={title}>
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={o.selected}
                disabled={o.disabled}
                ref={o.selected ? reveal : undefined}
                onClick={() => pick(o.value)}
              >
                {o.text}
                <span>{o.selected && <CheckIcon size={16} />}</span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}
