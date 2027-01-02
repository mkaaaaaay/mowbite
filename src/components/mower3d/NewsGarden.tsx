import {boundsOf, fitIn, gardenFit, MOWER_SIZE, pointsOf, toMapOf, toScreenOf, type Fit} from '@/components/mapFrame';
import {GardenThing} from '@/components/gardenLife';
import {GardenDefs, gardenThings, ownOf} from '@/components/gardenLook';
import {MapGround, MapPictures} from '@/components/MapGround';
import mapStyles from '@/components/MapView.module.css';
import {MowerMarker} from '@/components/MowerMarker';
import {useMowerAbove} from '@/hooks/useMowerAbove';
import {useMowerMap, type MowerMap} from '@/hooks/useMowerMap';
import {angleOffsetOf, numParam, useMowerParams} from '@/hooks/useMowerParams';
import {useMowHistory, type PastJob} from '@/hooks/useMowHistory';
import {placedAt, polygonArea} from '@/lib/geometry';
import {bladeCut, USUAL_CUT, useMowerBody, usePlannerSettings, type MowerBody} from '@/lib/mowerBody';
import {PARAM, PARAM_DEFAULTS} from '@/lib/openmower';
import {excerptOf, mainLawn, marksOn, mowerSpot} from '@/lib/realmap/excerpt';
import {DAY} from '@/lib/realmap/light';
import {drawMapOnce} from '@/lib/realmap/picture';
import {edgesOf, stripesOf} from '@/lib/realmap/stripes';
import {SHARPEST} from '@/lib/realmap/tiles';
import {picturedOn, worldOf, type Box} from '@/lib/realmap/world';
import {settingsStore, type Settings} from '@/lib/settings';
import {useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore} from 'react';
import styles from './News.module.css';

// the last mows decide how the stripes go, without them after this long the areas' angles do (ms)
const JOBS_MS = 3000;
const NOTHING = new Float32Array();
const NONE_HIDDEN = new Set<never>();

interface Given {
  map: MowerMap;
  settings: Settings;
  body: MowerBody | null;
  blade: number;
  angles: ReturnType<typeof angleOffsetOf>;
  passes: number;
  jobs: PastJob[] | null;
  // the picture (px) and how much of it is covered at the top and at the bottom
  size: {wide: number; high: number; head: number; covered: number};
}
type Scene = NonNullable<ReturnType<typeof sceneOf>>;

// what the picture shows, null without a lawn
function sceneOf({map, settings, body, blade, angles, passes, jobs, size}: Given) {
  const [bounds, lawn] = [boundsOf(map), mainLawn(map.areas)];
  if (!bounds || !lawn) return null;
  const fit: Fit = {...fitIn(bounds), minX: bounds.minX, minY: bounds.minY};
  const areas = [...map.areas].sort((a, b) => polygonArea(b.outline) - polygonArea(a.outline));
  const look = gardenThings(map.areas, settings.looks, body, gardenFit(fit), {...ownOf(settings), ...angles});
  const stripes = stripesOf(areas, {edges: edgesOf(areas), look, jobs, blade, passes});
  const world = worldOf(areas, look, gardenFit(fit), (area) => stripes[area.id]);
  const {box, seen} = excerptOf(lawn.outline, marksOn(lawn, areas, look), size);

  const perPx = (box[2] - box[0]) / size.wide;
  const toMap = toMapOf(fit);
  const round = [...look.things.values()].flatMap((t) =>
    t.places.map((pl) => {
      const [x, y] = toMap(pl.cx, pl.cy);
      return {x, y, r: Math.max(pl.w, pl.h) / 2 / fit.scale};
    }),
  );
  const long = body ? body.front + body.rear : MOWER_SIZE;
  const upper: Box = [seen[0], (seen[1] + seen[3]) / 2, seen[2], seen[3] - size.head * perPx];
  const spot = mowerSpot(lawn, areas, round, stripes[lawn.id], {long, wide: body?.width ?? long}, upper);
  // (its pose is where it turns around, not its middle)
  const ahead = body ? (body.front - body.rear) / 2 : 0;
  const mower = spot && {...placedAt(spot.x, spot.y, spot.heading)(-ahead, 0), heading: spot.heading};
  const pictures = picturedOn(areas, look);

  // the same part in the map's svg units
  const toScreen = toScreenOf(fit);
  const [left, low, right, top] = box;
  const viewBox = [...toScreen(left, top), (right - left) * fit.scale, (top - low) * fit.scale].join(' ');
  const outlines = new Map(areas.map((a) => [a.id, pointsOf(a.outline, fit)]));
  return {fit, areas, outlines, look, pictures, world, left, top, perPx, viewBox, at: {toScreen, scale: fit.scale, k: perPx * fit.scale}, mower, body, blade, icons: settings.icons};
}

