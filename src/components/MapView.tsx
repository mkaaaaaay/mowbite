'use client';

import {useDockFootprint} from '@/hooks/useGeometry';
import {useToolsLeft} from '@/hooks/useToolsLeft';
import type {MowerMap, Point} from '@/hooks/useMowerMap';
import {liveGlide} from '@/hooks/useMowerPosition';
import {isLive, useMowerStateValue} from '@/hooks/useMowerState';
import {polygonArea} from '@/lib/geometry';
import {settingsStore} from '@/lib/settings';
import {bladeCut, isPin, pinAt, useMowerBody, usePlannerSettings} from '@/lib/mowerBody';
import {handleRadius, meterGrid} from '@/lib/mapGrid';
import {thingsAt} from '@/lib/mapHits';
import {useMowerAbove} from '@/hooks/useMowerAbove';
import {brightnessIn} from '@/lib/realmap/light';
import {picturedOn} from '@/lib/realmap/world';
import {layerOn, offersLayer, thingOn, type Layer, type MapOffers, type ThingKey} from '@/lib/mapThings';
import MapControls from './MapControls';
import {useMapCoverage} from './useMapCoverage';
import {useMapGarden} from './useMapGarden';
import {useMapImagery} from './useMapImagery';
import {useMapLines} from './useMapLines';
import {switchedOff, useMapPrefs} from './useMapPrefs';
import {Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import styles from './MapView.module.css';
import {fmt, tr, useLang} from '@/lib/i18n';
import {calm, useHalloween} from '@/lib/eggs';
import {CELL_M} from '@/lib/coverage';
import {CoverInfo} from './CoverInfo';
import {rimsPath} from './gardenLife';
import {pointsOf} from './mapFrame';
import {DeletePoint, useDeletePoint} from './MapDeletePoint';
import {drawnOn} from './mapDrawn';
import {MapEdges} from './MapEdges';
import {MapDocks, MapGrid, MapGround, MapPictures} from './MapGround';
import {PENDING, thingHandles, type Active, type Dragging, type Gesture, type Held, type Pointers} from './mapHandles';
import {LiveLoupe, Loupe, LOUPE_ZOOM} from './MapLive';
import {MapMarks} from './MapMarks';
import {MapOver} from './MapOver';
import type {MapViewProps} from './mapViewProps';
import {MowerMarker} from './MowerMarker';
import {useMapAsk} from './useMapAsk';
import {useMapDrag} from './useMapDrag';
import {GLIDING, useMapGlide} from './useMapGlide';
import {useMapPicks} from './useMapPicks';
import {useMapPointers} from './useMapPointers';
import {useMapTaps} from './useMapTaps';
import {useMapView} from './useMapView';
import {useRealGround} from './useRealGround';
import {useRealMap} from './useRealMap';
import {OVERSCAN, pageWaits, useMapZoom} from './useMapZoom';

const NO_LAYERS_HIDDEN = new Set<Layer>();
// how much of the rest of the map is left while a thing on it is set
const REST = 0.28;

// the two layers on it (ground and over, see renderContent), each one the phone's gpu keeps drawn on its own
const LAYER: React.CSSProperties = {position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', willChange: 'transform'};
const OVER: React.CSSProperties = {...LAYER, pointerEvents: 'none', background: 'none', boxShadow: 'none'};
// the ground of the map (draw), kept as it was while a point is held or the angle is turned (still) and the view stays:
// nothing on it changes meanwhile, it isn't gone through again for every move
const Ground = memo(
  function Ground({draw}: {draw: () => ReactNode; still: MowerMap | undefined; view: string}) {
    return draw();
  },
  (a, b) => !!b.still && a.still === b.still && a.view === b.view,
);
// what's drawn of the map in one svg (see renderContent)
type Part = 'all' | 'ground' | 'pictures' | 'plan' | 'dock' | 'settled' | 'live' | 'mower' | 'crowns' | 'rim' | 'over' | 'loupe';
const LAYERS: Part[] = ['settled', 'live', 'mower', 'crowns'];
const drawsPart = (part: Part, p: Part) => part === 'all' || part === 'loupe' || part === p;

// the layer over the mower: its outline there stands still, the filter would run again for every frame
const paused = (svg: SVGSVGElement | null) => svg?.pauseAnimations();

function MapView(props: MapViewProps) {
  const {
    map, mower, emergency, selectedAreaId, onSelectArea, onMoveVertex, onDecorate, onUndo, pickingPoints, pendingPoints, follow, pin,
    snap, bare = false, track, progress, zoomable, pieces, sim, draw, onClickEmpty, decor, bodyOverride, allLayers, stillMap, boxed,
  } = props;
  useLang();
  const svgRef = useRef<SVGSVGElement | null>(null);
  // the svg isn't there on the first render while the map is still loading, so effects that need it
  // depend on this instead of running once on mount
  const [svgEl, setSvgEl] = useState<SVGSVGElement | null>(null);
  const attachSvg = useCallback((el: SVGSVGElement | null) => {
    svgRef.current = el;
    setSvgEl(el);
  }, []);
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const pointersRef = useRef<Pointers>(new Map());
  const gestureRef = useRef<Gesture>({moved: false, pinchDist: null});
  // what's seen of the map, its square, and what moves under it: both layers
  const seenRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  // drawn realistic, where the device can: else as the garden
  const [cant, setCant] = useState(false);
  // tried again when the page is opened again (MapKeeper keeps the editor's map)
  useEffect(() => () => setCant(false), []);
  const realMap = props.mapStyle === 'real' && !cant && !!zoomable;
  const prefs = useMapPrefs(realMap);
  const {imagery, setImagery, showGrid, planStyle, coverage: coverPref, setCoverage: setCoverMode} = prefs;
  const hidden = allLayers ? NO_LAYERS_HIDDEN : prefs.hidden;
  const [svgPx, setSvgPx] = useState(0);
  // how much of the square's height is seen (0..1)
  const [tall, setTall] = useState(1);
  const layersAsk = useMapAsk();
  const {open: layersOpen, openLayers, thing} = layersAsk;
  // not open any more when the page is opened again (MapKeeper keeps the editor's map)
  useEffect(() => () => openLayers(false), [openLayers]);
  // the mower glides on its own (MowerMarker), the view only goes along with it in follow mode: every frame by moving
  // what's drawn (useMapGlide), a render of the whole map for every frame stuttered on phones. Both along the live poses
  // as they came when the mower is the live one, at the same frame time: the mower stays right in the middle
  const livePoses = liveGlide(mower);
  // a simulated drive played back: its mower in place of the live one, from where the drive starts
  const simStart = useMemo(() => {
    const f = sim?.frames[0];
    return f ? {x: f[1], y: f[2], heading: f[3]} : null;
  }, [sim]);
  const markerMower = sim ? (simStart ?? undefined) : mower;
  // what the real one is at, its icon and the dock's show it. (not on a map that isn't shown, like the one drawn ahead in
  // MapKeeper: the browser would keep drawing for icons that move)
  const real = !!mower && !sim && !!svgEl;
  const charging = useMowerStateValue((l) => real && isLive(l) && !!l.state?.is_charging);
  const awaited = useMowerStateValue((l) => real && isLive(l) && l.state?.current_state === 'DOCKING') && !emergency;
  const ownBody = useMowerBody();
  const body = bodyOverride ?? ownBody;
  const plannerSettings = usePlannerSettings();
  const blade = useMemo(() => bladeCut(body, plannerSettings), [body, plannerSettings]);
  const dockFootprint = useDockFootprint();
  // its buttons, and whether they're on the left
  const tools = !!zoomable && !bare;
  const toolsLeft = useToolsLeft() && tools;

  // what's drawn of the map (the areas, the garden, the real edges): while a point of an area is dragged the map as it
  // was when it was picked up, the area being dragged goes along as its outline and points over it. worked out again
  // once it's let go, not for every move. the same while the mowing angle is turned
  const still = held?.map ?? stillMap;
  const shapeMap = still ?? map;
  const turning = !!stillMap;
  useEffect(() => (turning ? pageWaits() : undefined), [turning]);

  const view = useMapView(props, dragging?.bounds ?? held?.bounds, tall);
  const {drawn, scale, toScreen, toLocal, shown, svgBox, k, pxPerMeter, following, glides} = view;
  const glide = useMapGlide(view, {livePoses, frameRef, sheetRef});
  const {drawnBox} = glide;

  // outlines as svg point strings, rebuilt only when the map or the fit changes, not every frame
  const outlinePoints = useMemo(() => {
    const out = new Map<string, string>();
    for (const a of shapeMap.areas) out.set(a.id, pointsOf(a.outline, drawn));
    return out;
  }, [shapeMap, drawn]);
  // the places where the body came too close get their cm once the map shows less than about 12 m across
  const marginLabels = shown.size / scale <= 12;
  // the area being edited. a pin picked while decorating isn't one, it moves as a whole by its middle
  const selectedArea = map.areas.find((a) => a.id === selectedAreaId && !isPin(a));
  const activeIndex =
    active && selectedArea && active.areaId === selectedArea.id && active.index < selectedArea.outline.length
      ? active.index
      : null;
  // one of its points being dragged: the area and the point drawn from where it is now (live), the rest stays as it is
  const gliding = !!dragging && !!selectedArea && dragging.areaId === selectedArea.id && !!onMoveVertex;
  // a pin being moved (decorating): drawn where the finger has it (LivePin), on the map it stays where it was until it's
  // let go
  const draggedPin = dragging ? map.areas.find((a) => a.id === dragging.areaId && isPin(a)) : undefined;
  const glidingPin = onMoveVertex ? draggedPin : undefined;

  // big areas first so small ones on top stay clickable
  const areasBySize = useMemo(
    () => [...shapeMap.areas].sort((a, b) => polygonArea(b.outline) - polygonArea(a.outline)),
    [shapeMap],
  );
  const {garden, uid, look, scene, edges, canopies, covers, history, cutTrack, lifeNow} = useMapGarden(props, {
    settings, frame: drawn, body, blade, hidden, real: realMap, shapeMap, areas: areasBySize, held, dragging, setHeld, glidingPin,
  });
  const visibleAreas = useMemo(() => areasBySize.filter((a) => !hidden.has(a.properties.type as Layer)), [areasBySize, hidden]);
  const pictured = realMap && look ? picturedOn(visibleAreas, look) : [];
  const halloween = useHalloween();
  const cover = useMapCoverage(props, coverPref, drawn);
  // with the coverage shown the map is for looking: a tap shows a square's numbers, nothing is picked or moved
  const editing = cover.mode === 'off';
  const realShown = useRealMap(realMap && look ? {areas: visibleAreas, look, jobs: history, cutTrack, now: lifeNow} : null, {
    track, progress, fit: drawn, blade, datum: props.datum, pxPerMeter, planned: planStyle === 'dashed' && !hidden.has('stripes'), transit: !hidden.has('transit'),
  });
  const above = useMowerAbove(realShown?.light ?? null);
  const {planLines, settledOf, settledLines, liveLines, cut} = useMapLines(props, {
    fit: drawn, blade, hidden, covered: !editing, real: realShown?.lines ?? null, planStyle, night: halloween.night, scene, edges,
  });

  const {deletable, deletePoint, deletedAt, forget} = useDeletePoint(props, selectedArea, activeIndex, () => setActive(null));
  const pickedThing = editing && !pickingPoints && selectedAreaId && look ? look.things.get(selectedAreaId) : undefined;
  const handles = glidingPin ? null : thingHandles(pickedThing, k);
  // what the svg draws, in meters
  const [left, bottom] = toLocal(drawnBox.x, drawnBox.y + drawnBox.size);
  const [right, top] = toLocal(drawnBox.x + drawnBox.size, drawnBox.y);
  const box = {left, right, bottom, top};
  const {sources, source, tiles, onTileError, onTileLoad, align, hint: imageryHint} = useMapImagery(props, {imagery, settings, box, pxPerMeter, svgPx});
  const ground = useRealGround(look && realShown ? {areas: visibleAreas, look, ...realShown} : null, {
    fit: drawn, box: drawnBox, bare: tiles.length > 0, faint: !!props.onSelectArea && (!!selectedArea || !!pickingPoints), seenRef, sheetRef, there: !!svgEl, onCant: () => setCant(true),
  });
  const grid = zoomable && showGrid ? meterGrid(box, pxPerMeter) : null;

  // with the layers open a tap asks what's there instead of picking or setting something, unless the map is drawn on
  const asks = tools && !pickingPoints && !decor && !props.overlay;
  const asking = asks && layersOpen;
  const picks = useMapPicks(props, view, {svgRef, frameRef, areas: areasBySize, selectedArea, hidden, look, handles, editing: editing && !asking});
  const zoom = useMapZoom(view, glide, {zoomable: !!zoomable, svgEl, frameRef, sheetRef, clientToSvg: picks.clientToSvg});
  const drag = useMapDrag(props, view, picks, {svgRef, frameRef, pointersRef, gestureRef, dragging, setDragging, setHeld, active, setActive, handles, pickedThing, settings});
  const {live, finger, snapMark} = drag;
  const {onPointerDown, onPointerMove, onPointerEnd, holdHint} = useMapPointers(props, view, glide, zoom, picks, drag, {
    svgRef, frameRef, pointersRef, gestureRef, dragging, selectedArea, handles, editing: editing && !asking,
  });

  // the mower's outline, without its icon it shows where the mower is
  const bodyShown = !!body && (layerOn(hidden, 'body') || !layerOn(hidden, 'mowerIcon'));
  const askAt = ([x, y]: [number, number], reach: number) => {
    const found = thingsAt({x, y}, reach, drawnOn(props, {hidden, body, blade, cut, mower: sim ? sim.clock.at(performance.now()) : mower, outline: bodyShown, selectedArea, grade: cover.gradeAt([x, y])}));
    const onGrid = grid && (grid.xs.some((g) => Math.abs(g - x) <= reach) || grid.ys.some((g) => Math.abs(g - y) <= reach));
    layersAsk.ask({x, y}, !found.length && onGrid ? ['grid'] : found);
  };
  const {taps, onAreaClick} = useMapTaps(props, picks, {
    gestureRef, selectedArea, editing, pickCover: cover.pickAt, letGo: () => setActive(null), ask: asking ? askAt : undefined,
  });

  // the width the map takes on screen: the frame's, the svg is bigger. and what's seen of its height
  useEffect(() => {
    const el = frameRef.current ?? svgEl;
    if (!el) return;
    const seen = seenRef.current;
    const ro = new ResizeObserver(() => {
      const {width} = el.getBoundingClientRect();
      setSvgPx(width);
      if (seen && width) setTall(Math.min(1, seen.getBoundingClientRect().height / width));
    });
    ro.observe(el);
    if (seen) ro.observe(seen);
    return () => ro.disconnect();
  }, [svgEl]);

  // an empty map is drawn while points are set on it: a frame round 0,0 without a mower to put it round
  if (map.areas.length === 0 && !mower && !pickingPoints) return null;
  // as big as the points of the area picked up while one of them is dragged, they don't all change with every move
  const heldArea = held && selectedArea ? held.map.areas.find((a) => a.id === selectedArea.id) : undefined;
  const vertexR = selectedArea ? handleRadius((heldArea ?? selectedArea).outline, pxPerMeter) : 2.5;

  const marker = markerMower && {
    mower: markerMower,
    poses: sim ? sim.clock : livePoses,
    fit: drawn,
    icons: settings.icons,
    body,
    above,
    outline: bodyShown,
    showIcon: !body || layerOn(hidden, 'mowerIcon'),
    emergency,
    blades: real && track?.at(-1)?.at(-1)?.b === true,
    charging,
  };
  // the plan, the grid and the dock lie in the layer over the ground: a plan that changes doesn't draw the garden again.
  // a dock that moves gets a layer of its own, over the plan's
  const [planPart, dockPart]: Part[] = awaited ? ['plan', 'dock'] : ['settled', 'settled'];
  // the plan over the crowns: while it's turned in a layer of its own, they'd be drawn again with it
  const rimPart: Part = turning ? 'rim' : 'crowns';
  // (the realistic ground lies over the ground's own layer, its pictures over it)
  const layers = [...(pictured.length ? (['pictures'] as Part[]) : []), ...(awaited ? [planPart, dockPart] : []), ...LAYERS, ...(turning ? [rimPart] : [])];
  const docksIn = (k: number, layer: 'plate' | 'hood') => (
    <MapDocks at={{toScreen, scale, k}} stations={map.docking_stations} icons={settings.icons} body={body} dockFootprint={dockFootprint} awaited={awaited} layer={layer} />
  );
  // part: the map on the ground, the lines that grow while the mower drives (the strip the blade cut, the track, what's
  // left to mow), or what's over it and changes often (the mower, the crowns over it, the picked area and its points),
  // drawn as layers on a map that can move: a mower driving along doesn't draw all the garden again. loupe: all but the
  // garden's pictures, it comes up with every point picked up (their patterns would be on the page twice too)
  const renderContent = (k: number, part: Part = 'all') => (
    <>
      {drawsPart(part, 'ground') && (
        <MapGround
          at={{toScreen, scale, k}}
          loupe={part === 'loupe'}
          things={!scene && !realMap}
          areas={areasBySize}
          outlinePoints={outlinePoints}
          hidden={hidden}
          uid={uid}
          look={look}
          scene={scene}
          edges={realMap ? null : edges}
          glidingPin={glidingPin}
          draggedId={dragging?.areaId}
          tiles={tiles}
          onTileError={onTileError}
          onTileLoad={onTileLoad}
          coverLayer={realMap ? null : cover.layer}
          decor={!!decor}
          onAreaClick={onAreaClick}
        />
      )}
      {part === 'pictures' && look && realShown && <MapPictures areas={pictured} uid={uid} look={look} m={scale} slope={realShown.light.slope} />}
      {drawsPart(part, planPart) && (
        <>
          {planLines}
          <MapGrid at={{toScreen, scale, k}} grid={grid} stations={map.docking_stations} dockFootprint={dockFootprint} />
        </>
      )}
      {drawsPart(part, dockPart) && docksIn(k, 'plate')}
      {/* (the realistic ground lies over the ground's own layer) */}
      {drawsPart(part, 'settled') && part !== 'loupe' && realMap && cover.layer}
      {drawsPart(part, 'settled') && (part === 'loupe' ? settledOf(false) : settledLines)}
      {drawsPart(part, 'live') && liveLines}
      {/* the mower in a layer of its own under the crowns: it's drawn again every frame, the crowns aren't */}
      {drawsPart(part, 'mower') && marker && (
        <MowerMarker {...marker} k={k} ghost={halloween.night} hat={halloween.day} />
      )}
      {drawsPart(part, 'mower') && docksIn(k, 'hood')}
      {/* the crowns in one of their own too, with the plan and the real edges over them, only where they are (else they'd
          be twice): the track over them changes with every pose, it's in the layer over this one */}
      {drawsPart(part, 'crowns') && part !== 'loupe' && (
        <>
          {canopies}
          {covers.length > 0 && (
            <defs>
              <clipPath id={uid + 'rim'}>
                <path d={rimsPath(covers)} />
              </clipPath>
            </defs>
          )}
        </>
      )}
      {drawsPart(part, rimPart) && part !== 'loupe' && covers.length > 0 && (
        <g className={styles.overCrown} clipPath={`url(#${uid}rim)`}>
          {planLines}
          {settledLines}
        </g>
      )}
      {drawsPart(part, 'over') && (
        <>
        {part !== 'loupe' && marker && covers.length > 0 && (
          <MowerMarker {...marker} k={k} under covers={covers} coverId={uid + 'under'} />
        )}
        {/* the track over the crowns, cut to them */}
        {part !== 'loupe' && covers.length > 0 && <g className={styles.overCrown} clipPath={`url(#${uid}rim)`}>{liveLines}</g>}
        {/* the map editor's: the areas show nothing of their own on the realistic ground */}
        {realMap && props.onSelectArea && <MapEdges at={{toScreen, scale, k}} areas={visibleAreas} picked={selectedArea} uid={uid + part} />}
        <MapOver
          at={{toScreen, scale, k}}
          props={props}
          selectedArea={selectedArea}
          activeIndex={activeIndex}
          vertexR={vertexR}
          dragging={dragging}
          gliding={gliding}
          glidingPin={glidingPin}
          live={live}
          snapMark={snapMark}
          handles={handles}
          look={look}
          uid={uid}
          hidden={hidden}
          settings={settings}
          showMidpoint={picks.showMidpoint}
        />
        </>
      )}
    </>
  );

  // the pointer on the map: on the svg, or on the sheet both layers lie on
  const events = {
    onPointerDown,
    onPointerMove,
    onPointerUp: onPointerEnd,
    onPointerCancel: onPointerEnd,
    ...taps,
  };
  const after = (
    <MapMarks at={{toScreen, scale, k}} fit={drawn} props={props} body={body} hidden={hidden} marginLabels={marginLabels} grabbable={picks.grabbable} />
  );
  const offers: MapOffers = {
    body: !!body,
    swath: !!blade,
    planParts: !!pieces?.length,
    planMopUp: !!pieces?.some((q) => q.mopUp),
    planRest: !!progress,
    planner: !!plannerSettings,
  };
  // the thing being set stands out while the rest steps back (--dim in the css), unless there's nothing of it on the map
  const none: Partial<Record<ThingKey, boolean>> = {
    stripes: !props.stripes?.length && !props.loops?.length && !pieces?.length,
    planTodo: !progress?.todo.length,
    ...(!track?.length && !props.pastTrack?.length && !sim && {track: true, transit: true, swath: !props.beforeTrack?.length}),
    trackBefore: !props.beforeTrack?.length,
    planTurns: !offers.planParts,
    planTransit: !offers.planParts,
    planMopUp: !offers.planMopUp,
    margins: !props.marginPlaces?.length,
    checks: !props.fitPlaces?.length && !props.turnPlaces?.length,
    ...(cover.mode === 'off' && {coverGood: true, coverOk: true, coverBad: true}),
  };
  const standsOut = layersOpen && thing && !none[thing] && thingOn(thing, {hidden, showGrid}) ? {'--dim': REST, [`--dim-${thing}`]: 1} : undefined;
  const dark = realShown ? brightnessIn(realShown.light) : 1;
  const frameStyle = {...standsOut, ...(dark < 1 && {'--map-dim': `brightness(${dark.toFixed(2)})`})} as React.CSSProperties;
  // where a point of the map is on what's seen of it (px), and how high that is
  const seenPx = tall * svgPx;
  const onFrame = (p: Point) => {
    const [sx, sy] = toScreen(p.x, p.y);
    return {x: ((sx - shown.x) / shown.size) * svgPx, y: ((sy - shown.y) / shown.size) * svgPx - (svgPx - seenPx) / 2};
  };
  const layered = zoomable || glides;
  const svgClass = [styles.svg, zoomable ? styles.zoomable : '', garden ? styles.garden : '', realMap ? styles.real : ''].filter(Boolean).join(' ');
  const svg = (
    <svg
      ref={attachSvg}
      className={svgClass}
      // for the page around it: the garden style's paving lets the page show through
      data-garden={garden || undefined}
      // (gliding along the mower: GLIDE windows around the anchor, slid along under the frame; a map that can be moved: SPAN
      // views round its middle)
      viewBox={`${drawnBox.x} ${drawnBox.y} ${drawnBox.size} ${drawnBox.size}`}
      style={layered ? LAYER : undefined}
      {...(layered ? {} : events)}
    >
      {look?.defs}
      {scene?.defs}
      <Ground draw={() => renderContent(k, layered ? 'ground' : 'all')} still={still} view={`${k} ${svgBox.x} ${svgBox.y} ${svgBox.size} ${layered}`} />
      {!layered && draw?.({toScreen, scale, k})}
      {!layered && after}
    </svg>
  );
  if (!layered) return svg;

  // magnified copy of the map above the finger, the finger hides the point otherwise
  let loupe = null;
  const dragged =
    dragging && (dragging.areaId === PENDING ? pendingPoints?.[dragging.index] : draggedPin ? pinAt(draggedPin) : selectedArea?.outline[dragging.index]);
  if ((gliding && selectedArea) || glidingPin) {
    loupe = (
      <LiveLoupe live={live} toScreen={toScreen} size={shown.size} garden={garden} real={realMap}>
        {renderContent(k / LOUPE_ZOOM, 'loupe')}
      </LiveLoupe>
    );
  } else if (finger && dragged) {
    loupe = (
      <Loupe finger={finger} at={toScreen(dragged.x, dragged.y)} size={shown.size} garden={garden} real={realMap}>
        {renderContent(k / LOUPE_ZOOM, 'loupe')}
      </Loupe>
    );
  }

  return (
    <div className={styles.wrap} data-tools-left={toolsLeft || undefined}>
      <div ref={seenRef} className={[styles.frame, glides ? styles.frameGliding : ''].filter(Boolean).join(' ')} style={frameStyle}>
        <div ref={frameRef} className={styles.square}>
          <div ref={sheetRef} style={glides ? GLIDING : OVERSCAN} {...events}>
            {svg}
            {ground.under}
            {layers.map((part) => (
              <Fragment key={part}>
                <svg ref={calm} className={svgClass} viewBox={svg.props.viewBox} style={OVER}>
                  {renderContent(k, part)}
                  {part === 'live' && draw?.({toScreen, scale, k})}
                </svg>
                {part === 'mower' && ground.over}
              </Fragment>
            ))}
            <svg
              ref={paused}
              className={svgClass}
              viewBox={svg.props.viewBox}
              style={OVER}
            >
              {renderContent(k, 'over')}
              {after}
            </svg>
          </div>
        </div>
      </div>
      {loupe}
      {cover.cell && cover.mode !== 'off' && (
        <CoverInfo
          cell={cover.cell}
          mode={cover.mode}
          toolsLeft={toolsLeft}
          at={(() => {
            // where the square is in the map, its numbers go next to it
            const {x, y} = onFrame({x: cover.cell.x + CELL_M / 2, y: cover.cell.y + CELL_M / 2});
            return svgPx > 0 && x >= 0 && y >= 0 && x <= svgPx && y <= seenPx ? {x, y, width: svgPx, height: seenPx} : null;
          })()}
          onClose={() => cover.setCell(null)}
        />
      )}
      {tools && (
        <MapControls
          onZoom={zoom.zoomCenter}
          sources={sources}
          source={source}
          imagerySettings={settings.imagery}
          onSource={setImagery}
          align={align}
          layersOpen={layersOpen}
          onLayersOpen={(open) => openLayers(open, asks)}
          thing={thing}
          onThing={layersAsk.setThing}
          here={layersAsk.here}
          onHere={layersAsk.setHere}
          frame={seenRef}
          offers={offers}
          switchedOff={switchedOff(prefs, (l) => offersLayer(offers, l))}
          // (the map editor has decorating in the map's settings, no link to itself in the layers)
          real={props.onReal && {on: props.mapStyle === 'real', drawn: realMap, onChange: props.onReal, decorateLink: !props.onSelectArea}}
          boxed={boxed}
          coverage={
            // wifi off once the log has none
            cover.offered
              ? {
                  wifi: !cover.cells || cover.cells.some((c) => c.wifi !== null),
                  none: cover.none,
                  value: cover.mode,
                  // the editor's map: says that editing waits while the coverage is shown
                  paused: !editing && !!onSelectArea,
                  onChange: (c) => {
                    setCoverMode(c);
                    cover.setCell(null);
                    // shown, it's for looking: an area being edited is let go
                    if (c !== 'off' && selectedAreaId) onClickEmpty?.();
                  },
                }
              : undefined
          }
          reset={
            view.view || view.restore || (following && view.followZoom !== 1)
              ? {
                  follow: following,
                  onReset: view.reset,
                }
              : null
          }
          pin={pin}
          snap={editing ? snap : undefined}
          decorate={editing ? onDecorate : undefined}
          follow={
            follow
              ? {
                  on: following,
                  onToggle: () => {
                    // carries on from what's on screen instead of jumping to the whole map
                    if (following) view.setView(shown);
                    view.setFree(following);
                  },
                }
              : undefined
          }
        />
      )}
      {grid && <span className={styles.gridLabel} data-grid-label>{tr('grid {n} m', {n: fmt(grid.step, grid.step < 1 ? 1 : 0)})}</span>}
      {deletable && <DeletePoint at={onFrame(selectedArea!.outline[activeIndex!])} width={svgPx} toolsLeft={toolsLeft} onDelete={deletePoint} />}
      {holdHint && deletedAt === null && <div className={styles.hintToast}>{tr('Hold to move')}</div>}
      {asking && layersAsk.tapped && (
        <span key={layersAsk.tapped.n} className={styles.tapped} style={{left: onFrame(layersAsk.tapped.at).x, top: onFrame(layersAsk.tapped.at).y}} />
      )}
      {asking && layersAsk.said && (
        <div key={`${layersAsk.said.text}${layersAsk.said.n}`} className={[styles.hintToast, styles.askHint].join(' ')} role="status">
          {tr(layersAsk.said.text === 'invite' ? 'Tap what you want to change' : 'Nothing here.')}
        </div>
      )}
      {imageryHint && <div className={styles.hintToast}>{tr("Esri's tiles don't load: the key was rejected or expired, or there's no internet")}</div>}
      {deletedAt !== null && onUndo && (
        <div className={styles.undoToast}>
          {tr('Point deleted')}
          <button
            onClick={() => {
              onUndo();
              forget();
            }}
          >
            {tr('Undo')}
          </button>
        </div>
      )}
    </div>
  );
}

// the dashboard draws again for every sensor value, the map only when something it shows changes
export default memo(MapView);
