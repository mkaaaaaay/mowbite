import type {MapArea, MowerMap} from '@/hooks/useMowerMap';
import {tr} from '@/lib/i18n';
import {useEffect, useState} from 'react';
import {TrashIcon} from './icons';
import styles from './MapView.module.css';
import type {MapViewProps} from './mapViewProps';

// deleting the tapped point: its button next to it, the Delete key (Backspace on keyboards without one), and for a
// moment a way back. the map before and after it: once something else changed undo wouldn't take back the deleting
export function useDeletePoint({map, onDeleteVertex, onUndo}: MapViewProps, selectedArea: MapArea | undefined, activeIndex: number | null, letGo: () => void) {
  const [deleted, setDeleted] = useState<{at: number; from: MowerMap; to: MowerMap | null} | null>(null);
  if (deleted && !deleted.to && map !== deleted.from) setDeleted({...deleted, to: map});
  if (deleted?.to && map !== deleted.to) setDeleted(null);
  const deletedAt = deleted?.at ?? null;
  const deletable = !!selectedArea && activeIndex !== null && !!onDeleteVertex && selectedArea.outline.length > 3;
  const deletePoint = () => {
    if (!deletable) return;
    onDeleteVertex!(selectedArea!.id, activeIndex!);
    letGo();
    if (onUndo) setDeleted({at: Date.now(), from: map, to: null});
  };
  useEffect(() => {
    if (!deletable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const t = e.target as HTMLElement | null;
      if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)) return;
      e.preventDefault();
      deletePoint();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    if (deletedAt === null) return;
    const t = setTimeout(() => setDeleted(null), 5000);
    return () => clearTimeout(t);
  }, [deletedAt]);
  return {deletable, deletePoint, deletedAt, forget: () => setDeleted(null)};
}

// the button next to the tapped point: at the point's place on the map, a map width wide (px, 0 not measured yet)
export function DeletePoint({at: {x: px, y: py}, width, toolsLeft, onDelete}: {at: {x: number; y: number}; width: number; toolsLeft: boolean; onDelete: () => void}) {
  // up and to the right of the point, or the next corner around it that keeps clear of the map buttons and the angle bar
  // at the bottom (map page); at the top of the map while the point is out of sight
  const size = 40;
  const seen = width > 0 && px >= 0 && py >= 0 && px <= width && py <= width;
  const clear = ([left, top]: number[]) =>
    left >= (toolsLeft ? 52 : 0) && top >= 0 && left + size <= width - (toolsLeft ? 0 : 52) && top + size <= width - 72;
  const spot = seen
    ? [
        [px + 14, py - 14 - size],
        [px - 14 - size, py - 14 - size],
        [px + 14, py + 14],
        [px - 14 - size, py + 14],
      ].find(clear)
    : undefined;
  const at = spot ? {left: spot[0], top: spot[1]} : null;
  return (
    <button
      className={[styles.deletePoint, at ? '' : styles.deletePointTop].join(' ')}
      style={at ?? undefined}
      onClick={onDelete}
      aria-label={tr('Delete point')}
      title={tr('Delete point (Del)')}
    >
      <TrashIcon size={18} />
    </button>
  );
}
