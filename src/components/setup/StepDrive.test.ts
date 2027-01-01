import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {ACTION} from '@/lib/openmower';
import {DriveButtons} from './StepDrive';

// the mower as the buttons see it
const m = vi.hoisted(() => ({state: 'IDLE', drop: null as string | null, away: null as object | null, resettable: true, off: false}));
vi.mock('@/hooks/useMowerState', async (original) => ({...(await original<object>()), useMowerState: () => ({state: {current_state: m.state, emergency: 0}, connected: true})}));
vi.mock('@/hooks/useDriveGuard', () => ({useDriveGuard: () => ({live: true, away: m.away, announced: false, hardwareOff: false, whyNoStart: null, noStartNow: () => false, isOff: () => m.off})}));
vi.mock('@/hooks/useMowerActions', async (original) => ({...(await original<object>()), useMowerActions: () => ({hasAction: (id: string) => id !== ACTION.resetJob || m.resettable, publishAction: () => {}})}));
vi.mock('@/hooks/useDock', () => ({useCharger: () => true}));
vi.mock('@/components/RecordingWatch', () => ({useRecordingJob: () => ({drop: m.drop})}));

const html = () => renderToStaticMarkup(createElement(DriveButtons, null, 'own'));

describe('the buttons of the drive in a step', () => {
  beforeEach(() => void Object.assign(m, {state: 'IDLE', drop: null, away: null, resettable: true, off: false}));

  it('say before a start that an interrupted mow may follow the old map, with the way to drop it', () => {
    expect(html()).not.toContain('old map');
    for (const drop of ['left', 'doubt']) {
      m.drop = drop;
      expect(html()).toContain('old map');
      expect(html()).toContain('href="/"');
    }
    // dropped, or none there
    m.drop = 'gone';
    expect(html()).not.toContain('old map');
    Object.assign(m, {drop: 'left', resettable: false});
    expect(html()).not.toContain('old map');
  });

  it('start only at home, stopping goes from anywhere', () => {
    expect(html()).not.toMatch(/<button[^>]* disabled/);
    m.away = {who: 'own'};
    expect(html()).toMatch(/<button[^>]* disabled/);
    for (const state of ['UNDOCKING', 'MOWING', 'DOCKING']) {
      m.state = state;
      expect(html(), state).not.toMatch(/<button[^>]* disabled/);
    }
  });

  it('stand in place of the step\'s own ones on the way', () => {
    expect(html()).toContain('own');
    m.state = 'DOCKING';
    expect(html()).not.toContain('own');
  });
});
