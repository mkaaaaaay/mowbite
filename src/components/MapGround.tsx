import type {MapArea, MowerMap} from '@/hooks/useMowerMap';
import type {ImageryTile} from '@/lib/imagery';
import type {meterGrid} from '@/lib/mapGrid';
import {outlineAt, type Outline} from '@/lib/geometry';
import {isPin, type MowerBody} from '@/lib/mowerBody';
import type {Settings} from '@/lib/settings';
import type {Layer} from '@/lib/mapThings';
import {Fragment, type ReactNode} from 'react';
import {GardenThing, withoutKey, type EdgePaths, type LifeScene} from './gardenLife';
import {fillOf, type GardenThings} from './gardenLook';
import {HEIGHT, LEAST_REAL, pointsAt, WIDTH, type At} from './mapFrame';
import {DockArt, dockAtReal, dockIcon, YF_STATION} from './mapIcons';
import styles from './MapView.module.css';

const AREA_CLASS: Record<string, string> = {
  mow: styles.mowArea,
  nav: styles.navArea,
  obstacle: styles.obstacleArea,
  decor: styles.decorArea,
  draft: styles.draftArea,
};

// the map on the ground: the imagery, the areas with their pictures and the garden's life. loupe: without the garden's
// pictures, it comes up with every point picked up (their patterns would be on the page twice too)
export function MapGround({at: {toScreen, k}, loupe, areas, outlinePoints, hidden, uid, look, scene, edges, glidingPin, draggedId, tiles, onTileError, onTileLoad, coverLayer, decor, onAreaClick}: {
  at: At;
  loupe: boolean;
  // in the order they're drawn, with their outlines as svg points
  areas: MapArea[];
  outlinePoints: Map<string, string>;
  hidden: Set<Layer>;
  uid: string;
  // the garden style's pictures and its life, null without
  look: GardenThings | null;
  scene: LifeScene | null;
  edges: EdgePaths | null;
  // a pin being moved (LivePin draws it), what's dragged
  glidingPin?: MapArea;
  draggedId?: string;
  tiles: ImageryTile[];
  onTileError?: (href: string) => void;
  onTileLoad?: () => void;
  coverLayer: ReactNode;
  decor: boolean;
  onAreaClick: (id: string, clientX: number, clientY: number) => void;
}) {
  const fillFor = (a: MapArea): React.CSSProperties | undefined => {
    if (!look) return undefined;
    // a lawn grown long with the garden's life, else as the garden style fills it
    const long = a.properties.type === 'mow' && a.properties.mowable !== false && scene?.long && a.properties.active !== false;
    const fill = long ? 'long' : fillOf(a, look);
    return fill ? {fill: `url(#${uid}${fill})`, fillOpacity: 1} : undefined;
  };
  // an area's picture standing in it (a tree, a table ...), with the garden's life drawn over the lawn's (scene.things)
  const thingOf = (area: MapArea) => {
    const thing = look?.things.get(area.id);
    return thing ? <GardenThing uid={uid} thing={thing} off={area.properties.active === false} part="ground" /> : null;
  };
  return (
    <>
      {tiles.length > 0 && (
        <g className={styles.imagery}>
          {tiles.map((t) => {
            const [p0, p1, p2] = t.corners.map((c) => toScreen(c.x, c.y));
            const m = [p1[0] - p0[0], p1[1] - p0[1], p2[0] - p0[0], p2[1] - p0[1], p0[0], p0[1]].join(' ');
            // a hair over the next tile, else a thin line of what's under them shows where they meet
            const over = (a: number[], b: number[]) => 1 + (0.75 * k) / Math.max(1e-9, Math.hypot(b[0] - a[0], b[1] - a[1]));
            return (
              <image
                key={t.href}
                href={t.href}
                width={over(p0, p1)}
                height={over(p0, p2)}
                preserveAspectRatio="none"
                transform={`matrix(${m})`}
                onError={!loupe && onTileError ? () => onTileError(t.href) : undefined}
                onLoad={loupe ? undefined : onTileLoad}
              />
            );
          })}
        </g>
      )}
      {edges?.grassOutside && <path className={styles.realGrass} d={edges.grassOutside} />}
      {areas.filter((area) => !hidden.has(area.properties.type as Layer)).map((area) => {
        // a pin is only its picture, its square isn't drawn. the loupe has the one being dragged
        if (isPin(area))
          return (
            <Fragment key={area.id}>{area.id !== glidingPin?.id && (loupe ? area.id === draggedId : !scene) && thingOf(area)}</Fragment>
          );
        return (
          <Fragment key={area.id}>
            <polygon
              points={outlinePoints.get(area.id)}
              className={[
                AREA_CLASS[area.properties.type ?? 'draft'] ?? styles.draftArea,
                area.properties.active === false ? styles.inactive : '',
                area.properties.mowable === false ? styles.skipMowing : '',
              ]
                .filter(Boolean)
                .join(' ')}
              // (decorating the taps go by themselves, see useMapTaps)
              style={decor ? {...fillFor(area), pointerEvents: 'none'} : fillFor(area)}
              data-area
              onClick={(e) => onAreaClick(area.id, e.clientX, e.clientY)}
            />
            {!scene && !loupe && thingOf(area)}
          </Fragment>
        );
      })}
      {!loupe && scene?.lawn}
      {edges?.grassObstacles && <path className={styles.realGrass} d={edges.grassObstacles} />}
      {!loupe && (
        <>
          {scene?.stones}
          {glidingPin ? withoutKey(scene?.things, 't' + glidingPin.id) : scene?.things}
          {scene?.sky}
          {coverLayer}
        </>
      )}
    </>
  );
}

