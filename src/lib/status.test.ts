import {describe, expect, it, vi} from 'vitest';
import {clock} from './dates';
import type {ChargeConfirmed} from './events';
import {setLangChoice} from './i18n';
import {chargeOf, chargeStateText, dockText, gpsQuality, headline, inCalibration, plainIdle, planningLanes, staleText, standsCalmly, stateHead, type Charge} from './status';

describe('gpsQuality', () => {
  it('tells fix, float and too inaccurate by the accuracy, against the mower limit', () => {
    expect(gpsQuality(0.019)).toBe('fix');
    expect(gpsQuality(0.05)).toBe('fix');
    expect(gpsQuality(0.12)).toBe('float');
    expect(gpsQuality(0.2)).toBe('float');
    expect(gpsQuality(0.35)).toBe('poor');
    expect(gpsQuality(0.35, 0.5)).toBe('float');
  });

  it('says too inaccurate above a limit set below the few cm of a fix', () => {
    expect(gpsQuality(0.04, 0.03)).toBe('poor');
    expect(gpsQuality(0.03, 0.03)).toBe('fix');
  });

  it('knows no fix from the 999 the positioning sends, or nothing at all', () => {
    expect(gpsQuality(999)).toBe('none');
    expect(gpsQuality(undefined)).toBe('none');
  });

  it('takes an accuracy that is no number or below zero for no fix, a limit that is none for the usual one', () => {
    expect(gpsQuality(NaN)).toBe('none');
    expect(gpsQuality(null as unknown as number)).toBe('none');
    expect(gpsQuality(-1)).toBe('none');
    expect(gpsQuality(Infinity)).toBe('none');
    expect(gpsQuality(0.35, NaN)).toBe('poor');
    expect(gpsQuality(0.12, NaN)).toBe('float');
  });
});

describe('standsCalmly', () => {
  const idle = {current_state: 'IDLE', emergency: 0};
  it('idle with nothing announced', () => {
    expect(standsCalmly(idle)).toBe(true);
    expect(standsCalmly({...idle, announced: null})).toBe(true);
  });
  it('not while a drive is announced, whoever announced it, nor in an emergency or a drive', () => {
    for (const by of ['schedule', 'continue', 'home', 'remote']) expect(standsCalmly({...idle, announced: {by, command: 'mowing.start', seconds_left: 10}})).toBe(false);
    for (const odd of [{}, 0, false, '', 'soon']) expect(standsCalmly({...idle, announced: odd})).toBe(false);
    expect(standsCalmly({...idle, emergency: 1})).toBe(false);
    expect(standsCalmly({...idle, current_sub_state: 'DRIVING'})).toBe(false);
    expect(standsCalmly({...idle, current_state: 'PAUSED'})).toBe(false);
  });
});

describe('plainIdle', () => {
  it("is idle with nothing of MowBite OS's own running under it", () => {
    expect(plainIdle({current_state: 'IDLE'})).toBe(true);
    expect(plainIdle({current_state: 'IDLE', current_sub_state: ''})).toBe(true);
    for (const sub of ['CALIBRATING', 'DRIVING', 'SETUP']) expect(plainIdle({current_state: 'IDLE', current_sub_state: sub})).toBe(false);
    expect(plainIdle({current_state: 'DOCKING', current_sub_state: ''})).toBe(false);
  });
});

