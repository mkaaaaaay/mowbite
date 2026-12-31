import {createElement} from 'react';
import {renderToString} from 'react-dom/server';
import {beforeEach, describe, expect, it, vi} from 'vitest';

const fake = vi.hoisted(() => ({shared: true}));
// read as in the browser, not as in the prerendered page
vi.mock('react', async (real) => ({...(await real<typeof import('react')>()), useSyncExternalStore: (_: unknown, get: () => unknown) => get()}));
vi.mock('./settings', async (real) => ({...(await real<typeof import('./settings')>()), sharedSettings: () => fake.shared}));
vi.mock('./mowers', async (real) => ({...(await real<typeof import('./mowers')>()), isDemo: () => false}));
vi.stubGlobal('localStorage', {getItem: () => null, setItem: () => {}});
vi.stubGlobal('document', {documentElement: {style: {setProperty: () => {}}}});

const {newsPageBeside, newsPageShown, passOnNews, turnOnNews, useNewsPages} = await import('./modelNews');
const {saveDashboard, saveSettings, settingsStore} = await import('./settings');
const pages = () => renderToString(createElement(() => useNewsPages().join(' ')));

describe('what is offered on the dashboard', () => {
  beforeEach(() => {
    fake.shared = true;
    saveSettings({});
  });

  it('is each page until it is answered, once the mower told its settings', () => {
    expect(pages()).toBe('model realMap');
    fake.shared = false;
    expect(pages()).toBe('');
    fake.shared = true;
    turnOnNews('realMap');
    expect(settingsStore.snapshot()).toMatchObject({mapNoted: true, dashboard: {realMap: true}});
    expect(pages()).toBe('model');
    passOnNews(['model']);
    expect(settingsStore.snapshot()).toMatchObject({modelNoted: true, dashboard: {realMap: true}});
    expect(pages()).toBe('');
  });
  it('is answered by switching it, on and off', () => {
    saveDashboard({camera: true});
    expect(pages()).toBe('model realMap');
    saveDashboard({realMap: true});
    saveDashboard({realMap: false});
    expect(pages()).toBe('model');
  });
  it('is not what is on already', () => {
    saveSettings({dashboard: {realMap: true}});
    expect(pages()).toBe('model');
  });
});

describe('the page shown', () => {
  const all = ['model', 'realMap'] as const;
  it('is the other one once it is answered, whichever came first', () => {
    expect(newsPageShown(all, 'model')).toBe('model');
    expect(newsPageShown(['realMap'], 'model')).toBe('realMap');
    expect(newsPageShown(['model'], 'realMap')).toBe('model');
  });
  it('turns only to one still open', () => {
    expect(newsPageBeside(all, 'model', 1)).toBe('realMap');
    expect(newsPageBeside(all, 'model', -1)).toBe('model');
    expect(newsPageBeside(all, 'realMap', -1)).toBe('model');
    expect(newsPageBeside(['realMap'], 'realMap', -1)).toBe('realMap');
  });
});
