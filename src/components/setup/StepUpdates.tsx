'use client';

import {Bar, CancelRow, GATE_WAIT, GateNote, STEPS, SystemAsked, why} from '@/components/updateParts';
import {useSensorValue} from '@/hooks/useMowerSensors';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {useHost, useHostOnline} from '@/lib/hostOs';
import {tr} from '@/lib/i18n';
import {
  abortUpdate,
  askUpdateStatus,
  asSystem,
  installable,
  makersKernel,
  partsOf,
  startAllUpdates,
  useUpdateStatus,
  type ChainPart,
  type Component,
  type System,
  type UpdateStatus,
} from '@/lib/osUpdate';
import {answerError} from '@/lib/rpcText';
import {onCharger} from '@/lib/status';
import {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {Sheet} from './Sheet';
import sheet from './Sheet.module.css';
import {StateMark, type MarkState} from './StateMark';
import {updateShare} from './stepScene';
import {useOnStage, useStageMower} from './StepStage';
import step from './SetupStep.module.css';
import styles from './StepUpdates.module.css';

// what a Tron needs up to date, always shown; another part only while there's something of it to install
const ALWAYS = ['os', 'base', 'kernel'];
// what comes with the MowBite Kernel, by the host's names, in this order
const NEEDS_KERNEL: Record<string, string> = {cellular: 'Mobile data', remote: 'Remote access', repeater: 'Wi-Fi extender'};

// how one part stands: its mark, its line, and why it was left out
interface Row {
  mark: MarkState;
  text: string;
  reason?: string | null;
}
function rowOf(c: Component, s: UpdateStatus, inChain: ChainPart | undefined): Row {
  if (s.phase !== 'idle' && s.component === c.id) return {mark: 'running', text: tr(STEPS[s.phase].label)};
  if (c.available?.blocked) return {mark: 'failed', text: tr('Not installed'), reason: c.available.blocked.reason};
  if (inChain?.reason && inChain.state !== 'installed') return {mark: 'failed', text: tr('Not installed'), reason: inChain.reason};
  if (c.running && makersKernel(c.id, c.running)) return {mark: 'open', text: tr("Still the manufacturer's kernel")};
  return c.available ? {mark: 'open', text: tr('Update available')} : {mark: 'ok', text: tr('Up to date')};
}

// the same on the stage: as many pieces as parts to install, from the start of the run on they stay
function useUpdatesStage(s: UpdateStatus | undefined, {going, done, docked}: {going: boolean; done: boolean; docked: boolean}) {
  const mower = useStageMower();
  const [begun, setBegun] = useState<string[] | null>(null);
  const chained = s?.chain?.running ? s.chain.parts.map((p) => p.id) : [];
  const ids = [...new Set([...chained, ...(s && s.phase !== 'idle' && s.component ? [s.component] : []), ...(s && !chained.length ? partsOf(s).filter(installable).map((c) => c.id) : [])])];
  if (going && !begun) setBegun(ids);
  const all = s ? partsOf(s) : [];
  const parts = (begun ?? ids).map((id) => {
    const c = all.find((x) => x.id === id);
    const mark = s && c && rowOf(c, s, s.chain?.parts.find((p) => p.id === id)).mark;
    return {id, share: s && mark === 'running' ? updateShare(s) : 0, done: mark === 'ok'};
  });
  useOnStage(mower === null || !s ? null : {kind: 'updates', mower, shown: {parts, runs: going, restarts: s.phase === 'switching', docked}, saved: done});
}

// The updates a Tron needs before the checks, all with one button: the mower installs them one after the other by itself
export function StepUpdates({done, busy, slot}: {done: boolean; busy: boolean; slot: HTMLElement | null}) {
  const s = useUpdateStatus()?.status;
  const online = useHostOnline() !== false;
  const without = useHost()?.features_off ?? {};
  const off = Object.keys(NEEDS_KERNEL).filter((k) => k in without);
  const vCharge = useSensorValue('om_v_charge', (v) => v);
  const powered = useMowerStateValue((l) => onCharger(l.state, vCharge));
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    askUpdateStatus().catch(() => {});
  }, []);
  const chain = s?.chain;
  const going = !!chain?.running || (!!s && s.phase !== 'idle');
  useUpdatesStage(s, {going, done, docked: powered});
  if (!s) return null;
  const run = (go: () => Promise<unknown>) => {
    setSent(true);
    setError(null);
    go()
      .catch((e) => setError(answerError(e)))
      .finally(() => setSent(false));
  };
  const parts = partsOf(s).filter((c) => ALWAYS.includes(c.id) || c.available || (going && chain?.parts.some((p) => p.id === c.id)));
  const systems = parts.filter(installable).map(asSystem).filter((c): c is System => !!c);
  const held = s.phase === 'waiting_gate' && s.reason;
  const locked = busy || sent || !online;
  return (
    <>
      <ul className={styles.parts}>
        {parts.map((c) => {
          const row = rowOf(c, s, chain?.parts.find((p) => p.id === c.id));
          return (
            <li key={c.id} data-part={c.id} data-state={row.mark}>
              <StateMark state={row.mark} />
              <div>
                <b>{c.name}</b>
                <span>{row.text}</span>
                {row.reason && <span data-reason={row.reason}>{why(row.reason)}</span>}
                {row.mark === 'running' && !held && (
                  <Bar label={row.text} pct={s.percent ?? null} detail={typeof s.percent === 'number' ? `${s.percent} %` : ''} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {held && (
        <>
          <GateNote reason={held} fields={s} />
          <p className={styles.small}>{tr(GATE_WAIT)}</p>
        </>
      )}
      {!going && !done && !powered && <GateNote reason="NOT_CHARGING" />}
      {!going && !done && chain?.reason && (
        <p className={step.note} data-tone="warn">
          {why(chain.reason)}
        </p>
      )}
      {off.length > 0 && (
        <div className={styles.off}>
          <b>{tr('These need the MowBite Kernel:')}</b>
          <ul>
            {off.map((k) => (
              <li key={k}>{tr(NEEDS_KERNEL[k])}</li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <p className={step.note} data-tone="bad" role="alert">
          {error}
        </p>
      )}
      {going && s.phase !== 'switching' && s.phase !== 'checking' && <CancelRow busy={locked} onAbort={() => run(abortUpdate)} />}
      {slot &&
        !done &&
        !going &&
        createPortal(
          <button type="button" className={step.button} data-primary disabled={locked || !parts.some(installable)} onClick={() => setAsking(true)}>
            {tr('Install updates')}
          </button>,
          slot,
        )}
      {asking && !going && (
        <Sheet title={tr('Install updates')} onClose={() => setAsking(false)}>
          <div className={styles.asked}>{systems.length > 0 ? <SystemAsked of={systems} /> : <p>{tr('The mower has to be ready in the dock for this. MowBite OS restarts, that takes a few minutes.')}</p>}</div>
          <div className={sheet.buttons}>
            <button type="button" className={sheet.button} onClick={() => setAsking(false)}>
              {tr('Cancel')}
            </button>
            <button
              type="button"
              className={sheet.button}
              data-primary
              disabled={locked}
              onClick={() => {
                setAsking(false);
                run(startAllUpdates);
              }}
            >
              {tr('Install updates')}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
