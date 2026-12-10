'use client';

import {useSure} from '@/hooks/useSure';
import {dec, fmt, tr, useLang} from '@/lib/i18n';
import {
  colorsUsed,
  fitted,
  loadLights,
  minPeriod,
  moves,
  previewLight,
  resetLights,
  sameEffect,
  saveLights,
  saveQuiet,
  statesOf,
  type LightEffect,
  type LightProfile,
  type Lights,
  type Quiet,
} from '@/lib/light';
import {answerError} from '@/lib/rpcText';
import {useEffect, useState, type CSSProperties} from 'react';
import {BulbIcon, ChevronIcon, LockIcon} from './icons';
import local from './LightSettings.module.css';
import {heardQuiet, QuietChoice, QuietFields, QuietRow} from './QuietTime';

// the states and effects as the app calls them, one it doesn't know readable
const STATE_NAMES: Record<string, string> = {
  IDLE: 'Idle',
  MOWING: 'Mowing',
  PAUSED: 'Paused',
  DOCKING: 'Heading home',
  UNDOCKING: 'Leaving the dock',
  AREA_RECORDING: 'Recording an area',
  CHARGING: 'Charging in the dock',
  CHARGED: 'Fully charged',
  BATTERY_LOW: 'Battery low',
  SCHEDULE_START: 'Scheduled start',
};
const EFFECT_NAMES: Record<string, string> = {
  off: 'Off',
  solid: 'Steady',
  blink: 'Blinking',
  pulse: 'Pulsing',
  chase: 'Running light',
  gradient: 'Color gradient',
  fade: 'Fading',
  comet: 'Comet',
  scanner: 'Scanner',
  rainbow: 'Rainbow',
  sparkle: 'Sparkling',
  flash: 'Double flash',
  level: 'Battery level',
};
const named = (names: Record<string, string>, key: string) => (names[key] ? tr(names[key]) : key.replace(/_/g, ' ').toLowerCase());
// a preview shows this long, unless the mower allows less
const PREVIEW_S = 5;

// the LEDs as a strip, moving like the effect with css alone (standing still for reduced motion)
function Strip({e, big}: {e: LightEffect; big?: boolean}) {
  const c = e.colors ?? [];
  const look = {'--c1': c[0] ?? '#ffffff', '--c2': c[1] ?? 'transparent', '--c3': c[2] ?? c[0] ?? '#ffffff', '--p': `${e.period || 1}s`} as CSSProperties;
  return (
    <span className={big ? `${local.strip} ${local.stripBig}` : local.strip} aria-hidden>
      <span className={local.lit} style={{opacity: e.effect === 'off' ? 0 : 0.35 + 0.65 * (e.brightness ?? 1)}}>
        <span className={local.glow} data-fx={e.effect} style={look} />
      </span>
    </span>
  );
}

// the period as typed, taken when the field is left: a number in between doesn't jump to the limits
function PeriodField({value, effect, lights, styles, onChange}: {value: number; effect: string; lights: Lights; styles: Record<string, string>; onChange: (p: number) => void}) {
  const [text, setText] = useState<string | null>(null);
  const take = () => {
    const v = Number((text ?? '').replace(',', '.'));
    if (text !== null && text.trim() !== '' && Number.isFinite(v)) onChange(v);
    setText(null);
  };
  return (
    <label className={styles.field}>
      {tr('One cycle takes')}
      <span className={local.unit}>
        <input
          inputMode="decimal"
          value={text ?? dec(value)}
          onChange={(e) => setText(e.target.value)}
          onBlur={take}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        s
      </span>
      <span>{tr('{min} to {max} s', {min: dec(minPeriod(effect, lights.limits)), max: dec(lights.limits.max_period)})}</span>
    </label>
  );
}

