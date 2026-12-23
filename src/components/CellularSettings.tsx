'use client';

import {useGroupOpen} from '@/hooks/useGroupOpen';
import {useSure} from '@/hooks/useSure';
import {
  addEsim,
  apnOk,
  cellularHint,
  confirmationOk,
  dataText,
  esimOp,
  limitOk,
  loadEsims,
  parseLpa,
  profileNameOk,
  renameEsim,
  restartModem,
  setCellular,
  signalQuality,
  useCellular,
  useCellularUnread,
  type CellJob,
  type CellMode,
  type CellOp,
  type CellSwitch,
  type Cellular,
  type EsimProfile,
  type NtripWay,
} from '@/lib/cellular';
import {monthName} from '@/lib/dates';
import {reasonSentence} from '@/lib/events';
import {hostError} from '@/lib/hostOs';
import {tr, useLang} from '@/lib/i18n';
import {isApp} from '@/lib/native';
import {hasCamera, readQrFrame, readQrPicture} from '@/lib/qr';
import Link from 'next/link';
import {useEffect, useRef, useState} from 'react';
import shared from './AutoUpdate.module.css';
import {EyeIcon} from './icons';
import {Sheet} from './setup/Sheet';
import local from './CellularSettings.module.css';
import sheet from './setup/Sheet.module.css';

const MODES: [CellMode, string][] = [
  ['off', 'Off'],
  ['no_wifi', 'Only without Wi-Fi'],
  ['always', 'Always'],
];
const NTRIP: [NtripWay, string][] = [
  ['wifi', 'Wi-Fi'],
  ['cellular', 'Mobile data'],
  ['auto', 'Automatic'],
];
const STATE: Record<Exclude<Cellular['state'], 'data' | 'registered'>, string> = {
  off: 'Mobile data is off.',
  searching: 'Searching for a network…',
  fault: 'The modem has a fault.',
};
const QUALITY = {good: 'good', fair: 'fair', weak: 'weak'};
// what may go over the modem besides the rest (api 98), each with why it's off from the start
const SWITCHES: [CellSwitch, string, string][] = [
  ['updates_cellular', 'Download updates over mobile data', "While it's off, updates wait for Wi-Fi to save data."],
  ['live_cellular', 'Live view over mobile data', "It uses a lot of data. During an alarm you see the picture even while it's off."],
  ['roaming', 'Mobile data abroad (roaming)', 'Your provider may charge extra for it.'],
];
// a job while it runs and when it failed, by what it does
const JOB: Record<CellOp, [string, string]> = {
  list: ['Reading the profiles…', "Couldn't read the profiles."],
  add: ['Downloading the profile… Keep the mower on.', "The download didn't work. If it fails again, ask your provider whether the code is still valid."],
  enable: ['Switching the profile, the modem restarts…', "Couldn't switch the profile."],
  disable: ['Turning the profile off…', "Couldn't turn the profile off."],
  delete: ['Deleting the profile…', "Couldn't delete the profile."],
  rename: ['Saving the name…', "Couldn't save the name."],
  restart: ['Restarting the modem…', "The modem didn't restart."],
};
// the card a job shows in
const ESIM_JOBS: CellOp[] = ['list', 'add', 'enable', 'disable', 'delete', 'rename'];
const AT_REST = 'Changes only while the mower stands and does nothing.';

// a call of a card: locked while it runs, the host's refusal in words
export function useGo() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = (call: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    call()
      .catch((e) => setError(hostError(e)))
      .finally(() => setBusy(false));
  };
  return {busy, error, setError, go};
}

export const ErrorLine = ({error}: {error: string | null}) =>
  error && (
    <p className={shared.warn} role="alert">
      {error}
    </p>
  );

