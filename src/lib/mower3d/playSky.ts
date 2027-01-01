import {clamp, lerp, mixed, moved, TURN, type Vec3} from './matrix';
import {WHITE, type Pen} from './play';
import {frameOf, sizeOf} from './shows';
import {bow, circle, flight, glider, inkOf, isBack, restOf, seen, standing, staysOf, sway, type Moment, type StageMower, type StagePlay} from './stage';
import type {Thing} from './stageRenderer';
import {antenna, ANTENNA_HIGH, ANTENNA_TINT, heightsOf, mast, MAST_HIGH} from './stageShapes';

// The steps of the position: where the corrections come from, that they arrive, and how exactly the mower knows where it is.
// All of it ends at the mower's GPS antenna

type Project = (p: Vec3) => [number, number];

// the antenna OpenMower puts on a mower whose model has none, and the point on top of the one it has
function antennaOf({mower, models}: StageMower): {shapes: Record<string, ReturnType<typeof antenna>>; things: Thing[]; top: Vec3} {
  const [x, y, z] = mower.place.antenna;
  if (!mower.addsAntenna) return {shapes: {}, things: [], top: [x, y, z + 0.03]};
  const foot = heightsOf(models.parts.body)(x, y);
  return {shapes: {antenna: antenna()}, things: [{mesh: 'antenna', model: moved(x, y, foot), alone: true, tint: ANTENNA_TINT}], top: [x, y, foot + ANTENNA_HIGH]};
}

// rings that run out from a point, or into it
function waves(pen: Pen, at: [number, number], ink: string, alpha: number, {time, calm}: Moment, wide: number, into = false) {
  for (let i = 0; i < 3; i++) {
    const u = ((calm ? 0.2 : time * 0.6) + i / 3) % 1;
    pen.ring(at, 6 + (into ? 1 - u : u) * wide, ink, 2.2, Math.sin(u * Math.PI) * 0.65 * alpha, 1, 0.45);
  }
}
// dots that run along a bow
function stream(pen: Pen, project: Project, at: (u: number) => Vec3, ink: string, alpha: number, {time, calm}: Moment, dots: number, pace: number) {
  const on = (u: number) => project(at(u));
  pen.line(Array.from({length: 31}, (_, i) => on(i / 30)), ink, 1.6, 0.3 * alpha);
  for (let i = 0; i < dots; i++) {
    const u = ((calm ? 0 : time * pace) + (i + 0.5) / dots) % 1;
    const shown = Math.sqrt(Math.sin(u * Math.PI)) * alpha;
    pen.line([on(Math.max(0, u - 0.035)), on(u)], ink, 5, 0.6 * shown, 12);
    pen.dot(on(u), 2.4, WHITE, shown, ink);
  }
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
  const size = sizeOf(frameOf(on.models));
  const {shapes, things: own, top} = antennaOf(on);
  const place = ([x, y, z]: Vec3): Vec3 => [size.mid + x * size.big, y * size.big, z * size.big];
  const [sx, sy] = place([STATION[0], STATION[1], 0]);
  const fromStation = bow([sx, sy, MAST_HIGH], top, 0.16);
  const fromNet = bow(place(NET[FROM]), top, 0.12);
  const [networks, stations, comes] = [glider(0.7), glider(0.9), glider(0.6)];
  const fly = flight(1.4);
  let [net, station, flow] = [0, 0, 0];

  return {
    shapes: {...shapes, mast: mast()},
    shoot({source, flows}, moment) {
      [net] = networks.to([source === 'ntrip' ? 1 : 0], moment);
      [station] = stations.to([source === 'radio' ? 1 : 0], moment);
      [flow] = comes.to([flows ? 1 : 0], moment);
      const shot = standing(moment, size);
      const things = [...own];
      if (station > 0.005) {
        const scan = station < 0.995 ? ({way: [0, 0, 1], to: lerp(-0.02, MAST_HIGH + 0.03, station), bright: 1} as const) : undefined;
        const one: Thing = {mesh: 'mast', model: moved(sx, sy, 0), scan};
        things.push({...one, glow: [...shot.picture.color, 0.1]});
        if (scan) things.push({...one, as: 'hologram', shown: 0.8 * station});
      }
      const {mid, big} = size;
      const views = {
        ntrip: {yaw: -0.75, pitch: 0.24, distance: 1.95 * big, target: [mid, 0, 0.3 * big]},
        radio: {yaw: -0.45, pitch: 0.28, distance: 1.95 * big, target: [mid, 0.2 * big, 0.22 * big]},
      } as const;
      const view = source ? views[source] : restOf(size);
      return {picture: {...shot.picture, things}, ...seen(fly(view, moment), moment)};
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

// the widest the circle gets (m)
const WIDEST = 0.62;
// where the satellites are: how far round and how high they stand. only a picture of some
const SATELLITES = Array.from({length: 8}, (_, i) => ({round: (i * TURN) / 8, high: 0.85 + 0.17 * Math.sin(i * 2.4)}));

export function playFix(on: StageMower): StagePlay<FixShown> {
  const size = sizeOf(frameOf(on.models));
  const {shapes, things, top} = antennaOf(on);
  const [x, y, z] = top;
  const {mid, big} = size;
  const [skies, widths, knows] = [glider(0.9), glider(0.9), glider(0.9)];
  const fly = flight(2.2);
  let [sky, wide, known] = [0, WIDEST, 0];
  return {
    shapes,
    shoot({runs, accuracy}, moment) {
      const back = isBack(moment);
      [sky] = skies.to([back || (!moment.calm && moment.time < 0.3) ? 0 : 1], moment);
      [wide] = widths.to([clamp(accuracy ?? WIDEST, 0.02, WIDEST)], moment);
      [known] = knows.to([accuracy === null ? 0 : 1], moment);
      const around = runs || accuracy !== null;
      const view = {yaw: around ? -1.75 : -1.15, pitch: around ? 0.5 : 0.42, distance: (around ? 2.45 : 2.35) * big, target: [mid, 0, (around ? 0.36 : 0.34) * big] as const};
      const shot = standing(moment, size);
      return {picture: {...shot.picture, things}, ...seen(back ? fly(restOf(size), moment, 1.4) : fly(view, moment, around ? 4 : undefined), moment)};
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
      // (pale while nothing is reported)
      const round = circle(72, (a) => [x + wide * Math.cos(a), y + wide * Math.sin(a), z + 0.005]).map(project);
      const clear = shown * lerp(0.3, 1, known);
      pen.area(round, ink, 0.16 * clear);
      pen.line(round, ink, 5, 0.6 * clear, 14);
      pen.line(round, WHITE, 1.8, 0.95 * clear);
      pen.dot(to, 4, WHITE, shown, ink);
    },
  };
}
