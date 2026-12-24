'use client';

import type {NotifyField, NotifyPlace, Run, Said, useNotifyFields} from '@/hooks/useNotifyFields';
import {useSure} from '@/hooks/useSure';
import {fieldsLeft, leadsAway} from '@/lib/fieldsLeft';
import {tr} from '@/lib/i18n';
import {DEFAULT_SERVER, type NotifyConfig} from '@/lib/notify';
import {bareUrl} from '@/lib/text';
import local from './NotifySettings.module.css';
import {TopicState} from './NotifyTopic';

type Styles = Record<string, string>;

const LANGS = [
  ['de', 'Deutsch'],
  ['en', 'English'],
] as const;

// no capital and no correction by the keyboard
const AS_TYPED = {autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false};

// what went wrong, or that it's saved, right where it was changed
export function SaidLine({said, styles}: {said?: Said; styles: Styles}) {
  if (said?.error)
    return (
      <p role="alert" className={styles.error}>
        {said.error}
      </p>
    );
  return said?.done ? <p className={styles.dim}>{said.done}</p> : null;
}

// one of a few, the one the mower has marked
export function ChoiceRow<K extends 'emergencyWait' | 'remind' | 'lang'>({
  at,
  options,
  config,
  said,
  run,
  styles,
}: {
  at: K;
  options: readonly (readonly [NotifyConfig[K], string])[];
  config: NotifyConfig;
  said: Partial<Record<NotifyPlace, Said>>;
  run: Run;
  styles: Styles;
}) {
  return (
    <>
      <div className={styles.segment}>
        {options.map(([value, label]) => (
          <button key={value} className={config[at] === value ? styles.segmentOn : undefined} onClick={() => void run(at, () => ({[at]: value}), true)}>
            {label}
          </button>
        ))}
      </div>
      <SaidLine said={said[at]} styles={styles} />
    </>
  );
}

// the settings of the messages seldom touched. with the login set the topic, its server and the token only after the
// password
export function NotifyFields({
  config,
  fields,
  said,
  run,
  show,
  styles,
}: {
  config: NotifyConfig;
  fields: ReturnType<typeof useNotifyFields>;
  said: Partial<Record<NotifyPlace, Said>>;
  run: Run;
  show: () => void;
  styles: Styles;
}) {
  const {typed, type, leave} = fields;
  const {sure, confirm} = useSure();
  // the password isn't asked for once they're out of sight
  const left = (save: (ask: boolean) => void) => (e: React.FocusEvent<HTMLElement>) => {
    if (fieldsLeft(e)) save(!leadsAway(e.relatedTarget));
  };
  const field = (at: NotifyField, label: string, value: string, props: React.ComponentProps<'input'>) => (
    <div className={local.field}>
      <label className={styles.field}>
        {label}
        <input
          enterKeyHint="done"
          {...props}
          value={typed[at] ?? value}
          aria-invalid={!!said[at]?.error}
          onChange={(e) => type(at, e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </label>
      <SaidLine said={said[at]} styles={styles} />
    </div>
  );
  // a token is only kept for the server it was given for
  const keepsToken = config.hasToken && bareUrl(typed.server ?? config.server) === bareUrl(config.server);

  return (
    <>
      <div onBlur={left(leave.name)}>
        {field('name', tr('Name in the messages'), config.name, {maxLength: 40, placeholder: tr('The mower')})}
      </div>
      <span className={local.label}>{tr('Language of the messages')}</span>
      <ChoiceRow at="lang" options={LANGS} config={config} said={said} run={run} styles={styles} />
      {config.hidden ? (
        <TopicState set={config.hidden.topic} show={show} styles={styles} />
      ) : (
        <>
          <div onBlur={left(leave.topic)}>{field('topic', tr('Topic'), config.topic, {...AS_TYPED, placeholder: tr('empty: no messages')})}</div>
          <div className={local.access} onBlur={left(leave.access)}>
            {field('server', tr('ntfy server'), config.server, {...AS_TYPED, inputMode: 'url', placeholder: DEFAULT_SERVER})}
            {field('token', tr('Access token (optional)'), '', {
              ...AS_TYPED,
              type: 'password',
              autoComplete: 'off',
              placeholder: keepsToken ? tr('saved, leave empty to keep it') : tr('only for a server that needs one'),
            })}
          </div>
          {fields.dropped && (
            <p role="status" className={local.info}>
              {tr('New server: the saved token was removed. If the new server needs one, enter it here.')}
            </p>
          )}
          {config.hasToken && (
            <button className={[styles.pillButton, local.start].join(' ')} onClick={() => confirm('token', () => void run('token', () => ({token: '-'}), false))}>
              {sure === 'token' ? tr('Tap again to remove') : tr('Remove the saved token')}
            </button>
          )}
        </>
      )}
    </>
  );
}
