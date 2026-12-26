'use client';

import {useIdle} from '@/hooks/useMowerState';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useSure} from '@/hooks/useSure';
import {tr, useLang} from '@/lib/i18n';
import {ABOUT_CORRECTIONS, deleteNtrip, loadNtrip, loginDropped, type NtripAccess, ntripForm, type NtripForm, ntripProblem, saveNtrip, withoutLogin} from '@/lib/ntrip';
import {RPC} from '@/lib/openmower';
import {answerError} from '@/lib/rpcText';
import {useEffect, useState} from 'react';
import local from './LightSettings.module.css';
import {NtripMountpoints} from './NtripMountpoints';

// the access to the caster, shown without user and password
export function NtripSettings({styles}: {styles: Record<string, string>}) {
  useLang();
  const methods = useRpcMethods();
  const idle = useIdle();
  const {sure, confirm} = useSure();
  // undefined: loading, null: it didn't answer
  const [access, setAccess] = useState<NtripAccess | null>();
  // the open form, user and password in it only until it is sent or closed
  const [form, setForm] = useState<NtripForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{text: string; error?: boolean} | null>(null);
  useEffect(() => {
    let stop = false;
    loadNtrip().then(
      (a) => !stop && setAccess(a),
      () => !stop && setAccess(null),
    );
    return () => {
      stop = true;
    };
  }, []);
  if (access === undefined) return <p className={styles.dim}>{tr('loading…')}</p>;
  if (access === null) return <p className={styles.error}>{tr('The mower did not answer.')}</p>;

  const canSet = !!methods?.has(RPC.ntripSet);
  const canDelete = !!methods?.has(RPC.ntripDelete);
  const edit = (f: NtripForm | null) => {
    setForm(f);
    setNote(null);
  };
  // the access the mower keeps after a save or a delete; clean takes the login just typed out of an error
  const apply = async (call: () => Promise<NtripAccess>, done?: string, clean = (text: string) => text) => {
    setBusy(true);
    setNote(null);
    try {
      setAccess(await call());
      setForm(null);
      if (done) setNote({text: done});
    } catch (e) {
      setNote({text: clean(answerError(e)), error: true});
    } finally {
      setBusy(false);
    }
  };
  const save = (f: NtripForm) => {
    const problem = ntripProblem(f);
    if (problem) return setNote({text: tr(problem), error: true});
    return apply(() => saveNtrip(f, access), tr('Saved on the mower.'), (text) => withoutLogin(text, f));
  };
  const remove = () => void apply(deleteNtrip);
  const login = access.has_user
    ? access.has_password
      ? tr('user and password are set')
      : tr('user is set, no password')
    : access.has_password
      ? tr('password is set, no user')
      : tr('no user, no password');
  const set = (change: Partial<NtripForm>) => setForm((f) => f && {...f, ...change});

  return (
    <section className={styles.card}>
      <p className={styles.dim}>
        {tr(ABOUT_CORRECTIONS)}
      </p>
      {access.error && <p className={styles.error}>{tr('The mower cannot use the stored access: {error}', {error: access.error})}</p>}
      {!access.configured ? (
        <p data-ntrip="none">{tr('No access stored. Without corrections the mower gets no RTK fix.')}</p>
      ) : (
        <p className={styles.dim} data-ntrip="stored">
          {tr('Caster: {host}, port {port}', {host: access.host ?? '–', port: access.port ?? '–'})}
          <br />
          {tr('Mountpoint: {name}', {name: access.mountpoint ?? '–'})}
          <br />
          {tr('NTRIP version {n}', {n: access.version ?? '–'})}
          <br />
          {tr('Login: {what}', {what: login})}
        </p>
      )}
      {!canSet && <p className={styles.dim}>{tr("The access is set on the mower itself, this mower doesn't accept it from the app.")}</p>}
      {(canSet || (canDelete && access.configured)) && !idle && <p className={styles.dim}>{tr('Only possible while the mower is idle.')}</p>}
      {form && (
        <>
          <label className={styles.field}>
            {tr('Host of the caster')}
            <input value={form.host} placeholder="caster.example" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => set({host: e.target.value})} />
          </label>
          <label className={styles.field}>
            {tr('Port')}
            <input value={form.port} inputMode="numeric" onChange={(e) => set({port: e.target.value})} />
          </label>
          <label className={styles.field}>
            {tr('Mountpoint')}
            <input value={form.mountpoint} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => set({mountpoint: e.target.value})} />
          </label>
          {methods?.has(RPC.ntripMountpoints) && (
            <NtripMountpoints key={`${form.host}:${form.port}`} form={form} onPick={(mountpoint) => set({mountpoint})} styles={styles} />
          )}
          <div className={styles.segment}>
            <span>{tr('NTRIP version')}</span>
            {([2, 1] as const).map((v) => (
              <button key={v} type="button" className={form.version === v ? styles.segmentOn : undefined} aria-pressed={form.version === v} onClick={() => set({version: v})}>
                {v}
              </button>
            ))}
          </div>
          <p className={styles.dim}>{tr('Version 2 fits nearly every service. Use 1 only if yours requires it.')}</p>
          <label className={styles.field}>
            {tr('User')}
            <input
              name="ntrip-user"
              value={form.user}
              placeholder={access.has_user ? tr('set, stays if left empty') : ''}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => set({user: e.target.value})}
            />
          </label>
          <label className={styles.field}>
            {tr('Password')}
            <input
              name="ntrip-password"
              type="password"
              value={form.password}
              placeholder={access.has_password ? tr('set, stays if left empty') : ''}
              autoComplete="new-password"
              onChange={(e) => set({password: e.target.value})}
            />
          </label>
          <p className={styles.dim}>{tr('User and password only go to the mower. It never shows them again, the app does not keep them.')}</p>
          {loginDropped(access, form) && (
            <p className={styles.error}>{tr('The stored login only applies to the host and port it was saved with: enter user and password again. If you leave them empty, the caster is used without a login.')}</p>
          )}
        </>
      )}
      <div className={local.soundButtons}>
        {form ? (
          <>
            <button type="button" className={styles.pillButton} disabled={busy || !idle} onClick={() => void save(form)}>
              {tr('Save')}
            </button>
            <button
              type="button"
              className={styles.pillButton}
              disabled={busy}
              onClick={() => edit(null)}
            >
              {tr('Cancel')}
            </button>
          </>
        ) : (
          <>
            {canSet && (
              <button
                type="button"
                className={styles.pillButton}
                disabled={busy || !idle}
                onClick={() => edit(ntripForm(access))}
              >
                {access.configured ? tr('Change') : tr('Set up')}
              </button>
            )}
            {canDelete && access.configured && (
              <button type="button" className={styles.pillButton} disabled={busy || !idle} onClick={() => confirm('delete', remove)}>
                {sure === 'delete' ? tr('Really delete the access?') : tr('Delete')}
              </button>
            )}
          </>
        )}
      </div>
      {note && <p className={note.error ? styles.error : styles.dim}>{note.text}</p>}
    </section>
  );
}
