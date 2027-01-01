'use client';

import {rememberArmed} from '@/hooks/useLeftoversBefore';
import type {MowerMap} from '@/hooks/useMowerMap';
import {fmt, tr} from '@/lib/i18n';
import {askLeftovers, startArmed, stillArmed, watchStart, type Leftovers} from '@/lib/leftovers';
import {loadPlannerSettings, slic3rPlans, usePlannerSettings} from '@/lib/mowerBody';
import {getMqttClient} from '@/lib/mqttClient';
import {RPC} from '@/lib/openmower';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {answerError} from '@/lib/rpcText';
import {useEffect, useRef, useState} from 'react';

// On the dashboard while the mower stands idle: what the last finished mow left unmowed (the MowBite Planner looks at
// its real track), and a button to mow just that. The planner is armed and the mower started the usual way, it drives
// the passes over the leftovers in place of the plans

export function LeftoversCard({
  jobId,
  map,
  live,
  interrupted,
  onStart,
  styles,
}: {
  // the last finished mow, the latest track without it
  jobId?: string;
  map: MowerMap | null;
  live: boolean;
  // a job still open: a start goes on with it from its area on, and gets the leftovers there in place of its plans
  interrupted?: boolean;
  // starts mowing (the usual action)
  onStart: () => void;
  styles: Record<string, string>;
}) {
  const known = !!useRpcMethods()?.has(RPC.plannerLeftovers);
  // (armed while it was gone: said again)
  const [state, setState] = useState<{busy?: boolean; found?: Leftovers; error?: string; started?: boolean}>(() => {
    const away = stillArmed(jobId);
    return away ? {found: away.found, error: tr('Ready but not started. A start within {s} s mows only the leftovers.', {s: Math.round(away.seconds)})} : {};
  });
  const planner = usePlannerSettings();
  // still shown: a start after the planner's answer goes out only then
  const shownRef = useRef(true);
  // the request the answer is waited for: Close calls it off, a start after its answer doesn't go out
  const asked = useRef(0);
  useEffect(() => {
    shownRef.current = true;
    return () => {
      shownRef.current = false;
    };
  }, []);
  useEffect(() => {
    if (known && planner === undefined) loadPlannerSettings().catch(() => {});
  }, [known, planner]);
  // still here a while after the start: the mower didn't take it
  useEffect(() => {
    if (!state.started) return;
    return watchStart(jobId, (away) =>
      setState((s) => ({
        found: away?.found ?? s.found,
        error: away
          ? tr("The mower didn't start. If you start it within {s} s, it mows only the leftovers.", {s: Math.round(away.seconds)})
          : tr("The mower didn't start."),
      })),
    );
  }, [state.started, jobId]);
  // OpenMower's slic3r planner plans no leftovers
  if (!known || slic3rPlans(planner)) return null;

  const name = (id: string) => map?.areas.find((a) => a.id === id)?.properties.name || tr('unnamed');
  const fail = (e: unknown) => setState({error: answerError(e)});
  const check = async () => {
    setState({busy: true});
    try {
      const found = await askLeftovers({jobId});
      setState(found ? {found} : {});
    } catch (e) {
      fail(e);
    }
  };
  const mow = async () => {
    setState({...state, busy: true});
    const mine = ++asked.current;
    const called = () => asked.current !== mine;
    try {
      const armed = await askLeftovers({jobId, arm: true});
      if (!armed || armed.armed <= 0) return called() || setState({error: tr("The planner didn't accept the request.")});
      if (jobId) rememberArmed(jobId);
      const how = startArmed(jobId, armed, {gone: () => !shownRef.current || called(), connected: () => getMqttClient().connected, start: onStart});
      if (how === 'offline')
        setState({found: armed, error: tr('Not started, no connection to the mower. A start within {s} s mows only the leftovers.', {s: Math.round(armed.armed)})});
      else if (how === 'started') setState({found: armed, started: true});
    } catch (e) {
      if (!called()) fail(e);
    }
  };

  const found = state.found;
  const left = found?.areas.filter((a) => a.passes > 0) ?? [];
  const names = (areas: {id: string}[]) => areas.map((a) => name(a.id)).join(', ');
  const leftOut = found?.areas.filter((a) => a.reason === 'most_left') ?? [];
  const mowed = found?.areas.filter((a) => a.mowedPct !== undefined) ?? [];
  const other = found?.areas.filter((a) => a.passes === 0 && a.message && !a.reason) ?? [];
  return (
    <div className={styles.leftovers}>
      {!found && (
        <button className={styles.leftoversButton} disabled={!live || state.busy} onClick={() => void check()}>
          {state.busy ? tr('Checking the track…') : tr('Check the last mow for leftovers')}
        </button>
      )}
      {found && (
        <span>
          {left.length === 0
            ? tr('Nothing worth another pass is left from the last mow.')
            : tr('{m2} m² left in {n} lanes: {areas}.', {
                m2: fmt(found.m2, found.m2 < 1 ? 2 : 1),
                n: found.passes,
                areas: left.map((a) => `${name(a.id)} (${fmt(a.m2, a.m2 < 1 ? 2 : 1)} m²)`).join(', '),
              })}
          {mowed.length > 0 && (
            <small data-mowed>{tr('Mowed: {areas}.', {areas: mowed.map((a) => `${name(a.id)} ${fmt(a.mowedPct!, a.mowedPct! < 100 ? 1 : 0)} %`).join(', ')})}</small>
          )}
          {leftOut.length > 0 && <small>{tr('Left out, hardly mowed last time: {areas}. A normal start mows them.', {areas: names(leftOut)})}</small>}
          {/* (the planner's own words why, in English) */}
          {other.length > 0 && (
            <small>{other.map((a) => tr('{area}: the planner found no lanes ({why})', {area: name(a.id), why: a.message ?? ''})).join(' · ')}</small>
          )}
          {left.length > 0 && interrupted && !state.started && (
            <small>{tr('An interrupted mow is still open, a start continues it. Discard it first to mow only the leftovers.')}</small>
          )}
        </span>
      )}
      {found && left.length > 0 && !interrupted && !state.started && (
        <button className={styles.leftoversButton} disabled={!live || state.busy} onClick={() => void mow()}>
          {state.busy ? tr('Starting…') : tr('Mow only the leftovers')}
        </button>
      )}
      {state.started && <small>{tr('Started. The mower drives only those lanes and skips the other areas.')}</small>}
      {found && !state.started && (
        <button
          className={styles.leftoversButton}
          onClick={() => {
            asked.current++;
            setState({});
          }}
        >
          {tr('Close')}
        </button>
      )}
      {state.error && <span className={styles.error}>{state.error}</span>}
    </div>
  );
}
