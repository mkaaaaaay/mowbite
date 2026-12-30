import {afterEach, describe, expect, it, vi} from 'vitest';
import type {HostOs} from '../hostOs';
import {RPC, TOPIC} from '../openmower';
import {demoHost} from './host';

function host(mower = {idle: true, emergency: false}) {
  const said: {methods: string[]; os: HostOs}[] = [];
  const h = demoHost((topic, text) => topic === TOPIC.hostStatus && said.push(JSON.parse(text)), () => mower, {[RPC.updateStatus]: () => ({phase: 'idle'})});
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

    it('restarts as a whole: gone, then another start of it', async () => {
      vi.stubGlobal('window', {mowbiteDemoPlatform: 'airseekers_tron'});
      const {h, said} = host();
      expect(h.methods[RPC.hostReboot]({})).toEqual({rebooting: true});
      await vi.waitFor(() => expect(said.at(-1)).toEqual({schema: 1, online: false}));
      await vi.waitFor(() => expect(said.at(-1)).toMatchObject({boot_id: 'demo-2', os: {state: 'running'}}), 3000);
    });

    it('turns the whole restart down, says when it failed, and has it only as a Tron', async () => {
      vi.stubGlobal('window', {mowbiteDemoPlatform: 'airseekers_tron', mowbiteDemoReboot: {reason: 'BUSY', state: 'BASE_TRIAL'}});
      expect(() => host().h.methods[RPC.hostReboot]({})).toThrow(expect.objectContaining({data: expect.objectContaining({reason: 'BUSY', state: 'BASE_TRIAL'})}));
      vi.stubGlobal('window', {mowbiteDemoPlatform: 'airseekers_tron', mowbiteDemoReboot: 'fails'});
      const {h, said} = host();
      h.methods[RPC.hostReboot]({});
      await vi.waitFor(() => expect(said.at(-1)).toMatchObject({boot_id: 'demo-1', reboot_failed: {error: 'exit code 1'}}));
      vi.stubGlobal('window', {mowbiteDemoPlatform: 'nx60i'});
      expect(RPC.hostReboot in host().h.methods).toBe(false);
    });

    it('stays when the restart fails', async () => {
      vi.stubGlobal('window', {mowbiteDemoPlatform: 'airseekers_tron', mowbiteDemoUsbFails: true});
      const {h, said} = host();
      expect(usb(h)).toEqual({rebooting: true});
      await new Promise((r) => setTimeout(r, 350));
      expect(said).toEqual([]);
    });
  });

  describe('the extender', () => {
    const hotspot = (flag?: string) => {
      if (flag) vi.stubGlobal('window', {mowbiteDemoHotspot: flag});
      const made = host();
      vi.unstubAllGlobals();
      return {...made, get: () => made.h.boxMethods[RPC.hostHotspotGet]({}), set: (p: object) => made.h.boxMethods[RPC.hostHotspotSet](p)};
    };
    const status = (h: ReturnType<typeof host>) => JSON.parse(h.h.retained(TOPIC.hostStatus)![0][1]).repeater;

    it('starts off, under repeater in the status, its methods only in the box', () => {
      const m = hotspot();
      expect(status(m)).toEqual({mode: 'off', state: 'off', reason: null, devices: 0});
      expect(m.get()).toEqual(status(m));
      const listed = JSON.parse(m.h.retained(TOPIC.hostStatus)![0][1]).methods;
      expect(listed).not.toContain(RPC.hostHotspotGet);
      expect(listed).not.toContain(RPC.hostHotspotSet);
      expect(m.h.methods).not.toHaveProperty(RPC.hostHotspotSet);
    });

    it('is switched, tells it in its status and answers like the get', () => {
      const m = hotspot();
      expect(m.set({mode: 'repeater'})).toEqual({mode: 'repeater', state: 'on', reason: null, devices: 2});
      expect(m.said.at(-1)).toMatchObject({repeater: {state: 'on', devices: 2}});
      expect(m.set({mode: 'off'})).toMatchObject({state: 'off', devices: 0});
    });

    it('takes nothing but the mode, as INVALID with the field', () => {
      const m = hotspot();
      const invalid = (field: string) => expect.objectContaining({code: -32602, data: {field, reason: 'INVALID'}});
      expect(() => m.set({mode: 'extender'})).toThrow(invalid('mode'));
      expect(() => m.set({})).toThrow(invalid('mode'));
      expect(() => m.set({mode: 'repeater', ssid: 'Shed'})).toThrow(invalid('ssid'));
    });

    it('is not there where the flag says unsupported', () => {
      const none = hotspot('unsupported');
      expect(status(none)).toBeNull();
      expect(() => none.get()).toThrow(expect.objectContaining({data: expect.objectContaining({reason: 'UNSUPPORTED'})}));
    });

    it('holds it for a reason once it is on, where the flag says so', () => {
      const hot = hotspot('held');
      hot.set({mode: 'repeater'});
      expect(status(hot)).toMatchObject({state: 'held', reason: 'HOT', devices: 0});
      const mowing = hotspot('mowing');
      mowing.set({mode: 'repeater'});
      expect(status(mowing)).toMatchObject({state: 'held', reason: 'MOWING'});
    });
  });
});

