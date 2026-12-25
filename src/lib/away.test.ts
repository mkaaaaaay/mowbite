import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {join} from 'node:path';
import {AWAY_PORT, awayTopic, HOME_ONLY, homeTopic, isAwayAddress, isPublic, isTailscale, mayGoAway, whoAtFirst, whoSays, type AwayAddress} from './away';
import {parseAddress} from './mowers';
import {ACTION, RPC, TOPIC} from './openmower';

const host = (typed: string) => parseAddress(typed)!.host;

describe('isPublic', () => {
  it('private networks, Tailscale and names are fine', () => {
    for (const a of ['10.0.0.1', '172.16.0.1', '172.31.255.254', '192.168.2.170', '100.64.0.1', '100.127.255.254', '169.254.1.1', '[fd7a:115c:a1e0::1]', '[fe80::1]', '[fc00::1]', '[::1]', '[::ffff:192.168.2.1]', 'mower', 'openmower.local', 'mowbite.tail1234.ts.net'])
      expect(isPublic(host(a)), a).toBe(false);
  });
  it('addresses on the internet are not', () => {
    for (const a of ['8.8.8.8', '100.63.255.255', '100.128.0.1', '172.15.0.1', '172.32.0.1', '192.169.0.1', '11.0.0.1', '[2001:db8::1]', '[2a02:810d::1]', '[::ffff:8.8.8.8]', '[::2]'])
      expect(isPublic(host(a)), a).toBe(true);
  });
});

describe('isTailscale', () => {
  it('its addresses and names', () => {
    for (const a of ['100.101.102.103', 'mowbite.tail1234.ts.net', '[fd7a:115c:a1e0::1]']) expect(isTailscale(host(a)), a).toBe(true);
    for (const a of ['100.63.0.1', '192.168.2.1', 'ts.net.example.com', 'mats.net', '[fd00::1]']) expect(isTailscale(host(a)), a).toBe(false);
  });
});

const os: AwayAddress = {host: '100.101.102.103', wsPort: AWAY_PORT, mowerId: 'm1'};
const om: AwayAddress = {host: '10.8.0.5', wsPort: 9001, mine: true};
const call = (method: string) => JSON.stringify({jsonrpc: '2.0', method, params: {}, id: 'x'});

describe('isAwayAddress', () => {
  it('only one whose host is no address on the internet', () => {
    expect(isAwayAddress(os)).toBe(true);
    for (const bad of [null, undefined, {}, {host: '', wsPort: 9002}, {host: '8.8.8.8', wsPort: 9002}, {host: 'mower'}, {host: 'mower', wsPort: 9002, mowerId: 1}]) expect(isAwayAddress(bad)).toBe(false);
  });
});

describe('who answers at the second address', () => {
  it('MowBite OS: only the mower the address was entered for', () => {
    expect(whoAtFirst(os)).toBe('unsure');
    expect(whoSays(os, JSON.stringify({schema: 1, mower_id: 'm1'}))).toBe('known');
    for (const s of [JSON.stringify({mower_id: 'm2'}), '{}', '', 'null', 'x']) expect(whoSays(os, s)).toBe('other');
  });
  it('OpenMower: as the owner said, and never one with a login', () => {
    expect(whoAtFirst(om)).toBe('known');
    expect(whoAtFirst({...om, mine: undefined})).toBe('look');
    expect(whoSays(om, JSON.stringify({mower_id: 'm1'}))).toBe('other');
  });
});

