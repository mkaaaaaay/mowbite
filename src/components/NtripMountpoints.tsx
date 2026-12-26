'use client';

import {tr} from '@/lib/i18n';
import {casterProblem, kmText, listError, loadMountpoints, nothingFits, type Mountpoint, type Mountpoints, type NtripForm} from '@/lib/ntrip';
import {useState} from 'react';
import local from './LightSettings.module.css';
import own from './NtripMountpoints.module.css';
import {Wait} from './Wait';

// the ones shown before "Show more"
const SHORT = 5;

type Styles = Record<string, string>;

const about = (m: Mountpoint) =>
  [m.place, m.distance !== undefined && kmText(m.distance), m.systems, m.login && tr('login needed')].filter(Boolean).join(' · ');

function List({
  found,
  picked,
  onPick,
  onClose,
  styles,
}: {
  found: Mountpoints;
  // the one in the field
  picked: string;
  onPick: (name: string) => void;
  onClose: () => void;
  styles: Styles;
}) {
  const [all, setAll] = useState(found.list.length <= SHORT);
  return (
    <div className={own.found} data-mountpoints>
      <p className={styles.dim}>{tr('Tap the mountpoint you want. The closer the station, the more accurate the correction data.')}</p>
      <ul>
        {(all ? found.list : found.list.slice(0, SHORT)).map((m, i) => (
          <li key={i}>
            <button type="button" aria-pressed={m.name === picked} onClick={() => onPick(m.name)}>
              <span className={own.name}>
                {m.name}
                {m.nearest && <span className={own.nearest}>{tr('for your location')}</span>}
                {m.fee && <span className={own.fee}>{tr('paid')}</span>}
              </span>
              {about(m) && <span className={own.about}>{about(m)}</span>}
            </button>
          </li>
        ))}
      </ul>
      {all && found.cut && (
        <p className={styles.dim}>{tr('These are the first {n} entries. If yours is missing, enter the mountpoint yourself in the field above.', {n: found.list.length})}</p>
      )}
      <div className={local.soundButtons}>
        {!all && (
          <button type="button" className={styles.pillButton} onClick={() => setAll(true)}>
            {tr('Show more')}
          </button>
        )}
        <button type="button" className={styles.pillButton} onClick={onClose}>
          {tr('Close')}
        </button>
      </div>
    </div>
  );
}

// what the caster in the form offers, a tap puts one in the form. The list is only kept here: another host or port (the key of this) or
// the form closed drops it, and an answer still to come
export function NtripMountpoints({form, onPick, styles}: {form: NtripForm; onPick: (mountpoint: string) => void; styles: Styles}) {
  const [answer, setAnswer] = useState<Mountpoints | {note: string} | 'asking' | null>(null);
  // the button is back where the list was: it takes the focus, so the field above is in view after a long list
  const [closed, setClosed] = useState(false);
  const ask = () => {
    setAnswer('asking');
    loadMountpoints(form).then(
      (found) => setAnswer(found.list.length ? found : {note: nothingFits(found.total)}),
      (e) => setAnswer({note: listError(e)}),
    );
  };
  const close = () => {
    setAnswer(null);
    setClosed(true);
  };
  if (answer && answer !== 'asking' && 'list' in answer)
    return (
      <List
        found={answer}
        picked={form.mountpoint}
        onPick={(name) => {
          onPick(name);
          close();
        }}
        onClose={close}
        styles={styles}
      />
    );
  return (
    <>
      <div className={local.soundButtons}>
        <button
          type="button"
          className={[styles.pillButton, own.ask].join(' ')}
          disabled={answer === 'asking' || !!casterProblem(form)}
          autoFocus={closed}
          onClick={ask}
        >
          {tr('Choose from a list')}
        </button>
      </div>
      {answer === 'asking' ? (
        <Wait>{tr('The mower is getting the list. This can take up to 20 seconds.')}</Wait>
      ) : (
        answer && (
          <p className={own.note} role="alert">
            {answer.note}
          </p>
        )
      )}
    </>
  );
}
