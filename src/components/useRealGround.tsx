import type {MapArea} from '@/hooks/useMowerMap';
import {createGround, SQUARE, type MapGround, type Seen} from '@/lib/realmap/ground';
import type {MapLight} from '@/lib/realmap/light';
import type {Cuts} from '@/lib/realmap/renderer';
import {SHARPEST} from '@/lib/realmap/tiles';
import {worldOf, type Stripes} from '@/lib/realmap/world';
import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject} from 'react';
import type {GardenThings} from './gardenLook';
import {gardenFit, HEIGHT, toMapOf, type Fit, type View} from './mapFrame';

// drawn from this share of the screen's height before it scrolls into view
const AHEAD = 0.5;
// the realistic map's ground under the map and its crowns over the mower. on: null in the other styles
export function useRealGround(on: {areas: MapArea[]; look: GardenThings; stripes: Record<string, Stripes>; cuts: Cuts; light: MapLight} | null, {fit, box, bare, faint, seenRef, sheetRef, there, onCant}: {
  fit: Fit;
  // what the sheet shows (svg units)
  box: View;
  bare: boolean;
  // the crowns let what's under them show through
  faint: boolean;
  seenRef: RefObject<HTMLDivElement | null>;
  sheetRef: RefObject<HTMLDivElement | null>;
  // the map is on the page
  there: boolean;
  onCant: () => void;
}): {under: ReactNode; over: ReactNode} {
  const underRef = useRef<HTMLDivElement | null>(null);
  const overRef = useRef<HTMLDivElement | null>(null);
  const [ground, setGround] = useState<MapGround | null>(null);
  const {areas, look, stripes, cuts, light} = on ?? {};
  const world = useMemo(() => (areas && look && stripes ? worldOf(areas, look, gardenFit(fit), (area) => stripes[area.id]) : null), [areas, look, stripes, fit]);

  const viewRef = useRef({fit, box});
  useLayoutEffect(() => {
    viewRef.current = {fit, box};
  }, [fit, box]);
  const cant = useRef(onCant);
  useEffect(() => {
    cant.current = onCant;
  }, [onCant]);
  const drawn = !!on && there;
  useEffect(() => {
    const [under, over] = [underRef.current, overRef.current];
    if (!drawn || !under || !over) return;
    const look = (): Seen | null => {
      const [sheet, seen] = [sheetRef.current?.getBoundingClientRect(), seenRef.current?.getBoundingClientRect()];
      const ahead = AHEAD * window.innerHeight;
      if (!sheet?.width || !seen?.width || seen.bottom < -ahead || seen.top > window.innerHeight + ahead) return null;
      const {fit: f, box: b} = viewRef.current;
      const unit = b.size / sheet.width;
      const at = (x: number, y: number) => toMapOf(f)(b.x + (x - sheet.left) * unit, b.y + (y - sheet.top) * unit);
      return {box: [...at(seen.left, seen.bottom), ...at(seen.right, seen.top)], fine: (f.scale / unit) * Math.min(SHARPEST, window.devicePixelRatio)};
    };
    const made = createGround(under, over, look, () => cant.current());
    if (made) setGround(made);
    else cant.current();
    return () => {
      made?.free();
      setGround(null);
    };
  }, [drawn, seenRef, sheetRef]);
  useEffect(() => {
    if (ground && world && cuts && light) ground.show({world, cuts, light, bare});
  }, [ground, world, cuts, light, bare]);

  if (!on) return {under: null, over: null};
  // the square the tiles lie in, on the sheet
  const share = (units: number) => `${(units / box.size) * 100}%`;
  const style: React.CSSProperties = {
    position: 'absolute',
    left: share(fit.padX - fit.minX * fit.scale - box.x),
    top: share(HEIGHT - fit.padY + fit.minY * fit.scale - box.y),
    width: share(SQUARE * fit.scale),
    height: share(SQUARE * fit.scale),
    pointerEvents: 'none',
  };
  const over = <div ref={overRef} style={{...style, opacity: faint ? 0.3 : undefined, transition: 'opacity 0.2s'}} data-real-crowns />;
  return {under: <div ref={underRef} style={style} data-real-ground />, over};
}
