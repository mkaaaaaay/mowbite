import {drawAbove, type Above} from '@/lib/mower3d/above';
import {loadModels} from '@/lib/mower3d/models';
import {MOWERS} from '@/lib/mower3d/mowers';
import type {MapLight} from '@/lib/realmap/light';
import {useEffect, useState} from 'react';
import {useMower3d, useMowerLogo} from './useMower3d';

// the mower's model from above in this light, null while it's not there: no model for it, none shown (light: null)
export function useMowerAbove(light: MapLight | null): Above | null {
  const mower = useMower3d();
  const logo = useMowerLogo();
  const [made, setMade] = useState<{mower: string; above: Above | null} | null>(null);
  useEffect(() => {
    if (!mower || !light) return;
    let gone = false;
    loadModels(MOWERS[mower], 'small').then(
      (models) => !gone && setMade({mower, above: drawAbove(models, logo, light)}),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [mower, logo, light]);
  return light && made && made.mower === mower ? made.above : null;
}