// one of a few, its parts the same width
export function Choice<T extends string>({label, bare, options, value, locked, pick, styles}: {
  label: string;
  // the label only for screen readers, where the card's title says it
  bare?: boolean;
  options: [T, string][];
  value: T | undefined;
  locked: boolean;
  pick: (v: T) => void;
  styles: Record<string, string>;
}) {
  return (
    <>
      {!bare && <span className={styles.dim}>{tr(label)}</span>}
      <div className={[styles.segment, local.even].join(' ')} role="group" aria-label={tr(label)}>
        {options.map(([v, name]) => (
          <button key={v} className={value === v ? styles.segmentOn : undefined} disabled={locked} onClick={() => pick(v)}>
            {tr(name)}
          </button>
        ))}
      </div>
    </>
  );
}

// the job of a card in words (esim: of the profiles' card), with the OS's message under a failed one. added: a
// download seen running here
function JobLine({job, esim, added, styles}: {job: CellJob | null | undefined; esim: boolean; added?: boolean; styles: Record<string, string>}) {
  if (!job || ESIM_JOBS.includes(job.op) !== esim) return null;
  if (job.state === 'done') return job.op === 'add' && added ? <p className={styles.dim}>{tr('Profile downloaded. Use it to go online with it.')}</p> : null;
  const [running, failed] = JOB[job.op];
  if (job.state === 'running') return <p className={styles.dim} data-cell-job="running">{tr(running)}</p>;
  return (
    <p className={shared.warn} data-cell-job="failed">
      {tr(failed)}
      {job.reason ? (
        <span className={local.told}>{reasonSentence(job.reason, 'UPDATE_REFUSED')}</span>
      ) : (
        job.message && <span className={local.told}>{job.message}</span>
      )}
    </p>
  );
}

// the state under the group's title
export function CellularHint() {
  useLang();
  return <>{cellularHint(useCellular())}</>;
}

// The modem of a mower with MowBite OS and its eSIM profiles, where the host lists host.cellular_get
export function CellularSettings({styles}: {styles: Record<string, string>}) {
  useLang();
  const c = useCellular();
  const unread = useCellularUnread();
  // nothing known yet: that it is asked for, or why the mower didn't say
  if (!c) return unread ? <ErrorLine error={hostError(unread)} /> : <p className={styles.dim}>{tr('Asking the mower…')}</p>;
  return (
    <>
      <Connection c={c} styles={styles} />
      <Esims c={c} styles={styles} />
      <p className={styles.dim}>
        <Link href="/settings/#notify">{tr('Who gets an SMS is set under Notifications.')}</Link>
      </p>
    </>
  );
}

