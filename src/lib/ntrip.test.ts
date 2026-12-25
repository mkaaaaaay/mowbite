import {afterAll, afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {demoNtrip} from './demo/ntrip';
import {describe as describeEvent, reasonText} from './events';
import {setLangChoice} from './i18n';
import {RPC} from './openmower';
import {NO_MOUNTPOINTS} from './reasonTexts';
import {RpcError} from './rpc';
import {refusalEvent} from './rpcText';

const sent: {method: string; params: unknown}[] = [];
const mower: {methods: Record<string, (params: unknown) => unknown>} = {methods: {}};
vi.mock('./rpc', async (original) => ({
  ...(await original<typeof import('./rpc')>()),
  callRpc: async (method: string, params: unknown) => {
    sent.push({method, params});
    return mower.methods[method](params);
  },
}));

import {
  casterProblem,
  deleteNtrip,
  kmText,
  listError,
  loadMountpoints,
  loadNtrip,
  loginDropped,
  nothingFits,
  ntripForm,
  ntripParams,
  ntripProblem,
  saveNtrip,
  withoutLogin,
  type NtripForm,
} from './ntrip';

const PASSWORD = 'geheim-4711';
const USER = 'gartenfreund';
const STORED = {configured: true, host: 'caster.example', port: 2101, has_user: true, has_password: true};
const form = (change: Partial<NtripForm> = {}): NtripForm => ({host: 'caster.example', port: '2101', mountpoint: 'VRS_3_4G', version: 2, user: '', password: '', ...change});

describe('ntrip', () => {
  let state = 'IDLE';
  beforeEach(() => {
    sent.length = 0;
    state = 'IDLE';
    mower.methods = demoNtrip(() => state);
  });

  it('leaves an empty user and password out for the same caster, so the mower keeps them, and sends none for another', () => {
    expect(ntripParams(form({host: ' caster.example ', version: 1}), STORED)).toEqual({host: 'caster.example', port: 2101, mountpoint: 'VRS_3_4G', version: 1});
    expect(ntripParams(form({user: ` ${USER} `, password: ' p w '}), STORED)).toMatchObject({user: USER, password: ' p w '});
    expect(ntripParams(form({password: PASSWORD}), STORED)).not.toHaveProperty('user');
    expect(ntripParams(form({port: ' 2102 '}), STORED)).toMatchObject({port: 2102, user: '', password: ''});
    expect(ntripParams(form({password: PASSWORD}), null)).toMatchObject({user: '', password: PASSWORD});
  });

  it('opens the form with what is stored, port 2101 and version 2 without one, never with a login', () => {
    expect(ntripForm(null)).toEqual({host: '', port: '2101', mountpoint: '', version: 2, user: '', password: ''});
    expect(ntripForm({configured: true, host: 'h', port: 2102, mountpoint: 'M', version: 1, has_user: true, has_password: true})).toEqual({
      host: 'h',
      port: '2102',
      mountpoint: 'M',
      version: 1,
      user: '',
      password: '',
    });
  });

  it('says what keeps a form from being sent', () => {
    expect(ntripProblem(form())).toBeNull();
    expect(ntripProblem(form({host: ''}))).toBe('Enter the host of the caster.');
    for (const host of ['http://caster.example', 'caster.example:2101', 'me@caster.example', 'caster.example/VRS']) expect(ntripProblem(form({host}))).toContain('without http://');
    for (const port of ['', '0', '65536', '21o1', '2101.5']) expect(ntripProblem(form({port}))).toContain('1 to 65535');
    expect(ntripProblem(form({mountpoint: ' '}))).toBe('Enter the mountpoint.');
    expect(ntripProblem(form({mountpoint: '/VRS'}))).toContain('no slash');
  });

  it('warns that the stored login goes with another host or port', () => {
    expect(loginDropped(STORED, form())).toBe(false);
    expect(loginDropped(STORED, form({mountpoint: 'OTHER', version: 1}))).toBe(false);
    expect(loginDropped(STORED, form({host: 'other.example'}))).toBe(true);
    expect(loginDropped(STORED, form({port: '2102'}))).toBe(true);
    expect(loginDropped(STORED, form({port: '2102', user: USER}))).toBe(true);
    expect(loginDropped(STORED, form({port: '2102', user: USER, password: PASSWORD}))).toBe(false);
    expect(loginDropped({...STORED, has_user: false, has_password: false}, form({host: 'other.example'}))).toBe(false);
    expect(loginDropped({configured: false}, form())).toBe(false);
  });

  it('keeps user and password out of everything but the call to the mower', async () => {
    const store: Record<string, string> = {};
    vi.stubGlobal('localStorage', {setItem: (k: string, v: string) => (store[k] = v), getItem: (k: string) => store[k] ?? null});
    const said: unknown[] = [];
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a) => void said.push(a)));

    const before = await loadNtrip();
    sent.length = 0;
    const saved = await saveNtrip(form({user: USER, password: PASSWORD}), before);
    const read = await loadNtrip();
    logs.forEach((l) => l.mockRestore());
    vi.unstubAllGlobals();

    expect(sent[0]).toEqual({method: RPC.ntripSet, params: {host: 'caster.example', port: 2101, mountpoint: 'VRS_3_4G', version: 2, user: USER, password: PASSWORD}});
    expect(saved).toEqual({configured: true, host: 'caster.example', port: 2101, mountpoint: 'VRS_3_4G', version: 2, has_user: true, has_password: true, error: undefined});
    const kept = JSON.stringify([saved, read, store, said]);
    expect(kept).not.toContain(PASSWORD);
    expect(kept).not.toContain(USER);
    // get and delete carry nothing
    await deleteNtrip();
    expect(sent.slice(1).map((s) => s.params)).toEqual([{}, {}]);
  });

  it('takes only the fields of the contract from an answer', async () => {
    mower.methods[RPC.ntripGet] = () => ({configured: true, host: 'h', has_user: true, user: USER, password: PASSWORD});
    expect(JSON.stringify(await loadNtrip())).not.toMatch(new RegExp(`${USER}|${PASSWORD}`));
  });

  it('shows an error without the login just typed', () => {
    expect(withoutLogin(`bad login ${USER}:${PASSWORD}@caster.example`, {user: USER, password: PASSWORD})).toBe('bad login ***:***@caster.example');
    expect(withoutLogin('ntrip.set only in IDLE', {user: '', password: ''})).toBe('ntrip.set only in IDLE');
  });

  it('the demo keeps a login for the same host and port only, and changes nothing outside IDLE', async () => {
    expect(await loadNtrip()).toMatchObject({configured: true, has_user: true, has_password: true});
    expect(await saveNtrip(form({mountpoint: 'OTHER'}), await loadNtrip())).toMatchObject({mountpoint: 'OTHER', has_user: true, has_password: true});
    expect(await saveNtrip(form({port: '2102'}), await loadNtrip())).toMatchObject({port: 2102, has_user: false, has_password: false});
    state = 'MOWING';
    await expect(saveNtrip(form(), await loadNtrip())).rejects.toMatchObject({code: -32600});
    await expect(deleteNtrip()).rejects.toMatchObject({code: -32600});
    state = 'IDLE';
    expect(await deleteNtrip()).toMatchObject({configured: false, has_user: false});
  });
});

