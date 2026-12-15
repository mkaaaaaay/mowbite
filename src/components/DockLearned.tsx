'use client';

import {useCameras} from '@/hooks/useCameras';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useSure} from '@/hooks/useSure';
import {nearClock} from '@/lib/dates';
import {beyondLimits, DOCK_SAMPLES_NEEDED, loadDockLearned, loadDockTries, resetDockLearned, type DockLearned as Learned, type DockTry} from '@/lib/dockLearn';
import {refusalReason} from '@/lib/events';
import {tr} from '@/lib/i18n';
import {RPC} from '@/lib/openmower';
import {answerError} from '@/lib/rpcText';
import {useEffect, useState} from 'react';
import shared from './AutoUpdate.module.css';
import update from './OsUpdate.module.css';

// no line break between a number and its unit, nor within RTK fix
const unbroken = (text: string) => text.replace(/(\d) cm/g, '$1\u00a0cm').replace(/RTK fix/g, 'RTK\u00a0fix').replace(/RTK-Fix/g, 'RTK\u2011Fix');

// whole cm, the direction in words; a part that rounds to 0 is left out
const cm = (m: number) => Math.round(Math.abs(m) * 100);

// where it stands in the dock by what it learned, compared with the recorded dock
function offsetText(o: Learned['station'] & object): string {
  const parts: string[] = [];
  if (cm(o.along)) parts.push(o.along > 0 ? tr('{along} cm deeper in the dock', {along: cm(o.along)}) : tr('{along} cm less deep in the dock', {along: cm(o.along)}));
  if (cm(o.across)) parts.push(o.across > 0 ? tr('{across} cm further left', {across: cm(o.across)}) : tr('{across} cm further right', {across: cm(o.across)}));
  const deg = Math.round(Math.abs(o.heading));
  if (deg) parts.push(o.heading > 0 ? tr('turned {heading}° counterclockwise, seen from above', {heading: deg}) : tr('turned {heading}° clockwise, seen from above', {heading: deg}));
  return parts.join(', ');
}

const RESULT: Record<DockTry['result'], string> = {docked: 'docked', retry: 'tried again', failed: 'failed', aborted: 'stopped'};

// how it was led in, said only on a mower with a camera
const GUIDE: Record<DockTry['guide'], string> = {position: 'by position', marker: 'by camera'};

function tryLine(t: DockTry, camera: boolean): string {
  const parts = [tr(RESULT[t.result])];
  if (camera) parts.push(tr(GUIDE[t.guide]));
  if (t.reason) parts.push(refusalReason(t.reason, undefined, {id: '', t: 0, type: t.result === 'retry' ? 'DOCKING_RETRY' : 'DOCKING_FAILED'}));
  if (t.rtk?.gate) parts.push(t.rtk.gate === 'fixed' ? tr('RTK fix') : tr('no RTK fix'));
  if (t.nudges) parts.push(t.nudges === 1 ? tr('backed off a little once') : tr('backed off a little {n} times', {n: t.nudges}));
  if (t.realigns?.length) parts.push(t.realigns.length === 1 ? tr('lined up again once') : tr('lined up again {n} times', {n: t.realigns.length}));
  if (t.redock) parts.push(tr('drove onto the contacts again after losing them'));
  return tr('{time}: {result}', {time: t.t === null ? tr('Time unknown') : nearClock(t.t), result: parts.join(', ')});
}

// what docking by the position learned at the station and its last tries, under the docking settings (api 96)
export function DockLearned({styles}: {styles: Record<string, string>}) {
  const offered = !!useRpcMethods()?.has(RPC.dockingLearned);
  const camera = useCameras().on;
  const [learned, setLearned] = useState<Learned | null>(null);
  const [tries, setTries] = useState<DockTry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {sure, confirm, drop} = useSure(!busy, true);

  useEffect(() => {
    if (!offered) return;
    loadDockLearned().then(setLearned, (e) => setError(answerError(e)));
    loadDockTries().then(setTries, () => undefined);
  }, [offered]);

  if (!offered || (!learned && !error)) return null;
  const forget = () => {
    setBusy(true);
    setError(null);
    resetDockLearned()
      .then(loadDockLearned)
      .then(setLearned, (e) => setError(answerError(e)))
      .finally(() => setBusy(false));
  };
  const anything = !!learned && Object.values(learned.samples).some((n) => n > 0);
  const where = learned?.station ? offsetText(learned.station) : '';
  const contact = learned?.contact_along ?? 0;
  const samples = learned ? Math.max(learned.samples.station, learned.samples.contact) : 0;
  // too few dockings to say anything yet
  const early = !!learned && !where && !cm(contact) && samples < DOCK_SAMPLES_NEEDED;
  return (
    <section className={styles.card} data-dock-learned>
      <strong>{tr('What the mower learned for docking')}</strong>
      {early && <p className={styles.dim}>{unbroken(tr('Nothing learned yet. It needs at least {n} dockings with RTK fix.', {n: DOCK_SAMPLES_NEEDED}))}</p>}
      {learned && anything && !learned.active && <p className={styles.dim}>{tr('Not used while Learn from dockings is off.')}</p>}
      {where && (
        <>
          <p>
            {tr('In the dock it stands, compared with the recorded dock:')} {unbroken(where)}
          </p>
          <p className={styles.dim}>{tr('Left and right as you see them standing in front of the dock, looking into it.')}</p>
        </>
      )}
      {!!cm(contact) && (
        <p>
          {unbroken(
            contact > 0
              ? tr('First contact: {contact} cm deeper in the dock than recorded', {contact: cm(contact)})
              : tr('First contact: {contact} cm less deep than recorded', {contact: cm(contact)}),
          )}
        </p>
      )}
      {learned && !early && <p className={styles.dim}>{unbroken(tr('Learned from the last {n} dockings with RTK fix', {n: samples}))}</p>}
      {learned && beyondLimits(learned) && (
        <p className={shared.warn}>{tr("The mower stands clearly off the recorded dock, so it doesn't shift its line. Check whether the dock was moved, then record the dock again.")}</p>
      )}
      {anything && (
        <>
          {sure && <p className={styles.ask}>{unbroken(tr('Forget what the mower learned at this dock? The list of docking attempts stays. It learns again from the next dockings with RTK fix.'))}</p>}
          <div className={update.answers}>
            <button className={[styles.pillButton, sure ? shared.danger : ''].join(' ')} disabled={busy} onClick={() => confirm('forget', forget)} data-dock-forget>
              {sure ? tr('Forget') : tr('Forget what was learned')}
            </button>
            {sure && (
              <button className={styles.pillButton} onClick={drop}>
                {tr('Cancel')}
              </button>
            )}
          </div>
          <p className={styles.dim}>{tr('Recording the dock again or loading another map forgets it too.')}</p>
        </>
      )}
      {error && <p className={shared.warn}>{error}</p>}
      {!!tries?.length && (
        <details>
          <summary>{tr('Last docking attempts')}</summary>
          <ul className={[styles.dim, shared.list].join(' ')}>
            {tries.map((t, i) => (
              <li key={i}>{unbroken(tryLine(t, camera))}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