describe('mayGoAway', () => {
  it('names the calls that go only at home as MowBite OS does', () => {
    const api = JSON.parse(readFileSync(join(__dirname, 'os-api.schema.json'), 'utf8')) as {'x-methods': Record<string, {home_only?: boolean}>};
    const theirs = Object.keys(api['x-methods']).filter((m) => api['x-methods'][m].home_only);
    expect([...HOME_ONLY].filter((m) => !m.startsWith('planner.')).sort()).toEqual(theirs.sort());
  });
  it('the stop whoever answers, unless it is another mower', () => {
    for (const a of [os, om]) for (const who of ['unsure', 'look', 'known'] as const) expect(mayGoAway(TOPIC.stop, '{}', a, who)).toBe(true);
    expect(mayGoAway(TOPIC.stop, '{}', os, 'other')).toBe(false);
  });
  it('a call only to the mower known, and none that goes only at home', () => {
    expect(mayGoAway(TOPIC.rpcRequest, call('mowing.start'), os, 'known')).toBe(true);
    for (const who of ['unsure', 'look', 'other'] as const) expect(mayGoAway(TOPIC.rpcRequest, call('mowing.start'), os, who)).toBe(false);
    for (const m of HOME_ONLY) expect(mayGoAway(TOPIC.rpcRequest, call(m), os, 'known'), m).toBe(false);
    expect(mayGoAway(TOPIC.rpcRequest, call(RPC.methods), os, 'unsure')).toBe(true);
    expect(mayGoAway(TOPIC.rpcRequest, call(RPC.methods), os, 'other')).toBe(false);
    for (const broken of ['', 'x', '[]', '{}', '{"method":1}']) expect(mayGoAway(TOPIC.rpcRequest, broken, os, 'known')).toBe(false);
  });
  it("actions only on OpenMower, not recording mode with its blade and not an emergency's reset", () => {
    expect(mayGoAway(TOPIC.action, ACTION.startMowing, om, 'known')).toBe(true);
    expect(mayGoAway(TOPIC.action, ACTION.startMowing, os, 'known')).toBe(false);
    expect(mayGoAway(TOPIC.action, ACTION.startMowing, om, 'look')).toBe(false);
    for (const a of [ACTION.resetEmergency, ACTION.startRecording, ACTION.recording('start_manual_mowing')]) expect(mayGoAway(TOPIC.action, a, om, 'known')).toBe(false);
    expect(mayGoAway(TOPIC.action, ACTION.recording('stop_manual_mowing'), om, 'known')).toBe(true);
  });
  it("of the login only the question whether it is the mower, then this device's own session", () => {
    const user = 'd-abcdefghij';
    const session = `${TOPIC.authSession}/${user}`;
    expect(mayGoAway(TOPIC.authRequest, call('auth.mower_proof'), os, 'known')).toBe(true);
    for (const who of ['unsure', 'look', 'other'] as const) {
      expect(mayGoAway(TOPIC.authRequest, call('auth.mower_proof'), os, who)).toBe(false);
      expect(mayGoAway(session, call('auth.devices'), os, who, user)).toBe(false);
    }
    expect(mayGoAway(session, call('auth.devices'), os, 'known', user)).toBe(true);
    for (const other of [undefined, 'd-zzzzzzzzzz']) expect(mayGoAway(session, call('auth.devices'), os, 'known', other)).toBe(false);
    // OpenMower has none of it
    expect(mayGoAway(TOPIC.authRequest, call('auth.mower_proof'), om, 'known')).toBe(false);
    expect(mayGoAway(session, call('auth.devices'), om, 'known', user)).toBe(false);
  });
  it('signing in only on a page that came from there, setting the login up nowhere', () => {
    for (const method of ['auth.start', 'auth.finish']) {
      expect(mayGoAway(TOPIC.authRequest, call(method), os, 'known')).toBe(false);
      expect(mayGoAway(TOPIC.authRequest, call(method), {...os, page: true}, 'known')).toBe(true);
    }
    for (const method of ['auth.request_window', 'auth.arm', 'auth.set_password']) expect(mayGoAway(TOPIC.authRequest, call(method), {...os, page: true}, 'known')).toBe(false);
  });
  it('nothing else: no joystick, no keep-alive of the blade, no login', () => {
    for (const a of [os, om]) for (const t of [TOPIC.teleop, TOPIC.bladeKeep, TOPIC.authRequest, `${TOPIC.authSession}/d-1`, 'rpc/app/x/request', 'anything']) expect(mayGoAway(t, '{}', a, 'known'), t).toBe(false);
  });
});

describe('the topics on the port for away', () => {
  it('requests, answers and the login have their own there, all others are the same', () => {
    for (const [home, there] of [
      [TOPIC.rpcRequest, 'rpc/remote/me/request'],
      [TOPIC.rpcResponse, 'rpc/remote/me/response'],
      ['mowbite/auth/request', 'mowbite/remote/auth/request'],
      ['mowbite/auth/session/d-1', 'mowbite/remote/auth/session/d-1'],
      ...[TOPIC.stop, TOPIC.authStatus, `${TOPIC.authResponse}/me`, TOPIC.robotState].map((t) => [t, t]),
    ])
      expect(awayTopic(home, 'me'), home).toBe(there);
    expect(homeTopic('rpc/remote/me/response', 'me')).toBe(TOPIC.rpcResponse);
    expect(homeTopic('rpc/remote/other/response', 'me')).toBe('rpc/remote/other/response');
  });
});
