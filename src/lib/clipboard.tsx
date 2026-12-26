import {CheckIcon, CopyIcon} from '@/components/icons';
import {useState} from 'react';
import {tr} from './i18n';

// copies in plain http too, where navigator.clipboard isn't there
export function copyText(text: string) {
  if (navigator.clipboard) return void navigator.clipboard.writeText(text).catch(() => {});
  const t = document.createElement('textarea');
  t.value = text;
  document.body.appendChild(t);
  t.select();
  document.execCommand('copy');
  t.remove();
}

// a button that copies the text (one that's long to put together as a function, made on the tap), "copied" on it for a
// moment. name: what's on it instead of Copy. icon: two sheets instead of the word
export function CopyButton({
  text,
  name,
  className,
  icon,
  disabled,
}: {
  text: string | (() => string);
  name?: string;
  className?: string;
  icon?: boolean;
  disabled?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const label = copied ? tr('copied') : (name ?? tr('Copy'));
  return (
    <button
      className={className}
      disabled={disabled}
      aria-label={icon ? label : undefined}
      onClick={() => {
        copyText(typeof text === 'string' ? text : text());
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {!icon ? label : copied ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
    </button>
  );
}
