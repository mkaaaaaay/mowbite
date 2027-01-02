'use client';

import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useSure} from '@/hooks/useSure';
import {clock} from '@/lib/dates';
import {fmt, tr, useLang} from '@/lib/i18n';
import {RPC} from '@/lib/openmower';
import {RpcError} from '@/lib/rpc';
import {answerError} from '@/lib/rpcText';
import {
  deleteSound,
  HELD_MS,
  lastSpeaker,
  leftHeld,
  listenSpeaker,
  loadSounds,
  noSpeaker,
  playSound,
  saveSoundQuiet,
  saveSpeaker,
  soundVolumes,
  SITUATION_NAMES,
  stopSound,
  testSound,
  uploadSound,
  type BoardSounds,
  type SoundQuiet,
  type Sounds,
  type Speaker,
} from '@/lib/sound';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {heardQuiet, QuietChoice, QuietFields, QuietHint, QuietRow, useQuiet, Warn} from './QuietTime';
import local from './LightSettings.module.css';

// one the app doesn't know readable
const named = (key: string) => (SITUATION_NAMES[key] ? tr(SITUATION_NAMES[key]) : key.replace(/_/g, ' ').toLowerCase());
// where a sound came from, as file.source names it
const FROM: Record<string, string> = {vendor: 'from the manufacturer', os: 'from MowBite OS', upload: 'your own'};

// the hint of the group: a speaker not answered or none fitted, else the quiet time
export function SoundHint() {
  const speaker = useSyncExternalStore(listenSpeaker, lastSpeaker, () => undefined);
  if (speaker === 'unset') return tr('Speaker: not answered yet');
  if (speaker === 'absent') return tr('No speaker fitted');
  return <QuietHint kind="sound" plain={tr('Volume, listen to each sound')} />;
}

