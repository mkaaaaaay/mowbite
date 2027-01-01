'use client';

import {useSure} from '@/hooks/useSure';
import {CODE_MAX, CODE_MIN, CODE_POWER_MAX, codeFits, saveCode, type CodeButton} from '@/lib/alarm';
import {useBoxMissing} from '@/lib/auth/ui';
import {tr} from '@/lib/i18n';
import {RPC} from '@/lib/openmower';
import {answerError, HOST_TOO_OLD} from '@/lib/rpcText';
import {useState, type ReactNode} from 'react';
import local from './AlarmSettings.module.css';
import {BackspaceIcon, HomeIcon, PlayIcon} from './icons';

const KEYS: Record<CodeButton, {name: string; sign: (size: number) => ReactNode}> = {
  home: {name: 'Home', sign: (size) => <HomeIcon size={size} />},
  start: {name: 'Start', sign: (size) => <PlayIcon size={size} />},
  power: {name: 'OK', sign: () => <b>OK</b>},
};

// the code pressed at the mower to end an alarm (alarm.code.set, api 156): seen while it's made up, never again after
export function AlarmCode({buttons, set, done, styles}: {buttons: CodeButton[]; set: boolean; done: (set: boolean) => void; styles: Record<string, string>}) {
  const [code, setCode] = useState<CodeButton[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {sure, confirm} = useSure(!busy);
  const locked = useBoxMissing(RPC.alarmCodeSet);
  const save = (keys: CodeButton[]) => {
    setBusy(true);
    setError(null);
    void saveCode(keys)
      .then((there) => {
        setCode(null);
        done(there);
      })
      .catch((e) => setError(answerError(e)))
      .finally(() => setBusy(false));
  };
  const said = error && (
    <p className={styles.error} role="alert">
      {error}
    </p>
  );

  if (!code)
    return (
      <>
        <p className={styles.dim}>{set ? tr('On the mower, press OK briefly, then enter the code. That turns the alarm off.') : tr('Turns the alarm off on the mower, without the app.')}</p>
        {locked && <p className={styles.dim}>{tr(HOST_TOO_OLD)}</p>}
        <div className={local.row}>
          <button type="button" className={styles.pillButton} disabled={busy || locked} onClick={() => setCode([])}>
            {set ? tr('New code') : tr('Set a code')}
          </button>
          {set && (
            <button type="button" className={styles.pillButton} disabled={busy || locked} onClick={() => confirm('code', () => save([]))}>
              {sure === 'code' ? tr('Sure? Delete') : tr('Delete')}
            </button>
          )}
        </div>
        {said}
      </>
    );

  const full = code.length >= CODE_MAX;
  const spent = (b: CodeButton) => b === 'power' && code.filter((k) => k === 'power').length >= CODE_POWER_MAX;
  return (
    <>
      <div className={local.code} aria-live="polite" aria-label={code.map((k) => KEYS[k].name).join(', ')}>
        {Array.from({length: Math.max(CODE_MIN, code.length)}, (_, i) => (
          <i key={i} data-on={i < code.length || undefined}>
            {code[i] && KEYS[code[i]].sign(17)}
          </i>
        ))}
        <button type="button" aria-label={tr('Undo last button')} disabled={!code.length || busy} onClick={() => setCode(code.slice(0, -1))}>
          <BackspaceIcon size={22} />
        </button>
      </div>
      <div className={local.keys}>
        {buttons.map((b) => (
          <button key={b} type="button" disabled={full || spent(b) || busy} onClick={() => setCode([...code, b])}>
            <span>{KEYS[b].sign(24)}</span>
            {b !== 'power' && KEYS[b].name}
          </button>
        ))}
      </div>
      <p className={styles.dim}>{tr('{min} to {max} buttons, OK at most {n} times', {min: CODE_MIN, max: CODE_MAX, n: CODE_POWER_MAX})}</p>
      <div className={local.row}>
        <button type="button" className={styles.pillButton} data-primary disabled={!codeFits(code) || busy} onClick={() => save(code)}>
          {tr('Save code')}
        </button>
        <button type="button" className={styles.pillButton} disabled={busy} onClick={() => setCode(null)}>
          {tr('Cancel')}
        </button>
      </div>
      {said}
    </>
  );
}
