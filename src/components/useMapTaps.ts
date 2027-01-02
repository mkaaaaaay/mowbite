import type {MapArea} from '@/hooks/useMowerMap';
import type {RefObject} from 'react';
import type {Gesture} from './mapHandles';
import type {MapViewProps} from './mapViewProps';
import type {MapPicks} from './useMapPicks';

// a click or a tap on the map: an area picked, a point set, a square of the coverage, a pin or a picture set
export function useMapTaps(
  {pickingPoints, decor, selectedAreaId, onCanvasClick, onSelectArea, onClickEmpty, onDeleteVertex}: MapViewProps,
  {meters, clientToLocal, pickHandle, pickPicture, selectAt, snapAt}: MapPicks,
  {gestureRef, selectedArea, editing, pickCover, letGo, ask}: {
    gestureRef: RefObject<Gesture>;
    selectedArea?: MapArea;
    editing: boolean;
    pickCover: (at: [number, number] | null) => void;
    // the point tapped let go
    letGo: () => void;
    // a tap only asks what's there (within reach, m)
    ask?: (at: [number, number], reach: number) => void;
  },
) {
  const taps = {
    onClickCapture: (e: React.MouseEvent) => {
      // swallow the click at the end of a pan/pinch
      if (gestureRef.current.moved) {
        e.stopPropagation();
        gestureRef.current.moved = false;
        return;
      }
      if (!ask) return;
      e.stopPropagation();
      const at = clientToLocal(e.clientX, e.clientY);
      if (at) ask(at, meters((e.nativeEvent as PointerEvent).pointerType === 'mouse' ? 12 : 22));
    },
    onDoubleClick: (e: React.MouseEvent) => {
      if (!editing) return;
      const hit = pickHandle(e.clientX, e.clientY, false);
      if (hit && !hit.mid && selectedArea && selectedArea.outline.length > 3) {
        onDeleteVertex?.(selectedArea.id, hit.index);
        letGo();
      }
    },
    onClick: (e: React.MouseEvent) => {
      letGo();
      // with the coverage on, a tap also shows the numbers of the square under it (or closes them off the squares)
      if (!pickingPoints) pickCover(clientToLocal(e.clientX, e.clientY));
      // decorating: a tap sets the picture picked, else picks the pin or the area's picture it hits, or lets the picked one go
      if (decor) {
        const local = editing ? clientToLocal(e.clientX, e.clientY) : null;
        if (!local) return;
        if (decor.armed) return onCanvasClick?.(local[0], local[1]);
        const hit = pickPicture(e.clientX, e.clientY);
        if (hit) onSelectArea?.(hit.id);
        else onClickEmpty?.();
        return;
      }
      if (!pickingPoints && !(e.target as Element).closest('[data-area]')) onClickEmpty?.();
      if (!pickingPoints || !onCanvasClick || !editing) return;
      const local = clientToLocal(e.clientX, e.clientY);
      if (!local) return;
      const s = e.altKey ? null : snapAt(local[0], local[1], selectedAreaId ?? null, (e.nativeEvent as PointerEvent).pointerType !== 'mouse');
      onCanvasClick(s ? s.x : local[0], s ? s.y : local[1]);
    },
  };
  const onAreaClick = (id: string, clientX: number, clientY: number) => {
    if (!pickingPoints && editing && !decor) selectAt(id, clientX, clientY);
  };
  return {taps, onAreaClick};
}
