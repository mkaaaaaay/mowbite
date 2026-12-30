'use client';

import {useMowerActions} from '@/hooks/useMowerActions';
import {isLive, useMowerStateValue} from '@/hooks/useMowerState';
import {useSetup} from '@/hooks/useSetup';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useSure} from '@/hooks/useSure';
import {clock, todayClock} from '@/lib/dates';
import {useFirmware} from '@/lib/firmware';
import {
  confirmStart,
  hostError,
  keepUsbLeft,
  offText,
  osOff,
  restartOs,
  restartWay,
  setupWifiText,
  trialFailText,
  trialWay,
  usbLeftState,
  usbLeftUntil,
  usbMode,
  usbModeError,
  usbModeOffered,
  useHost,
  useHostOffers,
  useHardwareOff,
  useHostTrial,
  useSetupWifiUntil,
  useUsbLeft,
} from '@/lib/hostOs';
import {tr} from '@/lib/i18n';
import {useOsPlatform} from '@/lib/mowerOs';
import {mowerRestart, rebootError, rebootMower, rebootWay, useMowerRestart} from '@/lib/mowerRestart';
import {keptSetupWifi} from '@/lib/mowers';
import {ACTION, RPC} from '@/lib/openmower';
import {IN_DOCK_TEXT, isGoingOff, OS_OFF_TEXT, powerOff, powerOffWay, useGoingOff, usePowerOff, wentWrong} from '@/lib/powerOff';
import {stepHref} from '@/lib/setup';
import {useUpdateStatus} from '@/lib/osUpdate';
import Link from 'next/link';
import {useEffect, useState, type ReactNode} from 'react';
import shared from './AutoUpdate.module.css';
import styles from './HostOs.module.css';
import {PowerOffAsk, PowerOffFailed} from './PowerOff';
import {Ask} from './updateParts';

// what is restarted
type Part = 'os' | 'mower';

