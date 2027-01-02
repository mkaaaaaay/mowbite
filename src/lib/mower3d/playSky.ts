import {shapeOf, thingOf, topOf} from './boards';
import {clamp, lerp, mixed, moved, smooth, TURN, type Vec3} from './matrix';
import {ownBoards} from './mower';
import {WHITE, type Pen} from './play';
import {frameOf, sizeOf, type Frame} from './shows';
import {bow, circle, flight, glider, inkOf, isBack, lookedInto, restOf, seen, standing, staysOf, sway, type Moment, type StageMower, type StagePlay} from './stage';
import type {Picture, Thing} from './stageRenderer';
import {antenna, ANTENNA_HIGH, ANTENNA_TINT, heightsOf, mast, MAST_HIGH} from './stageShapes';

// The steps of the position: where the corrections come from, that they arrive, and how exactly the mower knows where it is.
// All of it ends at the mower's GPS antenna

type Project = (p: Vec3) => [number, number];

interface Antenna {
  shapes: Record<string, ReturnType<typeof antenna>>;
  // the point on top of it, and the way from there to its receiver where that's known
  top: Vec3;
  on?: (u: number) => Vec3;
  // a picture with it. clear: how much of the hull is glass for one under it (0..1)
  shown(picture: Picture, clear: number): Picture;
}
// the mower's own antenna under its hull, the one OpenMower puts on a model that has none, or the one that's part of it
function antennaOf({mower, models}: StageMower, frame: Frame): Antenna {
  const own = ownBoards(mower);
  if (own) {
    const top = topOf(own);
    const {blade} = models.parts;
    return {
      shapes: {gnss: shapeOf(own, 'gnss'), rtk: shapeOf(own, 'rtk')},
      top,
      on: bow(top, own.receiver, 0.05),
      shown: (picture, clear) =>
        lookedInto(picture, frame, clear, [
          {...thingOf(own, 'gnss'), glow: [...picture.color, 0.1 * clear]},
          {...thingOf(own, 'rtk'), glow: [...picture.color, 0.05 * clear]},
          {mesh: 'blade', model: blade.place},
        ]),
    };
  }
  const [x, y, z] = mower.place.antenna;
  if (!mower.addsAntenna) return {shapes: {}, top: [x, y, z + 0.03], shown: (picture) => picture};
  const foot = heightsOf(models.parts.body)(x, y);
  const things: Thing[] = [{mesh: 'antenna', model: moved(x, y, foot), alone: true, tint: ANTENNA_TINT}];
  return {shapes: {antenna: antenna()}, top: [x, y, foot + ANTENNA_HIGH], shown: (picture) => ({...picture, things})};
}

// rings that run out from a point, or into it
function waves(pen: Pen, at: [number, number], ink: string, alpha: number, {time, calm}: Moment, wide: number, into = false) {
  for (let i = 0; i < 3; i++) {
    const u = ((calm ? 0.2 : time * 0.6) + i / 3) % 1;
    pen.ring(at, 6 + (into ? 1 - u : u) * wide, ink, 2.2, Math.sin(u * Math.PI) * 0.65 * alpha, 1, 0.45);
  }
}
// dots that run along a bow, each with a tail that's a share of it
function stream(pen: Pen, project: Project, at: (u: number) => Vec3, ink: string, alpha: number, {time, calm}: Moment, dots: number, pace: number, tail = 0.035) {
  const on = (u: number) => project(at(u));
  pen.line(Array.from({length: 31}, (_, i) => on(i / 30)), ink, 1.6, 0.3 * alpha);
  for (let i = 0; i < dots; i++) {
    const u = ((calm ? 0 : time * pace) + (i + 0.5) / dots) % 1;
    const shown = Math.sqrt(Math.sin(u * Math.PI)) * alpha;
    pen.line([on(Math.max(0, u - tail)), on(u)], ink, 5, 0.6 * shown, 12);
    pen.dot(on(u), 2.4, WHITE, shown, ink);
  }
}

// what arrives at the antenna goes on to the receiver
function received(pen: Pen, project: Project, {on}: Antenna, ink: string, alpha: number, moment: Moment) {
  if (on) stream(pen, project, on, ink, alpha, moment, 2, 0.9, 0.14);
}

export interface CorrectionShown {
  // null while none is picked
  source: 'ntrip' | 'radio' | null;
  // the corrections come from there
  flows: boolean;
}

