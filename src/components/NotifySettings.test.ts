import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {defaultNotify, type NotifyConfig} from '@/lib/notify';
import type {Settings} from '@/lib/settings';

const mower = vi.hoisted(() => ({config: undefined as unknown, app: false}));
vi.mock('@/hooks/useNotify', () => ({useNotify: () => ({config: mower.config, unreachable: false, change: vi.fn(), reload: vi.fn(), after: vi.fn()})}));
vi.mock('@/hooks/useRpcMethods', () => ({useRpcMethods: () => null}));
vi.mock('@/hooks/useMowerParams', () => ({useMowerParams: () => ({})}));
vi.mock('@/lib/hostOs', () => ({useHostOffers: () => false}));
vi.mock('@/lib/mowerOs', async (orig) => ({...(await orig<typeof import('@/lib/mowerOs')>()), useMowbiteOs: () => true}));
vi.mock('@/lib/mowers', async (orig) => ({...(await orig<typeof import('@/lib/mowers')>()), isDemo: () => false}));
vi.mock('@/lib/native', async (orig) => ({...(await orig<typeof import('@/lib/native')>()), isApp: () => mower.app}));
vi.mock('./PhonePushSettings', () => ({PhonePushSettings: () => createElement('i', {id: 'own'})}));
vi.mock('./SmsNumbers', () => ({SmsNumbers: () => createElement('i', {id: 'sms'})}));

const {NotifySettings} = await import('./NotifySettings');
const show = (change: Partial<NotifyConfig> = {}) => {
  mower.config = {...defaultNotify('en', '', 'Steve'), stored: true, topic: 'made-up', ...change};
  return renderToStaticMarkup(createElement(NotifySettings, {settings: {thisName: 'Steve'} as Settings, styles: {}}));
};
const switchedOn = (html: string) => / checked=""/.test(html.match(/<input[^>]*role="switch"[^>]*>/)![0]);
const anna = {number: '+4915123456789', name: 'Anna', events: ['emergency'], quiet: null, owner: false};
const summary = (html: string, id: string) => html.match(new RegExp(`id="${id}".*?</summary>`))?.[0].replace(/<[^>]*>/g, ' ');

const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro) Chrome/143.0 Mobile';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/143.0';
const on = (userAgent: string) => vi.stubGlobal('navigator', {userAgent});

beforeEach(() => {
  mower.app = false;
  on(ANDROID);
});
afterEach(() => vi.unstubAllGlobals());