describe("a caster's list of mountpoints", () => {
  const flags: Record<string, unknown> = {};
  beforeEach(() => {
    sent.length = 0;
    delete flags.mowbiteDemoNtripList;
    Object.assign(globalThis, {window: flags});
    mower.methods = demoNtrip(() => 'MOWING');
  });
  afterAll(() => void delete (globalThis as {window?: unknown}).window);

  it('is asked for the host and port of the form alone, at any time, and only once they are fine', async () => {
    await loadMountpoints(form({host: ' other.example ', port: '2102', user: USER, password: PASSWORD}));
    expect(sent).toEqual([{method: RPC.ntripMountpoints, params: {host: 'other.example', port: 2102}}]);
    expect([casterProblem(form({mountpoint: ''})), casterProblem(form({host: ''})), casterProblem(form({port: '0'}))]).toEqual([
      null,
      'Enter the host of the caster.',
      'The port is a number from 1 to 65535.',
    ]);
  });

  it("keeps the caster's order, without those the mower can't log in to, and says nothing of the format", async () => {
    const r = await loadMountpoints(form());
    expect(r.list.map((m) => m.name)).toEqual(['VRS_3_4G', 'NEAR_3_4G', 'DEMO00', 'DEMO01', 'DEMO02', 'DEMO04', 'DEMO05']);
    expect(r.list[0]).toEqual({name: 'VRS_3_4G', place: 'Demo state', systems: 'GPS+GLO+GAL+BDS', nearest: true, login: true, fee: true});
    expect(r.list[2]).toMatchObject({login: false, distance: 4210});
    expect([r.total, r.cut]).toEqual([11, false]);
  });

  it('says when there are more than came, and tells an empty list from one with nothing that fits', async () => {
    flags.mowbiteDemoNtripList = 'many';
    expect(await loadMountpoints(form())).toMatchObject({total: 871, cut: true});
    flags.mowbiteDemoNtripList = 'empty';
    expect(await loadMountpoints(form())).toEqual({list: [], total: 0, cut: false});
    flags.mowbiteDemoNtripList = 'misfit';
    expect(await loadMountpoints(form())).toEqual({list: [], total: 14, cut: false});
    flags.mowbiteDemoNtripList = 'NO_LIST';
    await expect(loadMountpoints(form())).rejects.toMatchObject({code: -32000, data: {event: 'NTRIP_REFUSED', reason: 'NO_LIST'}});
  });

  it('is not offered by a mower that does not know it', () => {
    flags.mowbiteDemoNtripList = 'none';
    expect(Object.keys(demoNtrip(() => 'IDLE'))).not.toContain(RPC.ntripMountpoints);
  });
});