// the points of the network, from the mower's middle for one as big as the Tron, and which of them hang together. they're
// sent from the one
const NET: Vec3[] = [[-1.14, 0.55, 0.62], [-1.19, 0.15, 0.8], [-1.14, -0.3, 0.7], [-1.24, 0.36, 0.96], [-1.24, -0.08, 1.02], [-1.19, -0.52, 0.92]];
const TIES = [[0, 1], [1, 2], [0, 3], [1, 3], [1, 4], [2, 4], [2, 5], [3, 4], [4, 5]];
const FROM = 1;
// where the station stands, beside it
const STATION = [-0.12, 0.6];

export function playCorrection(on: StageMower): StagePlay<CorrectionShown> {
  const frame = frameOf(on.models);
  const size = sizeOf(frame);
  const own = antennaOf(on, frame);
  const {shapes, top} = own;
  const place = ([x, y, z]: Vec3): Vec3 => [size.mid + x * size.big, y * size.big, z * size.big];
  const [sx, sy] = place([STATION[0], STATION[1], 0]);
  const fromStation = bow([sx, sy, MAST_HIGH], top, 0.16);
  const fromNet = bow(place(NET[FROM]), top, 0.12);
  const [networks, stations, comes, glass] = [glider(0.7), glider(0.9), glider(0.6), glider()];
  const fly = flight(1.4);
  let [net, station, flow] = [0, 0, 0];

  return {
    shapes: {...shapes, mast: mast()},
    shoot({source, flows}, moment) {
      [net] = networks.to([source === 'ntrip' ? 1 : 0], moment);
      [station] = stations.to([source === 'radio' ? 1 : 0], moment);
      [flow] = comes.to([flows ? 1 : 0], moment);
      const [clear] = glass.to([source ? 1 : 0], moment);
      const picture = own.shown(standing(moment, size).picture, clear);
      const things = [...picture.things];
      if (station > 0.005) {
        const scan = station < 0.995 ? ({way: [0, 0, 1], to: lerp(-0.02, MAST_HIGH + 0.03, station), bright: 1} as const) : undefined;
        const one: Thing = {mesh: 'mast', model: moved(sx, sy, 0), scan};
        things.push({...one, glow: [...picture.color, 0.1]});
        if (scan) things.push({...one, as: 'hologram', shown: 0.8 * station});
      }
      const {mid, big} = size;
      const views = {
        ntrip: {yaw: -0.75, pitch: 0.24, distance: 1.95 * big, target: [mid, 0, 0.3 * big]},
        radio: {yaw: -0.45, pitch: 0.28, distance: 1.95 * big, target: [mid, 0.2 * big, 0.22 * big]},
      } as const;
      const view = source ? views[source] : restOf(size);
      return {picture: {...picture, things}, ...seen(fly(view, moment), moment)};
    },
    over(pen, project, _shown, moment) {
      const ink = inkOf(moment);
      if (net > 0.01) {
        const points = NET.map(([x, y, z], i) => project(place([x, y, z + sway({...moment, time: moment.time + i * 1.7}, 1.1, 0.012)])));
        for (const [a, b] of TIES) pen.line([points[a], points[b]], ink, 1.6, 0.5 * net, 6);
        points.forEach((p, i) => pen.dot(p, i === FROM ? 5 : 3.4, WHITE, net, ink));
        if (flow > 0.01) stream(pen, project, fromNet, ink, net * flow, moment, 7, 0.42);
      }
      // (it sends once it stands)
      const sends = clamp(station * 2 - 1) * flow;
      if (sends > 0.01) {
        waves(pen, project([sx, sy, MAST_HIGH]), ink, sends, moment, 46);
        stream(pen, project, fromStation, ink, sends, moment, 5, 0.6);
      }
      const here = Math.max(net * flow, sends);
      if (here < 0.01) return;
      waves(pen, project(top), ink, here, moment, 24, true);
      received(pen, project, own, ink, here, moment);
      pen.dot(project(top), 4, WHITE, here, ink);
    },
  };
}

export interface FixShown {
  // it waits for an exact position
  runs: boolean;
  // as the mower reports it (m), null while it doesn't
  accuracy: number | null;
}

