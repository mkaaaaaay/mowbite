import {describe, expect, it} from 'vitest';
import {fromB64url, toB64url} from '../base64';
import {boxKeys, deviceName, grant, grantMac, keyHash, mowerKnowsKey, newDeviceKey, open, seal} from './box';
import boxVectors from './box_vectors.json';
import mowerVectors from './mower_vectors.json';
import {element, KDF, kdfOk, mowerProof, newClient, newVerifier, passwordX, prove} from './srp';
import srpVectors from './srp_vectors.json';

// srp_vectors.json, box_vectors.json and mower_vectors.json as MowBite OS has them (host/test, the host checks itself against the same)
const num = (b64: string) => BigInt('0x' + Buffer.from(fromB64url(b64)).toString('hex'));

describe('srp against the vectors of MowBite OS', () => {
  it.each(srpVectors.ok)('$name', async (v) => {
    const salt = fromB64url(v.salt);
    const x = await passwordX(v.password, salt, v.kdf as typeof KDF);
    expect(x).toBe(num(v.x));
    expect(newClient(num(v.a)).A).toBe(v.A);
    const p = prove(x, num(v.a), v.B);
    expect(toB64url(p.K)).toBe(v.K);
    expect(p.m1).toBe(v.m1);
    expect(p.m2ok(v.m2)).toBe(true);
    expect(p.m2ok(v.m1)).toBe(false);
    if (v.kdf.n === KDF.n) expect((await newVerifier(v.password, salt)).verifier).toBe(v.verifier);
  });
  it.each(srpVectors.ok)('the mower half (demo): $name', (v) => {
    const p = mowerProof(v.verifier, v.A, num(v.b));
    expect(p.B).toBe(v.B);
    expect(toB64url(p.K)).toBe(v.K);
    expect(p.m1ok(v.m1)).toBe(true);
    expect(p.m1ok(v.m2)).toBe(false);
    expect(p.m2).toBe(v.m2);
  });
  it.each(srpVectors.refuse.filter((r) => r.side === 'client'))('refuses $name', (r) => {
    expect(() => prove(BigInt(1), BigInt(1), r.B!)).toThrow();
  });
  it('takes no A or B of the wrong length or range', () => {
    for (const r of srpVectors.refuse) expect(() => element((r.A ?? r.B)!)).toThrow();
  });
  it('sets a password only with its own costs', async () => {
    const v = await newVerifier('long enough password');
    expect(v.kdf).toEqual({name: 'scrypt', n: 32768, r: 8, p: 1});
    expect(fromB64url(v.salt)).toHaveLength(16);
    expect(fromB64url(v.verifier)).toHaveLength(256);
    expect([{name: 'scrypt', n: 2 ** 17, r: 8, p: 1}, {name: 'scrypt', n: 2 ** 15, r: 16, p: 1}, {name: 'argon2'}, null].some(kdfOk)).toBe(false);
  });
});

describe('box, grant and device key against the vectors of MowBite OS', () => {
  const K = fromB64url(boxVectors.ok[0].K);
  const keys = boxKeys(K);
  it('derives both keys', () => {
    expect(toB64url(keys.call)).toBe(boxVectors.ok[0].K_call);
    expect(toB64url(keys.result)).toBe(boxVectors.ok[0].K_result);
  });
  it.each(boxVectors.ok)('$name', (v) => {
    const key = keys[v.kind as 'call' | 'result'];
    expect(seal(key, v.kind as 'call', v.session, v.n, v.plain, fromB64url(v.nonce))).toBe(v.box);
    expect(open(key, v.kind as 'call', v.session, v.n, v.box)).toEqual(v.plain);
  });
  it.each(boxVectors.refuse.filter((r) => 'box' in r))('refuses $name', (r) => {
    expect(() => open(keys[r.key as 'call'], r.kind as 'call', r.session, r.n as number, r.box!)).toThrow();
  });
  it('signs a grant', () => {
    const g = boxVectors.grant;
    expect(grantMac(fromB64url(g.K), g.session, g.grant)).toBe(g.mac);
    for (const r of boxVectors.refuse.filter((x) => 'grant' in x)) expect(grantMac(fromB64url(r.K), r.session, r.grant!)).not.toBe(r.mac);
    const made = grant(K, 's', 'Telefon Küche', '$7$1$x$y');
    expect(JSON.parse(new TextDecoder().decode(fromB64url(made.grant)))).toEqual({kind: 'device', name: 'Telefon Küche', key_hash: '$7$1$x$y'});
    expect(made.mac).toBe(grantMac(K, 's', made.grant));
  });
  it('makes the broker line of a device key', () => {
    const v = boxVectors.key_hash;
    expect(keyHash(v.key, Uint8Array.from(atob(v.salt), (c) => c.charCodeAt(0)))).toBe(v.line);
    const key = newDeviceKey();
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(keyHash(key)).toMatch(/^\$7\$1\$[A-Za-z0-9+/]{16}\$[A-Za-z0-9+/]{86}==$/);
  });
  it('takes a device name of 1 to 64 visible characters', () => {
    expect(deviceName('  Telefon Küche ')).toBe('Telefon Küche');
    expect(deviceName('ä')).toBe('ä');
    expect(['', ' ', 'x'.repeat(65), 'a\nb', 'a​b'].map(deviceName)).toEqual([null, null, null, null, null]);
    expect(deviceName('😀'.repeat(64))).not.toBeNull();
  });
});

describe('the mower knows the key of this device, against the vectors of MowBite OS', () => {
  it.each(mowerVectors.ok)('$name', (v) => {
    const said = {salt: v.salt, rounds: v.rounds, proof: v.proof};
    const knows = (a: object = {}, s: unknown = said, nonce = v.nonce) => mowerKnowsKey({mower_id: v.mower_id, user: v.user, key: v.key, ...a}, nonce, s);
    expect(knows()).toBe(true);
    expect(keyHash(v.key, fromB64url(v.salt))).toBe(v.key_hash);
    // another key, account or mower, an answer to another question
    for (const a of [{key: newDeviceKey()}, {user: 'd-zzzzzzzzzz'}, {mower_id: 'other'}]) expect(knows(a)).toBe(false);
    expect(knows({}, said, newDeviceKey())).toBe(false);
    // costs or a form of its own
    for (const s of [{...said, rounds: 2}, {...said, rounds: '1'}, {...said, salt: 'AAAA'}, {...said, proof: ''}, {...said, proof: said.proof.slice(0, -1)}, {...said, proof: '*'}, {salt: said.salt, rounds: 1}, {}, null, 'x'])
      expect(knows({}, s)).toBe(false);
  });
});
