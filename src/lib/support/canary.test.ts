import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {finalCheck} from './check';
import {FIELDS, LINES, pick, pickLines, pickParams, type Picked} from './fields';
import {knownFrom, Redactor} from './redact';

// conspicuous values in every source, in allowed, blocked and unknown fields and in free text: none may come out
const C = {
  ssid: 'KanarienWLAN-7Q',
  ip: '192.168.178.42',
  mac: 'a4:5e:60:c2:11:9f',
  caster: 'caster.kanarien-net.de',
  user: 'kanarienuser',
  password: 'Kanarien-Pw-93x',
  mount: 'KANA00DEU0',
  lat: 52.2734561,
  lon: 9.7812345,
  email: 'kanari@example.org',
  topic: 'kanarien-topic-x7',
  token: 'tk_Kanarien93',
  area: 'Kanariengarten',
  host: 'kanarienmower',
  home: 'kanarienjan',
  mower: 'Kanarienrobbe',
};
const needles = [C.ssid, C.ip, C.mac, C.caster, C.user, C.password, C.mount, '52.27345', '9.78123', C.email, C.topic, C.token, C.area, C.host, C.home, C.mower];
const line = `${C.host} joined ${C.ssid} as ${C.ip} (${C.mac}), ntrip://${C.user}:${C.password}@${C.caster}:2101/${C.mount}, datum ${C.lat} ${C.lon}, ` +
  `mail ${C.email}, push https://ntfy.sh/${C.topic} token=${C.token}, area ${C.area}, /home/${C.home}/x, ${C.mower} docked`;

const known = () =>
  knownFrom({
    areas: [C.area],
    mowers: [{name: C.mower, host: `${C.host}.fritz.box`}],
    datum: {lat: C.lat, lon: C.lon},
    ssid: [C.ssid],
    ntrip: [{host: C.caster, mountpoint: C.mount, user: C.user}],
    push: {server: 'https://ntfy.sh', topic: C.topic, token: C.token, name: C.mower},
    params: {'/ntrip_client/password': C.password},
  });

function parts() {
  const r = new Redactor(known());
  const p: Picked = {dropped: 0};
  const json = (v: unknown) => JSON.stringify(v, null, 1);
  return {
    p,
    parts: [
      {name: 'version.json', text: json(pick({version: line, level: 'beta', secret: C.password}, FIELDS.version, r, p))},
      {
        name: 'state.json',
        text: json(pick({current_state: 'MOWING', current_sub_state: line, pose: {x: 1, y: 2, ssid: C.ssid}, wifi: C.ssid}, FIELDS.state, r, p)),
      },
      {
        name: 'events.json',
        text: json(pick([{id: 'e1', type: 'AREA_DONE', t: 1, area_name: C.area, message: line, host: C.ip}], FIELDS.events, r, p)),
      },
      {
        name: 'planner.json',
        text: json(pick({settings: {[C.host]: {value: line, extra: C.ssid}, angle: {value: 1}}, file: `/home/${C.home}/plan.pkl`}, FIELDS.plannerSettings, r, p)),
      },
      {
        name: 'garden.json',
        text: json(
          pick(
            {areas: [{id: 'a1', properties: {name: C.area, type: 'mow', note: line}, outline: [{x: 1, y: 2, lat: C.lat}]}], docking_stations: [], datum: {lat: C.lat, lon: C.lon}},
            FIELDS.map,
            r,
            p,
          ),
        ),
      },
      {name: 'system.txt', text: pickLines(`uptime 5\nnet_ip ${C.ip}\nwifi_iface wlan0\nhostname ${C.host}\n`, LINES.system, r, p).join('\n')},
      {name: 'schedule.txt', text: pickLines(`enabled 1\npos ${C.lat} ${C.lon}\ntz CET-1\nplan ${line}\n`, LINES.schedule, r, p).join('\n')},
      {
        name: 'params.json',
        text: json(
          pickParams(
            {'/mower_logic/note': line, '/ntrip_client/host': C.caster, '/ntrip_client/password': C.password, '/xbot_positioning/datum_lat': C.lat, '/other/x': C.ssid},
            r,
            p,
          ),
        ),
      },
      {name: 'log.txt', text: r.text(`${line}\n{"lat": ${C.lat}, "lon": ${C.lon}}\n`)},
      {name: 'note.txt', text: r.text(`my wifi ${C.ssid}, mower at ${C.ip}, call ${C.email}`)},
    ],
  };
}