// MowBite OS off with its reason and the restart (restartWay), where the host offers it the whole mower too (rebootWay):
// chosen in the question, alone where MowBite OS can't restart, and switching the mower off beside it (powerOffWay);
// banner: on the dashboard, only while it's off
export function OsRestart({banner}: {banner?: boolean}) {
  const host = useHost();
  const methods = useRpcMethods();
  const live = useMowerStateValue(isLive);
  const state = useMowerStateValue((l) => l.state?.current_state);
  const emergency = useMowerStateValue((l) => !!l.state?.emergency);
  const charging = useMowerStateValue((l) => !!l.state?.is_charging);
  const update = useUpdateStatus();
  const job = useFirmware()?.job;
  const sent = useMowerRestart();
  const goingOff = usePowerOff();
  const [busy, setBusy] = useState<Part | null>(null);
  const [error, setError] = useState<{of: Part; text: string} | null>(null);
  const [started, setStarted] = useState(false);
  const [open, setOpen] = useState<'restart' | 'off' | null>(null);
  // the failed restart (when) another try was made after
  const [tried, setTried] = useState<number | null>(null);
  const {sure, confirm} = useSure();
  // that it's back or stays on is said until this page is left
  useEffect(
    () => () => {
      if (banner) return;
      if (mowerRestart.get()?.end === 'back') mowerRestart.set(null);
      if (powerOff.get()?.end === 'canceled') powerOff.set(null);
    },
    [banner],
  );

  const trialFailed = useHostTrial() && trialWay(host, update?.status.last) === 'failed';

  const off = osOff(host);
  const mower = {live, state, emergency};
  const way = restartWay(host, methods, mower, !!job || (!!update && update.status.phase !== 'idle'));
  const whole = rebootWay(host, mower, update?.status, !!job);
  const offWay = banner ? null : powerOffWay(host, methods, {...mower, charging}, update?.status, !!job);
  if ((open === 'restart' && whole !== 'open') || (open === 'off' && offWay !== 'open')) setOpen(null);
  const waits = update?.status.phase === 'waiting_gate';
  const back = sent?.end === 'back';
  const failedAt = host?.reboot_failed?.t ?? (sent?.end === 'stayed' ? sent.heard : null);
  const failed = !banner && failedAt !== null && failedAt !== tried;
  const notOff = banner ? undefined : wentWrong(host);
  const canceled = !banner && goingOff?.end === 'canceled';
  // a failed first start says it in its own box (TrialConfirm), the firmware of a board stops it to be written (Firmware)
  // (on its way SystemRestart says it, on its way off PowerOffNote)
  if (trialFailed || (sent && !sent.end) || isGoingOff(goingOff) || (job && job.phase !== 'gate')) return null;
  if (banner ? !off : !off && !way && !whole && !started && !error && !failed && !back && !offWay && !notOff && !canceled) return null;

  const run = (of: Part) => {
    setBusy(of);
    setError(null);
    setStarted(false);
    setTried(failedAt);
    if (sent) mowerRestart.set(null);
    (of === 'os' ? restartOs().then(() => setStarted(true)) : rebootMower(host!))
      .then(
        () => setOpen(null),
        (e) => setError({of, text: of === 'os' ? hostError(e) : rebootError(e)}),
      )
      .finally(() => setBusy(null));
  };
  const restart = () => run('os');
  // MowBite OS off starts at once, an update that waits keeps it from restarting alone
  const choice = !off && !waits;
  const refused = error && (
    <span className={error.of === 'os' ? shared.warn : shared.error} role="alert">
      {error.text}
    </span>
  );
  return (
    <div className={[styles.box, off ? shared.error : '', banner ? shared.banner : ''].join(' ')} data-os={host?.os?.state}>
      {off && <span role="alert">{offText(off)}</span>}
      {failed && (
        <span className={shared.error} role="alert">
          {tr('The mower did not restart at {time}. Try again.', {time: todayClock(failedAt)})}
        </span>
      )}
      {notOff && open !== 'off' && <PowerOffFailed failed={notOff} kept={goingOff} />}
      {way && (off || !whole) && (
        <button
          className={[shared.control, !off && sure ? shared.danger : ''].join(' ')}
          data-primary={!!off || undefined}
          disabled={!!busy}
          onClick={() => (way === 'off' ? restart() : confirm('restart', restart))}
        >
          {busy === 'os' ? tr('Starting…') : sure ? tr('Sure? Restart MowBite OS') : tr('Restart MowBite OS')}
        </button>
      )}
      {open === 'restart' ? (
        <RestartAsk choice={choice} waits={waits} off={!!off} busy={!!busy} refused={refused} onYes={run} onNo={() => setOpen(null)} />
      ) : open === 'off' ? (
        <PowerOffAsk waits={waits} onDone={() => setOpen(null)} />
      ) : (
        (whole || offWay) && (
          <div className={styles.row}>
            {whole && (
              <button
                className={shared.control}
                disabled={whole === 'locked' || !!busy}
                onClick={() => {
                  setError(null);
                  setOpen('restart');
                }}
              >
                {choice ? tr('Restart') : tr('Restart mower')}
              </button>
            )}
            {offWay && (
              <button className={shared.control} disabled={offWay !== 'open' || !!busy} onClick={() => setOpen('off')}>
                {tr('Turn off')}
              </button>
            )}
          </div>
        )
      )}
      {(offWay === 'dock' || offWay === 'stopped') && open === null && <span className={shared.dim}>{tr(offWay === 'dock' ? IN_DOCK_TEXT : OS_OFF_TEXT)}</span>}
      {canceled && open === null && <span className={shared.dim}>{tr('Canceled. The mower stays on.')}</span>}
      {whole === 'locked' && <span className={shared.dim}>{tr('Only while the mower is idle, with no emergency stop active.')}</span>}
      {way === 'idle' && !whole && !started && !error && (
        <span className={shared.dim}>{tr('Only while the mower is idle, with no emergency stop active.')} {tr('MowBite OS is back after a moment.')}</span>
      )}
      {started && !off && <span className={shared.dim}>{tr('MowBite OS is restarting.')}</span>}
      {back && !off && <span className={shared.dim}>{tr('The mower has restarted.')}</span>}
      {!open && refused}
    </div>
  );
}

// asked before a restart. choice: MowBite OS only or the whole mower, else the whole mower. waits: an update waits for its
// time
function RestartAsk({
  choice,
  waits,
  off,
  busy,
  refused,
  onYes,
  onNo,
}: {
  choice: boolean;
  waits: boolean;
  off: boolean;
  busy: boolean;
  refused: ReactNode;
  onYes: (of: Part) => void;
  onNo: () => void;
}) {
  const [picked, setPicked] = useState<Part>('os');
  // (offered only with an unfinished mow)
  const unfinished = useMowerActions().hasAction(ACTION.resetJob) && !off;
  const of = choice ? picked : 'mower';
  const title = choice ? tr('Restart') : tr('Restart mower');
  const wholeText = tr(
    'Restarts everything, including the base system. The mower will be back in about 1\u00a0minute. Until then the app has no connection.',
  );
  const options: {id: Part; name: string; text: string}[] = [
    {id: 'os', name: tr('MowBite OS only'), text: tr('MowBite OS is back after a moment.')},
    {id: 'mower', name: tr('Whole mower'), text: wholeText},
  ];
  return (
    <Ask
      title={title}
      yes={busy ? tr('Starting…') : of === 'os' ? tr('Restart MowBite OS') : tr('Restart mower')}
      locked={busy}
      noLocked={busy}
      refused={refused}
      onYes={() => onYes(of)}
      onNo={onNo}
    >
      {choice ? (
        <div className={styles.options} role="radiogroup" aria-label={title}>
          {options.map(({id, name, text}) => (
            <label key={id} className={styles.option}>
              <input type="radio" name="restart" checked={picked === id} disabled={busy} onChange={() => setPicked(id)} />
              <span>
                <b>{name}</b>
                <small className={shared.dim}>{text}</small>
              </span>
            </label>
          ))}
        </div>
      ) : (
        <p>{wholeText}</p>
      )}
      {waits && <p>{tr('This cancels the waiting update.')}</p>}
      {of === 'mower' && unfinished && <p>{tr("Afterward, the mower won't continue mowing until you start it or a plan begins.")}</p>}
    </Ask>
  );
}

