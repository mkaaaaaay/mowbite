import {describe, expect, it} from 'vitest';
import {hotspotRefusal, parseHotspotStatus} from './hotspot';
import {RPC} from './openmower';
import {RpcError} from './rpc';

const STATUS = {mode: 'repeater', state: 'on', reason: null, devices: 2};
const refused = (data: Record<string, unknown>) => new RpcError(RPC.hostHotspotSet, -32600, 'no', data);

describe('the extender in the status', () => {
  it('is read whole, an unknown reason as it came', () => {
    expect(parseHotspotStatus(STATUS)).toEqual(STATUS);
    expect(parseHotspotStatus({...STATUS, state: 'held', reason: 'NEW_ONE'})?.reason).toBe('NEW_ONE');
  });

  it('keeps nothing but its four fields', () => {
    expect(parseHotspotStatus({...STATUS, ssid: 'MowBite', address: '10.88.7.1'})).toEqual(STATUS);
  });

  it('is nothing when it is missing or broken', () => {
    expect(parseHotspotStatus(undefined)).toBeNull();
    expect(parseHotspotStatus(null)).toBeNull();
    for (const bad of [{state: 'half'}, {mode: 'extender'}, {devices: -1}, {devices: 1.5}, {reason: 3}, {reason: undefined}])
      expect(parseHotspotStatus({...STATUS, ...bad}), JSON.stringify(bad)).toBeNull();
  });
});

describe('a refusal of the extender', () => {
  it("is the host's reason, nothing from another one", () => {
    expect(hotspotRefusal(refused({reason: 'LOGIN_OPEN'}))).toBe('LOGIN_OPEN');
    expect(hotspotRefusal(refused({reason: 'HOLD'}))).toBeNull();
    expect(hotspotRefusal(new Error('x'))).toBeNull();
  });
});
