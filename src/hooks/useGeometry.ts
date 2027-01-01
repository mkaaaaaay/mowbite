'use client';

import type {Outline} from '@/lib/geometry';
import type {WheelSetId} from '@/lib/mower3d/models';
import {dockFootprint, loadGeometry, rereadGeometryOnVersion, saveGeometry, saveWheelSet, wheelSetIs, wheelSetStore, type Geometry} from '@/lib/mowerBody';
import {useKnownOsApi} from '@/lib/mowerOs';
import {RPC} from '@/lib/openmower';
import {useEffect, useState, useSyncExternalStore} from 'react';
import {useRpcMethods} from './useRpcMethods';

// asked once for all maps on the page, again after an answer that didn't come
let asked: Promise<Geometry> | null = null;

// a value of robot.geometry, null on a mower without it, without the value and until it's read
function useGeometryValue<T>(pick: (g: Geometry) => T | null): T | null {
  const offered = !!useRpcMethods()?.has(RPC.geometry);
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    if (!offered) return;
    let on = true;
    asked ??= loadGeometry();
    asked.then(
      (g) => on && setValue(pick(g)),
      () => (asked = null),
    );
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pick is the same for each caller
  }, [offered]);
  return offered ? value : null;
}

// the docking station's footprint for the map
export const useDockFootprint = (): Outline | null => useGeometryValue(dockFootprint);

// MowBite OS knows which wheels are on the mower from that api on
const WHEEL_SET_API = 155;
// the wheels the user said are on the mower, null while nobody did and on one that doesn't ask, undefined until it's known. may:
// it's one that can have others
export function useWheelSet(may: boolean): WheelSetId | null | undefined {
  const api = useKnownOsApi();
  const set = useSyncExternalStore(wheelSetStore.subscribe, wheelSetStore.snapshot, wheelSetStore.serverSnapshot);
  const asks = may && api !== null && api >= WHEEL_SET_API && set === undefined;
  useEffect(() => {
    if (!asks) return;
    asked ??= loadGeometry();
    // (without an answer it's shown as it came, until the sizes are read for something else)
    asked.catch(() => {
      asked = null;
      wheelSetIs(null);
    });
  }, [asks]);
  return !may ? null : api === null || asks ? undefined : (set ?? null);
}

// sizes written on their own: whether one is on its way, why the last one wasn't taken and what the mower took last. onGeo:
// the sizes the mower has
export function useGeometrySave(geo: Geometry | null, onGeo: (g: Geometry) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState<Record<string, unknown> | null>(null);
  const write = async (what: Record<string, unknown>, put: (version: number) => Promise<Geometry>) => {
    if (!geo) return;
    setBusy(true);
    setError(null);
    try {
      onGeo(await put(geo.version));
      setSaved(what);
    } catch (e) {
      setError(e);
      rereadGeometryOnVersion(e, onGeo);
    } finally {
      setBusy(false);
    }
  };
  const save = (settings: Record<string, unknown>) => write(settings, (version) => saveGeometry(version, settings));
  const saveWheels = (set: WheelSetId) => write({wheel_set: set}, (version) => saveWheelSet(version, set));
  return {busy, error, saved, save, saveWheels};
}
