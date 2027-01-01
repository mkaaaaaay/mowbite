import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {defaultNotify, type NotifyChange, type NotifyConfig} from '@/lib/notify';
import {effects, newPage, rendered} from '@/test/hooks';

vi.mock('react', async (orig) => ({...(await orig<typeof import('react')>()), ...(await import('@/test/hooks')).react}));
// the mower: what it has or no answer, and how many saves it doesn't get
const mower = vi.hoisted(() => ({has: null as unknown, saves: 0, misses: 0, ask: undefined as boolean | undefined}));
vi.mock('@/lib/notify', async (orig) => ({
  ...(await orig<typeof import('@/lib/notify')>()),
  loadNotify: async () => mower.has ?? undefined,
  changeNotify: async (read: () => Promise<NotifyConfig>, change: NotifyChange, ask?: boolean) => {
    mower.ask = ask;
    const there = await read();
    if (!there || mower.misses-- > 0) throw new Error('no answer');
    mower.saves++;
    return {there, now: (mower.has = {...there, ...change(there)})};
  },
}));

const {useNotify} = await import('./useNotify');
const render = () => rendered(useNotify, 'Steve');
const settled = () => new Promise((done) => setTimeout(done));
async function opened() {
  newPage();
  render();
  effects[0]();
  await settled();
}

beforeEach(() => {
  vi.stubGlobal('window', {location: {origin: 'http://mower'}});
  vi.stubGlobal('localStorage', {getItem: () => null});
  mower.has = {...defaultNotify('en', 'http://mower', 'Steve'), stored: true, remind: 30};
  mower.saves = 0;
  mower.misses = 0;
});
afterEach(() => vi.unstubAllGlobals());

describe('the push message settings of the page', () => {
  it('only reads when it opens, no answer is not no container', async () => {
    await opened();
    expect(render().config?.remind).toBe(30);
    expect(mower.saves).toBe(0);
    mower.has = null;
    await opened();
    expect(render()).toMatchObject({config: undefined, unreachable: true});
  });

  it('shows a choice at once, with what another device changed once the mower has it', async () => {
    await opened();
    mower.has = {...(mower.has as NotifyConfig), lang: 'de'};
    const saving = render().change(() => ({remind: 15}), true);
    expect(render().config).toMatchObject({remind: 15, lang: 'en'});
    await saving;
    expect(render().config).toMatchObject({remind: 15, lang: 'de'});
  });

  it('hands on whether the password may be asked for', async () => {
    await opened();
    await render().change(() => ({name: 'Bob'}), false);
    expect(mower.ask).toBe(true);
    await render().change(() => ({name: 'Bob'}), false, false);
    expect(mower.ask).toBe(false);
  });

  it('takes a choice back the mower did not get, the ones after it stay', async () => {
    await opened();
    mower.misses = 1;
    const lost = render().change(() => ({remind: 15}), true);
    const next = render().change(() => ({emergencyWait: 60}), true);
    expect(render().config).toMatchObject({remind: 15, emergencyWait: 60});
    await expect(lost).rejects.toThrow('no answer');
    await next;
    expect(render().config).toMatchObject({remind: 30, emergencyWait: 60});
  });
});