describe('support package filter', () => {
  it('lets no canary through, from any source', () => {
    const {parts: out} = parts();
    for (const {name, text} of out) for (const n of needles) expect(text.toLowerCase(), `${n} in ${name}`).not.toContain(n.toLowerCase());
    expect(finalCheck(out, known())).toEqual([]);
  });

  it('counts the fields it left out', () => {
    // version.secret, state.pose.ssid, state.wifi, events.host, planner extra, map lat, system hostname, two params
    expect(parts().p.dropped).toBeGreaterThanOrEqual(9);
  });

  it('the canaries are there to find: the final check sees them unfiltered', () => {
    const hits = finalCheck([{name: 'raw', text: line}], known()).map((h) => h.kind);
    expect(hits).toEqual(expect.arrayContaining(['ssid', 'ip', 'mac', 'email', 'area', 'place', 'push', 'mower']));
  });
});

describe('final check', () => {
  it("doesn't take the path controller's gains for a place, a position after its name still is one", () => {
    const gains = '{"/move_base_flex/FTCPlanner/ki_lat": 0.06153, "/move_base_flex/FTCPlanner/kp_lon": 1.2345, "lat_error": 0.0512}';
    expect(finalCheck([{name: 'settings.json', text: gains}], {values: [], datum: []})).toEqual([]);
    expect(finalCheck([{name: 'settings.json', text: '{"home_lat": 52.1234}'}], {values: [], datum: []})).toEqual([{part: 'settings.json', kind: 'place'}]);
  });

  it('stops a value that got past the filters, naming the part and kind, not the value', () => {
    const k = known();
    expect(finalCheck([{name: 'log.txt', text: `fine\nsneaked ${C.ssid.toUpperCase()}\n`}], k)).toEqual([{part: 'log.txt', kind: 'ssid'}]);
    expect(finalCheck([{name: 'a', text: 'at 10.1.2.3'}], k)).toEqual([{part: 'a', kind: 'ip'}]);
    expect(finalCheck([{name: 'b', text: 'origin 52.273461'}], k)).toEqual([{part: 'b', kind: 'place'}]);
    expect(finalCheck([{name: 'c', text: '"latitude": 48.13512'}], k)).toEqual([{part: 'c', kind: 'place'}]);
    expect(finalCheck([{name: 'd', text: 'B8-27-EB-01-02-03'}], k)).toEqual([{part: 'd', kind: 'mac'}]);
  });

  it('lets placeholders, versions, times and local metres pass', () => {
    const ok = 'v1.5.0 at 12:34:56.7, <ip-1> <host-2> <area-1>, x 52.273 y 9.781, Kanariengartenzaun';
    expect(finalCheck([{name: 'ok', text: ok}], known())).toEqual([]);
  });
});