describe('the settings of the push messages', () => {
  it('are off without a topic, a phone and an SMS number, without the steps and the rest', () => {
    const html = show({topic: ''});
    expect(switchedOn(html)).toBe(false);
    expect(html).not.toMatch(/Install the ntfy app|Tell me about|<ol/);
    expect(switchedOn(show({topic: '', pushes: ['0123456789abcdef']}))).toBe(true);
    expect(switchedOn(show({topic: '', hidden: {topic: true, pushes: 0}}))).toBe(true);
    expect(switchedOn(show({topic: '', sms: [anna]}))).toBe(true);
    expect(switchedOn(show({topic: '', hidden: {topic: false, pushes: 0, sms: 1}}))).toBe(true);
    expect(switchedOn(show({topic: '', sms: [anna], enabled: false}))).toBe(false);
    expect(switchedOn(show({enabled: false}))).toBe(false);
  });

  it("lead to the topic: ntfy's app on Android, the browser on others, on the iPhone only to copy", () => {
    expect(show()).toContain('href="ntfy://ntfy.sh/made-up"');
    expect(show({server: 'http://nas:8090'})).toContain('href="ntfy://nas:8090/made-up?secure=false"');
    expect(show()).not.toContain('href="https://ntfy.sh/made-up"');
    on(IPHONE);
    expect(show()).not.toMatch(/ntfy:\/\/|href="https:\/\/ntfy\.sh/);
    expect(show()).toMatch(/<code data-topic="true">made-up<\/code>/);
    on(DESKTOP);
    expect(show()).not.toContain('ntfy://');
    expect(show()).toContain('href="https://ntfy.sh/made-up"');
    // no link for a server with a path
    for (const device of [ANDROID, DESKTOP]) {
      on(device);
      const html = show({server: 'https://example.org/ntfy'});
      expect(html).toMatch(/<code data-topic="true">made-up<\/code>/);
      expect(html).not.toMatch(/ntfy:\/\/|href="https:\/\/example\.org/);
    }
  });

  it('ask for the topic on the phone where the page is open on a computer', () => {
    const [iphone, phone] = ['On iPhone, enter the topic in the ntfy app:', 'Enter the topic in the ntfy app on your phone:'];
    for (const [device, said, not] of [[ANDROID, iphone, phone], [IPHONE, iphone, phone], [DESKTOP, phone, iphone]]) {
      on(device);
      expect(show()).toContain(said);
      expect(show()).not.toContain(not);
    }
  });

  it('name an own server under the topic for the iPhone, whole and to copy', () => {
    for (const device of [ANDROID, IPHONE, DESKTOP]) {
      on(device);
      expect(show({server: 'https://push.example/'})).toMatch(
        /made-up<\/code>.*Also enter your server there:.*<code data-server="true">https:\/\/push\.example<\/code><button[^>]*aria-label="Copy"/,
      );
      expect(show({server: 'https://ntfy.sh/'})).not.toMatch(/data-server|Also enter/);
    }
  });

  it('say how to get a topic only without one, held back or not', () => {
    const hint = 'To get a topic, turn &quot;Send push messages&quot; off and on again.';
    expect(show({topic: '', sms: [anna]})).toContain(hint);
    expect(show({topic: '', hidden: {topic: false, pushes: 1}})).toContain(hint);
    expect(show({topic: '', hidden: {topic: true, pushes: 0}})).not.toContain(hint);
    expect(show()).not.toContain(hint);
  });

  it('say with the login set only that there is a topic', () => {
    const html = show({topic: '', hidden: {topic: true, pushes: 0}});
    expect(html.split('<details')[0]).toMatch(/Topic · set.*Show\/Change/);
    expect(html.split('id="notify-more"')[1]).toMatch(/Topic · set.*Show\/Change/);
    expect(html).not.toMatch(/data-topic|ntfy:\/\/|ntfy server<input|Access token/);
  });

  it('show what matters with everything folded: the snooze, an SMS number, the choice made', () => {
    const snooze = Date.now() / 1000 + 600;
    for (const c of [{}, {topic: ''}]) {
      const html = show({...c, snooze, sms: []});
      expect(html.split('<details')[0]).toMatch(/Snoozed until .*, wake up/);
      expect(html.split('<details')[0]).toContain('id="sms"');
    }
    const html = show({events: ['emergency', 'done'], emergencyWait: 30, remind: 0});
    expect(html).not.toMatch(/<details[^>]* open/);
    expect(summary(html, 'notify-events')).toMatch(/2 of \d+ selected/);
    expect(summary(html, 'notify-emergency')).toContain('after 30 s');
    expect(summary(html, 'notify-remind')).toContain('never');
    expect(show({events: ['done']})).not.toContain('notify-emergency');
  });

  it("keep the phone's own messages in front in the app, the topic folded away for other devices", () => {
    mower.app = true;
    const html = show();
    expect(html.indexOf('id="own"')).toBeGreaterThan(0);
    expect(html.indexOf('id="own"')).toBeLessThan(html.indexOf('id="notify-topic"'));
    expect(html).toMatch(/<details id="notify-topic"(?![^>]* open)/);
    expect(html).toMatch(/id="notify-topic".*Through an ntfy topic, for other devices.*made-up.*Send a test/);
    // this phone doesn't need it
    expect(html).not.toMatch(/ntfy:\/\/|Install the ntfy app/);
    // there also while nothing is set up yet
    expect(show({topic: ''})).toContain('id="own"');
  });
});
