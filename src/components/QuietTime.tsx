'use client';

import {tr} from '@/lib/i18n';
import {hoursProblem, quietProblem, type Hours, type QuietStatus, type QuietTime} from '@/lib/quiet';
import {quietOffText, quietShown, type QuietKind} from '@/lib/quietText';
import {answerError} from '@/lib/rpcText';
import {useState, useSyncExternalStore, type ReactNode} from 'react';
import {MoonIcon, WarningIcon} from './icons';
import local from './LightSettings.module.css';

// the quiet times last heard of, for the line under the group's title and the hours the sounds can take from the lights.
// the lights and the sounds report theirs whenever they load them
const heard = new Map<QuietKind, QuietStatus<QuietTime>>();
const listeners = new Set<() => void>();
const quietOf = <Q extends QuietTime>(s: QuietStatus<Q>): QuietStatus<Q> => ({
  quiet: s.quiet,
  quiet_now: s.quiet_now,
  quiet_off_reason: s.quiet_off_reason,
  quiet_next: s.quiet_next,
});
export function heardQuiet(kind: QuietKind, s: QuietStatus<QuietTime>) {
  heard.set(kind, quietOf(s));
  listeners.forEach((l) => l());
}
const listen = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

// the quiet time of the lights or the sounds as last heard
export const useQuiet = (kind: QuietKind) => useSyncExternalStore(listen, () => heard.get(kind), () => undefined);

// the line under the group's title: the quiet time when one is set, otherwise what the group holds
export function QuietHint({kind, plain}: {kind: QuietKind; plain: string}) {
  const s = useQuiet(kind);
  const shown = s && quietShown(s);
  if (!shown) return plain;
  return (
    <span className={`${local.quietTone} ${local.quietHint}`}>
      <MoonIcon size={12} />
      {shown.hint}
    </span>
  );
}


// a line of the card: its name above, on a wide screen to the left
export function QuietRow({label, top, children}: {label: string; top?: boolean; children: ReactNode}) {
  return (
    <div className={top ? `${local.qrow} ${local.qrowTop}` : local.qrow}>
      <span className={local.qlabel}>{label}</span>
      {children}
    </div>
  );
}

// a line of the card with buttons side by side, the one picked pressed. tight: each as wide as its text, for many
export function QuietChoice<T extends string | number>({
  label,
  value,
  choices,
  tight,
  onChange,
}: {
  label: string;
  value: T;
  choices: [T, string][];
  tight?: boolean;
  onChange: (v: T) => void;
}) {
  return (
    <QuietRow label={label}>
      <div className={tight ? `${local.seg} ${local.segTight}` : local.seg} role="group" aria-label={label}>
        {choices.map(([k, text]) => (
          <button key={k} type="button" aria-pressed={k === value} onClick={() => onChange(k)}>
            {text}
          </button>
        ))}
      </div>
    </QuietRow>
  );
}

export function Warn({children}: {children: ReactNode}) {
  return (
    <p className={local.warn}>
      <WarningIcon size={16} />
      <span>{children}</span>
    </p>
  );
}

// from when to when, with what's wrong with it or that it goes over midnight
export function HoursFields({hours, styles, onChange, onBlur}: {hours: Hours; styles: Record<string, string>; onChange: (changed: Partial<Hours>) => void; onBlur?: () => void}) {
  const problem = hoursProblem(hours);
  const field = (key: keyof Hours, label: string) => (
    <label className={styles.field}>
      {label}
      <input type="time" value={hours[key]} aria-invalid={!!problem} onChange={(e) => onChange({[key]: e.target.value})} onBlur={onBlur} />
    </label>
  );
  return (
    <>
      <div className={local.times}>
        {field('from', tr('From'))}
        {field('to', tr('To'))}
      </div>
      {problem && <p className={`${styles.error} ${local.flat}`}>{problem === 'same' ? tr('Start and end have to differ.') : tr('Enter both times.')}</p>}
      {!problem && hours.to < hours.from && <p className={local.small}>{tr('Until {time} the next morning.', {time: hours.to})}</p>}
    </>
  );
}

