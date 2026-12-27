import {nearClock} from './dates';
import {reasonText, type MowerEvent} from './events';
import {tr} from './i18n';
import {ALIGNING, OBSTACLE_MODES, OBSTACLE_SENSITIVITIES, RPC} from './openmower';
import {callRpc} from './rpc';
import {forgetImage, rpcImage, type ImageRef} from './rpcImage';
import {upperFirst} from './text';

// What MowBite OS's obstacle sensors saw (vision.obstacles.*, api 50, only where the platform has such a sensor): a list
// kept on the mower, each entry with a photo where obstacle_photos is on. x, y and r in meters like map/json

type ObstacleKind = 'PERSON' | 'ANIMAL' | 'OBJECT' | 'UNKNOWN';
type ObstacleAction = 'seen' | 'slowed' | 'would_stop' | 'stopped' | 'avoided';
export interface ObstacleImage extends ImageRef {
  width: number;
  height: number;
  // in pixels from the top left
  box: {x: number; y: number; w: number; h: number};
}
export interface Obstacle {
  id: number;
  t: number;
  last_t: number;
  count: number;
  x: number;
  y: number;
  r: number;
  kind: ObstacleKind;
  // as the mower's model names it, english
  class: string;
  confidence: number;
  camera_id: string;
  action: ObstacleAction;
  image: ObstacleImage | null;
  // while the mower keeps out of a circle around it (avoided, api 52): its radius, the circle stays unmowed
  keep_out_r?: number | null;
  // the job it was last seen on, null when never seen on one (api 88)
  job_id?: string | null;
}
interface Sight {
  ok: boolean;
  reason: string | null;
  // the sensor without sight, only from OBSTACLE_SIGHT
  source?: string;
}
export interface ObstacleList {
  // the one in effect, and the highest this platform can do (api 51)
  mode: string;
  mode_max?: string;
  // obstacle_sensitivity as it acts now and the levels this platform offers, none: no choice (api 91)
  sensitivity?: string;
  sensitivities?: string[];
  photos: boolean;
  sight: Sight;
  limit: {entries: number; bytes: number; days: number};
  // last seen first
  obstacles: Obstacle[];
}

// at most this much of a photo in one answer of vision.obstacles.image
export const PHOTO_PIECE = 65536;
// a photo is a whole camera picture of about 100 KB, a larger one isn't taken
const PHOTO_BYTES = 1 << 20;
// seen this recently, it's there now
const JUST_SEEN_S = 10;
// the reason of no sight that is no fault: the mower doesn't know its heading yet
export const NO_POSE = 'NO_POSE';
// without sight this long before the app says so: none for a moment at a job's start
export const SIGHT_LOST_MS = 5000;

// the highest obstacle_mode to offer: show before api 51
export const modeMax = (list: Pick<ObstacleList, 'mode_max'> | undefined) => Math.max(1, OBSTACLE_MODES.indexOf(list?.mode_max ?? 'show'));
// the values of obstacle_sensitivity to offer, none before the list came or before api 91
export const sensitivitiesOffered = (list: Pick<ObstacleList, 'sensitivities'> | undefined) =>
  (list?.sensitivities ?? []).map((s) => OBSTACLE_SENSITIVITIES.indexOf(s)).filter((i) => i >= 0);
// the obstacle_sensitivity that acts: the one set where it's offered, else normal
export const sensitivityActing = (set: unknown, list: Pick<ObstacleList, 'sensitivities'> | undefined) =>
  typeof set === 'number' && sensitivitiesOffered(list).includes(set) ? set : 1;
// the entries last seen on the job (job_id), without that field those seen since its start (unix s); none while not known
export const seenOnJob = (list: Obstacle[] | undefined, job: string | null, start: number | null) => {
  if (!list) return undefined;
  if (list.some((o) => o.job_id !== undefined)) return job === null ? undefined : list.filter((o) => o.job_id === job);
  return start === null ? undefined : list.filter((o) => o.last_t >= start);
};
// the entries it would have stopped for, had it been set to stop
export const wouldStop = (list: Obstacle[]) => list.filter((o) => o.action === 'would_stop').length;

export const loadObstacles = (since?: number) => callRpc<ObstacleList>(RPC.obstaclesList, since === undefined ? {} : {since});
export const clearObstacles = (id?: number) => callRpc<{removed: number}>(RPC.obstaclesClear, id === undefined ? {} : {id});
export const obstaclePhoto = (image: ObstacleImage) => rpcImage(RPC.obstaclesImage, image, 'image/jpeg', PHOTO_PIECE, PHOTO_BYTES);
// the photo from just before an emergency (EMERGENCY_PHOTO, api 103), in pieces like an obstacle's; only to look at, never
// for a support package, a backup or an export
export const emergencyPhoto = (image: ImageRef) => rpcImage(RPC.emergencyImage, image, 'image/jpeg', PHOTO_PIECE, PHOTO_BYTES);
// the reason of a photo the mower no longer has
export const PHOTO_GONE = 'PHOTO_GONE';
// the photo of an EMERGENCY among the events around it, by its id
export function photoOf(emergency: MowerEvent, events: MowerEvent[]): ImageRef | null {
  if (emergency.type !== 'EMERGENCY') return null;
  const e = events.find((p) => p.type === 'EMERGENCY_PHOTO' && p.emergency_id === emergency.id);
  const i = (e?.image ?? null) as {name?: unknown; sha256?: unknown; bytes?: unknown} | null;
  return i && typeof i.name === 'string' && typeof i.sha256 === 'string' && typeof i.bytes === 'number' ? {name: i.name, sha256: i.sha256, bytes: i.bytes} : null;
}
// the photos of the entries cleared (id, null: all of them) aren't kept any more
export const forgetPhotos = (list: Obstacle[], id: number | null) =>
  list.forEach((o) => (id === null || o.id === id) && o.image && forgetImage(RPC.obstaclesImage, o.image.sha256));

