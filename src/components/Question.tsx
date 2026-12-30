import {tr} from '@/lib/i18n';

// asked before what a tap sets off
export interface Ask {
  text: string;
  yes: string;
  disabled?: boolean;
  onYes: () => void;
  onCancel: () => void;
}

export function Question({ask, className, yesClass}: {ask: Ask; className: string; yesClass: string}) {
  return (
    <div className={className}>
      <span>{ask.text}</span>
      <button className={yesClass} disabled={ask.disabled} onClick={ask.onYes}>
        {ask.yes}
      </button>
      <button onClick={ask.onCancel}>{tr('Cancel')}</button>
    </div>
  );
}
