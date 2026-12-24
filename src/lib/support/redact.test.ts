import {describe, expect, it} from 'vitest';
import {knownFrom, normalizeKnown, privateParam, Redactor} from './redact';

describe('redactor patterns', () => {
  const t = (s: string) => new Redactor().text(s);

  it('replaces addresses', () => {
    expect(t('connect 192.168.178.42:1883 failed')).toBe('connect <ip-1>:1883 failed');
    expect(t('fe80::1c2b:3aff:fe4d:5e6f and 2001:db8:0:0:0:0:0:1')).toBe('<ip-1> and <ip-2>');
    expect(t('mac a4:5e:60:c2:11:9f / A4-5E-60-C2-11-9F')).toBe('mac <mac-1> / <mac-2>');
    expect(t('mail jan@example.org')).toBe('mail <email-1>');
    expect(t('GET https://user:pw@my.host.example/x?y')).toBe('GET https://<host-1>/x?y');
    expect(t('ping garten-pi.fritz.box and robbe.local, mower.local')).toBe('ping <host-1> and <host-2>, mower.local');
    expect(t('/home/jan/ros and C:\\Users\\Mia\\x, /Users/JAN')).toBe('/home/<user-1>/ros and C:\\Users\\<user-2>\\x, /Users/<user-1>');
  });

  it('replaces secrets and degrees', () => {
    expect(t('{"password": "a b c", "api_key":"k1"}')).toBe('{"password": "<secret>", "api_key":"<secret>"}');
    expect(t('Authorization: Bearer abcdef123456')).toBe('Authorization: Bearer <secret>');
    expect(t('ntrip_user=jan mountpoint: ABC0')).toBe('ntrip_user=<secret> mountpoint: <secret>');
    expect(t('token aB3dE5fG7hJ9kL1mN3pQ5rS7tU9')).toBe('token <secret>');
    expect(t('lat 52.2734 lon=9.78')).toBe('lat <place> lon=<place>');
  });

  it('takes logins, addresses and positions in degrees out of log lines', () => {
    expect(new Redactor().text('ntrip://me:secret@caster.example:2101/X')).toBe('ntrip://<host-1>:2101/<ntrip-1>');
    expect(new Redactor().text('password=abc token: xyz')).toBe('password=<secret> token: <secret>');
    expect(new Redactor().text('datum_lat 52.12345 lat=52.1 lon: 9.75 "latitude":52.1')).toBe('datum_lat <place> lat=<place> lon: <place> "latitude":<place>');
    expect(new Redactor().text('from 192.168.178.20 to mower@example.org')).toBe('from <ip-1> to <email-1>');
    expect(new Redactor().text('lateral 0.05, along 1.2 m')).toBe('lateral 0.05, along 1.2 m');
  });

  it('leaves what says nothing about anyone', () => {
    const keep = [
      'mower_comms_v2: Emergency reason changed from: \'\' to: \'LATCH\'',
      '12:34:56.7 lateral 0.05 m, along 1.2 m, version 1.5.0-preview.20',
      'sha256:3f9a1c0e8b7d6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a1f0',
      'job 5f0c3a2e-7b1d-4e8f-9a6b-1c2d3e4f5a6b, area 2 of 3, 21.4 m2',
      'ros::Time and std::deque, passes: 12',
      'http://localhost:8082 openmower.local /home/openmower/ros',
      'slic3r_coverage_planner/max_gps_accuracy_increment_2',
      '"/move_base_flex/FTCPlanner/ki_lat": 0.06153, "kp_lon": 1.2345, kd_lat=0.0123 lat_error: 0.0512',
    ];
    for (const s of keep) expect(t(s)).toBe(s);
  });

  it('gives the same value the same placeholder everywhere and counts', () => {
    const r = new Redactor();
    expect(r.text('10.0.0.7 then 10.0.0.8')).toBe('<ip-1> then <ip-2>');
    expect(r.text('again 10.0.0.7')).toBe('again <ip-1>');
    expect(r.counts.ip).toBe(3);
  });
});

