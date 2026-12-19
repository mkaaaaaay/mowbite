import {describe, expect, it} from 'vitest';
import {hotspotModes, hotspotProblems, hotspotRefusal, invalidField, parseHotspotStatus, type HotspotLimits} from './hotspot';
import {RPC} from './openmower';
import {RpcError} from './rpc';

const LIMITS: HotspotLimits = {ssid_max: 32, password_min: 8, password_max: 63, password_made: 16, limit_day_mb: [100, 5000], limit_month_mb: [1000, 5_000_000], max_devices: [1, 8]};
const STATUS = {
  state: 'on',
  reason: null,
  devices: 2,
  used_day_mb: 10,
  used_month_mb: 300,
  mode: 'extender',
  ssid: 'MowBite',
  access: 'app',
  while_mowing: false,
  limit_day_mb: 200,
  limit_month_mb: 4000,
  max_devices: 4,
  address: '10.88.7.1',
};
const refused = (data: Record<string, unknown>) => new RpcError(RPC.hostHotspotSet, -32600, 'no', data);

describe('the hotspot status', () => {
  it('is read whole, an unknown reason as it came', () => {
    expect(parseHotspotStatus(STATUS)).toEqual(STATUS);
    expect(parseHotspotStatus({...STATUS, state: 'held', reason: 'NEW_ONE'})?.reason).toBe('NEW_ONE');
  });

  it('takes a name that is not there yet', () => {
    expect(parseHotspotStatus({...STATUS, ssid: null})?.ssid).toBeNull();
  });

  it('is nothing when it is missing or broken', () => {
    expect(parseHotspotStatus(undefined)).toBeNull();
    expect(parseHotspotStatus(null)).toBeNull();
    for (const bad of [{state: 'half'}, {mode: 'wide'}, {access: 'all'}, {devices: -1}, {used_day_mb: 1.5}, {limit_day_mb: '5'}, {limit_month_mb: null}, {ssid: 3}, {while_mowing: 1}])
      expect(parseHotspotStatus({...STATUS, ...bad}), JSON.stringify(bad)).toBeNull();
  });
});

describe('the hotspot settings', () => {
  it('takes what is within the limits', () => {
    const ok = {mode: 'extender', ssid: 'Garden 2', password: 'longenough', limit_day_mb: 100, limit_month_mb: 5_000_000, max_devices: 8} as const;
    expect(hotspotProblems(ok, LIMITS)).toEqual({});
    expect(hotspotProblems({}, LIMITS)).toEqual({});
  });

  it('turns a name down that is empty, not printable ASCII, padded or too long', () => {
    const ssid = (s: string) => hotspotProblems({ssid: s}, LIMITS).ssid;
    expect([ssid(''), ssid('Gärten'), ssid(' Garden'), ssid('Garden '), ssid('a'.repeat(33)), ssid('a'.repeat(32)), ssid('a b')]).toEqual([
      'EMPTY',
      'CHARS',
      'EDGE_SPACE',
      'EDGE_SPACE',
      'TOO_LONG',
      undefined,
      undefined,
    ]);
  });

  it('takes an empty password (the mower makes one up) and checks any other', () => {
    const pw = (s: string) => hotspotProblems({password: s}, LIMITS).password;
    expect([pw(''), pw('1234567'), pw('12345678'), pw('x'.repeat(63)), pw('x'.repeat(64)), pw('pässword')]).toEqual([
      undefined,
      'TOO_SHORT',
      undefined,
      undefined,
      'TOO_LONG',
      'CHARS',
    ]);
  });

  it('checks the numbers as whole numbers in their range, an empty field as missing', () => {
    expect(hotspotProblems({limit_day_mb: 99, limit_month_mb: 999, max_devices: 9}, LIMITS)).toEqual({limit_day_mb: 'TOO_LOW', limit_month_mb: 'TOO_LOW', max_devices: 'TOO_HIGH'});
    expect(hotspotProblems({limit_day_mb: 5001, max_devices: 1.5}, LIMITS)).toEqual({limit_day_mb: 'TOO_HIGH', max_devices: 'NOT_WHOLE'});
    expect(hotspotProblems({limit_day_mb: NaN, limit_month_mb: NaN}, LIMITS)).toEqual({limit_day_mb: 'EMPTY', limit_month_mb: 'EMPTY'});
  });

  it('offers the modes the mower lists, else off and extender, and the current one before the first answer', () => {
    expect(hotspotModes({...LIMITS, modes: ['off', 'extender', 'extender_cellular']}, {mode: 'off'})).toEqual(['off', 'extender', 'extender_cellular']);
    expect(hotspotModes(LIMITS, {mode: 'extender'})).toEqual(['off', 'extender']);
    expect(hotspotModes(LIMITS, {mode: 'extender_cellular'})).toEqual(['off', 'extender']);
    expect(hotspotModes(null, {mode: 'extender'})).toEqual(['off', 'extender']);
    expect(hotspotModes(null, {mode: 'extender_cellular'})).toEqual(['off', 'extender', 'extender_cellular']);
    expect(hotspotModes(null, {mode: 'off', modes: ['off', 'extender', 'extender_cellular']})).toEqual(['off', 'extender', 'extender_cellular']);
    expect(parseHotspotStatus({...STATUS, modes: ['extender_cellular', 'wide', 'off']})?.modes).toEqual(['off', 'extender_cellular']);
    expect(parseHotspotStatus(STATUS)).not.toHaveProperty('modes');
  });

  it("reads the host's reason and the field of an error, nothing from another one", () => {
    expect(hotspotRefusal(refused({reason: 'NOT_YET'}))).toBe('NOT_YET');
    expect(hotspotRefusal(refused({reason: 'HOLD'}))).toBeNull();
    expect(hotspotRefusal(new Error('x'))).toBeNull();
    expect(invalidField(refused({reason: 'INVALID', field: 'ssid'}))).toBe('ssid');
    expect(invalidField(refused({reason: 'NOT_YET'}))).toBeNull();
  });
});
