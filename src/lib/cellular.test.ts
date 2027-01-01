import {describe, expect, it} from 'vitest';
import {apnOk, confirmationOk, dataText, limitOk, noProfileInUse, parseLpa, profileNameOk, signalQuality, type Cellular, type EsimProfile} from './cellular';

describe('cellular', () => {
  it('rates the signal by rsrp, else by rssi', () => {
    expect(signalQuality({rssi: -50, rsrp: -90, rsrq: null})).toBe('good');
    expect(signalQuality({rssi: -50, rsrp: -105, rsrq: null})).toBe('fair');
    expect(signalQuality({rssi: -50, rsrp: -106, rsrq: null})).toBe('weak');
    expect(signalQuality({rssi: -85, rsrp: null, rsrq: null})).toBe('fair');
    expect(signalQuality({rssi: null, rsrp: null, rsrq: null})).toBe(null);
    expect(signalQuality(null)).toBe(null);
  });

  it('says no profile is in use only once they are read, wanted and not online', () => {
    const c = {mode: 'no_wifi', state: 'searching', message: null, esim_ready: false} as Cellular;
    const profiles = (...on: boolean[]) => on.map((enabled, i) => ({iccid: `${i}`, enabled}) as EsimProfile);
    expect(noProfileInUse(c, profiles(false, false))).toBe(true);
    for (const list of [undefined, null, [], profiles(false, true)]) expect(noProfileInUse(c, list)).toBe(false);
    expect(noProfileInUse({...c, mode: 'off'}, profiles(false))).toBe(false);
    expect(noProfileInUse({...c, state: 'data'}, profiles(false))).toBe(false);
  });

  it('gives the data in MB, with a decimal under 10 MB, in GB from 1000 MB', () => {
    expect(dataText(4_500_000)).toBe('4.5 MB');
    expect(dataText(123_400_000)).toBe('123 MB');
    expect(dataText(1_250_000_000)).toBe('1.3 GB');
  });

  it('takes an activation code with its server and nothing else', () => {
    expect(parseLpa(' LPA:1$smdp.example.com$ABC-123 ')).toEqual({code: 'LPA:1$smdp.example.com$ABC-123', server: 'smdp.example.com'});
    expect(parseLpa('LPA:1$smdp.example.com$ABC$1.2.3$1')?.server).toBe('smdp.example.com');
    expect(parseLpa('LPA:1$smdp.example.com$')).toBe(null);
    expect(parseLpa('https://example.com')).toBe(null);
  });

  it('takes only what the host takes: the limit, the APN, the confirmation code, a name', () => {
    expect([null, 1, 10_000_000].every(limitOk)).toBe(true);
    expect([0, 10_000_001, 1.5].some(limitOk)).toBe(false);
    expect(['', 'internet.t-mobile', 'a_b-c.d'].every(apnOk)).toBe(true);
    expect(['web de', 'x'.repeat(64), 'ä'].some(apnOk)).toBe(false);
    expect(['', 'AB12!#', 'x'.repeat(32)].every(confirmationOk)).toBe(true);
    expect(['a b', 'x'.repeat(33), 'ü'].some(confirmationOk)).toBe(false);
    expect(['', 'Work eSIM', 'Mäher'].every(profileNameOk)).toBe(true);
    expect(['-x', 'a\tb', 'x'.repeat(33)].some(profileNameOk)).toBe(false);
  });
});
