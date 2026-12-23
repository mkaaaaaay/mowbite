import {describe, expect, it, vi} from 'vitest';
import {clock} from './dates';
import {setLangChoice} from './i18n';
import {chargeOf, chargeStateText, dockText, gpsQuality, headline, inCalibration, plainIdle, planningLanes, staleText, statusText} from './status';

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

describe('plainIdle', () => {
  it("is idle with nothing of MowBite OS's own running under it", () => {
    expect(plainIdle({current_state: 'IDLE'})).toBe(true);
    expect(plainIdle({current_state: 'IDLE', current_sub_state: ''})).toBe(true);
    for (const sub of ['CALIBRATING', 'DRIVING', 'SETUP']) expect(plainIdle({current_state: 'IDLE', current_sub_state: sub})).toBe(false);
    expect(plainIdle({current_state: 'DOCKING', current_sub_state: ''})).toBe(false);
  });
});

describe('headline', () => {
  const at = (state: string, sub = '') => headline({current_state: state, current_sub_state: sub, emergency: 0, is_charging: 0}, false, false, 'unknown', undefined);
  it('says a mower that finds its heading drives, not that it waits', () => {
    expect(at('IDLE', 'ALIGNING')).toEqual({title: 'Finding its heading', tone: 'live'});
    expect(at('IDLE')).toEqual({title: 'Waiting on the lawn', tone: 'warn'});
    expect(at('IDLE', 'CALIBRATING').title).toBe('Calibration drive running');
  });
  it('has the words of the header for a state without its own', () => {
    expect(at('MANUAL_MOWING').title).toBe('Mowing by hand');
    expect(at('SOMETHING_NEW')).toEqual({title: 'something new', tone: 'neutral'});
  });
});

describe('statusText', () => {
  const docked = {current_state: 'IDLE', emergency: 0, is_charging: 0};
  it("says in the dock as the dashboard does, with MowBite OS's word on charging", () => {
    expect(statusText(docked, true, 'charging')).toBe('Charging in the dock');
    expect(statusText(docked, true, 'done')).toBe('Charged, in the dock');
    expect(statusText(docked, true, 'charging', false)).toBe('In the dock, not charging');
    expect(statusText(docked, true, 'charging', null)).toBe('In the dock');
    expect(statusText(docked, true, 'charging', true)).toBe('Charging in the dock');
  });
  it("says MowBite OS's calibration drive, idle by its state", () => {
    const driving = {current_state: 'IDLE', current_sub_state: 'CALIBRATING', emergency: 0, is_charging: 0};
    expect(inCalibration(driving)).toBe(true);
    expect(inCalibration({current_state: 'IDLE', current_sub_state: ''})).toBe(false);
    expect(statusText(driving, false, 'unknown')).toBe('Calibration drive running');
  });
  it('says MowBite OS drives straight ahead to find its heading', () => {
    expect(statusText({current_state: 'IDLE', current_sub_state: 'ALIGNING', emergency: 0, is_charging: 0}, false, 'unknown')).toBe('Finding its heading');
  });
  it('says the planner works out the lanes while a job waits for them, mowing with any other sub state', () => {
    const mowing = {current_state: 'MOWING', emergency: 0, is_charging: 0};
    expect(statusText({...mowing, current_sub_state: 'PLANNING'}, false, 'unknown')).toBe('The planner is working out the lanes');
    for (const sub of [undefined, '', 'SOMETHING']) expect(statusText({...mowing, current_sub_state: sub}, false, 'unknown')).toBe('Mowing');
    expect(planningLanes({current_state: 'PAUSED', current_sub_state: 'PLANNING'})).toBe(false);
  });
  it('says a MowBite OS that runs as no mower yet waits for the choice', () => {
    expect(statusText({current_state: 'SETUP', current_sub_state: 'PLATFORM', emergency: 0, is_charging: 0}, false, 'unknown')).toBe('Choose the mower');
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
    const link = {state: null, connected: true, stale: true, lastAt: 1793754213000, resuming: false, silent: false};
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
