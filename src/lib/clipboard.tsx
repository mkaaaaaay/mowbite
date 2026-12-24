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

// a button that copies the text, "copied" on it for a moment. icon: two sheets instead of the word
export function CopyButton({text, className, icon}: {text: string; className?: string; icon?: boolean}) {
  const [copied, setCopied] = useState(false);
  const label = copied ? tr('copied') : tr('Copy');
  return (
    <button
      className={className}
      aria-label={icon ? label : undefined}
      onClick={() => {
        copyText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {!icon ? label : copied ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
    </button>
  );
}