describe('known values', () => {
  const known = knownFrom({
    areas: ['Vorgarten', 'Weg', 'Hinterm Haus', 'AB'],
    mowers: [{name: 'Rasenrobbe', host: 'gartenmaeher.fritz.box'}],
    datum: {lat: 52.2734561, lon: 9.7812345},
    ssid: ['FRITZ!Box 7590 XY'],
    ntrip: [{host: 'sapos.example.de', mountpoint: 'VRS_3_4G_NI', user: 'jan42'}],
    push: {server: 'https://ntfy.sh', topic: 'mower-jan-77', token: 'tk_secret', url: 'http://192.168.178.5:8082'},
    params: {'/ntrip_client/password': 'geheim-1', '/mower_logic/docking_distance': 1},
  });

  it('replaces them literally, whole words only, any case', () => {
    const r = new Redactor(known);
    expect(r.text('area Hinterm Haus done, hinterm haus again, Hinterm Hausboot stays')).toBe('area <area-3> done, <area-3> again, Hinterm Hausboot stays');
    expect(r.text('joined FRITZ!Box 7590 XY, caster sapos.example.de/VRS_3_4G_NI as jan42')).toBe(
      'joined <ssid-1>, caster <host-3>/<ntrip-1> as <user-1>',
    );
    expect(r.text('gartenmaeher answered, Rasenrobbe docked')).toBe('<host-2> answered, <mower-1> docked');
    expect(r.text('pw geheim-1 topic mower-jan-77')).toBe('pw <secret> topic <push-1>');
  });

  it('numbers areas in map order and keeps short names out of free text', () => {
    const r = new Redactor(known);
    // an ordinary word (Weg, Vorgarten) stays in free text, in a field it has its placeholder
    expect(r.text('Hinterm Haus, Weg, Vorgarten, AB')).toBe('<area-3>, Weg, Vorgarten, AB');
    expect(r.area('Weg')).toBe('<area-2>');
    expect(r.area('AB')).toBe('<area-4>');
    expect(r.area('Vorgarten')).toBe('<area-1>');
  });

  it('replaces the datum however many digits follow', () => {
    const r = new Redactor(known);
    expect(r.text('origin 52.2734561,9.78123 and -52.27345')).toBe('origin <place>,<place> and <place>');
    expect(r.text('x 52.27 y 9.781')).toBe('x 52.27 y 9.781');
  });

  it('drops generic and short values and doubles', () => {
    const n = normalizeKnown({values: [{kind: 'host', value: 'openmower'}, {kind: 'area', value: 'A'}, {kind: 'ssid', value: ' Net '}, {kind: 'host', value: 'net'}], datum: [0]});
    expect(n).toEqual({values: [{kind: 'ssid', value: 'Net'}], datum: []});
  });
});

describe('private parameters', () => {
  it('are a login or password by a whole part of the name, not a word that only holds one', () => {
    const yes = ['/ntrip_client/ntrip_user', 'mqtt_username', 'OM_NTRIP_PASSWORD', 'mqtt_pass', 'wifi_passphrase', 'login', 'ntripUser', 'casterPassword', 'ntrip_passwort', 'wifi_psk', 'pwd'];
    const no = ['relogin_window', 'max_relogin_retry', 'perimeter_passes', 'passed', 'bypass_lift'];
    expect([...yes, ...no].filter(privateParam)).toEqual(yes);
    const k = knownFrom({params: {relogin_window: 300, '/mowbite_planner/perimeter_passes': 300, ntrip_user: 'jan42', ntrip_password: 12345}});
    expect(k.values).toEqual([
      {kind: 'user', value: 'jan42'},
      {kind: 'secret', value: '12345'},
    ]);
  });
});

describe('values that say nothing and those that do', () => {
  it('drops short numbers and true, keeps any letters and logins of digits', () => {
    const k = normalizeKnown({
      values: [
        {kind: 'ssid', value: 'Дача'},
        {kind: 'area', value: '我的花园'},
        {kind: 'user', value: '4711'},
        {kind: 'secret', value: '12345'},
        {kind: 'mower', value: '300'},
        {kind: 'area', value: '2026'},
        {kind: 'ssid', value: 'true'},
        {kind: 'ssid', value: '20261204'},
      ],
      datum: [],
    });
    expect(k.values.map((v) => v.value)).toEqual(['Дача', '我的花园', '4711', '12345', '20261204']);
  });

  it('replaces them once more in a finished part, json stays valid, a placeholder stays', () => {
    const r = new Redactor({values: [{kind: 'secret', value: '123456'}, {kind: 'ssid', value: 'secret'}], datum: []});
    const out = r.knownInJson('{"uptime": 123456, "line": "up 123456 s", "token": "<secret>", "list": [1, 123456]}');
    expect(JSON.parse(out)).toEqual({uptime: '<secret>', line: 'up <secret> s', token: '<secret>', list: [1, '<secret>']});
    expect(r.knownIn('token=<secret> wifi secret')).toBe('token=<secret> wifi <ssid-1>');
  });

  it("keeps a placeholder's number that is a known value too", () => {
    const areas = Array.from({length: 100}, (_, i) => ({kind: 'area' as const, value: `Lawn${i + 1}`}));
    const r = new Redactor({values: [...areas, {kind: 'ntrip', value: '100'}], datum: []});
    const out = r.text('mowed Lawn100 at 100');
    expect(out).toBe('mowed <area-100> at <ntrip-1>');
    expect(r.knownIn(out)).toBe(out);
  });
});

describe('a caster and its mountpoint', () => {
  it('replaces both as the ntrip client logs them, also with one dot in the name, and keeps a web address its path', () => {
    const r = new Redactor();
    const out = r.text('switched (rtk2go.com:2101/MKAYBASE7 before, now 10.1.2.3:2101/VRS_3) via http://caster.example.de:2102/NEAR and http://mower.example.de:8082/cgi-bin/x');
    for (const v of ['rtk2go', 'MKAYBASE7', '10.1.2.3', 'VRS_3', 'caster.example', 'NEAR', 'mower.example']) expect(out).not.toContain(v);
    expect(out).toContain(':8082/cgi-bin/x');
    expect(out).toMatch(/<host-\d>:2101\/<ntrip-\d> before, now <ip-1>:2101\/<ntrip-\d>\)/);
  });
});

describe('known values with special case folding', () => {
  it('finds a name whose lower case is longer than itself', () => {
    const r = new Redactor({values: [{kind: 'area', value: 'İç bahçe'}], datum: []});
    expect(r.text('Area İç bahçe done')).toBe('Area <area-1> done');
  });
});
