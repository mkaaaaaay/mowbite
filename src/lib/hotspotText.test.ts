import {describe, expect, it} from 'vitest';
import {hostError} from './hostOs';
import type {HotspotLimits, HotspotStatus} from './hotspot';
import {changeProblem, hotspotError, hotspotReasonText, hotspotStateText} from './hotspotText';
import {RPC} from './openmower';
import {RpcError} from './rpc';

const STATUS: HotspotStatus = {
  state: 'held',
  reason: 'HOT',
  devices: 0,
  used_day_mb: 0,
  used_month_mb: 0,
  mode: 'extender_cellular',
  ssid: 'MowBite',
  access: 'app',
  while_mowing: false,
  limit_day_mb: 100,
  limit_month_mb: 1000,
  max_devices: 4,
  address: '10.88.7.1',
};
const LIMITS: HotspotLimits = {ssid_max: 32, password_min: 8, password_max: 63, password_made: 16, limit_day_mb: [100, 5000], limit_month_mb: [1000, 100_000], max_devices: [1, 8]};
const refused = (data: Record<string, unknown>) => new RpcError(RPC.hostHotspotSet, -32600, 'no', data);

describe('the reason a Wi-Fi extender is paused', () => {
  it('is a sentence of its own for each known reason', () => {
    const reasons = ['NO_FIREWALL', 'NO_UPLINK', 'SETUP_AP', 'MOWING', 'LOAD', 'HOT', 'ROAMING', 'RADAR_CHANNEL', 'AP_FAILED', 'ADDRESS_CLASH', 'LOGIN'];
    const sentences = reasons.map((reason) => hotspotReasonText({...STATUS, reason}));
    expect(new Set(sentences).size).toBe(reasons.length);
    expect(sentences.every((s) => s && !s.includes('{'))).toBe(true);
  });

  it('is the month when that is used up, else the day', () => {
    const limit = {...STATUS, reason: 'LIMIT'};
    expect(hotspotReasonText({...limit, used_day_mb: 100, used_month_mb: 500})).toContain('for today');
    expect(hotspotReasonText({...limit, used_day_mb: 100, used_month_mb: 1000})).toContain('for this month');
  });

  it('names a reason it does not know', () => {
    expect(hotspotReasonText({...STATUS, reason: 'NEW_ONE'})).toBe("The mower's Wi-Fi is paused (NEW_ONE).");
  });

  it('is nothing unless it is paused with a reason', () => {
    expect(hotspotReasonText({...STATUS, state: 'on'})).toBeNull();
    expect(hotspotReasonText({...STATUS, reason: null})).toBeNull();
  });

  it('is the login one also where the host turned it off for that', () => {
    expect(hotspotReasonText({...STATUS, state: 'off', mode: 'off', reason: 'LOGIN'})).toContain('The login was turned off');
    expect(hotspotReasonText({...STATUS, state: 'off', reason: 'HOT'})).toBeNull();
  });
});

describe('the state line', () => {
  it('counts the devices', () => {
    const on = {...STATUS, state: 'on' as const};
    expect(hotspotStateText({...on, devices: 0})).toBe('On · no device');
    expect(hotspotStateText({...on, devices: 1})).toBe('On · 1 device');
    expect(hotspotStateText({...on, devices: 3})).toBe('On · 3 devices');
    expect(hotspotStateText({...STATUS, state: 'off'})).toBe('Off');
    expect(hotspotStateText(STATUS)).toBe('Paused');
  });
});

describe('what the mower turns down', () => {
  it('is checked against the limits before it is sent', () => {
    expect(changeProblem({password: 'short'}, LIMITS)).toBe('The password needs at least 8 characters.');
    expect(changeProblem({password: 'x'.repeat(64)}, LIMITS)).toBe('The password can have at most 63 characters.');
    expect(changeProblem({ssid: ' MowBite'}, LIMITS)).toContain('up to 32 characters');
    expect(changeProblem({max_devices: 9}, LIMITS)).toBe('Enter a number from 1 to 8.');
    expect(changeProblem({limit_day_mb: NaN}, LIMITS)).toBe('Enter a number from 100 to 5000.');
    expect(changeProblem({password: 'long enough', limit_day_mb: 500}, LIMITS)).toBeNull();
  });

  it('is told in words, the mower decides without the limits', () => {
    expect(hotspotError(refused({reason: 'NOT_YET', field: 'mode'}), {}, null)).toBe(hostError(refused({reason: 'NOT_YET', field: 'mode'})));
    expect(hotspotError(refused({reason: 'LOGIN_OPEN'}), {}, null)).toContain('only works with the login on');
    expect(hotspotError(refused({reason: 'INVALID', field: 'password'}), {password: 'short'}, LIMITS)).toBe('The password needs at least 8 characters.');
    expect(hotspotError(refused({reason: 'INVALID', field: 'password'}), {password: 'short'}, null)).not.toContain('8');
  });
});
