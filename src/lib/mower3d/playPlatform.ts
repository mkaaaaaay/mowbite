import {lerp} from './matrix';
import type {MowerKey} from './pick';
import {frameOf, sizeOf} from './shows';
import {AT_HOME, glider, since, standing, type StageMower, type StagePlay} from './stage';

// Which mower it is: the one picked is built up from the ground, the one before it dissolves first

export interface PlatformShown {
  // null while none is picked, and for one that's not in 3D
  picked: MowerKey | null;
}

// how long it takes to come and to go (s)
const [COMES, GOES] = [1.3, 0.7];
const NONE = {mid: 0, big: 1};

// key: which mower this one is of, null for the empty stage
export function playPlatform(on: StageMower | null, key: MowerKey | null): StagePlay<PlatformShown> {
  const size = on ? sizeOf(frameOf(on.models)) : NONE;
  const there = glider();
  const change = since();
  let here = 0;
  return {
    shapes: {},
    gone: () => here < 0.005,
    shoot({picked}, moment) {
      const {time, dt, calm} = moment;
      const stays = !!on && picked === key;
      // (out of nothing, so not yet in its first picture)
      [here] = there.to([stays && (calm || time > dt) ? 1 : 0], moment, stays ? COMES : GOES);
      const stood = change(`${here === 1}`, dt);
      const shot = standing(moment, size, here === 1 ? [stood] : [], here === 1 ? stood : -1);
      const built = on && here < 1 ? ({way: [0, 0, 1], to: lerp(-0.03, on.mower.height + 0.06, here), bright: 1} as const) : undefined;
      return {...shot, picture: {...shot.picture, mower: here < 0.005 ? null : {hold: AT_HOME, raised: 1 - here, built}}};
    },
    over() {},
  };
}