function Connection({c, styles}: {c: Cellular; styles: Record<string, string>}) {
  const {busy, error, go} = useGo();
  const [limit, setLimit] = useState(c.usage?.limit_mb == null ? '' : String(c.usage.limit_mb));
  const [apn, setApn] = useState(c.apn ?? '');
  const running = c.job?.state === 'running';
  const locked = busy || running;
  const quality = signalQuality(c.signal);
  const strength = c.signal?.rsrp ?? c.signal?.rssi;
  const usage = c.usage;
  const limitMb = limit.trim() === '' ? null : Number(limit);

  return (
    <section className={styles.card} data-cellular={c.state}>
      <strong>{tr('Connection')}</strong>
      <p>
        {c.state === 'data'
          ? tr('Connected to {operator} ({tech})', {operator: c.operator ?? '?', tech: c.tech ?? '?'})
          : c.state === 'registered'
          ? tr('On {operator}, no data yet', {operator: c.operator ?? '?'})
          : tr(STATE[c.state])}
      </p>
      {(c.state === 'fault' || c.state === 'off') && c.message && <p className={local.told}>{c.message}</p>}
      {c.state === 'fault' && (
        <button className={styles.pillButton} disabled={locked} onClick={() => go(restartModem)} data-cell-restart-fault>
          {tr('Restart the modem')}
        </button>
      )}
      {c.state !== 'off' && (
        <p className={styles.dim}>
          {quality && strength != null
            ? tr('Signal {quality} ({rsrp} dBm)', {quality: tr(QUALITY[quality]), rsrp: String(Math.round(strength)).replace('-', '\u2212')})
            : tr('No signal measured.')}
        </p>
      )}
      {c.route !== undefined && <p className={styles.dim}>{c.route ? tr('Data go over mobile data right now.') : tr('Data go over Wi-Fi right now.')}</p>}
      {usage && (
        <p className={usage.over ? shared.warn : styles.dim}>
          {usage.over
            ? tr('Data limit used up: until next month, or until you raise the limit, mobile data is blocked, correction data included (SMS still go out).')
            : usage.limit_mb != null
            ? tr('{used} of {limit} used in {month}', {used: dataText(usage.rx + usage.tx), limit: dataText(usage.limit_mb * 1e6), month: monthName(usage.month)})
            : tr('{used} used in {month}', {used: dataText(usage.rx + usage.tx), month: monthName(usage.month)})}
        </p>
      )}

      <Choice label="Use mobile data" options={MODES} value={c.mode} locked={locked} pick={(mode) => go(() => setCellular({mode}))} styles={styles} />
      <p className={styles.dim}>
        {tr(
          'Only without Wi-Fi: the mower goes online over mobile data while it has no Wi-Fi. The app reaches the mower only over Wi-Fi; mobile data carries correction data, push messages and SMS.',
        )}
        {c.live_cellular !== undefined && ` ${tr('Updates and the live view only if you allow it below.')}`}
      </p>
      {c.ntrip && (
        <>
          <Choice label="Correction data (RTK) over" options={NTRIP} value={c.ntrip} locked={locked} pick={(ntrip) => go(() => setCellular({ntrip}))} styles={styles} />
          <p className={styles.dim}>{tr('Automatic: over mobile data once Wi-Fi brings no corrections for 10 s, back to Wi-Fi after 5 min of good Wi-Fi.')}</p>
          {c.ntrip_via && <p className={styles.dim}>{tr('Corrections come over {way} right now.', {way: c.ntrip_via === 'cellular' ? tr('Mobile data') : tr('Wi-Fi')})}</p>}
        </>
      )}
      {SWITCHES.map(([key, label, help]) =>
        c[key] === undefined ? null : (
          <div key={key}>
            <label className={styles.check}>
              <input type="checkbox" checked={c[key]} disabled={locked} onChange={(e) => go(() => setCellular({[key]: e.target.checked}))} data-cell-switch={key} />
              {tr(label)}
            </label>
            <p className={styles.dim}>{tr(help)}</p>
          </div>
        ),
      )}
      <label className={styles.field}>
        {tr('Data limit per month (MB)')}
        <input inputMode="numeric" value={limit} aria-invalid={!limitOk(limitMb)} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ''))} />
      </label>
      <p className={styles.dim}>{tr("Leave empty for no limit. Once it's used up, mobile data is blocked until next month, correction data included (SMS still go out).")}</p>
      <div className={local.buttons}>
        <button
          className={styles.pillButton}
          disabled={locked || !limitOk(limitMb) || limitMb === (usage?.limit_mb ?? null)}
          onClick={() => go(() => setCellular({limit_mb: limitMb}))}
          data-cell-limit
        >
          {tr('Save')}
        </button>
      </div>

      <details>
        <summary>{tr('More')}</summary>
        <div className={local.stack}>
          <label className={styles.field}>
            {tr('Access point (APN)')}
            <input value={apn} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={!apnOk(apn)} onChange={(e) => setApn(e.target.value.trim())} />
          </label>
          <p className={styles.dim}>{tr("Leave empty to use the profile's. Only change it if your provider asks for it.")}</p>
          <button className={styles.pillButton} disabled={locked || !apnOk(apn) || apn === (c.apn ?? '')} onClick={() => go(() => setCellular({apn}))}>
            {tr('Save')}
          </button>
          <button className={styles.pillButton} disabled={locked} onClick={() => go(restartModem)} data-cell-restart>
            {tr('Restart the modem')}
          </button>
          <p className={styles.dim}>{tr(AT_REST)}</p>
        </div>
      </details>
      <JobLine job={c.job} esim={false} styles={styles} />
      <ErrorLine error={error} />
    </section>
  );
}

// the ICCID's last four digits, the whole only for an opened profile
const tail = (iccid: string) => iccid.slice(-4);
const profileName = (p: EsimProfile) => (p.name ? `${p.name} · …${tail(p.iccid)}` : tr('Profile …{last4}', {last4: tail(p.iccid)}));

