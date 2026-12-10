'use client';

import {tr, useLang} from '@/lib/i18n';
import {onSaveAsked, saveAsked} from '@/lib/saveFile';
import {useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import RemoteStop from './RemoteStop';
import shared from './AutoUpdate.module.css';
import local from './AskSheet.module.css';

// in the android app a file asks where it goes (saveFile.ts): the share sheet or a place on the device. A tap beside
// the sheet gives the file up
export default function SaveChoice() {
  useLang();
  const asked = useSyncExternalStore(onSaveAsked, saveAsked, () => null);
  if (!asked) return null;
  return createPortal(
    <div className={[local.backdrop, local.over].join(' ')} onClick={() => asked.answer(null)}>
      <section className={local.sheet} role="dialog" aria-modal="true" aria-label={asked.name} data-save-choice onClick={(e) => e.stopPropagation()}>
        <h2 className={local.name}>{asked.name}</h2>
        <button className={shared.control} onClick={() => asked.answer('share')}>
          {tr('Share')}
        </button>
        <button className={shared.control} onClick={() => asked.answer('device')}>
          {tr('Save to the device')}
        </button>
        <button className={[shared.control, local.quiet].join(' ')} onClick={() => asked.answer(null)}>
          {tr('Cancel')}
        </button>
      </section>
      <RemoteStop />
    </div>,
    document.body,
  );
}