describe('headline', () => {
  const at = (state: object, charger = false, area?: string) => headline({current_state: 'IDLE', emergency: 0, ...state}, false, charger, 'unknown', area).title;
  it('has the words and the colour of the header for a state without its own', () => {
    expect(headline({current_state: 'MANUAL_MOWING', emergency: 0}, false, false, 'unknown', undefined)).toEqual({title: 'Mowing by hand', tone: 'live'});
  });
  it('names the area while it mows, not while the planner works out its lanes', () => {
    expect(at({current_state: 'MOWING'}, false, 'Front')).toBe('Mowing Front');
    expect(at({current_state: 'MOWING'})).toBe('Mowing');
    expect(at({current_state: 'MOWING', current_sub_state: 'PLANNING'}, false, 'Front')).toBe('The planner is working out the lanes');
  });
  it('says what goes on in the dock, over all an emergency stop', () => {
    expect([at({current_state: 'PAUSED'}), at({current_state: 'PAUSED'}, true)]).toEqual(['Paused', 'Paused, in the dock']);
    expect([at({current_state: 'AREA_RECORDING'}), at({current_state: 'AREA_RECORDING'}, true)]).toEqual(['Recording an area', 'Recording mode, in the dock']);
    expect(at({current_state: 'PAUSED', emergency: 1}, true)).toBe('Emergency stop');
  });
  it('says that it stands in front of an obstacle, and paused again once someone pauses it there', () => {
    expect(at({current_state: 'PAUSED', pause_reason: 'OBSTACLE'})).toBe('Stopped at an obstacle');
    expect(at({current_state: 'PAUSED', pause_reason: 'MANUAL'})).toBe('Paused');
    expect(at({current_state: 'MOWING', pause_reason: ''})).toBe('Mowing');
    expect(at({current_state: 'PAUSED', pause_reason: 'OBSTACLE', emergency: 1})).toBe('Emergency stop');
  });
});

describe('stateHead', () => {
  const at = (current_state: string, current_sub_state?: string) => stateHead({current_state, current_sub_state, emergency: 0}, false, 'unknown');
  it.each([
    ['IDLE', undefined, 'Waiting on the lawn', 'warn'],
    ['IDLE', 'SETUP', 'Setup step running', 'live'],
    ['IDLE', 'CALIBRATING', 'Calibration drive running', 'live'],
    ['IDLE', 'ALIGNING', 'Finding its heading', 'live'],
    ['MOWING', undefined, 'Mowing', 'live'],
    ['MOWING', '', 'Mowing', 'live'],
    ['MOWING', 'SOMETHING', 'Mowing', 'live'],
    ['MOWING', 'PLANNING', 'The planner is working out the lanes', 'live'],
    ['DOCKING', undefined, 'Heading home', 'live'],
    ['UNDOCKING', undefined, 'Leaving the dock', 'live'],
    ['AREA_RECORDING', undefined, 'Recording an area', 'live'],
    ['MANUAL_MOWING', undefined, 'Mowing by hand', 'live'],
    ['PAUSED', undefined, 'Paused', 'warn'],
    ['PAUSED', 'PLANNING', 'Paused', 'warn'],
    ['SETUP', undefined, 'setup', 'warn'],
    ['SETUP', 'PLATFORM', 'Choose the mower', 'warn'],
    ['SOMETHING_NEW', undefined, 'something new', 'neutral'],
  ])('says %s %s in words and a colour', (state, sub, title, tone) => {
    expect(at(state, sub)).toEqual({title, tone});
  });

  it("says in the dock as the dashboard does, with MowBite OS's word on charging, over all an emergency stop", () => {
    const dock = (charge: Charge, confirmed?: ChargeConfirmed, emergency = 0) => stateHead({current_state: 'IDLE', emergency}, true, charge, confirmed);
    expect(dock('charging')).toEqual({title: 'Charging in the dock', tone: 'good'});
    expect(dock('done')).toEqual({title: 'Charged, in the dock', tone: 'good'});
    expect(dock('charging', false)).toEqual({title: 'In the dock, not charging', tone: 'warn'});
    expect(dock('charging', null)).toEqual({title: 'In the dock', tone: 'good'});
    expect(dock('charging', true)).toEqual({title: 'Charging in the dock', tone: 'good'});
    expect(dock('fault', true, 1)).toEqual({title: 'Emergency', tone: 'error'});
  });

  it("knows MowBite OS's calibration drive and the wait for the lanes by their state", () => {
    expect(inCalibration({current_state: 'IDLE', current_sub_state: 'CALIBRATING'})).toBe(true);
    expect(inCalibration({current_state: 'IDLE', current_sub_state: ''})).toBe(false);
    expect(planningLanes({current_state: 'PAUSED', current_sub_state: 'PLANNING'})).toBe(false);
  });
});