function Esims({c, styles}: {c: Cellular; styles: Record<string, string>}) {
  // profiles undefined: not asked yet, null: the OS hasn't read them yet
  const [list, setList] = useState<{profiles: EsimProfile[] | null; eid: string | null}>();
  const profiles = list?.profiles;
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const {busy, error, setError, go} = useGo();
  // read only while the group is open
  const shown = useGroupOpen();
  const running = c.job?.state === 'running';
  const locked = busy || running;
  const {sure, confirm} = useSure(!locked);
  // the line after a download stays until the next job or reading again; had: the profiles from before it
  const [added, setAdded] = useState<{had: string[] | null} | null>(null);
  if (!added && c.job?.op === 'add' && running) setAdded({had: profiles?.map((p) => p.iccid) ?? null});
  const done = c.job?.op === 'add' && c.job.state === 'done';
  const fresh = done && added?.had ? profiles?.find((p) => !added.had!.includes(p.iccid)) : undefined;
  // read again once a job of this card is over
  const job = c.job && ESIM_JOBS.includes(c.job.op) ? `${c.job.op} ${c.job.state}` : '';
  useEffect(() => {
    if (shown && !job.endsWith('running')) loadEsims().then(setList, (e) => setError(hostError(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setError is the hook's setter
  }, [job, shown]);

  return (
    <section className={styles.card} data-esims={profiles === undefined ? 'loading' : profiles === null ? 'unread' : profiles.length}>
      <strong>{tr('eSIM profiles')}</strong>
      {profiles === null && <p className={styles.dim}>{tr('Not read yet.')}</p>}
      {profiles?.length === 0 && <p className={styles.dim}>{tr("There's no eSIM profile on the mower yet.")}</p>}
      {c.esim_ready === false && c.mode !== 'off' && (
        <p className={shared.warn}>{tr("None of your profiles is in use, so the mower can't go online over mobile data.")}</p>
      )}
      {!!profiles?.length && (
        <ul className={local.profiles}>
          {profiles.map((p) => {
            const opened = open === p.iccid;
            return (
              <li key={p.iccid} className={[local.item, p.enabled ? local.inUse : ''].join(' ')} data-opened={opened || undefined}>
                <button
                  type="button"
                  className={local.profile}
                  aria-expanded={opened}
                  onClick={() => {
                    setOpen(opened ? null : p.iccid);
                    setName(p.name ?? '');
                  }}
                  data-esim={tail(p.iccid)}
                >
                  <span className={local.name}>
                    {profileName(p)}
                    {p.provider && (
                      <>
                        <br />
                        <span className={styles.dim}>{p.provider}</span>
                      </>
                    )}
                  </span>
                  {p.enabled ? <span className={local.markOn}>{tr('In use')}</span> : !p.deletable && <span className={local.mark}>{tr("Can't be deleted")}</span>}
                  <span className={local.mark} aria-hidden="true">
                    {opened ? '▲' : '▼'}
                  </span>
                </button>
                {opened && (
                  <div className={local.opened} data-esim-open={tail(p.iccid)}>
                    {p.enabled ? (
                      <>
                        <button className={styles.pillButton} disabled={locked} onClick={() => go(() => esimOp('disable', p.iccid))}>
                          {tr('Turn off')}
                        </button>
                        <p className={styles.dim}>{tr('Without a profile in use, the mower has no mobile data.')}</p>
                      </>
                    ) : (
                      <>
                        <button className={styles.pillButton} data-primary disabled={locked} onClick={() => go(() => esimOp('enable', p.iccid))}>
                          {tr('Use this profile')}
                        </button>
                        <p className={styles.dim}>{tr('The modem restarts, mobile data is gone for a short while.')}</p>
                      </>
                    )}
                    <label className={styles.field}>
                      {tr('Name')}
                      <input value={name} maxLength={32} aria-invalid={!profileNameOk(name.trim())} onChange={(e) => setName(e.target.value)} />
                    </label>
                    <p className={styles.dim}>{tr('Up to 32 characters, only on the mower.')}</p>
                    <button className={styles.pillButton} disabled={locked || !profileNameOk(name.trim()) || name.trim() === (p.name ?? '')} onClick={() => go(() => renameEsim(p.iccid, name.trim()))}>
                      {tr('Save name')}
                    </button>
                    {p.enabled ? (
                      <p className={styles.dim}>{tr('Turn it off before you delete it.')}</p>
                    ) : !p.deletable ? (
                      <p className={styles.dim}>{tr("This profile can't be deleted.")}</p>
                    ) : (
                      <>
                        {sure === 'delete' && (
                          <p className={styles.ask}>{tr("A deleted profile can't be brought back. You'd need a new activation code from your provider.")}</p>
                        )}
                        <button
                          className={[styles.pillButton, shared.danger].join(' ')}
                          disabled={locked}
                          onClick={() => confirm('delete', () => go(() => esimOp('delete', p.iccid).then(() => setOpen(null))))}
                          data-esim-delete
                        >
                          {sure === 'delete' ? tr('Tap again to delete for good') : tr('Delete')}
                        </button>
                      </>
                    )}
                    <p className={styles.dim}>{tr('ICCID {iccid}', {iccid: p.iccid})}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <JobLine job={c.job} esim added={!!added} styles={styles} />
      {fresh && !fresh.enabled && open !== fresh.iccid && (
        <div className={local.buttons}>
          <button className={styles.pillButton} data-primary disabled={locked} onClick={() => go(() => esimOp('enable', fresh.iccid))} data-esim-use-new>
            {tr('Use this profile')}
          </button>
        </div>
      )}
      <ErrorLine error={error} />
      <p className={styles.dim}>{tr(AT_REST)}</p>
      <div className={local.buttons}>
        <button className={styles.pillButton} data-primary disabled={locked} onClick={() => setAdding(true)} data-esim-add>
          {tr('Add an eSIM')}
        </button>
        <button
          className={styles.pillButton}
          disabled={locked}
          onClick={() => {
            setAdded(null);
            // the list comes once its job is done
            go(() => loadEsims(true));
          }}
        >
          {tr('Read again')}
        </button>
      </div>
      {list?.eid && (
        <details data-esim-eid>
          <summary>{tr('EID')}</summary>
          <p className={styles.dim}>{tr('The number of the eSIM in the mower. Some providers ask for it.')}</p>
          <p className={local.number}>{list.eid}</p>
        </details>
      )}
      {adding && <AddEsim styles={styles} onClose={() => setAdding(false)} />}
    </section>
  );
}

// adding a profile: its code from a picture, the camera or typed in. the code goes only to the mower and isn't shown
function AddEsim({styles, onClose}: {styles: Record<string, string>; onClose: () => void}) {
  const [code, setCode] = useState<{code: string; server: string} | null>(null);
  // how the code comes: a picture (or the choice of the ways), the camera or typed in
  const [way, setWay] = useState<'pick' | 'scan' | 'type'>('pick');
  const [typed, setTyped] = useState('');
  const [shown, setShown] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [camera, setCamera] = useState(false);
  const {busy, error, setError, go} = useGo();
  const picture = useRef<HTMLInputElement>(null);

  // the android app has no camera permission, a page needs a secure context for one
  useEffect(() => {
    if (!isApp()) void hasCamera().then(setCamera);
  }, []);
  const found = (text: string | null) => {
    const lpa = text && parseLpa(text);
    if (!text) setError(tr('No eSIM code found in this picture.'));
    else if (!lpa) setError(tr("That isn't an eSIM activation code. It starts with LPA:1$."));
    else {
      setCode(lpa);
      setError(null);
    }
  };
  const fromPicture = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    readQrPicture(file).then(found, () => found(null));
  };
  const fromTyped = (text: string) => {
    setTyped(text);
    const lpa = parseLpa(text);
    setCode(lpa);
    setError(text.trim() && !lpa ? tr("That isn't an eSIM activation code. It starts with LPA:1$.") : null);
  };
  const download = () => code && go(() => addEsim(code.code, confirmation.trim()).then(onClose));

  return (
    <Sheet title={tr('Add an eSIM')} sub={tr('Your provider gives you a QR code or an activation code that starts with LPA:1$.')} onClose={onClose}>
      <div className={local.stack} data-esim-sheet>
        {!code && way === 'pick' && (
          <>
            <button className={styles.pillButton} data-primary onClick={() => picture.current?.click()}>
              {tr('Choose a picture of the QR code')}
            </button>
            <input ref={picture} type="file" accept="image/*" hidden onChange={(e) => fromPicture(e.target.files?.[0])} data-esim-picture />
            <p className={styles.dim}>{tr('For a QR code you got on this phone, for example as an email or a screenshot.')}</p>
            {camera && (
              <button className={styles.pillButton} onClick={() => setWay('scan')}>
                {tr('Scan with the camera')}
              </button>
            )}
            <button className={styles.pillButton} onClick={() => setWay('type')}>
              {tr('Enter the code')}
            </button>
          </>
        )}
        {way === 'scan' && !code && (
          <Scanner
            onCode={(text) => {
              setWay('pick');
              found(text);
            }}
            onFail={() => {
              setWay('pick');
              setError(tr('The app may not use the camera. Choose a picture or enter the code instead.'));
            }}
          />
        )}
        {way === 'type' && (
          <>
            <button
              type="button"
              className={styles.linkButton}
              onClick={() => {
                setWay('pick');
                fromTyped('');
              }}
            >
              {tr('Another way')}
            </button>
            <label className={styles.field}>
              {tr('Activation code')}
              <span className={local.code}>
                <input
                  type={shown ? 'text' : 'password'}
                  value={typed}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => fromTyped(e.target.value)}
                  data-esim-code
                />
                <button type="button" className={styles.pillButton} aria-label={shown ? tr('Hide the code') : tr('Show the code')} onClick={() => setShown(!shown)}>
                  <EyeIcon size={18} shut={shown} />
                </button>
              </span>
            </label>
          </>
        )}
        {code && (
          <>
            {way !== 'type' && <p data-esim-server>{tr('Code from {server}', {server: code.server})}</p>}
            <label className={styles.field}>
              {tr('Confirmation code')}
              <input value={confirmation} maxLength={32} autoComplete="off" aria-invalid={!confirmationOk(confirmation.trim())} onChange={(e) => setConfirmation(e.target.value)} />
            </label>
            <p className={styles.dim}>{tr('Only if your provider gave you one.')}</p>
          </>
        )}
        <p className={styles.dim}>{tr('The mower has to be online to download it.')}</p>
        <p className={sheet.warn}>
          {tr("An activation code works only once. Once the profile is on the mower, the code can't be used again, on no other device either.")}
        </p>
        <p className={styles.dim}>{tr("The code only goes to the mower. It isn't shown again, the app doesn't keep it.")}</p>
        <ErrorLine error={error} />
        <div className={local.buttons}>
          <button className={styles.pillButton} data-primary disabled={!code || busy || !confirmationOk(confirmation.trim())} onClick={download} data-esim-download>
            {tr('Download the profile')}
          </button>
          <button className={styles.pillButton} disabled={busy} onClick={onClose}>
            {tr('Cancel')}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

// the camera's picture until a code is in it
function Scanner({onCode, onFail}: {onCode: (text: string) => void; onFail: () => void}) {
  const video = useRef<HTMLVideoElement>(null);
  const done = useRef({onCode, onFail});
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const look = async () => {
      if (over || !video.current) return;
      const text = await readQrFrame(video.current).catch(() => null);
      if (over) return;
      if (text) done.current.onCode(text);
      else timer = setTimeout(look, 300);
    };
    navigator.mediaDevices
      .getUserMedia({video: {facingMode: 'environment'}})
      .then((s) => {
        stream = s;
        if (over || !video.current) return s.getTracks().forEach((t) => t.stop());
        video.current.srcObject = s;
        return video.current.play().then(look);
      })
      .catch(() => !over && done.current.onFail());
    return () => {
      over = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return <video ref={video} className={local.video} muted playsInline />;
}
