import {describe, expect, it, vi} from 'vitest';
import {testAway, type Heard} from './awayTest';

const mower = {id: 'a', name: 'Garden', host: '192.168.2.170'};
const heard = (port: number, mowerId: string | null = null): Heard => ({port, mowerId, state: null, areas: null});
// who answers at which address
const net = (at: Record<string, Heard>) => vi.fn(async (host: string, port: number) => at[`${host}:${port}`] ?? null);

describe('testAway', () => {
  it('turns down what is no address and one on the internet without asking there', async () => {
    const ask = net({});
    expect((await testAway('1.2.3', mower, null, ask)).is).toBe('bad');
    for (const a of ['8.8.8.8', '[2001:db8::1]', 'http://8.8.8.8/']) expect((await testAway(a, mower, null, ask)).is, a).toBe('public');
    expect(ask).not.toHaveBeenCalled();
  });
  it('MowBite OS: the port from away, the same mower as at home or as known here', async () => {
    const ask = net({'m.x.ts.net:9002': heard(9002, 'm1'), 'm.x.ts.net:9001': heard(9001, 'm1'), '192.168.2.170:9001': heard(9001, 'm1')});
    const mine = {is: 'mine', address: {host: 'm.x.ts.net', wsPort: 9002, mowerId: 'm1'}};
    expect(await testAway('m.x.ts.net', mower, null, ask)).toEqual(mine);
    expect(await testAway('m.x.ts.net', mower, 'm1', ask)).toEqual(mine);
    expect((await testAway('m.x.ts.net', mower, 'm2', ask)).is).toBe('other');
  });
  it('MowBite OS while nothing tells which one it should be: only at home', async () => {
    expect((await testAway('m.x.ts.net', mower, null, net({'m.x.ts.net:9002': heard(9002, 'm1')}))).is).toBe('home');
  });
  it('OpenMower: the owner is asked, also when the one at home does not answer', async () => {
    const t = await testAway('10.8.0.5', mower, null, net({'10.8.0.5:9001': heard(9001)}));
    expect(t).toMatchObject({is: 'ask', address: {host: '10.8.0.5', wsPort: 9001}});
  });
  it('one system at home, the other one there: a different mower', async () => {
    expect((await testAway('10.8.0.5', mower, null, net({'10.8.0.5:9001': heard(9001), '192.168.2.170:9001': heard(9001, 'm1')}))).is).toBe('other');
    expect((await testAway('10.8.0.5', mower, null, net({'10.8.0.5:9002': heard(9002, 'm1'), '192.168.2.170:9001': heard(9001)}))).is).toBe('other');
  });
  it('nobody there, and only the port typed is asked', async () => {
    const ask = net({'10.8.0.5:9001': heard(9001)});
    expect((await testAway('10.8.0.5:9443', mower, 'm1', ask)).is).toBe('none');
    expect(ask.mock.calls.map((c) => c[1])).toEqual([9443]);
  });
});