describe('dockText by the charger', () => {
  const dock = (state: string, confirmed?: boolean | 'slow' | null) => dockText(chargeOf(state, 0, 50), confirmed);
  it('says a fault with a warning, not charging and unknown plainly, the other states of the firmware as charging', () => {
    for (const s of ['Fault', 'Error (Fault)', 'Comms Error', 'Charger Not Found', 'Charger Comms Error'])
      expect(dock(s)).toEqual({text: 'In the dock, charging error', warn: true});
    expect(dock('Not Charging')).toEqual({text: 'In the dock, not charging', warn: false});
    expect(dock('Unknown')).toEqual({text: 'In the dock', warn: false});
    expect(dock('Done')).toEqual({text: 'Charged, in the dock', warn: false});
    for (const s of ['Trickle Charge', 'Pre Charge', 'Fast Charge (CC)', 'Taper Charge (CV)', 'Top Off', 'CC', 'CV', 'Something new'])
      expect(dock(s)).toEqual({text: 'Charging in the dock', warn: false});
  });

  it('without a charger state (the v1 mainboard) goes by the current, or the battery', () => {
    expect(chargeOf('N/A', 0.05, 80)).toBe('done');
    expect(chargeOf(undefined, 1.2, 99)).toBe('done');
    expect(chargeOf('N/A', 1.2, 80)).toBe('charging');
  });

  it("on MowBite OS says a fault of the charger over its own word, no charge on the contacts with a warning", () => {
    expect(dock('Fault', true)).toEqual({text: 'In the dock, charging error', warn: true});
    expect(dock('Not Charging', false)).toEqual({text: 'In the dock, not charging', warn: true});
    expect(dock('Fast Charge (CC)', null)).toEqual({text: 'In the dock', warn: false});
    // a small current only so far, no warning
    expect(dock('Fast Charge', 'slow')).toEqual({text: 'Charging slowly in the dock', warn: false});
  });
});

describe('staleText', () => {
  it('says why what is shown is old, with the time of the last state', () => {
    const link = {state: null, connected: true, stale: true, lastAt: 1793754213000, resuming: false, overdue: true, silent: false, unreachable: false};
    const t = clock(1793754213, true);
    expect(staleText({...link, connected: false})).toBe(`Connection lost, last data at ${t}`);
    expect(staleText({...link, silent: true})).toBe(`mower_logic hasn't sent its state since ${t}, the rest of OpenMower answers`);
    expect(staleText({...link, silent: true}, true)).toBe(`No state from the mower since ${t}, the rest answers`);
    expect(staleText(link)).toBe(`No data from the mower since ${t}`);
  });
});

describe('chargeStateText', () => {
  it("names the firmware's Done for what it is, the simulator's CC and CV like the firmware's, others as they come", () => {
    expect(chargeStateText('Done')).toBe('Fully charged');
    expect(chargeStateText('CC')).toBe('Fast Charge (CC)');
    expect(chargeStateText('Top Off')).toBe('Top Off');
    expect(chargeStateText('Something new')).toBe('Something new');
  });

  it("has MowBite OS's Fast Charge without a stage, it comes while pre-charging too", () => {
    vi.stubGlobal('document', {documentElement: {lang: 'en'}});
    setLangChoice('de');
    try {
      expect(chargeStateText('Fast Charge')).toBe('Lädt');
      expect(chargeStateText('Fast Charge (CC)')).toBe('Schnellladen (CC)');
    } finally {
      setLangChoice('en');
      vi.unstubAllGlobals();
    }
  });
});
