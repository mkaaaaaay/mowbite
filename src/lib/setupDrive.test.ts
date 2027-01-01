import {describe, expect, it} from 'vitest';
import {ACTION, RPC} from './openmower';
import {driveButton, drivenParts} from './setupDrive';

describe('the drive out of the dock and back', () => {
  it('goes by the state of the mower, the contacts by the tick alone', () => {
    expect(drivenParts('IDLE', false)).toEqual(['open', 'open', 'open']);
    expect(drivenParts('UNDOCKING', false)).toEqual(['waiting', 'open', 'open']);
    expect(drivenParts('MOWING', false)).toEqual(['ok', 'open', 'open']);
    expect(drivenParts('PAUSED', false)).toEqual(['ok', 'open', 'open']);
    expect(drivenParts('DOCKING', false)).toEqual(['ok', 'waiting', 'open']);
    expect(drivenParts('IDLE', true)).toEqual(['ok', 'ok', 'ok']);
    expect(drivenParts(undefined, false)).toEqual(['open', 'open', 'open']);
  });
});

it('has the one button the state of the mower leaves', () => {
  const id = (current_state: string, home = false, sub = '') => driveButton({current_state, current_sub_state: sub}, false, home).id;
  expect(id('IDLE')).toBe(ACTION.startMowing);
  expect(id('IDLE', true)).toBe(RPC.dockingStart);
  expect(id('UNDOCKING')).toBe(ACTION.abortUndocking);
  expect(id('DOCKING')).toBe(ACTION.abortDocking);
  expect(id('MOWING')).toBe(ACTION.goHome);
  // idle with something running is no start
  expect(id('IDLE', false, 'CALIBRATING')).toBe(ACTION.goHome);
  expect(driveButton({current_state: 'PAUSED'}, true, false).label).toBe('End here');
});