// whether the owner fitted a speaker: asked first, a yes goes through one step with the warning and the test tone. Before
// api 92 (no board) the answer can't be taken back, a yes turns the board's own sounds off for good there
function SpeakerCard({
  speaker,
  board,
  quietNow,
  styles,
  onSaved,
}: {
  speaker: Speaker;
  board: BoardSounds | null | undefined;
  quietNow: boolean;
  styles: Record<string, string>;
  onSaved: (r: Pick<Sounds, 'speaker' | 'board_sounds'>) => void;
}) {
  const [step, setStep] = useState<'ask' | 'yes'>('ask');
  const {sure, confirm} = useSure();
  // an OS from api 92 gives the board's sounds back on a no (board null: nothing of the board to say)
  const giveBack = board !== undefined;
  // a card that opened as present wasn't just saved
  const [opened] = useState(speaker);
  const justSaved = opened !== 'present';
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{text: string; error?: boolean} | null>(null);
  const test = () =>
    void testSound().then(
      (r) => setNote({text: tr('The test tone played at {n} % volume. If you heard nothing, check that the speaker is plugged into the board.', {n: r.volume})}),
      (e) => setNote({text: answerError(e), error: true}),
    );
  const save = (present: boolean) => {
    setBusy(true);
    setNote(null);
    saveSpeaker(present)
      .then(
        (r) => {
          setStep('ask');
          onSaved(r);
        },
        (e) => setNote({text: answerError(e), error: true}),
      )
      .finally(() => setBusy(false));
  };
  const quietLine = quietNow && <p className={local.small}>{tr("It's quiet time. The test tone plays anyway, as loud as usual.")}</p>;
  const shown = note && <p className={note.error ? styles.error : styles.dim}>{note.text}</p>;

  if (speaker === 'present')
    return (
      <section className={styles.card} data-speaker="present">
        <h2>{tr('Speaker')}</h2>
        <p className={styles.dim}>
          {justSaved
            ? tr("Saved. The mower now copies the sounds to the speaker, only while it stands still with the blade off. Until then Listen says that a sound isn't ready.")
            : tr('Speaker fitted. MowBite OS plays the sounds through it.')}
        </p>
        <div className={local.soundButtons}>
          <button type="button" className={styles.pillButton} onClick={test}>
            {tr('Play the test tone')}
          </button>
        </div>
        {quietLine}
        {shown}
        {giveBack && (
          <button type="button" className={styles.linkButton} data-flat disabled={busy} onClick={() => confirm('off', () => save(false))} data-speaker-off>
            {sure === 'off' ? tr('Really save: no speaker?') : tr('The mower no longer has a speaker')}
          </button>
        )}
      </section>
    );
  if (step === 'yes')
    return (
      <section className={styles.card} data-speaker="yes">
        <h2>{tr('Speaker fitted')}</h2>
        {board !== null && (
          <Warn>
            {tr("With a speaker, MowBite OS plays all sounds and turns off the board's own sounds.")}{' '}
            {giveBack
              ? tr('They come back if you say later that there is no speaker.')
              : tr('They stay off, and you can only change this answer after a later update of MowBite OS.')}
          </Warn>
        )}
        <p className={local.small}>
          {tr('Not sure it works? Play the test tone first.')}{' '}
          <button type="button" className={styles.linkButton} data-flat onClick={test}>
            {tr('Play the test tone')}
          </button>
        </p>
        {quietLine}
        {shown}
        <div className={local.soundButtons}>
          <button type="button" className={styles.pillButton} data-primary disabled={busy} onClick={() => save(true)}>
            {tr('Save: speaker fitted')}
          </button>
          <button
            type="button"
            className={styles.linkButton}
            data-flat
            disabled={busy}
            onClick={() => {
              setStep('ask');
              setNote(null);
            }}
          >
            {tr('Cancel')}
          </button>
        </div>
      </section>
    );
  return (
    <section className={styles.card} data-speaker={speaker}>
      {speaker === 'unset' ? (
        <>
          <h2>{tr('Have you fitted a speaker?')}</h2>
          <p className={styles.dim}>{tr('Until you answer, MowBite OS plays no sounds.')}</p>
          <div className={local.soundButtons}>
            <button type="button" className={styles.pillButton} disabled={busy} onClick={() => setStep('yes')}>
              {tr('Yes')}
            </button>
            <button type="button" className={styles.pillButton} disabled={busy} onClick={() => save(false)}>
              {tr('No')}
            </button>
          </div>
        </>
      ) : (
        <>
          <h2>{tr('Speaker')}</h2>
          <p className={styles.dim}>{tr('No speaker fitted, so MowBite OS plays no sounds.')}</p>
          {board === 'pending' && <p className={styles.dim}>{tr("The board's own sounds come back as soon as the mower stands still with the blade off.")}</p>}
          <div className={local.soundButtons}>
            <button type="button" className={styles.pillButton} onClick={() => setStep('yes')}>
              {tr('I fitted a speaker')}
            </button>
          </div>
        </>
      )}
      {shown}
    </section>
  );
}

// a volume as a slider: the mower writes each to its storage, so it's sent once let go or left, only if it changed, and
// goes back to the value before when turned down (a new value from the mower comes as a new key)
function VolumeRange({
  label,
  value,
  send,
  hint,
  styles,
}: {
  label: (n: number) => string;
  value: number;
  send: (n: number) => Promise<unknown>;
  hint?: (n: number) => React.ReactNode;
  styles: Record<string, string>;
}) {
  const [n, setN] = useState(value);
  const sent = useRef(value);
  const go = () => {
    if (n === sent.current) return;
    sent.current = n;
    send(n).catch(() => {
      setN(value);
      sent.current = value;
    });
  };
  return (
    <>
      <label className={styles.field}>
        {label(n)}
        <input
          className={local.range}
          type="range"
          min={0}
          max={100}
          value={n}
          onChange={(e) => setN(Number(e.target.value))}
          onPointerUp={go}
          onKeyUp={go}
          onBlur={go}
        />
      </label>
      {hint?.(n)}
    </>
  );
}

