import {recentTrip, useLastRun, useMowerTrack, useShownTrips} from '@/hooks/useMowerTrack';
import {bladeCut, useMowerBody, usePlannerSettings} from '@/lib/mowerBody';
import type {Pose} from '@/lib/poseEaser';
import {steadyBand, stretchesNear} from '@/lib/mower3d/mown';
import type {Mower3d} from '@/lib/mower3d/mower';
import {sizesOf} from '@/lib/mower3d/places';
import {CENTER, MOWN_HALF} from '@/lib/mower3d/shaders';
import {useMemo} from 'react';

// worked out again once the mower is in the next square of this size (m)
const STEP = 0.5;
// from anywhere in such a square to the corners of the lawn drawn, its middle is ahead of the mower
const REACH = Math.SQRT2 * (MOWN_HALF + STEP / 2) + CENTER;

// one for the small model and the view
const bandOf = steadyBand();

// the lawn cut round the mower (lib/mower3d/mown): this trip's trail and the job's recent ones, nothing older
export function useMown(mower: Mower3d, pose: Pose | null): Float32Array | null {
  const track = useMowerTrack();
  const {shown: trips} = useShownTrips();
  const lastRun = useLastRun();
  const body = useMowerBody();
  const settings = usePlannerSettings();
  const cut = useMemo(() => bladeCut(body, settings) ?? sizesOf(mower), [body, settings, mower]);
  const [x, y] = pose ? [Math.round(pose.x / STEP) * STEP, Math.round(pose.y / STEP) * STEP] : [null, null];
  return useMemo(() => {
    if (x === null || y === null) return null;
    const reach = REACH + Math.hypot(cut.bladeAhead, cut.bladeOffset) + cut.blade / 2;
    const trails = trips.flatMap((t) => t.segments.filter((s) => s.blades).map((s) => [s.points]));
    // (the newest last, it lies over the others)
    if (lastRun === null || recentTrip(lastRun)) trails.push([...track]);
    return bandOf(trails.flatMap((t) => stretchesNear(t, {x, y}, reach)), cut);
  }, [cut, x, y, trips, track, lastRun]);
}