describe("the demo's way from away", () => {
  const remote = (flags: object) => {
    vi.stubGlobal('window', {mowbiteDemoRemote: true, ...flags});
    const said: Record<string, unknown>[] = [];
    const notes: string[] = [];
    const h = demoHost((topic, text) => topic === TOPIC.hostRemote && said.push(JSON.parse(text)), () => ({idle: true, emergency: false}), {}, (e) => notes.push(e.type));
    return {h, said, notes, kept: () => JSON.parse(h.retained(TOPIC.hostRemote)![0][1])};
  };
  afterEach(() => vi.unstubAllGlobals());

  it('is off until the owner signs it in, the sign-in stays while it is off', () => {
    const {h, said, notes, kept} = remote({});
    expect(kept()).toEqual({available: true, enabled: false, state: 'off', reason: null, name: null, address: null, expires: null, port: 9002});
    expect(h.methods[RPC.hostRemoteLogin]({})).toMatchObject({enabled: true, state: 'needs_login', url: expect.stringMatching(/^https:\/\/login\.tailscale\.com\//)});
    expect(said.at(-1)).not.toHaveProperty('url');
    h.remote!({state: 'on'});
    h.remote!({state: 'on'});
    expect([kept().state, kept().name, notes]).toEqual(['on', 'mowbite.tail1234.ts.net', ['REMOTE_ACCESS_ON']]);
    expect(h.methods[RPC.hostRemoteLogin]({})).toMatchObject({state: 'on', url: null});
    expect(h.methods[RPC.hostRemoteSet]({enabled: false})).toMatchObject({enabled: false, state: 'off', address: null});
    expect(h.methods[RPC.hostRemoteLogin]({})).toMatchObject({enabled: true, state: 'on', address: '100.101.102.103', url: null});
    expect(h.methods[RPC.hostRemoteForget]({})).toMatchObject({enabled: false, state: 'off'});
    expect(h.methods[RPC.hostRemoteSet]({enabled: true})).toMatchObject({state: 'needs_login', address: null});
  });
  it('gives a page again shortly before the end, none without the internet or where the mower can not do it', () => {
    const soon = remote({mowbiteDemoRemote: {state: 'on', expires: Math.floor(Date.now() / 1000) + 9 * 86400}});
    // (asked again it is the same, the sign-in from before is there until the owner is through)
    for (let i = 0; i < 2; i++) expect(soon.h.methods[RPC.hostRemoteLogin]({})).toMatchObject({state: 'needs_login', address: '100.101.102.103', url: expect.any(String)});
    const reason = (flags: object) => {
      const {h} = remote(flags);
      try {
        return h.methods[RPC.hostRemoteLogin]({});
      } catch (e) {
        return (e as {data: {reason: string}}).data.reason;
      }
    };
    expect(reason({mowbiteDemoRemoteFails: true})).toBe('NO_INTERNET');
    expect(reason({mowbiteDemoRemote: {available: false, state: 'off', reason: 'NO_TUN'}})).toBe('NO_TUN');
  });
});