function EffectFields({value, lights, styles, onChange}: {value: LightEffect; lights: Lights; styles: Record<string, string>; onChange: (e: LightEffect) => void}) {
  const most = colorsUsed(value.effect, lights.limits.colors);
  const colors = value.colors ?? [];
  const set = (patch: Partial<LightEffect>) => onChange({...value, ...patch});
  const brightness = Math.round((value.brightness ?? 1) * 100);
  return (
    <>
      <div className={styles.field}>
        {tr('Effect')}
        <div className={local.chips} role="group" aria-label={tr('Effect')}>
          {[...new Set([...lights.effects, value.effect])].map((k) => (
            <button key={k} type="button" aria-pressed={k === value.effect} onClick={() => set({effect: k})}>
              {named(EFFECT_NAMES, k)}
            </button>
          ))}
        </div>
      </div>
      <div className={local.trio}>
        {most > 0 && (
          <div className={styles.field}>
            {tr(most === 1 ? 'Color' : 'Colors')}
            <div className={local.colors}>
              {colors.map((c, i) => (
                <label key={i} className={local.swatch} style={{background: c}} title={c}>
                  <input
                    type="color"
                    aria-label={tr('Color {n}', {n: i + 1})}
                    value={c}
                    onChange={(e) => set({colors: colors.map((x, j) => (j === i ? e.target.value : x))})}
                  />
                </label>
              ))}
              {colors.length < most && (
                <button type="button" className={local.roundButton} aria-label={tr('Add a color')} onClick={() => set({colors: [...colors, colors[colors.length - 1] ?? '#ffffff']})}>
                  +
                </button>
              )}
              {colors.length > 1 && (
                <button type="button" className={local.roundButton} aria-label={tr('Remove the last color')} onClick={() => set({colors: colors.slice(0, -1)})}>
                  −
                </button>
              )}
            </div>
            {most === 2 && <span>{tr('The second color shows where it would otherwise be dark.')}</span>}
          </div>
        )}
        {moves(value.effect) && <PeriodField value={value.period ?? 1} effect={value.effect} lights={lights} styles={styles} onChange={(period) => set({period})} />}
        {value.effect !== 'off' && (
          <label className={styles.field}>
            {tr('Brightness {n} %', {n: brightness})}
            <input className={local.range} type="range" min={0} max={100} value={brightness} onChange={(e) => set({brightness: Number(e.target.value) / 100})} />
          </label>
        )}
      </div>
    </>
  );
}

// the effect's name and, where it moves, how long one cycle takes
const effectLine = (e: LightEffect) => named(EFFECT_NAMES, e.effect) + (moves(e.effect) && e.period ? ` · ${dec(e.period)} s` : '');

