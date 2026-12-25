import type {MowerLink} from '@/hooks/useMowerState';
import type {PlanRefusal} from './areaPlan';
import {tr} from './i18n';
import type {PlannerSetting} from './mowerBody';
import {NO_SIZES} from './recordedLoop';

// A narrow strip: a mowing area with drive strip among its own planner settings. The mower mows each track in forward
// and backs out along it with the blade stopped. Where the app offers it, what it says about it and why there's no plan

export const STRIP = 'strip';
export const isStrip = (own: Record<string, unknown> | undefined): boolean => own?.drive === STRIP;

// why the planner has no plan for a strip, by its word for it (data.why of the refusal)
const WHY = new Map<unknown, string>([
  ['STRIP_TOO_LONG', 'The area is longer than 30 m.'],
  ['STRIP_NO_TURN_ROOM', "There's no room to turn around at either end of the area."],
  ['STRIP_OBSTACLE', "There's an obstacle in the middle of the area."],
  ['STRIP_TOO_NARROW', 'The area is too narrow for the mower.'],
]);
// without a word or with one the app doesn't know: that there's no plan
export const stripReason = (why: unknown): string => WHY.get(why) ?? "The planner can't make a plan for this area.";

// whether the switch is offered: on MowBite OS with a planner that has strip among drive's choices. sizes: only once the
// planner has the mower dimensions. drive's ignored is about its other choices. null: not known yet
export type StripOffer = 'yes' | 'sizes' | 'no';
export function stripOffer(settings: Record<string, PlannerSetting> | undefined, platform: 'os' | 'om' | null): StripOffer | null {
  if (!settings || !platform) return null;
  if (platform !== 'os' || !settings.drive?.choices?.includes(STRIP)) return 'no';
  const refused = settings.drive.refused?.[STRIP];
  return !refused ? 'yes' : refused.startsWith('no body set') ? 'sizes' : 'no';
}

export const offersStrip = (offer: StripOffer | null): boolean => offer === 'yes' || offer === 'sizes';

// why an area that is a strip isn't mowed, null when it is. refused: the planner turned its plan down
export function stripProblem(offer: StripOffer | null, refused: PlanRefusal | undefined): string | null {
  if (offer === 'no') return "This mower can't do this right now.";
  if (offer === 'sizes') return NO_SIZES;
  return refused ? stripReason(refused.why) : null;
}

// whether the mower looks behind itself backing out. Only a current state says so, anything else counts as blind
export type RearWatch = NonNullable<NonNullable<MowerLink['state']>['rear_watch']>;
export function rearWatch({state, connected, stale}: Pick<MowerLink, 'state' | 'connected' | 'stale'>): RearWatch {
  const said = connected && !stale ? state?.rear_watch : undefined;
  return said === 'watching' || said === 'off' ? said : 'none';
}

// what stands under the switch: a line, and the paragraphs of the yellow box
export function stripNotes(on: boolean, offer: StripOffer | null, problem: string | null, rear: RearWatch): {note: string | null; box: string[]} {
  if (!on) return {note: offer === 'sizes' ? tr(NO_SIZES) : tr('The mower turns around here as usual.'), box: []};
  if (problem) return {note: null, box: [tr('{reason} Nothing will be mowed here while "Narrow strip" is on.', {reason: tr(problem)})]};
  const drives = tr('The mower drives in forward while mowing, then slowly backs out with the blade stopped.');
  if (rear === 'watching') return {note: `${drives} ${tr('While backing out, it looks behind itself and stops if it sees something there.')}`, box: []};
  return {
    note: drives,
    box: [
      tr(
        "Careful: the mower can't see what's behind it. While backing out, it won't notice an obstacle until it bumps into it, if at all. It drives over anything flat. Keep children, pets, and objects away while it mows here. Stay with it the first time.",
      ),
      ...(rear === 'off'
        ? [
            tr(
              'You can change that. Choose "Stop for them" or "Drive around them" in Settings › Mower › Obstacles, and the mower will look behind itself while backing out.',
            ),
          ]
        : []),
    ],
  };
}

// where the mower's obstacle detection is set, as the box names it
export const obstaclesPath = () => ['Settings', 'Mower', 'Obstacles'].map((s) => tr(s)).join(' › ');
