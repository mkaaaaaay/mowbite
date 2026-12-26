import type {MapArea, MowerMap} from '@/hooks/useMowerMap';
import {angleOffsetOf, useMowerParams} from '@/hooks/useMowerParams';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {useLastRun} from '@/hooks/useMowerTrack';
import {useMowHistory} from '@/hooks/useMowHistory';
import {useWeather} from '@/hooks/useWeather';
import {realEdges, realInsides, type BladeCut, type MowerBody} from '@/lib/mowerBody';
import type {Settings} from '@/lib/settings';
import {useEffect, useId, useMemo, useState} from 'react';
import {coversOf, edgePaths, GardenThing, lifeOf, lifeScene, withoutKey} from './gardenLife';
import {GardenDefs, gardenThings} from './gardenLook';
import {layerOn, type Layer} from './MapControls';
import {gardenFit, type Fit} from './mapFrame';
import type {Dragging, Held} from './mapHandles';
import type {MapViewProps} from './mapViewProps';

export type MapGarden = ReturnType<typeof useMapGarden>;
// the garden style and the real edges of the areas: the pictures (look), the garden's life (scene) and the crowns over
// the mower, all null or empty in the plain style
export function useMapGarden({map, mower, track, mapStyle, sample, datum}: MapViewProps, {settings, frame, body, blade, hidden, shapeMap, areas, held, dragging, setHeld, glidingPin}: {
  settings: Settings;
  frame: Fit;
  body: MowerBody | null;
  // the strip its blade cuts, null: not known
  blade: BladeCut | null;
  hidden: Set<Layer>;
  // what's drawn of the map: as it was when a point of it was picked up, its areas in the order they're drawn
  shapeMap: MowerMap;
  areas: MapArea[];
  held: Held | null;
  dragging: Dragging | null;
  setHeld: (held: null) => void;
  glidingPin?: MapArea;
}) {
  const fit = useMemo(() => gardenFit(frame), [frame]);
  // the garden style: each mowing area's lawn in stripes along its mowing direction, ways and obstacles as their
  // pictures, a thing (tree, pond ...) placed inside the area's real edge (with the mower's sizes known, else inside
  // its outline) and cut to it should it still stick out
  const garden = mapStyle ? mapStyle === 'garden' : settings.mapStyle === 'garden';
  const uid = 'g' + useId().replace(/[^a-zA-Z0-9]/g, '');
  // the stripes go the way the mower mows: its mow_angle_offset too
  const {angleOffset, angleAbsolute} = angleOffsetOf(useMowerParams());
  const look = useMemo(() => {
    if (!garden) return null;
    const g = gardenThings(shapeMap.areas, settings.looks, body ?? null, fit, {
      variants: settings.lookVariants,
      sizes: settings.lookSizes,
      turns: settings.lookTurns,
      closed: settings.lookClosed,
      grounds: settings.lookGrounds,
      angleOffset,
      angleAbsolute,
    });
    return {...g, defs: <GardenDefs uid={uid} m={fit.m} lawns={g.angles} clips={g.clips} />};
  }, [garden, shapeMap, settings.looks, settings.lookVariants, settings.lookSizes, settings.lookTurns, settings.lookClosed, settings.lookGrounds, uid, fit, body, angleOffset, angleAbsolute]);
  // the garden's life (gardenLife): light after the sun, the season and the weather on the lawn, a mowing edge and
  // the lawn growing back since it was last cut. the time moves on every five minutes, the layers are worked out below
  const life = garden && !sample ? lifeOf(settings.garden) : null;
  const [lifeNow, setLifeNow] = useState(() => Date.now());
  useEffect(() => {
    if (!garden) return;
    const t = setInterval(() => setLifeNow(Date.now()), 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [garden]);
  const weather = useWeather(datum, !!life?.season && !!settings.weather);
  const rainSensor = useMowerStateValue((l) => !!l.state?.rain_detected);
  const history = useMowHistory(!!life?.growth);
  // the edges where the mower's body reached while the outlines were recorded with its middle
  const edgesOn = !!body && layerOn(hidden, 'edges');
  // the lines along them, and the lawn between the lines and the real edges: outside the mowing areas under them, in the
  // obstacles over them. the garden style's stones go along the lawn's, the obstacles keep the dashed line
  const edges = useMemo(
    () => (edgesOn && body ? edgePaths(shapeMap.areas, body, fit, !hidden.has('obstacle')) : null),
    [edgesOn, body, shapeMap, hidden, fit],
  );
  // a point let go: the real edges of the map as it is now worked out one after the other, the lines along them (with
  // the obstacles shrunk together) and the areas' own, then it's drawn with them. no frame takes all of it at once
  useEffect(() => {
    if (!held || dragging) return;
    const steps = [() => edgesOn && body && realEdges(map.areas, body), () => garden && body && realInsides(map.areas, body), () => setHeld(null)];
    let timer = setTimeout(function next() {
      steps.shift()?.();
      if (steps.length) timer = setTimeout(next);
    });
    return () => clearTimeout(timer);
  }, [held, dragging, map, body, garden, edgesOn, setHeld]);
  // the garden's life in its layers (gardenLife), the stones along the real edges when they're shown, else the outlines.
  // the mower only for the light round it at night, the trail only for the cuts: a position that came doesn't work the
  // life out again otherwise
  const nightMower = life?.sun ? mower : undefined;
  // the trail of a run going on, not the last run's shown while idle: that one comes from the history, fading
  const lastRun = useLastRun();
  const cutTrack = life?.growth && lastRun === null ? track : undefined;
  const cutWidth = blade?.blade;
  const scene = useMemo(
    () =>
      garden && !sample
        ? lifeScene({
            areas: shapeMap.areas,
            garden: settings.garden,
            looks: settings.looks,
            lookVariants: settings.lookVariants,
            lookSizes: settings.lookSizes,
            lookTurns: settings.lookTurns,
            lookClosed: settings.lookClosed,
            lookGrounds: settings.lookGrounds,
            body: body ?? null,
            blade: cutWidth,
            fit,
            uid,
            now: lifeNow,
            datum,
            weather,
            rain: rainSensor,
            mower: nightMower,
            jobs: history,
            track: cutTrack,
            edgeLine: edges?.lawnLine ?? null,
            hidden,
            angleOffset,
            angleAbsolute,
          })
        : null,
    [garden, sample, shapeMap, settings.garden, settings.looks, settings.lookVariants, settings.lookSizes, settings.lookTurns, settings.lookClosed, settings.lookGrounds, body, cutWidth, fit, uid, lifeNow, datum, weather, rainSensor, nightMower, history, cutTrack, edges, hidden, angleOffset, angleAbsolute],
  );
  // the crowns and parasols over everything on the ground and the mower too, where they hide it the mower shows as its
  // outline (the garden's life has them as well)
  const shownThings = look ? areas.filter((a) => !hidden.has(a.properties.type as Layer)).flatMap((a) => look.things.get(a.id) ?? []) : [];
  const overThings = shownThings.filter((t) => t.places.some((pl) => pl.over));
  const canopies = scene
    ? glidingPin
      ? withoutKey(scene.canopies, 'c' + glidingPin.id)
      : scene.canopies
    : overThings
        .filter((t) => t.id !== glidingPin?.id)
        .map((t) => <GardenThing key={'c' + t.id} uid={uid} thing={t} off={shapeMap.areas.find((a) => a.id === t.id)?.properties.active === false} part="over" />);
  const covers = scene ? scene.covers : coversOf(overThings);
  return {garden, uid, look, scene, edges, canopies, covers};
}