// up to there the circle is to scale (m), a wider one has gaps
const WIDEST = 1.15;
// where the satellites are: how far round and how high they stand. only a picture of some
const SATELLITES = Array.from({length: 8}, (_, i) => ({round: (i * TURN) / 8, high: 0.85 + 0.17 * Math.sin(i * 2.4)}));

export function playFix(on: StageMower): StagePlay<FixShown> {
  const frame = frameOf(on.models);
  const size = sizeOf(frame);
  const own = antennaOf(on, frame);
  const {shapes, top} = own;
  const [x, y, z] = top;
  const {mid, big} = size;
  const [skies, widths, knows, glass] = [glider(0.9), glider(0.9), glider(0.9), glider(0.7)];
  const fly = flight(2.2);
  let [sky, wide, known] = [0, WIDEST, 0];
  return {
    shapes,
    shoot({runs, accuracy}, moment) {
      const back = isBack(moment);
      [sky] = skies.to([back || (!moment.calm && moment.time < 0.3) ? 0 : 1], moment);
      // (as wide as reported from the first one on)
      if (accuracy !== null) [wide] = widths.to([clamp(accuracy, 0.02, WIDEST)], moment);
      [known] = knows.to([accuracy === null ? 0 : 1], moment);
      const around = runs || accuracy !== null;
      const view = {yaw: around ? -1.75 : -1.15, pitch: around ? 0.5 : 0.42, distance: (around ? 2.45 : 2.35) * big, target: [mid, 0, (around ? 0.36 : 0.34) * big] as const};
      // (as the corrections left it)
      const [clear] = glass.to([back ? 0 : 1], moment);
      const flown = back ? fly(restOf(size), moment, 1.4) : fly(view, moment, around ? 4 : undefined);
      const stays = staysOf(moment);
      // (far enough away for a wide circle)
      const distance = flown.distance * (1 + 0.3 * clamp((wide - 0.5) / (WIDEST - 0.5)) * known * stays);
      const {picture} = standing(moment, size);
      // the stage's ring gives way to the circle
      const dim = 1 - 0.75 * known * stays;
      const [wideRing, bright, marks] = picture.ring;
      return {picture: own.shown({...picture, ring: [wideRing, bright * dim, marks * dim]}, clear), ...seen({...flown, distance}, moment)};
    },
    over(pen, project, {runs}, moment) {
      const shown = sky * staysOf(moment);
      if (shown < 0.01) return;
      const {time, calm} = moment;
      const ink = inkOf(moment);
      const to = project(top);
      const near = known * (1 - wide / WIDEST);
      SATELLITES.forEach(({round, high}, i) => {
        const a = round + (calm ? 0 : time * 0.05);
        const at: Vec3 = [x + big * Math.cos(high) * Math.cos(a), y + big * Math.cos(high) * Math.sin(a), z + big * 0.75 * Math.sin(high)];
        const one = shown * clamp(sky * 1.7 - i * 0.1);
        const [u, v] = project(at);
        pen.line([[u, v], to], ink, 1.2 + 1.2 * near, (0.14 + 0.34 * near) * one, 5);
        if (runs && !calm) {
          const way = (time * 0.7 + i * 0.37) % 1;
          pen.dot(project(mixed(at, top, way)), 1.9, WHITE, Math.sin(way * Math.PI) * one, ink);
        }
        for (const side of [-1, 1]) pen.line([[u + side * 5, v], [u + side * 14, v]], ink, 5, 0.9 * one);
        pen.dot([u, v], 3.8, WHITE, one, ink);
      });
      // on the floor round the mower, none while nothing is reported
      const clear = shown * known;
      if (clear > 0.01) {
        const round = circle(96, (a) => [mid + wide * Math.cos(a), wide * Math.sin(a), 0.004]).map(project);
        const line = (part: [number, number][], much: number) => {
          pen.line(part, ink, 5, 0.6 * clear * much, 14);
          pen.line(part, WHITE, 1.8, 0.95 * clear * much);
        };
        const gaps = smooth(WIDEST - 0.1, WIDEST - 0.02, wide);
        pen.area(round, ink, 0.2 * clear);
        if (gaps < 0.99) line(round, 1 - gaps);
        if (gaps > 0.01) for (let k = 0; k < 96; k += 8) line(round.slice(k, k + 5), gaps);
      }
      received(pen, project, own, ink, shown, moment);
      pen.dot(to, 4, WHITE, shown, ink);
    },
  };
}
