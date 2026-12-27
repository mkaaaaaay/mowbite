'use client';

import type {CoverageCell} from '@/lib/coverage';
import {duration} from '@/lib/dates';
import {fmt, tr} from '@/lib/i18n';
import styles from './MapView.module.css';

// the buttons along the edge, the other one's margin, the switch with its legend at the top, about how tall the box is (px)
const BUTTONS = 56;
const MARGIN = 8;
const TOP = 72;
const HEIGHT = 104;

// on the side of the square with more room, below it when there's no room above under the switch
function placeBeside(at: {x: number; y: number; size: number}, toolsLeft?: boolean): React.CSSProperties {
  const right = at.size - (toolsLeft ? MARGIN : BUTTONS) - (at.x + 12);
  const left = at.x - 12 - (toolsLeft ? BUTTONS : MARGIN);
  const toRight = right >= left;
  const below = at.y - 12 < TOP + HEIGHT;
  return {
    left: toRight ? at.x + 12 : 'auto',
    right: toRight ? 'auto' : at.size - at.x + 12,
    top: below ? at.y + 12 : 'auto',
    bottom: below ? 'auto' : at.size - at.y + 12,
    maxWidth: Math.max(140, Math.min(200, toRight ? right : left)),
  };
}

// the numbers behind a coverage square that was tapped, next to it when at says where it is in the map (px), else
// bottom left. raised: over the angle bar the map page puts at the bottom on a phone while an area is picked
export function CoverInfo({cell, mode, raised, toolsLeft, at, onClose}: {cell: CoverageCell; mode: 'gps' | 'wifi'; raised?: boolean; toolsLeft?: boolean; at?: {x: number; y: number; size: number} | null; onClose: () => void}) {
  const share = Math.round((cell.noFix / cell.seconds) * 100);
  const lines =
    mode === 'gps'
      ? [
          tr('{p} % of the time over 5 cm or without GPS', {p: share}),
          cell.none > 0 ? tr('{s} s without any GPS', {s: cell.none}) : null,
          cell.worst > 0 ? tr('at worst {cm} cm', {cm: fmt(cell.worst * 100, cell.worst < 0.1 ? 1 : 0)}) : null,
        ]
      : [
          cell.wifi === null ? tr('no Wi-Fi signal saved here') : tr('{dbm} dBm on average', {dbm: Math.round(cell.wifi)}),
          cell.wifiWorst !== null ? tr('at worst {dbm} dBm', {dbm: cell.wifiWorst}) : null,
        ];
  return (
    <div
      className={[styles.coverInfo, raised && !at ? styles.coverInfoRaised : ''].join(' ')}
      // beside the square, clear of the map's buttons and the switch at the top
      style={at ? placeBeside(at, toolsLeft) : undefined}
    >
      <strong>{mode === 'gps' ? 'GPS' : tr('Wi-Fi')}</strong>
      {lines.filter(Boolean).map((l) => (
        <span key={l}>{l}</span>
      ))}
      <span className={styles.coverInfoDim}>{tr('{time} of data in this square', {time: cell.seconds < 60 ? `${cell.seconds} s` : duration(cell.seconds)})}</span>
      <button onClick={onClose} aria-label={tr('Close')}>
        ×
      </button>
    </div>
  );
}