// the quiet time of the lights or the sounds: when, while it stands or always, what it does then (children) and what
// comes after where it counts (after)
export function QuietFields<Q extends QuietTime>({
  id,
  kind,
  status,
  styles,
  save,
  reload,
  onSaved,
  sameAs,
  children,
  after,
}: {
  id: string;
  kind: QuietKind;
  status: QuietStatus<Q>;
  styles: Record<string, string>;
  save: (q: Q) => Promise<unknown>;
  reload: () => Promise<QuietStatus<Q>>;
  onSaved: (s: QuietStatus<Q>) => void;
  sameAs?: QuietTime; // the lights' quiet time, its hours to take over
  children: (draft: Q, set: (patch: Partial<Q>) => void) => ReactNode;
  after: (draft: Q, set: (patch: Partial<Q>) => void) => ReactNode;
}) {
  const [draft, setDraft] = useState<Q>(status.quiet!);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{text: string; error?: boolean} | null>(null);
  const set = (patch: Partial<Q>) => {
    setDraft({...draft, ...patch});
    setNote(null);
  };
  const light = kind === 'light';
  const changed = JSON.stringify(draft) !== JSON.stringify(status.quiet);
  const problem = quietProblem(draft);
  const shown = quietShown(status);
  const otherHours = (q: QuietTime) => q.mode !== draft.mode || (q.mode === 'time' && (q.from !== draft.from || q.to !== draft.to));
  const submit = async () => {
    setBusy(true);
    try {
      await save(draft);
      const fresh = await reload();
      onSaved(quietOf(fresh));
      heardQuiet(kind, fresh);
      if (fresh.quiet) setDraft(fresh.quiet);
      setNote({text: tr('Saved on the mower.')});
    } catch (e) {
      setNote({text: answerError(e), error: true});
    } finally {
      setBusy(false);
    }
  };
  return (
    <section id={id} className={`${styles.card} ${local.quietTone}`} aria-labelledby={`${id}-title`}>
      <div className={local.qhead}>
        <span className={local.qicon}>
          <MoonIcon size={18} />
        </span>
        <div className={local.qtext}>
          <div className={local.qtitle}>
            <h2 id={`${id}-title`}>{tr('Quiet time')}</h2>
            {shown && <span className={[local.qchip, shown.state === 'now' ? local.qchipNow : shown.state === 'off' ? local.qchipOff : ''].join(' ')}>{shown.chip}</span>}
          </div>
          <p className={local.small}>{tr(light ? 'At set times or at night it shines dimmer or not at all.' : 'At set times or at night it plays quieter or nothing at all.')}</p>
        </div>
      </div>
      {shown?.state === 'off' && <Warn>{quietOffText(status.quiet_off_reason!, kind)}</Warn>}
      <QuietChoice
        label={tr('When')}
        value={draft.mode}
        choices={[
          ['never', tr('Never')],
          ['time', tr('Set times')],
          ['dark', tr('At night')],
        ]}
        onChange={(mode) => set({mode} as Partial<Q>)}
      />
      {sameAs && sameAs.mode !== 'never' && otherHours(sameAs) && (
        <button type="button" className={`${local.link} ${local.linkAccent}`} data-flat="tall" onClick={() => set({mode: sameAs.mode, from: sameAs.from, to: sameAs.to} as Partial<Q>)}>
          {tr('Same times as the lights')}
        </button>
      )}
      {draft.mode === 'never' && (
        <p className={styles.dim}>{tr(light ? 'It shines around the clock as set for each state below.' : 'It plays around the clock at the volume above.')}</p>
      )}
      {draft.mode === 'time' && (
        <QuietRow label={tr('Time')} top>
          <div className={local.qtext}>
            <HoursFields hours={draft} styles={styles} onChange={(hours) => set(hours as Partial<Q>)} />
          </div>
        </QuietRow>
      )}
      {draft.mode === 'dark' && <p className={styles.dim}>{tr('From sunset to sunrise, shifts with the seasons.')}</p>}
      {draft.mode !== 'never' && (
        <>
          {children(draft, set)}
          <QuietChoice
            label={tr('Applies')}
            value={draft.scope}
            choices={[
              ['standing', tr("While it's standing")],
              ['always', tr('Always')],
            ]}
            onChange={(scope) => set({scope} as Partial<Q>)}
          />
          {draft.scope === 'standing' ? (
            <p className={local.small}>
              {tr(
                light
                  ? 'Standing means paused, ready or in the dock. While it drives it shines as usual.'
                  : 'Standing means paused, ready or in the dock. While it drives it plays as usual.',
              )}
            </p>
          ) : (
            <Warn>{tr(light ? "Also while mowing and driving. It's harder to see in the dark then." : "Also while mowing and driving. It's harder to hear it coming then.")}</Warn>
          )}
          {after(draft, set)}
        </>
      )}
      {changed && (
        <div className={local.actions}>
          {!problem && (
            <button type="button" className={local.save} data-primary disabled={busy} onClick={() => void submit()}>
              {tr('Save')}
            </button>
          )}
          <button type="button" className={local.link} data-flat="tall" disabled={busy} onClick={() => set(status.quiet!)}>
            {tr('Discard')}
          </button>
        </div>
      )}
      {note && <p className={note.error ? `${styles.error} ${local.flat}` : styles.dim}>{note.text}</p>}
    </section>
  );
}
