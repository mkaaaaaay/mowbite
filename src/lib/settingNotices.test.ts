import {beforeEach, describe, expect, it, vi} from 'vitest';

const mower = vi.hoisted(() => ({info: {} as unknown, asked: [] as unknown[][], events: [] as ((payload: Buffer) => void)[], methods: new Set<string>()}));
vi.mock('./rpc', () => ({
  rpcMethods: async () => mower.methods,
  onMethodsChanged: () => {},
  methodsUnknown: () => false,
  askUntilAnswered: (ask: () => Promise<unknown>) => {
    void ask();
    return () => {};
  },
  callRpc: async (method: string, params?: unknown) => {
    mower.asked.push([method, params]);
    if (mower.info instanceof Error) throw mower.info;
    return method === 'system.info' ? mower.info : {removed: true};
  },
}));
vi.mock('./mqttClient', () => ({onTopic: (_topic: string, h: (payload: Buffer) => void) => void mower.events.push(h)}));

const AVOID = {setting: 'obstacle_mode', value: 3, before: 0, reason: 'OBSTACLE_MODE_AVOID', t: null};
const OTHER = {setting: 'rain_mode', value: 1, reason: 'BRAND_NEW', t: 1795300000};
const settled = () => new Promise((r) => setTimeout(r));
const say = (e: object) => mower.events.forEach((h) => h(Buffer.from(JSON.stringify({id: 'e', t: 1, type: 'SETTING_CHANGED', ...e}))));

async function watch() {
  vi.resetModules();
  const store = await import('./settingNotices');
  store.subscribeNotices(() => {});
  await settled();
  return store;
}

describe('the settings an update of MowBite OS changed', () => {
  beforeEach(() => {
    Object.assign(mower, {methods: new Set(['system.info', 'settings.notice.confirm']), info: {setting_notices: [AVOID, OTHER]}, asked: [], events: []});
  });

  it('are read from system.info, none on a mower without settings.notice.confirm', async () => {
    expect((await watch()).noticesNow()).toEqual([AVOID, OTHER]);
    mower.methods = new Set(['system.info']);
    expect((await watch()).noticesNow()).toBeNull();
  });

  it('are none for an empty list, a missing one and anything else', async () => {
    for (const setting_notices of [[], undefined, null, 'yes', [null, {setting: 'obstacle_mode'}]]) {
      mower.info = {setting_notices};
      expect((await watch()).noticesNow()).toBeNull();
    }
  });

  it('go one by one, confirmed here or on another phone', async () => {
    const store = await watch();
    await store.confirmNotice(AVOID);
    expect(mower.asked.at(-1)).toEqual(['settings.notice.confirm', {setting: 'obstacle_mode', reason: 'OBSTACLE_MODE_AVOID'}]);
    expect(store.noticesNow()).toEqual([OTHER]);
    say({what: 'confirmed', setting: 'rain_mode', reason: 'BRAND_NEW'});
    expect(store.noticesNow()).toBeNull();
  });

  it('stay when the mower turns the confirmation down', async () => {
    const store = await watch();
    mower.info = new Error('timeout');
    await expect(store.confirmNotice(AVOID)).rejects.toThrow('timeout');
    expect(store.noticesNow()).toEqual([AVOID, OTHER]);
  });

  it('are read again when the mower says it changed one', async () => {
    mower.info = {};
    const store = await watch();
    mower.info = {setting_notices: [AVOID]};
    say({what: 'changed', setting: 'obstacle_mode', reason: 'OBSTACLE_MODE_AVOID'});
    await settled();
    expect(store.noticesNow()).toEqual([AVOID]);
  });
});
