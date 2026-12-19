import {afterEach, describe, expect, it, vi} from 'vitest';
import type {HostOs} from '../hostOs';
import {RPC, TOPIC} from '../openmower';
import {demoHost} from './host';

function host(mower = {idle: true, emergency: false}) {
  const said: {methods: string[]; os: HostOs}[] = [];
  const h = demoHost((topic, text) => topic === TOPIC.hostStatus && said.push(JSON.parse(text)), () => mower, [RPC.updateStatus]);
  return {h, said, restart: () => h.methods[RPC.hostRestartOs]({}) as HostOs};
}

describe("the demo's host", () => {
  it('keeps its status with its methods and MowBite OS running', () => {
    const {h} = host();
    const status = JSON.parse(h.retained(TOPIC.hostStatus)![0][1]);
    expect(status.online).toBe(true);
    expect(status.methods).toEqual([RPC.updateStatus, RPC.hostConfirmStart, RPC.hostWifiScan, RPC.hostWifiSet, RPC.hostSsh, RPC.hostRestartOs, RPC.hostUsbMode]);
    expect(status.os.state).toBe('running');
    expect(h.retained(TOPIC.updateStatus)).toBeNull();
  });

  it('takes params only as an object, as the host does', () => {
    const {h} = host();
    expect(() => h.methods[RPC.hostWifiScan]([])).toThrow('params has to be an object');
    expect(h.methods[RPC.hostWifiScan]({})).toEqual(expect.objectContaining({networks: expect.any(Array)}));
  });

  it('says whether the drivers run: off after an installation until the setup switches them on', () => {
    expect(JSON.parse(host().h.retained(TOPIC.hostStatus)![0][1]).hardware).toBe(true);
    vi.stubGlobal('window', {mowbiteDemoHardwareOff: true});
    const {h, said} = host();
    vi.unstubAllGlobals();
    expect([JSON.parse(h.retained(TOPIC.hostStatus)![0][1]).hardware, h.hardware()]).toEqual([false, false]);
    h.switchHardware(true);
    expect([said.at(-1), h.hardware()]).toEqual([expect.objectContaining({hardware: true}), true]);
  });

  it('starts MowBite OS again while the mower is idle', async () => {
    const {said, restart} = host();
    expect(restart().state).toBe('starting');
    await new Promise((r) => setTimeout(r, 350));
    expect(said.map((s) => s.os.state)).toEqual(['starting', 'running']);
  });

  it('turns the restart down while it works or holds an emergency stop', () => {
    expect(() => host({idle: false, emergency: false}).restart()).toThrow(expect.objectContaining({code: -32600, data: expect.objectContaining({reason: 'BUSY'})}));
    expect(() => host({idle: true, emergency: true}).restart()).toThrow(expect.objectContaining({data: expect.objectContaining({reason: 'EMERGENCY'})}));
  });

  it('turns ssh on with a password, keeps it, turns down on without one and a password with off', () => {
    const {h, said} = host();
    const ssh = (params: object) => h.methods[RPC.hostSsh](params);
    expect(() => ssh({enabled: true})).toThrow(expect.objectContaining({code: -32600, data: expect.objectContaining({reason: 'NO_PASSWORD'})}));
    expect(() => ssh({enabled: true, password: 'short'})).toThrow(expect.objectContaining({code: -32602}));
    expect(() => ssh({enabled: false, password: 'long enough'})).toThrow(expect.objectContaining({code: -32602}));
    expect(ssh({enabled: true, password: 'long enough'})).toEqual({enabled: true, password: true});
    expect(ssh({enabled: false})).toEqual({enabled: false, password: true});
    expect(ssh({enabled: true})).toEqual({enabled: true, password: true});
    expect(said.at(-1)).toMatchObject({ssh: {enabled: true, password: true}});
  });

  describe('as a Tron', () => {
    afterEach(() => vi.unstubAllGlobals());
    const usb = (h: ReturnType<typeof host>['h']) => h.methods[RPC.hostUsbMode]({});
    const refused = (reason: string) => expect.objectContaining({code: -32600, data: expect.objectContaining({reason})});

    it('restarts into its USB mode and is gone, only its last will left', async () => {
      vi.stubGlobal('window', {mowbiteDemoPlatform: 'airseekers_tron'});
      const {h, said} = host();
      expect(usb(h)).toEqual({rebooting: true});
      await new Promise((r) => setTimeout(r, 350));
      expect(said.at(-1)).toEqual({schema: 1, online: false});
      expect(JSON.parse(h.retained(TOPIC.hostStatus)![0][1])).toEqual({schema: 1, online: false});
    });

    it('turns it down on another mower, while it works or holds an emergency stop', () => {
      vi.stubGlobal('window', {mowbiteDemoPlatform: 'nx60i'});
      expect(() => usb(host().h)).toThrow(refused('UNSUPPORTED'));
      vi.stubGlobal('window', {mowbiteDemoPlatform: 'airseekers_tron'});
      expect(() => usb(host({idle: false, emergency: false}).h)).toThrow(refused('BUSY'));
      expect(() => usb(host({idle: true, emergency: true}).h)).toThrow(refused('EMERGENCY'));
    });

    it('stays when the restart fails', async () => {
      vi.stubGlobal('window', {mowbiteDemoPlatform: 'airseekers_tron', mowbiteDemoUsbFails: true});
      const {h, said} = host();
      expect(usb(h)).toEqual({rebooting: true});
      await new Promise((r) => setTimeout(r, 350));
      expect(said).toEqual([]);
    });
  });

  describe('the hotspot', () => {
    const hotspot = (flag?: string) => {
      if (flag) vi.stubGlobal('window', {mowbiteDemoHotspot: flag});
      const made = host();
      vi.unstubAllGlobals();
      return {...made, get: () => made.h.boxMethods[RPC.hostHotspotGet]({}) as {password: string | null; limits: object}, set: (p: object) => made.h.boxMethods[RPC.hostHotspotSet](p)};
    };
    const status = (h: ReturnType<typeof host>) => JSON.parse(h.h.retained(TOPIC.hostStatus)![0][1]).hotspot;

    it('starts off without a name and a password, its status without the password and the limits', () => {
      const m = hotspot();
      expect(status(m)).toMatchObject({state: 'off', mode: 'off', ssid: null, limit_day_mb: 200, limit_month_mb: 1000, max_devices: 8});
      expect(status(m)).not.toHaveProperty('supported');
      expect(status(m)).not.toHaveProperty('password');
      expect(status(m)).not.toHaveProperty('limits');
      expect(m.get()).toMatchObject({password: null, limits: expect.objectContaining({ssid_max: 32, max_devices: [8, 8], modes: ['off', 'extender']})});
      const listed = JSON.parse(m.h.retained(TOPIC.hostStatus)![0][1]).methods;
      expect(listed).not.toContain(RPC.hostHotspotGet);
      expect(listed).not.toContain(RPC.hostHotspotSet);
      expect(m.h.methods).not.toHaveProperty(RPC.hostHotspotSet);
    });

    it('makes up a name and a password when it is first turned on', () => {
      const m = hotspot();
      expect(m.set({mode: 'extender'})).toMatchObject({ssid: 'MowBite-DEMO', password: expect.stringMatching(/^.{16}$/)});
      expect(m.set({ssid: 'Shed'})).toMatchObject({ssid: 'Shed'});
    });

    it('has the mobile mode where there is a modem', () => {
      vi.stubGlobal('window', {mowbiteDemoCellular: true});
      const m = hotspot();
      vi.unstubAllGlobals();
      expect(m.get().limits).toMatchObject({modes: ['off', 'extender', 'extender_cellular']});
      expect(m.set({mode: 'extender_cellular'})).toMatchObject({state: 'on'});
    });

    it('takes a part of the settings, tells it in its status and answers like the get', () => {
      const m = hotspot();
      const answer = m.set({mode: 'extender', ssid: 'Shed', max_devices: 8}) as {mode: string; ssid: string; password: string};
      expect(answer).toMatchObject({mode: 'extender', ssid: 'Shed', password: m.get().password});
      expect(m.said.at(-1)).toMatchObject({hotspot: {state: 'on', ssid: 'Shed', max_devices: 8}});
      expect(m.set({mode: 'off'})).toMatchObject({state: 'off'});
    });

    it('turns a bad field down as INVALID with its name', () => {
      const m = hotspot();
      const invalid = (field: string) => expect.objectContaining({code: -32602, data: {field, reason: 'INVALID'}});
      expect(() => m.set({ssid: ' x'})).toThrow(invalid('ssid'));
      expect(() => m.set({password: 'short'})).toThrow(invalid('password'));
      expect(() => m.set({max_devices: 4})).toThrow(invalid('max_devices'));
      expect(() => m.set({limit_day_mb: 5})).toThrow(invalid('limit_day_mb'));
      expect(() => m.set({mode: 'extender_cellular'})).toThrow(invalid('mode'));
      expect(() => m.set({while_mowing: true})).toThrow(invalid('while_mowing'));
    });

    it('is not there where the flag says unsupported, and turns the settings down with NOT_YET while mowing', () => {
      const none = hotspot('unsupported');
      expect(status(none)).toBeNull();
      expect(() => none.get()).toThrow(expect.objectContaining({data: expect.objectContaining({reason: 'UNSUPPORTED'})}));
      const mowing = hotspot('mowing');
      expect(() => mowing.set({mode: 'extender'})).toThrow(expect.objectContaining({data: expect.objectContaining({reason: 'NOT_YET'})}));
    });

    it('holds it for a reason once it is on, where the flag says held', () => {
      const m = hotspot('held');
      m.set({mode: 'extender'});
      expect(status(m)).toMatchObject({state: 'held', reason: 'HOT'});
    });
  });
});
