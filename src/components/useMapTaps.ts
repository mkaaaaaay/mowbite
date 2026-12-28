import type {MapArea} from '@/hooks/useMowerMap';
import {containsPoint} from '@/lib/geometry';
import {tr} from '@/lib/i18n';
import {isPin} from '@/lib/mowerBody';
import type {Layer} from '@/lib/mapThings';
import {useEffect, useState, type RefObject} from 'react';
import type {GardenThings} from './gardenLook';
import type {Gesture} from './mapHandles';
import type {MapViewProps} from './mapViewProps';
import type {MapPicks} from './useMapPicks';

// a click or a tap on the map: an area picked, a point set, a square of the coverage, a pin or a picture set
export function useMapTaps(
  {pickingPoints, decor, selectedAreaId, onCanvasClick, onSelectArea, onClickEmpty, onDeleteVertex}: MapViewProps,
  {meters, clientToLocal, pickHandle, pickPin, selectAt, snapAt}: MapPicks,
  {gestureRef, areas, selectedArea, hidden, look, editing, pickCover, letGo, ask}: {
    gestureRef: RefObject<Gesture>;
    // big ones first
    areas: MapArea[];
    selectedArea?: MapArea;
    hidden: Set<Layer>;
    look: GardenThings | null;
    editing: boolean;
    pickCover: (at: [number, number] | null) => void;
    // the point tapped let go
    letGo: () => void;
    // a tap only asks what's there (within reach, m)
    ask?: (at: [number, number], reach: number) => void;
  },
) {
  // decorating: an area's picture tapped, where it's changed instead (n: shown again for the next tap)
  const [areaHint, setAreaHint] = useState<{text: string; n: number} | null>(null);
  useEffect(() => {
    if (!areaHint) return;
    const t = setTimeout(() => setAreaHint(null), 4000);
    return () => clearTimeout(t);
  }, [areaHint]);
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
      // decorating: a tap sets the picture picked, else picks the pin it hits or lets the picked one go. a tap on an area's
      // picture says where that one is changed
      if (decor) {
        const local = editing ? clientToLocal(e.clientX, e.clientY) : null;
        if (!local) return;
        if (decor.armed) return onCanvasClick?.(local[0], local[1]);
        const pin = pickPin(e.clientX, e.clientY);
        if (pin) return onSelectArea?.(pin.id);
        onClickEmpty?.();
        const owner = areas
          .filter((a) => !isPin(a) && !hidden.has(a.properties.type as Layer) && look?.things.has(a.id) && containsPoint(a.outline, local[0], local[1]))
          .at(-1);
        if (!owner) return;
        const name = owner.properties.name;
        const text = name ? tr('Belongs to the area "{name}", tap the area after Finish.', {name}) : tr('Belongs to an area, tap the area after Finish.');
        setAreaHint((h) => ({text, n: (h?.n ?? 0) + 1}));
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
  return {taps, onAreaClick, areaHint};
}
