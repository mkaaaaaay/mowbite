import {describe, expect, it} from 'vitest';
import type {MowerLink} from '@/hooks/useMowerState';
import de from './i18n/de';
import type {PlannerSetting} from './mowerBody';
import {isStrip, rearWatch, stripNotes, stripOffer, stripProblem, stripReason} from './narrowStrip';
import {NO_SIZES} from './recordedLoop';

const drive = (more: Partial<PlannerSetting> = {}) => ({
  drive: {value: 'forward', default: 'forward', stored: false, type: 'string', settable: true, choices: ['forward', 'slope', 'reverse', 'strip'], ...more},
});

describe('the switch for a narrow strip', () => {
  it('is offered on MowBite OS with a planner that has the choice, whatever the drive is ignored for', () => {
    expect(stripOffer(drive(), 'os')).toBe('yes');
    expect(stripOffer(drive({ignored: 'MowBite OS: drives forwards only'}), 'os')).toBe('yes');
    expect(stripOffer(drive({refused: {}}), 'os')).toBe('yes');
  });

  it('is locked without the mower dimensions', () => {
    const why = 'no body set (robot_width, robot_front, robot_rear or robot_outline) to check';
    expect(stripOffer(drive({refused: {strip: why}}), 'os')).toBe('sizes');
  });

  it('is not there with any other reason, an older planner, or on OpenMower', () => {
    expect(stripOffer(drive({refused: {strip: "MowBite OS: not enabled here (the node's parameter drive_strip)"}}), 'os')).toBe('no');
    expect(stripOffer(drive({refused: {strip: 'only with blade_over_navigation off'}}), 'os')).toBe('no');
    expect(stripOffer(drive({choices: ['forward', 'slope', 'reverse']}), 'os')).toBe('no');
    expect(stripOffer(drive({choices: undefined}), 'os')).toBe('no');
    expect(stripOffer({}, 'os')).toBe('no');
    expect(stripOffer(drive({refused: {strip: "OpenMower's FTC drives forwards only"}}), 'om')).toBe('no');
    expect(stripOffer(drive(), 'om')).toBe('no');
  });

  it("isn't decided before the mower has said what it is", () => {
    expect(stripOffer(undefined, 'os')).toBeNull();
    expect(stripOffer(drive(), null)).toBeNull();
  });

  it('is on for the drive strip only', () => {
    expect(isStrip({drive: 'strip'})).toBe(true);
    for (const own of [undefined, {}, {drive: 'slope'}, {drive: 'reverse'}, {drive: 'forward'}]) expect(isStrip(own)).toBe(false);
  });
});

describe('why a strip is not mowed', () => {
  const NO_PLAN = "The planner can't make a plan for this area.";

  it("has a text for each of the planner's words, one for all others and for none", () => {
    expect(stripReason('STRIP_TOO_LONG')).toBe('The area is longer than 30 m.');
    expect(stripReason('STRIP_NO_TURN_ROOM')).toBe("There's no room to turn around at either end of the area.");
    expect(stripReason('STRIP_OBSTACLE')).toBe("There's an obstacle in the middle of the area.");
    expect(stripReason('STRIP_TOO_NARROW')).toBe('The area is too narrow for the mower.');
    for (const why of ['STRIP_SOMETHING_NEW', 'constructor', '', 7, null, undefined]) expect(stripReason(why)).toBe(NO_PLAN);
  });

  it('is what the mower lacks first, then what the planner turned down', () => {
    expect(stripProblem('no', {why: 'STRIP_TOO_LONG'})).toBe("This mower can't do this right now.");
    expect(stripProblem('sizes', {})).toBe(NO_SIZES);
    expect(stripProblem('yes', {why: 'STRIP_TOO_LONG'})).toBe('The area is longer than 30 m.');
    expect(stripProblem('yes', {})).toBe(NO_PLAN);
  });

  it('is nothing while the planner has not turned it down', () => {
    expect(stripProblem('yes', undefined)).toBeNull();
    expect(stripProblem(null, undefined)).toBeNull();
  });
});

describe('whether the mower looks behind itself', () => {
  const link = (rear_watch: unknown, more: Partial<MowerLink> = {}) =>
    ({state: {rear_watch}, connected: true, stale: false, ...more}) as Parameters<typeof rearWatch>[0];

  it('is what its state says', () => {
    expect(rearWatch(link('watching'))).toBe('watching');
    expect(rearWatch(link('off'))).toBe('off');
    expect(rearWatch(link('none'))).toBe('none');
  });

  it('is no without the value, with one the app does not know and before a state came', () => {
    for (const said of [undefined, null, '', 'WATCHING', 'maybe', true, 1]) expect(rearWatch(link(said))).toBe('none');
    expect(rearWatch(link(undefined, {state: null}))).toBe('none');
  });

  it('is no once the state is old or the connection gone', () => {
    expect(rearWatch(link('watching', {stale: true}))).toBe('none');
    expect(rearWatch(link('watching', {connected: false}))).toBe('none');
  });
});

describe('what stands under the switch', () => {
  const BLIND = /^Careful: the mower can't see what's behind it\./;
  const DRIVES = 'The mower drives in forward while mowing, then slowly backs out with the blade stopped.';

  it('warns unless the mower looks behind itself', () => {
    const none = stripNotes(true, 'yes', null, 'none');
    expect(none.note).toBe(DRIVES);
    expect(none.box).toHaveLength(1);
    expect(none.box[0]).toMatch(BLIND);
    // also before anything is known
    expect(stripNotes(true, null, null, rearWatch({state: null, connected: false, stale: false})).box[0]).toMatch(BLIND);
  });

  it('says how to change it where the obstacle detection is off', () => {
    const {box} = stripNotes(true, 'yes', null, 'off');
    expect(box).toHaveLength(2);
    expect(box[0]).toMatch(BLIND);
    expect(box[1]).toMatch(/^You can change that\./);
  });

  it('has no box where it looks', () => {
    expect(stripNotes(true, 'yes', null, 'watching')).toEqual({
      note: `${DRIVES} While backing out, it looks behind itself and stops if it sees something there.`,
      box: [],
    });
  });

  it('has only the reason where the area is not mowed', () => {
    expect(stripNotes(true, 'yes', 'The area is longer than 30 m.', 'none')).toEqual({
      note: null,
      box: ['The area is longer than 30 m. Nothing will be mowed here while "Narrow strip" is on.'],
    });
  });

  it('says for one that is off how it turns, or what the switch waits for', () => {
    expect(stripNotes(false, 'yes', null, 'none')).toEqual({note: 'The mower turns around here as usual.', box: []});
    expect(stripNotes(false, 'sizes', null, 'none')).toEqual({note: NO_SIZES, box: []});
  });

  it('names the way to the obstacle detection as the settings do, the link is put there', () => {
    const [, en] = stripNotes(true, 'yes', null, 'off').box;
    expect(en).toContain('Settings › Mower › Obstacles');
    expect(de[en]).toContain([de.Settings, de.Mower, de.Obstacles].join(' › '));
  });
});