// the container's keys are decided too (the app's types are checked by the compiler, fields.ts All)
describe('field lists are complete', () => {
  const src = (f: string) => readFileSync(new URL(`../../../docker/${f}`, import.meta.url), 'utf8');
  const missing = (keys: string[], spec: object) => keys.filter((k) => !(k in spec));

  it('system.cgi', () => {
    const keys = [...(src('system.sh') + src('cpu.awk')).matchAll(/(?:print|echo) "(\w+)[ "]/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(5);
    expect(missing(keys, LINES.system)).toEqual([]);
  });
  it('schedule.cgi', () => {
    const list = src('schedule.cgi').match(/'(enabled\|[a-z|]+)'/)![1].split('|');
    expect(missing(list, LINES.schedule)).toEqual([]);
  });
});

// the findings of the review before the first merge, each as it was found
describe('review findings', () => {
  const k = knownFrom({
    areas: ['Vorgarten', 'Hinterm Haus', 'Südhang', 'Path'],
    mowers: [{name: 'Rasenrobbe', host: 'mower.fritz.box'}, {name: 'Max'}],
    ntrip: [{host: 'ntrip.example.de', user: 'jan42', mountpoint: 'VRS_NI'}],
    ssid: ['FRITZ!Box 7590 XY'],
    params: {'/ll/services/gps/datum_lat': 52.2734561, '/ll/services/gps/datum_long': '9.7812345', '/ntrip_client/password': 'none'},
  });
  const run = (s: string) => {
    const r = new Redactor(k);
    const out = r.text(s);
    return {out, hits: finalCheck([{name: 'x', text: out}], k)};
  };

  it.each([
    ['gps fix at 52.2741234, 9.7819876', ['52.274', '9.781']],
    ['pose (lat, lon) = (52.2741234, 9.7819876)', ['52.274', '9.781']],
    ['gps_lat: 52.2741 OM_DATUM_LAT=52.27 latitude_deg=52.2741234', ['52.27']],
    ['"coordinates": [9.7819876, 52.2741234]', ['52.274', '9.781']],
    ['$GNGGA,123519,5216.40737,N,00946.87407,E,4', ['5216.407', '00946.874']],
    ['raw 522734561 97812345 and 52,2734561', ['522734561', '97812345', '52,273']],
    ['datum 52.2735, 9.7812 and 52.27346, 9.78123 and pos 009.7812345', ['52.273', '9.781']],
    ['ntrip://other:Pw9x@caster2.example.de:2101/MP', ['other', 'Pw9x', 'caster2']],
    ['{"name": "S\\u00fcdhang"} area=Hinterm%20Haus or Hinterm+Haus', ['\\u00fcdhang', 'Hinterm']],
    ["Trying to associate with SSID 'Nachbar WLAN 5G', SSID: Nachbar WLAN 5G", ['Nachbar', 'WLAN 5G']],
    ['caster mein-garten.duckdns.org:2101 hostname=garten-pc host: nas-mueller', ['mein-garten', 'garten-pc', 'nas-mueller']],
    ['http://[2a02:810d:4b3f:1200::5]:8080/ and 2a02:810d::5', ['2a02', '810d']],
    ['password: correct horse battery, next', ['correct', 'horse', 'battery']],
    ['--password Geheim42 <param name="ntrip_password" value="Geheim43"/>', ['Geheim42', 'Geheim43']],
    ['token tk_7h2k9ab3cd4ef5gh6ij7kl8mn9op0q', ['tk_7h2k']],
    ['connect jan:Pw-geheim@caster.example.de:2101', ['jan:', 'Pw-geheim', 'caster.example']],
    ['jan42@mueller-family.de to=jan%40mueller-family.de', ['mueller-family']],
    ['a45e.60c2.119f 192.168.001.042 "C:\\\\Users\\\\Jan\\\\Downloads"', ['a45e', '192.168', 'Jan']],
    ['user="jan42"', ['jan42']],
  ])('%s', (input, gone) => {
    const {out, hits} = run(input);
    for (const g of gone) expect(out).not.toContain(g);
    expect(hits).toEqual([]);
  });

  it('finds nothing in json keys or in words a known value is part of', () => {
    const {out, hits} = run('open_mower_ros ntrip_client mower_comms_v2 current_path 3');
    expect(out).toBe('open_mower_ros ntrip_client mower_comms_v2 current_path 3');
    expect(hits).toEqual([]);
    expect(finalCheck([{name: 'x', text: '{"current_path": 2, "max": 5}'}], k)).toEqual([]);
  });

  it.each([
    'tf2::TransformException Eigen3::Vec2 basic outline planner took long: 12.345 s, None',
    'x 9.781 y 52.273 heading 1.5708 area 21.4 m2 at 1733270000.123',
  ])('leaves alone: %s', (input) => {
    const {out, hits} = run(input);
    expect(out).toBe(input);
    expect(hits).toEqual([]);
  });

  it('a degree number in a field goes, a local metre stays', () => {
    const r = new Redactor(k);
    const p: Picked = {dropped: 0};
    expect(pick({areas: [{id: 'a', properties: {origin_lat: 52.2741234, w: 9.781}, outline: [{x: 9.781, y: 52.273}]}]}, FIELDS.map, r, p)).toEqual({
      areas: [{id: 'a', properties: {origin_lat: '<place>', w: 9.781}, outline: [{x: 9.781, y: 52.273}]}],
    });
  });

  it('survives keys of the object prototype', () => {
    const r = new Redactor(k);
    const p: Picked = {dropped: 0};
    expect(() => pick({settings: {constructor: {value: 1}}, toString: 1}, FIELDS.plannerSettings, r, p)).not.toThrow();
    expect(p.dropped).toBe(1);
  });
});

// the findings of the second review, each as it was found
describe('second review findings', () => {
  const k = knownFrom({
    areas: ['Vorgarten', 'Südhang', 'Path'],
    mowers: [{name: 'Rasenrobbe', host: 'garten-jan.tail9c3f.ts.net'}, {host: 'mueller-mower.myddns.me'}, {host: 'gartenpi.fritz.box'}],
    ssid: ['Café WLAN', 'FRITZ!Box 7590 XY'],
    datum: {lat: 52.2730123, lon: 13.4049876},
    params: {'/ntrip_client/password': 'ab"cd\\ef9', '/ntrip_client/username': 123456},
  });
  const run = (s: string) => {
    const out = new Redactor(k).text(s);
    return {out, hits: finalCheck([{name: 'x', text: out}], k)};
  };

  it.each([
    ['{"ssid": "Nachbar WLAN"} ssid="Nachbar WLAN" (SSID=\'Nachbar WLAN\' freq=2412 MHz)', ['Nachbar']],
    ['map_Südhang.json, area_Südhang, gartenpi_backup', ['Südhang', 'gartenpi']],
    ['garten-jan systemd[1]: started, mueller-mower avahi up', ['garten-jan', 'mueller-mower']],
    ['pos 52.2730123N, 13.4049876E map_52.2730123_13.4049876.json', ['52.273', '13.404']],
    ['Datum: 52.273, 13.405, 85.1', ['52.273', '13.405']],
    [JSON.stringify({pw: 'ab"cd\\ef9'}), ['cd\\\\ef9']],
    ["CTRL-EVENT-CONNECTED SSID='Caf\\xc3\\xa9 WLAN' id=0", ['Caf\\x']],
    ['ssid FRITZ%21Box%207590%20XY', ['FRITZ']],
    ['prefix 2a02:810d:4b3f:1200::/56', ['2a02']],
    ['authenticated as 123456', ['123456']],
    ['Passwort: geheim12 Kennwort=geheim13 pwd: correct horse battery', ['geheim', 'correct', 'horse', 'battery']],
    ['user: Jan Mueller, psk=Hund,Katze;Maus', ['Jan', 'Mueller', 'Katze', 'Maus']],
    ["password: 'ab''cdef'", ['cdef']],
    ['jan:pw@caster.example.de/MP', ['jan', 'caster.example']],
  ])('%s', (input, gone) => {
    const {out, hits} = run(input);
    for (const g of gone) expect(out).not.toContain(g);
    expect(hits).toEqual([]);
  });

  it.each([
    ['at index-B3x9Kq.min.js:12:345 (app.module.ts:42)', 'at index-B3x9Kq.min.js:12:345 (app.module.ts:42)'],
    ['{"user": null, "key": 3, "auth": true, "host": "openmower"}', '{"user": null, "key": 3, "auth": true, "host": "openmower"}'],
    ['mow pass: 3, sort_key: 4', 'mow pass: 3, sort_key: 4'],
    ['build 2026.1204.0915', 'build 2026.1204.0915'],
    ['lib 1.2.3.4.5 oid 1.3.6.1.4.1.9', 'lib 1.2.3.4.5 oid 1.3.6.1.4.1.9'],
    ['Datum: 04.12.2026, current_path 3, Path done', 'Datum: 04.12.2026, current_path 3, Path done'],
  ])('leaves alone: %s', (input, output) => {
    const {out, hits} = run(input);
    expect(out).toBe(output);
    expect(hits).toEqual([]);
  });

  it('is quick with long runs that look like a part of an address', () => {
    const t = Date.now();
    new Redactor(k).text('x'.repeat(40000) + ' password: x' + ' '.repeat(40000) + 'y');
    finalCheck([{name: 'x', text: 'ab.'.repeat(15000)}], k);
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

// a pair of degrees far from the datum and without a word for it, as MowBite OS tells an older datum
describe('a pair of degrees without a word', () => {
  const k = knownFrom({datum: {lat: 52.2734561, lon: 9.7812345}});
  it.each([
    'the last one recorded was 48.1371234, 11.5753456, 523.41 m from the datum in use',
    'at -33.8688197 151.2092955 and (48.137123,11.575345)',
    'rate 200.1234567, 48.1371234, 11.5753456',
  ])('goes, and the final check finds it unfiltered: %s', (input) => {
    const out = new Redactor(k).text(input);
    expect(out).not.toMatch(/48\.1371|11\.5753|33\.8688|151\.2092/);
    expect(finalCheck([{name: 'x', text: out}], k)).toEqual([]);
    expect(finalCheck([{name: 'x', text: input}], k)).toEqual([{part: 'x', kind: 'place'}]);
  });

  it.each([
    'sensor\tt\tmin\tmax\nbattery_voltage\t1796372442\t27.1234567\t27.5234567',
    'job\tsession\tblade\tx\ty\nj1\ts1\t1\t12.123456\t9.654321',
    'heading 1.5707963 rate 0.0012345, 200.1234567, 95.1234567 and 1796372442.1234567, 9.1234567',
  ])('leaves alone what is no place: %s', (input) => {
    expect(new Redactor(k).text(input)).toBe(input);
    expect(finalCheck([{name: 'x', text: input}], k)).toEqual([]);
  });
});

// the final check on its own, on text no filter has seen
describe('the final check by itself', () => {
  const k = knownFrom({datum: {lat: 52.2734561, lon: 9.7812345}, ssid: ['Café WLAN'], params: {'/ntrip_client/password': 'a(b)c!d*e'}});
  it.each([
    ['nmea 5216.40737,N', 'place'],
    ['raw 522734561', 'place'],
    ['de 52,2734561', 'place'],
    ['addr fe80::1c2b:3aff:fe4d:5e6f', 'ip'],
    ['{"ssid": "Caf\\u00e9 WLAN"}', 'ssid'],
    ['ssid=Caf%C3%A9%20WLAN and Caf\\xc3\\xa9 WLAN', 'ssid'],
    ['pw a%28b%29c%21d%2Ae', 'secret'],
    ['mac a45e.60c2.119f', 'mac'],
    ['to=jan%40example.org', 'email'],
  ])('%s', (text, kind) => {
    expect(finalCheck([{name: 'x', text}], k)).toEqual([{part: 'x', kind}]);
  });
});