// the lights of a mower with MowBite OS: the quiet time, then each state in a list with its strip, opened one at a time
// to change it, try it on the mower and save it by itself
export function LightSettings({styles}: {styles: Record<string, string>}) {
  useLang();
  // undefined: loading, null: it didn't answer
  const [lights, setLights] = useState<Lights | null>();
  const [draft, setDraft] = useState<LightProfile>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{state?: string; text: string; error?: boolean} | null>(null);
  const {sure, confirm} = useSure();
  useEffect(() => {
    let stop = false;
    loadLights().then(
      (l) => {
        heardQuiet('light', l);
        if (stop) return;
        setLights(l);
        setDraft(l.profile);
      },
      () => !stop && setLights(null),
    );
    return () => {
      stop = true;
    };
  }, []);
  if (lights === undefined) return <p className={styles.dim}>{tr('loading…')}</p>;
  if (lights === null) return <p className={styles.error}>{tr('The mower did not answer.')}</p>;

  const states = statesOf(lights);
  const effectOf = (s: string) => fitted(draft[s] ?? lights.defaults[s] ?? {effect: 'off'}, lights.limits);
  const changed = (s: string) => !sameEffect(effectOf(s), lights.profile[s]);
  const saved = (s: string) => fitted(lights.profile[s] ?? {effect: 'off'}, lights.limits);
  const custom = (s: string) => !!lights.defaults[s] && !sameEffect(saved(s), fitted(lights.defaults[s], lights.limits));
  // the profile the mower keeps after a save or a reset, the drafts of that state or of all with it
  const apply = async (call: () => Promise<{profile: LightProfile}>, done: string, state?: string) => {
    setBusy(true);
    setNote(null);
    try {
      const {profile} = await call();
      setLights({...lights, profile});
      setDraft(state ? {...draft, [state]: profile[state]} : profile);
      setNote({state, text: done});
    } catch (e) {
      setNote({state, text: answerError(e), error: true});
    } finally {
      setBusy(false);
    }
  };
  // the mower keeps the whole profile: the one state saved, the others as they are on the mower
  const save = (s: string, e: LightEffect, done: string) => apply(() => saveLights({...lights.profile, [s]: e}), done, s);
  const reset = () => apply(resetLights, tr('All states back to default. The quiet time stays as it is.'));
  const preview = async (s: string) => {
    setNote(null);
    try {
      const r = await previewLight(effectOf(s), Math.min(PREVIEW_S, lights.limits.max_preview));
      const n = fmt(r.duration, 0);
      setNote({
        state: s,
        text: r.emergency
          ? tr('Not visible right now: the lights show the emergency stop.')
          : lights.quiet_now
            ? tr('Shows on the mower for {n} s, without the quiet time.', {n})
            : tr('Shows on the mower for {n} s.', {n}),
      });
    } catch (e) {
      setNote({state: s, text: answerError(e), error: true});
    }
  };
  const sos = lights.emergency;

  return (
    <>
      {lights.quiet && (
        <QuietFields
          id="lights-quiet"
          kind="light"
          status={lights}
          styles={styles}
          save={saveQuiet}
          reload={loadLights}
          onSaved={(q) => setLights({...lights, ...q})}
          after={() => (
            <p className={local.calm}>
              <LockIcon open={false} size={15} />
              <span>{tr('The emergency stop and the notice before a scheduled start shine as usual in the quiet time too.')}</span>
            </p>
          )}
        >
          {(q, set) => (
            <>
              <QuietChoice
                label={tr('Light then')}
                value={q.effect}
                choices={[
                  ['dim', tr('Dimmed')],
                  ['off', tr('Off')],
                ]}
                onChange={(effect: Quiet['effect']) => set({effect})}
              />
              {q.effect === 'dim' && (
                <QuietRow label={tr('Brightness')}>
                  <label className={styles.field}>
                    {tr('{n} % of the usual brightness', {n: q.brightness})}
                    <input className={local.range} type="range" min={1} max={100} value={q.brightness} onChange={(e) => set({brightness: Number(e.target.value)})} />
                  </label>
                </QuietRow>
              )}
            </>
          )}
        </QuietFields>
      )}
      <div className={local.listHead}>
        <h2>{tr('By state')}</h2>
        <p className={local.small}>{tr('{n} LEDs. Tap a state, change it, try it on the mower, then save.', {n: lights.leds})}</p>
      </div>
      <div className={local.list}>
        {states.map((s) => {
          const e = effectOf(s);
          const shown = open === s;
          return (
            <div key={s} className={local.item} data-light={s}>
              <button type="button" className={local.itemSum} aria-expanded={shown} onClick={() => setOpen(shown ? null : s)}>
                <Strip e={e} />
                <span className={local.itemName}>
                  <b>{named(STATE_NAMES, s)}</b>
                  <span>{effectLine(e)}</span>
                </span>
                {changed(s) && <span className={local.badge}>{tr('not saved')}</span>}
                <span className={local.chev}>
                  <ChevronIcon size={16} />
                </span>
              </button>
              {shown && (
                <div className={local.editor}>
                  <div className={local.preview}>
                    <Strip e={e} big />
                    <button type="button" className={local.pill} disabled={busy} onClick={() => void preview(s)}>
                      <BulbIcon size={16} />
                      {tr('Show on the mower')}
                    </button>
                  </div>
                  {note?.state === s && <p className={note.error ? `${styles.error} ${local.flat}` : styles.dim}>{note.text}</p>}
                  <EffectFields value={e} lights={lights} styles={styles} onChange={(v) => setDraft({...draft, [s]: v})} />
                  <div className={local.actions}>
                    {changed(s) ? (
                      <>
                        <button type="button" className={local.save} disabled={busy} onClick={() => void save(s, e, tr('Saved on the mower.'))}>
                          {tr('Save')}
                        </button>
                        <button type="button" className={local.link} disabled={busy} onClick={() => setDraft({...draft, [s]: lights.profile[s]})}>
                          {tr('Discard')}
                        </button>
                      </>
                    ) : (
                      custom(s) && (
                        <button type="button" className={`${local.link} ${local.right}`} disabled={busy} onClick={() => void save(s, lights.defaults[s], tr('Back to the default.'))}>
                          {tr('Back to default')}
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        <div className={local.item}>
          <div className={local.itemSum}>
            <Strip e={sos} />
            <span className={local.itemName}>
              <b>{tr('Emergency stop')}</b>
              <span>{tr('{effect} · the same on every mower', {effect: effectLine(sos)})}</span>
            </span>
            <span className={local.lock}>
              <LockIcon open={false} size={16} />
            </span>
          </div>
        </div>
      </div>
      <div className={local.foot}>
        <button type="button" className={local.link} disabled={busy} onClick={() => confirm('reset', () => void reset())}>
          {sure === 'reset' ? tr('Really reset all states?') : tr('All states back to default')}
        </button>
        {note && !note.state && <p className={note.error ? `${styles.error} ${local.flat}` : styles.dim}>{note.text}</p>}
      </div>
    </>
  );
}
