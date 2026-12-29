import {createElement} from 'react';
import {renderToString} from 'react-dom/server';
import {beforeEach, describe, expect, it, vi} from 'vitest';

const fake = vi.hoisted(() => ({planner: {} as Record<string, unknown>, app: {} as Record<string, unknown>, shared: true, base: ''}));
// read as in the browser, not as in the prerendered page
vi.mock('react', async (real) => ({...(await real<typeof import('react')>()), useSyncExternalStore: (_: unknown, get: () => unknown) => get()}));
vi.mock('./rpc', async (real) => ({...(await real<typeof import('./rpc')>()), callRpc: async () => ({settings: fake.planner}), rpcMethods: async () => null, onMethodsChanged: () => {}}));
vi.mock('./mqttClient', async (real) => ({...(await real<typeof import('./mqttClient')>()), getMqttClient: () => ({on() {}}), onTopic: () => () => {}}));
vi.mock('./mowers', async (real) => ({...(await real<typeof import('./mowers')>()), apiBase: () => fake.base, isDemo: () => false}));
vi.mock('./settings', () => ({
  settingsStore: {subscribe: () => () => {}, snapshot: () => fake.app, serverSnapshot: () => ({})},
  sharedSettings: () => fake.shared,
  syncSettings: async () => {},
  saveSettings: (next: Record<string, unknown>) => (fake.app = next),
}));

const setting = (value: unknown, more = {}) => ({value, default: value, stored: false, type: typeof value, settable: true, ...more});
const BEFORE = {overlap: setting(0.2)};
const LAYOUT = {...BEFORE, auto_layout: setting(true, {covers: ['overlap']})};

// a page load on this device with the planner's answer, whether the note is on
async function load(planner: Record<string, unknown>) {
  fake.planner = planner;
  vi.resetModules();
  const {loadPlannerSettings, plannerSettings} = await import('./mowerBody');
  await loadPlannerSettings(true);
  const {usePlannerNews, plannerNewsRead} = await import('./plannerNews');
  expect(plannerSettings()).toBeTruthy();
  const on = renderToString(createElement(() => (usePlannerNews() ? 'on' : ''))) === 'on';
  return {on, read: plannerNewsRead};
}

describe('the note that the planner picks the passes and the lane spacing', () => {
  let kept: Map<string, string>;
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('localStorage', {getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v)});
    Object.assign(fake, {app: {}, shared: true, base: ''});
  });

  it('comes after the update, once for the mower', async () => {
    expect((await load(BEFORE)).on).toBe(false);
    const {on, read} = await load(LAYOUT);
    expect(on).toBe(true);
    read();
    expect((await load(LAYOUT)).on).toBe(false);
    // another device that knew it too, with the mower's settings
    kept = new Map([['plannerSeen', '{"":1700000000}']]);
    expect((await load(LAYOUT)).on).toBe(false);
  });

  it('comes on a device an app from before the note was used on', async () => {
    kept.set('plannerSeen', '{"":1700000000}');
    expect((await load(LAYOUT)).on).toBe(true);
  });

  it("doesn't come for a mower first met with such a planner, however often it's opened", async () => {
    expect((await load(LAYOUT)).on).toBe(false);
    expect((await load(LAYOUT)).on).toBe(false);
    // another mower known from before
    kept.set('plannerSeen', '{"":"layout","http://other:8082":1700000000}');
    fake.base = 'http://other:8082';
    expect((await load(LAYOUT)).on).toBe(true);
  });

  it("waits for the mower's own settings", async () => {
    kept.set('plannerSeen', '{"":1700000000}');
    fake.shared = false;
    expect((await load(LAYOUT)).on).toBe(false);
  });

  it("doesn't come while it's off, chosen, without effect or with slic3r", async () => {
    kept.set('plannerSeen', '{"":1700000000}');
    const auto = LAYOUT.auto_layout;
    for (const planner of [
      {...LAYOUT, auto_layout: {...auto, value: false}},
      {...LAYOUT, auto_layout: {...auto, stored: true}},
      {...LAYOUT, auto_layout: {...auto, ignored: 'planned as set'}},
      {...LAYOUT, planner: setting('slic3r')},
    ])
      expect((await load(planner)).on).toBe(false);
  });
});
