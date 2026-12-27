'use client';

import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useSure} from '@/hooks/useSure';
import {useHostOffers} from '@/lib/hostOs';
import {tr} from '@/lib/i18n';
import {addSms, NOTIFY_EVENTS, removeSms, SMS_MAX, smsNumber, validSmsNumber, type SmsNumber} from '@/lib/notify';
import {RPC} from '@/lib/openmower';
import {QUIET_HOURS, quietProblem} from '@/lib/quiet';
import {answerError} from '@/lib/rpcText';
import {useState} from 'react';
import cell from './CellularSettings.module.css';
import local from './NotifySettings.module.css';

type Shown = readonly (typeof NOTIFY_EVENTS)[number][];
const blank = (): SmsNumber => ({number: '', name: '', events: ['emergency', 'alarm'], quiet: null, owner: true});

interface Props {
  // missing while the login holds them back, then only how many there are
  saved?: SmsNumber[];
  held?: number;
  events: Shown;
  reload: () => Promise<unknown>;
  unlock: () => void;
  styles: Record<string, string>;
}

// The numbers MowBite OS sends SMS to through the modem, only where it offers them and the host has a modem
export function SmsNumbers({saved, held, events, reload, unlock, styles}: Props) {
  const methods = useRpcMethods();
  const modem = useHostOffers(RPC.hostCellularGet);
  const offered = !!methods?.has(RPC.notifySmsAdd) && modem;
  // the one being added or changed; a changed one keeps its number
  const [form, setForm] = useState<SmsNumber | null>(null);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {sure, confirm} = useSure(!busy);
  if (!offered) return null;

  const go = (call: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    call()
      .then(reload)
      .then(() => setForm(null))
      .catch((e) => setError(answerError(e)))
      .finally(() => setBusy(false));
  };
  const number = form ? smsNumber(form.number) : '';
  const numberOk = validSmsNumber(number);
  const set = (patch: Partial<SmsNumber>) => form && setForm({...form, ...patch});
  const toggle = (key: string) => form && set({events: form.events.includes(key) ? form.events.filter((k) => k !== key) : [...form.events, key]});

  const head = (
    <>
      <h3 className={[local.sub, local.smsHead].join(' ')}>{tr('SMS')}</h3>
      <p className={styles.dim}>
        {tr('The mower sends SMS through its modem, to up to {n} numbers.', {n: SMS_MAX})} {tr('SMS go out even with mobile data off, the modem turns on briefly for them.')}
      </p>
    </>
  );
  if (!saved)
    return (
      <div data-sms="held">
        {head}
        <div className={local.smsNumber}>
          <span>{tr('Numbers set up: {n}', {n: held ?? 0})}</span>
          <span className={styles.dim}>{tr('You need the password to see or change them.')}</span>
          <button className={styles.pillButton} onClick={unlock}>
            {tr('Show or change')}
          </button>
        </div>
      </div>
    );

  // the form of a number being changed sits in its entry, of a new one under the list
  const editing = changing ? form?.number : undefined;
  const editor = form && (
    <div className={local.smsForm} data-sms-form>
      {!changing && (
        <>
          <strong>{tr('Add a number')}</strong>
          <label className={styles.field}>
            {tr('Phone number with country code')}
            <input type="tel" value={form.number} placeholder="+49 151 23456789" aria-invalid={!!form.number && !numberOk} onChange={(e) => set({number: e.target.value})} />
          </label>
          <p className={form.number && !numberOk ? styles.error : styles.dim}>{tr('The number starts with + and the country code.')}</p>
        </>
      )}
      <label className={styles.field}>
        {tr('Name')}
        <input value={form.name} maxLength={40} onChange={(e) => set({name: e.target.value})} />
      </label>
      <p className={styles.dim}>{tr('SMS for')}</p>
      <div className={local.events}>
        {events.map((e) => (
          <label key={e.key} className={styles.check}>
            <input type="checkbox" checked={form.events.includes(e.key)} onChange={() => toggle(e.key)} />
            {tr(e.label)}
          </label>
        ))}
      </div>
      <label className={[styles.check, local.apart].join(' ')}>
        <input type="checkbox" checked={form.owner} onChange={(e) => set({owner: e.target.checked})} />
        {tr('Gets the position in an alarm')}
      </label>
      <p className={styles.dim}>{tr("The alarm SMS holds the mower's coordinates and a Google Maps link.")}</p>
      <label className={styles.check}>
        <input type="checkbox" checked={!!form.quiet} onChange={(e) => set({quiet: e.target.checked ? {from: QUIET_HOURS.from, to: QUIET_HOURS.to} : null})} />
        {tr('Quiet time')}
      </label>
      {form.quiet && (
        <>
          <div className={styles.segment}>
            <label>
              {tr('From')} <input type="time" value={form.quiet.from} onChange={(e) => set({quiet: {...form.quiet!, from: e.target.value}})} />
            </label>
            <label>
              {tr('To')} <input type="time" value={form.quiet.to} onChange={(e) => set({quiet: {...form.quiet!, to: e.target.value}})} />
            </label>
          </div>
          <p className={styles.dim}>{tr('No SMS then, except for an emergency stop or an alarm.')}</p>
        </>
      )}
      <div className={cell.buttons}>
        <button
          className={styles.pillButton}
          data-primary
          disabled={busy || !numberOk || !form.events.length || (!!form.quiet && !!quietProblem({...QUIET_HOURS, mode: 'time', ...form.quiet}))}
          onClick={() => go(() => addSms({...form, number, name: form.name.trim()}))}
          data-sms-save
        >
          {tr('Save the number')}
        </button>
        <button className={styles.pillButton} disabled={busy} onClick={() => setForm(null)}>
          {tr('Cancel')}
        </button>
      </div>
    </div>
  );

  return (
    <div data-sms={saved.length}>
      {head}
      {saved.map((n) => (
        <div key={n.number} className={local.smsNumber} data-sms-number={n.number}>
          <span className={editing === n.number ? local.editing : undefined}>{n.name ? `${n.name} · ${n.number}` : n.number}</span>
          {editing === n.number ? (
            editor
          ) : (
            <div className={styles.segment}>
              <button
                disabled={busy}
                onClick={() => {
                  setForm({...n});
                  setChanging(true);
                }}
              >
                {tr('Change')}
              </button>
              <button disabled={busy} onClick={() => confirm(n.number, () => go(() => removeSms(n.number)))}>
                {sure === n.number ? tr('Tap again to remove') : tr('Remove')}
              </button>
            </div>
          )}
        </div>
      ))}
      {form
        ? !changing && editor
        : saved.length < SMS_MAX && (
            <button
              className={styles.pillButton}
              disabled={busy}
              onClick={() => {
                setForm(blank());
                setChanging(false);
              }}
              data-sms-add
            >
              {tr('Add a number')}
            </button>
          )}
      {error && <p className={styles.error}>{error}</p>}
    </div>
  );
}