describe('what is said of a list', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', {setItem: () => {}, getItem: () => null, removeItem: () => {}});
    vi.stubGlobal('document', {documentElement: {lang: 'en'}});
    setLangChoice('en');
  });
  afterEach(() => {
    setLangChoice('en');
    vi.unstubAllGlobals();
  });
  const refused = (reason: string, message = 'caster.example:2101: no') => new RpcError(RPC.ntripMountpoints, -32000, message, {event: 'NTRIP_REFUSED', reason, message});

  it('has the distance in whole km from 10 on, below with a decimal', () => {
    expect([0, 4210, 9949, 9960, 23480, 87650].map(kmText)).toEqual(['0.0 km', '4.2 km', '9.9 km', '10 km', '23 km', '88 km']);
    setLangChoice('de');
    expect(kmText(4210)).toBe('4,2 km');
  });

  it('tells an empty list from one with nothing that fits, and one from many', () => {
    expect([0, 1, 14].map(nothingFits)).toEqual([
      "This service's list is empty. Enter the mountpoint yourself in the field above.",
      "This service's only mountpoint doesn't work with the mower.",
      "None of this service's 14 mountpoints work with the mower.",
    ]);
    setLangChoice('de');
    expect([0, 1, 14].map(nothingFits)).toEqual([
      'Die Liste dieses Dienstes ist leer. Gib den Mountpoint oben selbst ein.',
      'Der einzige Mountpoint dieses Dienstes passt nicht zum Mäher.',
      'Keiner der 14 Mountpoints dieses Dienstes passt zum Mäher.',
    ]);
  });

  it("says in the form why there is none and what to do, one it doesn't know with the mower's words", () => {
    const said = () => Object.keys(NO_MOUNTPOINTS).map((r) => listError(refused(r)));
    expect(said()).toEqual([
      "This service doesn't offer a list of its mountpoints. Enter the mountpoint yourself. You'll find it in the login details from your provider.",
      "This service only shows its list with a login. Enter the mountpoint yourself. You'll find it in the login details from your provider.",
      "The correction service didn't respond in time. Check the host and port, and whether the mower has internet.",
      'The mower is already getting a list. Wait a moment, then try again.',
    ]);
    setLangChoice('de');
    expect(said()).toEqual([
      'Dieser Dienst gibt keine Liste seiner Mountpoints heraus. Gib den Mountpoint selbst ein. Er steht in den Zugangsdaten deines Anbieters.',
      'Dieser Dienst zeigt seine Liste nur mit Anmeldung. Gib den Mountpoint selbst ein. Er steht in den Zugangsdaten deines Anbieters.',
      'Der Korrekturdienst hat nicht rechtzeitig geantwortet. Prüfe Host und Port und ob der Mäher Internet hat.',
      'Der Mäher holt gerade schon eine Liste. Warte einen Moment und versuche es dann noch einmal.',
    ]);
    setLangChoice('en');
    expect(listError(refused('SOMETHING_NEW', 'the list is odd'))).toBe('List not loaded: the list is odd');
    expect(listError(new RpcError(RPC.ntripMountpoints, 'timeout', 'timed out'))).toBe('The mower did not answer.');
  });

  it('has the short words of a reason too, LOGIN and BUSY apart from those of other events', () => {
    const short = () => Object.keys(NO_MOUNTPOINTS).map((r) => describeEvent(refusalEvent(refused(r))!, undefined, true).text);
    expect(short()).toEqual([
      "List not loaded: this service doesn't offer a list",
      'List not loaded: this service only shows its list with a login',
      "List not loaded: the service didn't respond in time",
      'List not loaded: the mower is already getting a list',
    ]);
    setLangChoice('de');
    expect(short()).toEqual([
      'Liste nicht geladen: dieser Dienst gibt keine Liste heraus',
      'Liste nicht geladen: dieser Dienst zeigt seine Liste nur mit Anmeldung',
      'Liste nicht geladen: der Dienst hat nicht rechtzeitig geantwortet',
      'Liste nicht geladen: der Mäher holt gerade schon eine Liste',
    ]);
    setLangChoice('en');
    expect(reasonText({id: '', t: 0, type: 'HOTSPOT', reason: 'LOGIN'})).toContain('the extender is off');
    expect(reasonText({id: '', t: 0, type: 'MOWING_REFUSED', reason: 'BUSY'})).toBe('busy with something else');
  });
});
