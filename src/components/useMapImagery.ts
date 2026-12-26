import {availableSources, imageryShift, imageryTiles, type ImagerySource} from '@/lib/imagery';
import {saveSettings, settingsStore, type Settings} from '@/lib/settings';
import {useEffect, useRef, useState} from 'react';
import {WIDTH} from './mapFrame';
import type {MapViewProps} from './mapViewProps';

// the aerial imagery under the map: its tiles for the box drawn (meters), its shift moved by hand, and a hint when
// esri doesn't take the key
export function useMapImagery({datum, zoomable}: MapViewProps, {imagery, settings, box, pxPerMeter, svgPx}: {
  // the source switched on
  imagery: ImagerySource | null;
  settings: Settings;
  box: {left: number; right: number; bottom: number; top: number};
  pxPerMeter: number;
  svgPx: number;
}) {
  // the aerial imagery moved by hand until it lines up: the shift while it's being set
  const [aligning, setAligning] = useState<[number, number] | null>(null);
  // the esri key its tiles didn't load with (a wrong or expired one): the imagery stays empty, a hint says why for a
  // moment, once each time it's switched on
  const [rejectedKey, setRejectedKey] = useState<string | null>(null);
  // the key a tile has loaded with, and the tiles that failed with one none has loaded with yet: a tile failing now and
  // then (the wifi gone for a moment) isn't a rejected key
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const failedTiles = useRef<{key: string | null; hrefs: Set<string>}>({key: null, hrefs: new Set()});
  // counted again each time the imagery is switched on or to another source
  useEffect(() => {
    failedTiles.current = {key: null, hrefs: new Set()};
  }, [imagery]);
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(false), 2500);
    return () => clearTimeout(t);
  }, [hint]);
  const sources = datum ? availableSources(datum, settings.imagery) : [];
  const source = imagery && sources.length ? (sources.includes(imagery) ? imagery : sources[0]) : null;
  const savedShift = source ? imageryShift(source, settings.imagery) : null;
  // esri's tiles all fail with a key it doesn't take: said once two have failed and none has loaded with it, a tile that
  // loads takes that back (other sources have no key)
  const esriKey = source === 'esri' ? (settings.imagery?.esriKey?.trim() ?? '') : null;
  if (rejectedKey !== null && esriKey === null) setRejectedKey(null);
  const rejected = esriKey !== null && rejectedKey === esriKey && loadedKey !== esriKey;
  // a key none has loaded with yet
  const keyOpen = esriKey !== null && loadedKey !== esriKey;
  const onTileLoad = keyOpen ? () => setLoadedKey(esriKey) : undefined;
  const onTileError =
    keyOpen && !rejected
      ? (href: string) => {
          if (failedTiles.current.key !== esriKey) failedTiles.current = {key: esriKey, hrefs: new Set()};
          const {hrefs} = failedTiles.current;
          hrefs.add(href);
          // (without internet it's not the key)
          if (hrefs.size < 2 || !navigator.onLine) return;
          setRejectedKey(esriKey);
          setHint(true);
        }
      : undefined;
  let tiles: ReturnType<typeof imageryTiles> = [];
  if (zoomable && datum && source && svgPx > 0) {
    const metersPerPixel = 1 / ((pxPerMeter * svgPx) / WIDTH);
    tiles = imageryTiles(source, datum, {...box, metersPerPixel}, settings.imagery, aligning ?? savedShift ?? undefined);
  }
  // kept with the settings, for every device: per source, none when it's back at nothing
  const saveShift = (shift: [number, number]) => {
    if (!source) return;
    const cur = settingsStore.snapshot();
    const offsets = {...cur.imagery?.offsets};
    if (Math.abs(shift[0]) < 0.005 && Math.abs(shift[1]) < 0.005) delete offsets[source];
    else offsets[source] = shift;
    saveSettings({...cur, imagery: {...cur.imagery, offsets: Object.keys(offsets).length ? offsets : undefined}});
  };
  const align = savedShift
    ? {
        shift: aligning,
        onStart: () => setAligning(savedShift),
        onChange: setAligning,
        onDone: () => {
          if (aligning) saveShift(aligning);
          setAligning(null);
        },
      }
    : undefined;
  return {sources, source, tiles, onTileError, onTileLoad, align, hint: hint && rejected};
}