// the grid and the docks' outline, over the plan
export function MapGrid({at: {toScreen}, grid, stations, dockFootprint}: {
  at: At;
  grid: ReturnType<typeof meterGrid> | null;
  stations: MowerMap['docking_stations'];
  // the station from above, null where the mower doesn't know it
  dockFootprint: Outline | null;
}) {
  return (
    <>
      {grid && (
        <g className={styles.grid}>
          {grid.xs.map((x) => {
            const sx = toScreen(x, 0)[0];
            return <line key={'x' + x} x1={sx} x2={sx} y1={-10 * HEIGHT} y2={11 * HEIGHT} />;
          })}
          {grid.ys.map((y) => {
            const sy = toScreen(0, y)[1];
            return <line key={'y' + y} x1={-10 * WIDTH} x2={11 * WIDTH} y1={sy} y2={sy} />;
          })}
        </g>
      )}

      {/* the station from above where the mower knows it, around the mower docked at its point */}
      {dockFootprint &&
        stations.map((station) => (
          <polygon
            key={station.id}
            className={styles.dockFootprint}
            data-dock-footprint={station.id}
            points={pointsAt(outlineAt(dockFootprint, station.position.x, station.position.y, station.heading), toScreen)}
          />
        ))}
    </>
  );
}

// the docks on it. awaited: the mower is on its way there
export function MapDocks({at: {toScreen, scale, k}, stations, icons, body, dockFootprint, awaited}: {
  at: At;
  stations: MowerMap['docking_stations'];
  icons: Settings['icons'];
  body: MowerBody | null | undefined;
  dockFootprint: Outline | null;
  awaited: boolean;
}) {
  const icon = dockIcon(icons?.dock);
  const set = 8 * k * (icons?.dockSize ?? 1);
  // at its real size as long as the station drawn, a sign as long as the mower's own or a common one
  const reach = dockFootprint?.map(([x]) => x);
  const long = icon.real?.length ?? (reach ? Math.max(...reach) - Math.min(...reach) : YF_STATION.length);
  const half = dockAtReal(icons) ? Math.max((long / 2) * scale, icons?.dockRealSize ? LEAST_REAL * k : set) : set;
  return (
    <>
      {stations.map((station) => {
        const [sx, sy] = toScreen(station.position.x, station.position.y);
        if (icon.real) {
          // a real station under the docked mower, at its front or behind a mower that backs in. the station's heading is
          // the way onto the contacts either way
          const {real} = icon;
          const ahead = 'behind' in real ? real.behind : (body?.front ?? 0.43) + real.pins - real.length / 2;
          const c = toScreen(station.position.x + Math.cos(station.heading) * ahead, station.position.y + Math.sin(station.heading) * ahead);
          return (
            <g
              key={station.id}
              className={styles.dock}
              transform={`translate(${c.join(' ')}) rotate(${(-station.heading * 180) / Math.PI}) scale(${half})`}
            >
              <DockArt icon={icon} awaited={awaited} />
            </g>
          );
        }
        return (
          <g key={station.id} className={styles.dock} transform={`translate(${sx} ${sy}) scale(${half})`}>
            <DockArt icon={icon} awaited={awaited} />
          </g>
        );
      })}
    </>
  );
}
