import {beforeEach, describe, expect, it, vi} from 'vitest';

const app = vi.hoisted(() => ({is: true, asked: [] as string[], old: false}));
vi.mock('./native', async (original) => ({...(await original<typeof import('./native')>()), isApp: () => app.is}));
vi.mock('@capacitor/core', () => ({
  registerPlugin: (name: string) => ({
    stayOn: async () => {
      app.asked.push(name);
      if (app.old) throw new Error('"MowbiteScreen" plugin is not implemented on android');
    },
  }),
}));

import {keepScreenOn} from './screenOn';

describe('the screen kept on', () => {
  beforeEach(() => void Object.assign(app, {is: true, asked: [], old: false}));

  it('is asked for in the app, once a call', async () => {
    keepScreenOn();
    keepScreenOn();
    await vi.waitFor(() => expect(app.asked).toEqual(['MowbiteScreen', 'MowbiteScreen']));
  });

  // (an unhandled rejection fails the run)
  it('is no error in an app that does not know it', async () => {
    app.old = true;
    keepScreenOn();
    await vi.waitFor(() => expect(app.asked).toHaveLength(1));
  });

  it('is left alone in a browser', async () => {
    app.is = false;
    keepScreenOn();
    await new Promise((r) => setTimeout(r, 20));
    expect(app.asked).toEqual([]);
  });
});
