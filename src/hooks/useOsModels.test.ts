import {describe, expect, it, vi} from 'vitest';
import {effects, rendered} from '@/test/hooks';
import {useOsModels} from './useOsModels';

vi.mock('react', async (orig) => ({...(await orig<typeof import('react')>()), ...(await import('@/test/hooks')).react}));
const asked: string[] = [];
vi.mock('@/lib/autoUpdate', () => ({
  loadOsModels: async (keys: string[]) => (asked.push('list'), keys.map((key) => ({key, texts: {}, picture: key !== 'plain', warning: {}}))),
  osModelPicture: async (key: string) => (asked.push(key), `blob:${key}`),
}));

const render = (shown: boolean) => {
  effects.length = 0;
  return rendered(useOsModels, 'nx60i,plain', shown);
};
const settled = () => new Promise((done) => setTimeout(done));

describe('the models of MowBite OS that fit', () => {
  it('are listed at once, their pictures asked for only once they are shown and kept from then on', async () => {
    render(false);
    effects[0]();
    await settled();
    expect(render(false)?.models.map((m) => m.key)).toEqual(['nx60i', 'plain']);
    effects[1]();
    expect(asked).toEqual(['list']);
    render(true);
    render(true);
    effects[1]();
    await settled();
    expect(asked).toEqual(['list', 'nx60i']);
    expect(render(false)?.pics).toEqual({nx60i: 'blob:nx60i'});
  });
});
