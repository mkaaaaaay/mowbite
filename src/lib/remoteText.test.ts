import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {setLangChoice} from './i18n';
import {REMOTE_HELD} from './reasonTexts';
import type {RemoteAccess} from './remoteRules';
import {endsText, heldText, remoteStateText} from './remoteText';

const NOW = 1_800_000_000;
const on: RemoteAccess = {available: true, enabled: true, state: 'on', reason: null, name: 'mowbite.tail1234.ts.net', address: '100.101.102.103', expires: NOW + 180 * 86400, port: 9002};
const ends = (days: number) => ({...on, expires: NOW + days * 86400});

beforeEach(() => {
  vi.useFakeTimers({now: NOW * 1000});
  vi.stubGlobal('document', {documentElement: {lang: 'en'}});
});
afterEach(() => {
  setLangChoice('en');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the way from away in one line', () => {
  it.each<[Partial<RemoteAccess>, string, string]>([
    [{state: 'off'}, 'Off', 'Aus'],
    [{state: 'off', available: false, reason: 'NO_TUN'}, 'Not available', 'Nicht möglich'],
    [{state: 'held', reason: 'FAILED'}, 'Not running', 'Läuft nicht'],
    [{state: 'held'}, 'Starting …', 'Startet …'],
    [{state: 'connecting'}, 'No connection', 'Keine Verbindung'],
    [{state: 'needs_login', name: null, address: null, expires: null}, 'Not signed in', 'Nicht angemeldet'],
    [{state: 'needs_login'}, 'Not renewed yet', 'Noch nicht erneuert'],
    [{state: 'needs_approval'}, 'Approval needed', 'Freigabe fehlt'],
    [{}, 'Connected', 'Verbunden'],
    [{expires: null}, 'Connected', 'Verbunden'],
    [ends(14), 'Expires in 14 days', 'Läuft in 14 Tagen ab'],
    [ends(1.5), 'Expires in 1 day', 'Läuft in 1 Tag ab'],
    [ends(0.5), 'Expires in less than a day', 'Läuft in weniger als einem Tag ab'],
  ])('%o', (r, en, de) => {
    setLangChoice('en');
    expect(remoteStateText({...on, ...r})).toBe(en);
    setLangChoice('de');
    expect(remoteStateText({...on, ...r})).toBe(de);
  });
});

it('says from 14 days on when the sign-in ends and what then', () => {
  setLangChoice('de');
  expect([endsText(on), endsText({...on, expires: null}), endsText(ends(14.5))]).toEqual([null, null, null]);
  expect(endsText(ends(9.2))).toMatch(/^Die Anmeldung läuft in 9 Tagen ab, am \d\d\.\d\d\.\d{4}\. Danach erreichst du den Mäher nur noch zu Hause\.$/);
  expect(endsText(ends(1))).toMatch(/^Die Anmeldung läuft in 1 Tag ab, am /);
  expect(endsText(ends(0.2))).toMatch(/^Die Anmeldung läuft in weniger als einem Tag ab, am /);
});

it('names why it is held and what to do, a reason it does not know too', () => {
  setLangChoice('en');
  for (const reason of Object.keys(REMOTE_HELD)) {
    const {name, more} = heldText({...on, state: 'held', reason});
    expect([name, more]).toEqual([REMOTE_HELD[reason].name, `${REMOTE_HELD[reason].help} ${REMOTE_HELD[reason].fix}`]);
  }
  expect(heldText({...on, state: 'held', reason: 'NEW_ONE'})).toEqual({name: 'Not running', more: expect.stringMatching(/new.one/i)});
  expect(heldText({...on, state: 'held', reason: null})).toEqual({name: 'Starting …', more: null});
});
