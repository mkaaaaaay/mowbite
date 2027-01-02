import {describe, expect, it} from 'vitest';
import {hostError} from './hostOs';
import type {HotspotStatus} from './hotspot';
import {hotspotError, hotspotReasonText, hotspotStateText} from './hotspotText';
import {RPC} from './openmower';
import {RpcError} from './rpc';

const STATUS: HotspotStatus = {mode: 'repeater', state: 'held', reason: 'HOT', devices: 0};
const refused = (data: Record<string, unknown>) => new RpcError(RPC.hostHotspotSet, -32600, 'no', data);

describe('the reason a Wi-Fi extender is paused', () => {
  it('is a sentence of its own for each known reason', () => {
    const reasons = ['NO_FIREWALL', 'NO_UPLINK', 'SETUP_AP', 'MOWING', 'HOT', 'RADAR_CHANNEL', 'AP_FAILED', 'HELPER_FAILED', 'KEY_UNSUPPORTED', 'LOGIN', 'ROUTER_SILENT'];
    const sentences = reasons.map((reason) => hotspotReasonText({...STATUS, reason}));
    expect(new Set(sentences).size).toBe(reasons.length);
    expect(sentences.every((s) => s && !s.includes('{'))).toBe(true);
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
    expect(hotspotReasonText({...STATUS, state: 'off', reason: 'ROUTER_SILENT'})).toContain('it stays off until you turn it back on');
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
    expect(hotspotStateText({...STATUS, reason: null})).toBe('Starting …');
  });
});

describe('what the mower turns down', () => {
  it('is told in words', () => {
    expect(hotspotError(refused({reason: 'LOGIN_OPEN'}))).toContain('only works with the login on');
    expect(hotspotError(refused({reason: 'INTERNAL'}))).toContain("couldn't save");
    expect(hotspotError(refused({reason: 'INVALID', field: 'mode'}))).toBe(hostError(refused({reason: 'INVALID', field: 'mode'})));
  });
});
