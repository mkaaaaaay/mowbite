import {CELL_M, MIN_SECONDS, gpsGrade, loadCoverage, wifiGrade, type CoverageCell, type Grade} from '@/lib/coverage';
import {useUpdates} from '@/lib/updates';
import type {Coverage} from '@/lib/mapThings';
import {useEffect, useMemo, useState} from 'react';
import {toScreenOf, type Fit} from './mapFrame';
import styles from './MapView.module.css';
import type {MapViewProps} from './mapViewProps';

// gps or wifi where the mower drove, in squares on the map (layer); pref: what's switched on in the map's menu
export function useMapCoverage({zoomable, decor, sample, pickingPoints, selectedAreaId}: MapViewProps, pref: Coverage, fit: Fit) {
  // MowBite's container on the mower: it keeps the gps log the coverage comes from
  const updates = useUpdates();
  // the coverage's switch: on the maps to look around in, with MowBite's container. not while decorating, undo, redo and
  // finish are there
  const offered = !!zoomable && updates.level !== null && !decor;
  // shown only where it can be switched off again, a made-up map shows none of the real garden's
  const mode = offered && !sample ? pref : 'off';
  // gps or wifi where the mower drove, asked for once the coverage is switched on. the square tapped shows its numbers
  const [cells, setCells] = useState<CoverageCell[] | null>(null);
  // asked for and nothing there yet (a new container, or nothing driven for two weeks): the switch says so
  const [none, setNone] = useState(false);
  const [cell, setCell] = useState<CoverageCell | null>(null);
  const wanted = mode !== 'off';
  useEffect(() => {
    if (wanted)
      void loadCoverage().then((c) => {
        setCells(c);
        setNone(!c?.length);
      });
  }, [wanted]);
  const layer = useMemo(() => {
    if (!cells || mode === 'off') return null;
    const toScreen = toScreenOf(fit);
    const size = CELL_M * fit.scale;
    return (
      // taps go through to the map, areas stay selectable: the square under a tap is found there (pickAt)
      // faded while an area is being edited, its points and lines stay clear on top
      <g className={[styles.cover, styles.coverQuiet, selectedAreaId || pickingPoints ? styles.coverFaded : ''].join(' ')}>
        {cells
          .filter((c) => c.seconds >= MIN_SECONDS)
          .map((c) => {
            const grade = mode === 'gps' ? gpsGrade(c) : wifiGrade(c);
            if (!grade) return null;
            const [x, y] = toScreen(c.x, c.y + CELL_M);
            return (
              <rect
                key={`${c.x} ${c.y}`}
                className={[styles[grade], cell === c ? styles.coverPicked : ''].join(' ')}
                // paler where there's little to go by, full from two minutes on
                opacity={0.2 + 0.45 * Math.min(1, c.seconds / 120)}
                x={x}
                y={y}
                width={size}
                height={size}
              />
            );
          })}
      </g>
    );
  }, [cells, mode, cell, pickingPoints, selectedAreaId, fit]);
  const squareAt = ([x, y]: [number, number]) =>
    mode === 'off' ? undefined : cells?.find((q) => q.seconds >= MIN_SECONDS && x >= q.x && x < q.x + CELL_M && y >= q.y && y < q.y + CELL_M);
  // the square under a point of the map picked, none under it or the one picked: let go
  const pickAt = (at: [number, number] | null) => {
    if (mode === 'off' || !cells) return;
    const c = at ? squareAt(at) : undefined;
    setCell(c && c !== cell ? c : null);
  };
  // how good it was there, null without a square
  const gradeAt = (at: [number, number]): Grade | null => {
    const c = squareAt(at);
    return c ? (mode === 'gps' ? gpsGrade(c) : wifiGrade(c)) : null;
  };
  return {offered, mode, cells, none, cell, setCell, layer, pickAt, gradeAt};
}
