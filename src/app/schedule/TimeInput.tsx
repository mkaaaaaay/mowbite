'use client';

import {useState} from 'react';

// what typing a time ends with: the value to take over, null to leave it. an empty field is taken only where it means
// something (an end time that's left out)
export const timeToCommit = (draft: string | null, value: string, allowEmpty: boolean): string | null =>
  draft === null || draft === value || (draft === '' && !allowEmpty) ? null : draft;

// a time field that hands over what was typed when it's left or on Enter, not every value on the way (hour digits of a
// native field come as times of their own)
export default function TimeInput({
  value,
  onCommit,
  allowEmpty = false,
  ...rest
}: {
  value: string;
  onCommit: (value: string) => void;
  allowEmpty?: boolean;
  className?: string;
  disabled?: boolean;
  'aria-label'?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const v = timeToCommit(draft, value, allowEmpty);
    setDraft(null);
    if (v !== null) onCommit(v);
  };
  return (
    <input
      type="time"
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      {...rest}
    />
  );
}