const newestFirst = (a: Obstacle, b: Obstacle) => b.last_t - a.last_t || b.id - a.id;

// since when the sensors don't see (ms): kept while they still don't, from now once they stop, none while they see
export const lostSince = (sight: Sight | undefined, before: number | undefined, now: number) => (!sight || sight.ok ? undefined : (before ?? now));
// whether the banner warns in that state: not while the mower leaves the dock without a heading yet, the note before
// the start said so and the heading comes on the way out
export const sightWarns = (sight: Pick<Sight, 'reason'>, state: string) => !(sight.reason === NO_POSE && (state === 'UNDOCKING' || state === ALIGNING));
// the sensor os_obstacle_sight in words: ok, off, or that it can't see and why (STATUS_MISSING: the logic gets no status,
// api 101)
export function sightRow(v: string | undefined): {state: string; note?: string} {
  if (!v) return {state: '–'};
  if (v === 'ok') return {state: tr('Running')};
  if (v === 'off') return {state: tr('Off')};
  const why = v === 'STATUS_MISSING' ? tr('Obstacle detection not reporting') : upperFirst(reasonText({id: '', t: 0, type: 'OBSTACLE_SIGHT', reason: v}));
  return {state: tr("Can't see"), note: why};
}
// the head once vision.obstacles.* is gone from the methods (the detection process stopped): the sensors can't see, said
// like any sight lost. none where the mower never had detection
export const detectionGone = <H extends Pick<ObstacleList, 'sight'>>(head: H | undefined): H | undefined =>
  head && {...head, sight: {ok: false, reason: null}};
// the sight to warn about: gone for SIGHT_LOST_MS with obstacle_mode not off
export const sightLost = (head: Pick<ObstacleList, 'mode' | 'sight'> | undefined, lostAt: number | undefined, now: number) =>
  head?.sight && head.mode !== 'off' && !head.sight.ok && lostAt !== undefined && now - lostAt >= SIGHT_LOST_MS ? head.sight : undefined;

// the entries seen anew put over the ones known
export function mergeObstacles(known: Obstacle[], newer: Obstacle[]): Obstacle[] {
  const ids = new Set(newer.map((o) => o.id));
  return [...newer, ...known.filter((o) => !ids.has(o.id))].sort(newestFirst);
}

// one gone, or all of them for null
export const withoutObstacle = (list: Obstacle[], id: number | null) => (id === null ? [] : list.filter((o) => o.id !== id));

// what to ask for next (last seen first): the ones seen since the newest known, a second earlier for one seen again in
// that same second
export const sinceOf = (list: Obstacle[]) => (list.length ? list[0].last_t - 1 : undefined);

// nothing new to show: the same entries, each seen as often and as last as before
export const sameObstacles = (a: Obstacle[], b: Obstacle[]) =>
  a.length === b.length &&
  a.every((o, i) => o.id === b[i].id && o.last_t === b[i].last_t && o.count === b[i].count && o.action === b[i].action && o.keep_out_r === b[i].keep_out_r && o.image?.sha256 === b[i].image?.sha256);

export const justSeen = (o: Pick<Obstacle, 'last_t'>, now = Date.now() / 1000) => now - o.last_t < JUST_SEEN_S;

export const KIND_NAMES: Record<ObstacleKind, string> = {PERSON: 'Person', ANIMAL: 'Animal', OBJECT: 'Object', UNKNOWN: 'Something'};
const ACTION_NAMES: Record<ObstacleAction, string> = {seen: 'Only seen', slowed: 'Slowed down', would_stop: 'Would have stopped', stopped: 'Stopped', avoided: 'Drove around it'};
// the model's classes said in the app's language, the others as the mower names them
const CLASS_NAMES: Record<string, string> = {person: 'Person', hedgehog: 'Hedgehog', cat: 'Cat', dog: 'Dog', 'sports ball': 'Sports ball'};

export function obstacleName(o: Pick<Obstacle, 'kind' | 'class'>): string {
  const own = CLASS_NAMES[o.class];
  return own ? tr(own) : o.class || tr(KIND_NAMES[o.kind] ?? KIND_NAMES.UNKNOWN);
}

// when, how often and what the mower did. at: how a moment is said, with its day unless the day is known
export function obstacleLine(o: Obstacle, at: (t: number) => string = nearClock): string {
  const when = o.count > 1 ? tr('{n} times, last {when}', {n: o.count, when: at(o.last_t)}) : at(o.last_t);
  return [when, tr(ACTION_NAMES[o.action] ?? o.action)].join(' · ');
}
