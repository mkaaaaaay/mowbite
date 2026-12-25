'use client';

import {tr} from '@/lib/i18n';
import {jobOpenNow} from '@/lib/mowerBody';
import {useState} from 'react';
import {createPortal} from 'react-dom';
import RemoteStop from './RemoteStop';
import shared from './AutoUpdate.module.css';
import local from './AskSheet.module.css';

// the sheet over everything a question stands on, with the stop next to it
export function AskFrame({title, onClose, children}: {title: string; onClose: () => void; children: React.ReactNode}) {
  return createPortal(
    <div className={local.backdrop} onClick={onClose}>
      <section className={local.sheet} role="alertdialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </section>
      <RemoteStop />
    </div>,
    document.body,
  );
}

// asked before a setting goes where it needs a second thought: the recorded outline pass on, a protection off
export function AskSheet({title, lines, yes, onYes, onClose}: {title: string; lines: string[]; yes: string; onYes: () => void; onClose: () => void}) {
  return (
    <AskFrame title={title} onClose={onClose}>
      {lines.map((l) => (
        <p key={l}>{l}</p>
      ))}
      <div className={shared.row}>
        <button
          className={shared.control}
          data-primary
          onClick={() => {
            onYes();
            onClose();
          }}
        >
          {yes}
        </button>
        <button className={shared.control} onClick={onClose}>
          {tr('Cancel')}
        </button>
      </div>
    </AskFrame>
  );
}

// a change to the planner asks first while it holds a mow's plans (job_open, read anew), ask() says whether to go on
export function useJobAsk() {
  const [held, setHeld] = useState<((yes: boolean) => void) | null>(null);
  const ask = async () => (await jobOpenNow()) ? new Promise<boolean>((done) => setHeld(() => done)) : true;
  const answer = (yes: boolean) => {
    held?.(yes);
    setHeld(null);
  };
  const sheet = held && (
    <AskSheet
      title={tr('Save during a mow?')}
      lines={[tr('A mow is under way or paused.'), tr('An area whose plan this changes starts again from its beginning.')]}
      yes={tr('Save anyway')}
      onYes={() => answer(true)}
      onClose={() => answer(false)}
    />
  );
  return {ask, sheet};
}