// the sounds of a mower with MowBite OS: each situation to listen to and to give an own sound, one volume for all
export function SoundSettings({styles}: {styles: Record<string, string>}) {
  useLang();
  const methods = useRpcMethods();
  // the lights' quiet time, its hours to take over
  const lightQuiet = useQuiet('light')?.quiet;
  const {sure, confirm} = useSure();
  // undefined: loading, null: it didn't answer
  const [sounds, setSounds] = useState<Sounds | null>();
  // the volume for talking, undefined: the mower has none of its own
  const [talk, setTalk] = useState<number>();
  const [note, setNote] = useState<{situation?: string; text: string; error?: boolean} | null>(null);
  // one upload at a time: its situation and how far it got
  const [busy, setBusy] = useState<{situation: string; text: string} | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const target = useRef('');
  // until when an own upload that broke off keeps the mower busy
  const held = useRef(0);
  useEffect(() => {
    let stop = false;
    loadSounds().then(
      (s) => {
        heardQuiet('sound', s);
        if (stop) return;
        setSounds(s);
      },
      () => !stop && setSounds(null),
    );
    soundVolumes().then((v) => !stop && setTalk(v.talk), () => undefined);
    return () => {
      stop = true;
    };
  }, []);
  if (sounds === undefined) return <p className={styles.dim}>{tr('loading…')}</p>;
  if (sounds === null) return <p className={styles.error}>{tr('The mower did not answer.')}</p>;

  const sendVolumes = (set: {volume?: number; talk?: number}) =>
    soundVolumes(set).then(
      (r) => {
        setSounds((s) => (s ? {...s, volume: r.volume} : s));
        setTalk(r.talk);
        setNote(null);
      },
      (e) => {
        setNote({text: answerError(e), error: true});
        throw e;
      },
    );
  const upload = async (situation: string, file: File) => {
    setNote(null);
    setBusy({situation, text: ''});
    let partsOut = false;
    try {
      const r = await uploadSound(situation, file, (part, parts) => {
        partsOut = true;
        setBusy({situation, text: part < parts - 1 ? tr('Uploading part {n} of {m}…', {n: part + 1, m: parts}) : tr('The mower checks the sound…')});
      });
      setNote({situation, text: tr('Uploaded, {n} s.', {n: fmt(r.duration_s, 1)})});
    } catch (e) {
      if (partsOut && leftHeld(e)) held.current = Date.now() + HELD_MS;
      const wait = e instanceof RpcError && e.data?.reason === 'BUSY' && held.current > Date.now();
      const until = tr('The interrupted upload keeps the mower busy until {time} at the latest. You can upload the same file for the same situation right away.', {
        time: clock(held.current / 1000),
      });
      setNote({situation, text: wait ? `${answerError(e)} ${until}` : answerError(e), error: true});
    } finally {
      // also after one that broke off, the mower may have taken it
      await loadSounds().then(setSounds, () => undefined);
      setBusy(null);
    }
  };
  const remove = (situation: string) =>
    deleteSound(situation).then(
      (r) => {
        setSounds((s) => s && {...s, situations: s.situations.map((x) => (x.name === situation ? {...x, file: r.file} : x))});
        setNote(null);
      },
      (e) => setNote({situation, text: answerError(e), error: true}),
    );
  const play = (situation: string) =>
    playSound(situation).then(
      (r) => setNote({situation, text: tr('Plays on the mower ({n} s).', {n: fmt(r.seconds, 0)})}),
      (e) => setNote({situation, text: answerError(e), error: true}),
    );

  // without a confirmed speaker MowBite OS plays nothing: no situations, and from api 92 no quiet time (before, the login
  // is refused in it)
  const silent = noSpeaker(sounds.speaker);

  return (
    <>
      {sounds.speaker && (
        <SpeakerCard
          speaker={sounds.speaker}
          board={sounds.board_sounds}
          quietNow={!!sounds.quiet_now}
          styles={styles}
          onSaved={(r) => setSounds((s) => (s ? {...s, ...r} : s))}
        />
      )}
      <section className={styles.card}>
        <VolumeRange
          key={sounds.volume}
          label={(n) => tr('Volume {n} %', {n})}
          value={sounds.volume}
          send={(volume) => sendVolumes({volume})}
          hint={(n) => n === 0 && <p className={styles.dim}>{tr('Silent: the mower plays nothing, not even for an emergency stop.')}</p>}
          styles={styles}
        />
        {talk !== undefined && <VolumeRange key={talk} label={(n) => tr('Talk volume {n} %', {n})} value={talk} send={(talk) => sendVolumes({talk})} styles={styles} />}
        <button type="button" className={styles.linkButton} data-flat onClick={() => stopSound().catch((e) => setNote({text: answerError(e), error: true}))}>
          {tr('Stop the sound')}
        </button>
        {note && !note.situation && <p className={note.error ? styles.error : styles.dim}>{note.text}</p>}
      </section>
      {sounds.quiet && !(silent && sounds.board_sounds !== undefined) && (
        <QuietFields
          id="sounds-quiet"
          kind="sound"
          status={sounds}
          styles={styles}
          save={saveSoundQuiet}
          reload={loadSounds}
          onSaved={(q) => setSounds((s) => (s ? {...s, ...q} : s))}
          sameAs={lightQuiet}
          after={(q, set) => (
            <>
              <QuietChoice
                label={tr('Warnings')}
                value={q.warnings}
                choices={[
                  ['keep', tr('As loud as usual')],
                  ['quiet', tr('Like the other sounds')],
                ]}
                onChange={(warnings: SoundQuiet['warnings']) => set({warnings})}
              />
              {q.warnings === 'keep' ? (
                <p className={local.small}>{tr('The emergency stop sound and the announcement before a scheduled start stay as loud as usual.')}</p>
              ) : (
                <Warn>
                  {tr(
                    q.effect === 'mute'
                      ? "Then you won't hear the emergency stop sound and the start announcement either. As loud as usual is safer."
                      : 'Then the emergency stop sound and the start announcement are quieter too. As loud as usual is safer.',
                  )}
                </Warn>
              )}
            </>
          )}
        >
          {(q, set) => (
            <>
              <QuietChoice
                label={tr('Sound then')}
                value={q.effect}
                choices={[
                  ['quieter', tr('Quieter')],
                  ['mute', tr('Silent')],
                ]}
                onChange={(effect: SoundQuiet['effect']) => set({effect})}
              />
              {q.effect === 'quieter' && (
                <QuietRow label={tr('Volume')}>
                  <label className={styles.field}>
                    {tr('{n} % of the usual volume', {n: q.volume})}
                    <input className={local.range} type="range" min={1} max={100} value={q.volume} onChange={(e) => set({volume: Number(e.target.value)})} />
                  </label>
                </QuietRow>
              )}
            </>
          )}
        </QuietFields>
      )}
      <input
        ref={picker}
        type="file"
        accept="audio/mpeg,.mp3"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(target.current, file);
        }}
      />
      {!silent && sounds.situations.map((s) => (
        <section key={s.name} className={styles.card} data-sound={s.name}>
          <h2>{named(s.name)}</h2>
          <p className={styles.dim}>
            {s.file
              ? tr('{n} s, {from}', {n: fmt(s.file.seconds, 1), from: tr(FROM[s.file.source] ?? FROM.vendor)})
              : tr('No sound')}
          </p>
          <div className={local.soundButtons}>
            {s.file && (
              <button type="button" className={styles.pillButton} onClick={() => void play(s.name)}>
                {tr('Listen')}
              </button>
            )}
            {methods?.has(RPC.soundUpload) && (
              <button
                type="button"
                className={styles.pillButton}
                disabled={!!busy}
                onClick={() => {
                  target.current = s.name;
                  picker.current?.click();
                }}
              >
                {tr('Choose your own sound')}
              </button>
            )}
            {s.file?.source === 'upload' && methods?.has(RPC.soundDelete) && (
              <button type="button" className={styles.linkButton} data-flat disabled={!!busy} onClick={() => confirm(s.name, () => void remove(s.name))}>
                {sure === s.name ? tr('Really delete your own sound?') : tr('Original sound')}
              </button>
            )}
          </div>
          {busy?.situation === s.name && busy.text && <p className={styles.dim}>{busy.text}</p>}
          {note?.situation === s.name && <p className={note.error ? styles.error : styles.dim}>{note.text}</p>}
        </section>
      ))}
    </>
  );
}