// a newly written system on trial: confirming its start ends the trial, else the mower goes back to the installer's USB
// mode by itself. on the dashboard and with the updates, only while the host says trial. The confirmation only while
// MowBite OS runs; a failed install with its reason and the way back to the installer
export function TrialConfirm({banner}: {banner?: boolean}) {
  const trial = useHostTrial();
  const host = useHost();
  const last = useUpdateStatus()?.status.last;
  const platform = useOsPlatform();
  const usbBelow = !banner && usbModeOffered(host, platform);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!trial) return null;
  const way = trialWay(host, last);
  if (way === 'failed')
    return (
      <div className={[styles.box, shared.error, banner ? shared.banner : ''].join(' ')} data-trial="failed">
        <span role="alert">
          {tr('MowBite OS did not start on this mower.')} {trialFailText(last!)}
        </span>
        <span>
          {usbBelow
            ? tr('Back to the installer: restart into USB mode with the button below, or unplug the battery and plug it back in.')
            : tr(
                'Back to the installer: Settings › Software and data › Updates › Restart into USB mode, or unplug the battery and plug it back in. Then, on the PC, go back to the vendor system or install MowBite OS again.',
              )}
        </span>
      </div>
    );
  const confirm = () => {
    setBusy(true);
    setError(null);
    confirmStart()
      .catch((e) => setError(hostError(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className={[styles.box, shared.warn, banner ? shared.banner : ''].join(' ')} data-trial={way === 'confirm' ? 'on' : 'wait'}>
      <span>
        {tr(
          "MowBite OS is new on this mower. Confirm that it starts fine, otherwise the mower goes back to the installer's USB mode by itself after a few minutes.",
        )}
      </span>
      {way === 'confirm' ? (
        <button className={shared.control} data-primary disabled={busy} onClick={confirm}>
          {busy ? tr('Checking…') : tr('Confirm the start')}
        </button>
      ) : (
        <span className={shared.dim}>{tr('You can confirm the start once MowBite OS is running.')}</span>
      )}
      {error && (
        <span className={shared.error} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

// the setup WLAN opened at the mower: until when, and where its WLAN is chosen
export function SetupWifiOpen({banner}: {banner?: boolean}) {
  const until = useSetupWifiUntil();
  const canSet = useHostOffers(RPC.hostWifiSet);
  if (until === null) return null;
  return (
    <div className={[styles.box, banner ? shared.banner : ''].join(' ')} data-setup-wifi="">
      <span>{setupWifiText(until)}</span>
      {canSet && (
        <Link href="/settings#wifi" className={shared.control}>
          {tr('Choose Wi-Fi')}
        </Link>
      )}
    </div>
  );
}

// the drivers still off after the installation, with the way to the setup's step that switches them on
export function HardwareOff({banner}: {banner?: boolean}) {
  if (!useHardwareOff()) return null;
  return (
    <div className={[styles.box, shared.warn, banner ? shared.banner : ''].join(' ')} data-hardware-off="">
      <span>{tr("The hardware is still off: after the installation MowBite OS doesn't talk to the board yet.")}</span>
      <HardwareStep />
    </div>
  );
}
// the setup's state read only while the hardware is off
function HardwareStep() {
  const step = useSetup()?.steps.find((s) => s.check === 'hardware');
  if (!step) return null;
  return (
    <Link href={stepHref(step.id)} className={shared.control} data-primary>
      {tr('Turn it on in setup')}
    </Link>
  );
}

// the names of the buttons a gesture uses (setup_wifi_gesture.button)
const BUTTONS: Record<string, string> = {on_ok: 'On/OK'};
// where the mower can't be reached: how its setup WLAN is opened at its buttons, where it said last time it has one
export function SetupWifiLost() {
  const [gesture] = useState(keptSetupWifi);
  if (!gesture) return null;
  const button = gesture.button ? tr(BUTTONS[gesture.button] ?? gesture.button) : tr('its main button');
  return (
    <div className={[styles.box, shared.warn, shared.banner].join(' ')} data-setup-wifi-lost="">
      <b>{tr('New Wi-Fi or new router?')}</b>
      <span>
        {tr("Press {button} on the mower {presses} times within {seconds} s while it's standing still: it opens its setup Wi-Fi for {minutes} minutes. Connect your phone to it, the name and key are on the QR sheet. Then choose the new Wi-Fi under Settings › Mower › Wi-Fi.", {
          button,
          presses: gesture.presses,
          seconds: gesture.within_s,
          minutes: Math.round(gesture.open_s / 60),
        })}
      </span>
    </div>
  );
}

// A Tron sent into the USB mode of its loader, for the installer on a PC: offered where the host lists it on that
// platform, after what it means and a tick. What became of a restart the host accepted stays said for the mower, it
// can't tell itself any more; banner: on the dashboard, only once it's gone
export function UsbMode({banner}: {banner?: boolean}) {
  const host = useHost();
  const connected = useMowerStateValue((l) => l.connected);
  const offered = usbModeOffered(host, useOsPlatform());
  const left = useUsbLeft();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, again] = useState(0);
  // eslint-disable-next-line react-hooks/purity -- the timer below draws it again once the restart's time is over
  const state = usbLeftState(left, host, connected, Date.now());
  // seen gone or back from it: kept so, the page may be opened anew meanwhile
  useEffect(() => {
    if (!left) return;
    if (state === 'gone' && !left.gone) keepUsbLeft({...left, gone: true});
    if (state === 'back') keepUsbLeft(null);
    if (state !== 'leaving') return;
    const timer = setTimeout(() => again((n) => n + 1), Math.max(0, usbLeftUntil(left) - Date.now()) + 100);
    return () => clearTimeout(timer);
  }, [state, left]);

  const gone = state === 'gone';
  const goingOff = useGoingOff();
  if (goingOff && open) setOpen(false);
  const asks = !banner && offered && !goingOff && (state === 'none' || state === 'stayed');
  if (banner ? !gone : !asks && state === 'none') return null;
  const go = () => {
    setBusy(true);
    setError(null);
    usbMode()
      .then(
        () => {
          setOpen(false);
          keepUsbLeft({at: Date.now() / 1000, gone: false});
        },
        (e) => setError(usbModeError(e)),
      )
      .finally(() => setBusy(false));
  };
  return (
    <div className={[styles.box, gone ? shared.warn : '', banner ? shared.banner : ''].join(' ')} data-usb-mode={state}>
      {gone && (
        <>
          <span role="alert">
            {tr('The mower restarted into USB mode at {time}. It can only be reached over USB from a PC now. Without a PC: unplug the battery and plug it back in.', {
              time: clock(left!.at),
            })}
          </span>
          <button className={shared.control} onClick={() => keepUsbLeft(null)}>
            {tr('Close')}
          </button>
        </>
      )}
      {state === 'leaving' && <span className={shared.dim}>{tr('Restarting into USB mode…')}</span>}
      {state === 'stayed' && (
        <span className={shared.error} role="alert">
          {tr('The mower did not restart into USB mode. Try again.')}
        </span>
      )}
      {asks &&
        (open ? (
          <Ask
            title={tr('Restart into USB mode')}
            yes={busy ? tr('Restarting into USB mode…') : tr('Restart into USB mode now')}
            locked={!ready || busy}
            noLocked={busy}
            onYes={go}
            onNo={() => setOpen(false)}
          >
            <p>{tr("The mower restarts into the USB mode of its loader, for the installer on a PC. It then doesn't drive, mow or follow a schedule.")}</p>
            <p>
              <b>{tr('Afterward the Tron can only be reached over USB from a PC. Without a PC: unplug the battery and plug it back in.')}</b>
            </p>
            <p className={shared.dim}>{tr('Only while the mower is idle, with no emergency stop active. A waiting update will be canceled.')}</p>
            <label className={styles.tick}>
              <input type="checkbox" checked={ready} onChange={(e) => setReady(e.target.checked)} />
              {tr('The PC with the installer is ready and the USB cable is plugged into the mower.')}
            </label>
          </Ask>
        ) : (
          <>
            <button
              className={shared.control}
              onClick={() => {
                // (a restart that didn't happen is said until the next try)
                keepUsbLeft(null);
                setError(null);
                setReady(false);
                setOpen(true);
              }}
            >
              {tr('Restart into USB mode')}
            </button>
            <span className={shared.dim}>{tr('For the installer on a PC: back to the vendor system, or install MowBite OS again.')}</span>
          </>
        ))}
      {error && (
        <span className={shared.error} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
