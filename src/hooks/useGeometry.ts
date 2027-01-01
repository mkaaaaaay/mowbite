'use client';

import type {Outline} from '@/lib/geometry';
import {dockFootprint, loadGeometry, rereadGeometryOnVersion, saveGeometry, type Geometry} from '@/lib/mowerBody';
import {RPC} from '@/lib/openmower';
import {useEffect, useState} from 'react';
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

// sizes written on their own: whether one is on its way, why the last one wasn't taken and what the mower took last. onGeo:
// the sizes the mower has
export function useGeometrySave(geo: Geometry | null, onGeo: (g: Geometry) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState<Record<string, unknown> | null>(null);
  const save = async (settings: Record<string, unknown>) => {
    if (!geo) return;
    setBusy(true);
    setError(null);
    try {
      onGeo(await saveGeometry(geo.version, settings));
      setSaved(settings);
    } catch (e) {
      setError(e);
      rereadGeometryOnVersion(e, onGeo);
    } finally {
      setBusy(false);
    }
  };
  return {busy, error, saved, save};
}