// the own garden on the realistic map at noon, all mown, as a picture. start: it may be drawn, onCant: it can't. model: the
// mower has a 3D model
export function NewsGarden({start, model, onCant}: {start: boolean; model: boolean; onCant: () => void}) {
  const uid = 'n' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const map = useMowerMap();
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const body = useMowerBody();
  const planner = usePlannerSettings();
  const params = useMowerParams();
  const jobs = useMowHistory();
  const frame = useRef<HTMLDivElement>(null);
  const ground = useRef<HTMLCanvasElement>(null);
  const crowns = useRef<HTMLCanvasElement>(null);
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), JOBS_MS);
    return () => clearTimeout(timer);
  }, []);

  // what's there once it may be drawn, it stays the same then
  const [scene, setScene] = useState<Scene | null>(null);
  const [drawn, setDrawn] = useState(false);
  const cant = useEffectEvent(onCant);
  const make = useEffectEvent(() => {
    const el = frame.current!;
    const css = getComputedStyle(el);
    const px = (name: string) => parseFloat(css.getPropertyValue(name)) || 0;
    const made = map && sceneOf({
      map,
      settings,
      body,
      blade: (bladeCut(body, planner) ?? USUAL_CUT).blade,
      angles: angleOffsetOf(params),
      passes: numParam(params, PARAM.outlineCount) ?? PARAM_DEFAULTS[PARAM.outlineCount],
      jobs,
      size: {wide: el.clientWidth, high: el.clientHeight, head: px('--head'), covered: px('--fade')},
    });
    if (made) setScene(made);
    else cant();
  });
  const ready = start && (!!jobs || late);
  useEffect(() => {
    if (!ready) return;
    const id = requestAnimationFrame(() => make());
    return () => cancelAnimationFrame(id);
  }, [ready]);
  useEffect(() => {
    if (!scene || !ground.current || !crowns.current) return;
    const {world, blade, left, top, perPx} = scene;
    const sharp = Math.min(SHARPEST, window.devicePixelRatio);
    for (const c of [ground.current, crowns.current]) [c.width, c.height] = [Math.round(c.clientWidth * sharp), Math.round(c.clientHeight * sharp)];
    const cuts = {runs: NOTHING, live: NOTHING, all: true, blade};
    return drawMapOnce({ground: ground.current, crowns: crowns.current}, {world, cuts, light: DAY}, {left, top, fine: sharp / perPx}, (all) => (all ? setDrawn(true) : cant()));
  }, [scene]);
  const above = useMowerAbove(drawn ? DAY : null);

  const svg = scene && {className: `${mapStyles.garden} ${mapStyles.real}`, viewBox: scene.viewBox, preserveAspectRatio: 'xMidYMid slice'};
  return (
    <div ref={frame} className={styles.garden} data-news-garden={drawn ? 'ready' : 'loading'} aria-hidden>
      {svg && (
        <svg {...svg}>
          <GardenDefs uid={uid} m={scene.fit.scale} lawns={scene.look.angles} clips={scene.look.clips} />
          <MapGround
            at={scene.at}
            loupe={false}
            things={false}
            areas={scene.areas}
            outlinePoints={scene.outlines}
            hidden={NONE_HIDDEN}
            uid={uid}
            look={scene.look}
            scene={null}
            edges={null}
            tiles={[]}
            coverLayer={null}
            decor
            onAreaClick={() => {}}
          />
        </svg>
      )}
      <canvas ref={ground} />
      {svg && (
        <svg {...svg}>
          <MapPictures areas={scene.pictures} uid={uid} look={scene.look} m={scene.fit.scale} slope={DAY.slope} />
          {/* (the arrow of a mower without an icon looks out of place in it) */}
          {scene.mower && (above || (!model && scene.icons?.mower)) && (
            <MowerMarker mower={scene.mower} poses={null} fit={scene.fit} k={scene.at.k} icons={scene.icons} body={scene.body} above={above} outline={false} showIcon blades={false} still />
          )}
        </svg>
      )}
      <canvas ref={crowns} />
      {svg && (
        <svg {...svg}>
          {scene.pictures.map((a) => (
            <GardenThing key={a.id} uid={uid} thing={scene.look.things.get(a.id)!} off={a.properties.active === false} part="over" />
          ))}
        </svg>
      )}
    </div>
  );
}
