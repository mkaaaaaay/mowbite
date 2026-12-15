import {describe, expect, it, vi} from 'vitest';

const rpc = vi.hoisted(() => ({calls: [] as string[], status: 'down' as 'down' | 'up', start: 'ok' as 'ok' | 'refused'}));
vi.mock('./rpc', () => ({
  callRpc: async (method: string) => {
    rpc.calls.push(method);
    if (method === 'openmower.back') {
      if (rpc.start === 'refused') throw new Error('refused');
      return {accepted: true};
    }
    if (rpc.status === 'down') throw new Error('no answer');
    return {state: 'running'};
  },
}));

const {startBackAndLook} = await import('./openmowerBack');

describe('startBackAndLook', () => {
  it('counts a start the OS took as taken, also when the look after it gets no answer', async () => {
    const taken = vi.fn();
    rpc.start = 'ok';
    rpc.status = 'down';
    await expect(startBackAndLook(taken)).resolves.toBeNull();
    expect(taken).toHaveBeenCalledTimes(1);
    rpc.status = 'up';
    await expect(startBackAndLook(taken)).resolves.toEqual({state: 'running'});
  });

  it('is not taken when the OS refuses', async () => {
    const taken = vi.fn();
    rpc.start = 'refused';
    await expect(startBackAndLook(taken)).rejects.toThrow('refused');
    expect(taken).not.toHaveBeenCalled();
  });
});
