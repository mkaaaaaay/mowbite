import {afterEach, describe, expect, it, vi} from 'vitest';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => stored.set(k, v),
  removeItem: (k: string) => stored.delete(k),
  key: (i: number) => [...stored.keys()][i] ?? null,
  get length() {
    return stored.size;
  },
});
// in the android app
vi.stubGlobal('window', {Capacitor: {isNativePlatform: () => true}, location: {reload: () => {}}, addEventListener: () => {}, removeEventListener: () => {}});
vi.stubGlobal('document', {documentElement: {style: {setProperty: () => {}}}});
// what goes out to the mowers' MowBite, each with a container that takes phones
const sent: string[] = [];
vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  sent.push(`${init?.method ?? 'GET'} ${url} ${init?.body ?? ''}`.trim());
  return new Response(url.endsWith('/cgi-bin/version') ? JSON.stringify({version: '1.0.0', level: 1}) : 'ok');
});

// the app started with what's in this device's storage now
async function open() {
  vi.resetModules();
  return {...(await import('./push')), ...(await import('./demo/api'))};
}

const A = {id: 'a', name: 'A', host: 'a'};
const B = {id: 'b', name: 'B', host: 'b'};
const OLD = 'https://ntfy.sh/upOld?up=1';
const NEW = 'https://ntfy.sh/upNew?up=1';

describe('a new address from the distributor', () => {
  it('goes to every mower told an older one, not to one never told', async () => {
    stored.clear();
    stored.set('appMowers', JSON.stringify([A, B]));
    stored.set('mower', 'b');
    stored.set('pushEndpoint', JSON.stringify({'http://a:8082': OLD}));
    const p = await open();
    sent.length = 0;
    await p.renewEndpoint({} as never, NEW);
    expect(sent.filter((s) => s.startsWith('POST'))).toEqual([
      `POST http://a:8082/cgi-bin/notify?push-remove ${OLD}`,
      `POST http://a:8082/cgi-bin/notify?push-add ${NEW}`,
    ]);
    expect([p.sentEndpoint('http://a:8082'), p.sentEndpoint('http://b:8082')]).toEqual([NEW, null]);
  });

  it('waits in the demo, there the demo mower would take it for all of them', async () => {
    stored.clear();
    stored.set('appMowers', JSON.stringify([A]));
    stored.set('mower', 'demo');
    stored.set('pushEndpoint', JSON.stringify({'http://a:8082': OLD}));
    const p = await open();
    const before = await (await p.demoFetch('/cgi-bin/notify')).text();
    sent.length = 0;
    await p.renewEndpoint({} as never, NEW);
    expect(sent).toEqual([]);
    expect(await (await p.demoFetch('/cgi-bin/notify')).text()).toBe(before);
    expect(p.sentEndpoint('http://a:8082')).toBe(OLD);
  });
});

describe('a phone signed up with a mower that sends reports of an alarm', () => {
  const api = 'http://a:8082';
  // the plugin as the page sees it: the keys made, and which the mower is said to have
  const phone = (fails = false) => {
    const said: string[] = [];
    const p = {
      newAlarmKey: async () => {
        if (fails) throw new Error('the keystore took no key');
        said.push('made');
        return {id: 'k1', key: `${'A'.repeat(43)}=`};
      },
      alarmKeyTaken: async ({mower, id}: {mower: string; id: string}) => void said.push(`taken ${mower} ${id}`),
      forgetAlarmKeys: async ({mower}: {mower: string}) => void said.push(`forgot ${mower}`),
    };
    return {p: p as never, said};
  };
  const onOs = async (reports: boolean, turnsDown = false) => {
    const calls: unknown[][] = [];
    vi.resetModules();
    vi.doMock('./notify', () => ({
      notifyOnOs: async () => true,
      reportsOnOs: async () => reports,
      addPush: async (...a: unknown[]) => {
        calls.push(a);
        if (turnsDown) throw new Error('no answer');
      },
      removePush: async () => {},
    }));
    return {...(await import('./push')), calls};
  };
  afterEach(() => vi.doUnmock('./notify'));

  it('gives it a key of its own, the ones before it go once the mower has it', async () => {
    stored.clear();
    const {signUp, signOff, sentEndpoint, calls} = await onOs(true);
    const {p, said} = phone();
    await signUp(p, NEW, api);
    expect(calls).toEqual([[NEW, api, `${'A'.repeat(43)}=`]]);
    expect(said).toEqual(['made', `taken ${api} k1`]);
    expect(sentEndpoint(api)).toBe(NEW);
    expect([...stored.values()].join()).not.toContain('AAAA');
    await signOff(p, NEW, api);
    expect(said.at(-1)).toBe(`forgot ${api}`);
  });

  it('keeps the keys before it when the mower did not answer', async () => {
    stored.clear();
    const {signUp, sentEndpoint} = await onOs(true, true);
    const {p, said} = phone();
    await expect(signUp(p, NEW, api)).rejects.toThrow('no answer');
    expect(said).toEqual(['made']);
    expect(sentEndpoint(api)).toBeNull();
  });

  it('still signs up without a key: an older mower, or a keystore that takes none', async () => {
    for (const [reports, fails] of [[false, false], [true, true]]) {
      const {signUp, calls} = await onOs(reports);
      const {p, said} = phone(fails);
      await signUp(p, NEW, api);
      expect(calls).toEqual([[NEW, api, undefined]]);
      expect(said).toEqual([]);
    }
  });
});
