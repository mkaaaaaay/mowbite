import {chacha20poly1305} from '@noble/ciphers/chacha.js';
import {hkdf} from '@noble/hashes/hkdf.js';
import {hmac} from '@noble/hashes/hmac.js';
import {pbkdf2} from '@noble/hashes/pbkdf2.js';
import {sha256, sha512} from '@noble/hashes/sha2.js';
import {concatBytes, randomBytes, utf8ToBytes} from '@noble/hashes/utils.js';
import {fromB64url, toB64url, toBase64} from '../base64';
import {sameBytes} from './srp';

// what rides on K after a login or a confirmation (FP56): the box of a confirmed call and its answer, the mac of a grant,
// and the device key with its line for the broker and the mower's proof that it has that line

const PREFIX = 'mowbite-auth-1';
type Kind = 'call' | 'result';

export const boxKeys = (K: Uint8Array) => ({
  call: hkdf(sha256, K, undefined, utf8ToBytes(`${PREFIX} call`), 32),
  result: hkdf(sha256, K, undefined, utf8ToBytes(`${PREFIX} result`), 32),
});
const aad = (kind: Kind, session: string, n: number) => utf8ToBytes(`${PREFIX} ${kind} ${session} ${n}`);

export function seal(key: Uint8Array, kind: Kind, session: string, n: number, plain: unknown, nonce = randomBytes(12)) {
  const sealed = chacha20poly1305(key, nonce, aad(kind, session, n)).encrypt(utf8ToBytes(JSON.stringify(plain)));
  return toB64url(concatBytes(nonce, sealed));
}
// throws when it doesn't open: another key, session, number or kind, or changed on the way
export function open(key: Uint8Array, kind: Kind, session: string, n: number, box: string): unknown {
  const raw = fromB64url(box);
  if (raw.length < 12 + 16) throw new Error('refused');
  const plain = chacha20poly1305(key, raw.subarray(0, 12), aad(kind, session, n)).decrypt(raw.subarray(12));
  return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(plain));
}

// a device's name for the mower: 1 to 64 code points after NFC, no control or other invisible characters
export const NAME_MAX = 64;
export function deviceName(name: string): string | null {
  const n = name.trim().normalize('NFC');
  const len = [...n].length;
  return len >= 1 && len <= NAME_MAX && !/\p{C}/u.test(n) ? n : null;
}

// the grant auth.finish carries and its mac over exactly the bytes sent
export function grant(K: Uint8Array, session: string, name: string, keyHash: string, replace?: string) {
  const g = toB64url(utf8ToBytes(JSON.stringify({kind: 'device', name, key_hash: keyHash, ...(replace ? {replace} : {})})));
  return {grant: g, mac: grantMac(K, session, g)};
}
export const grantMac = (K: Uint8Array, session: string, g: string) => toB64url(hmac(sha256, K, utf8ToBytes(`${PREFIX} grant ${session} ${g}`)));

// the device's MQTT password: 32 random bytes, made and kept on this device only
export const newDeviceKey = () => toB64url(randomBytes(32));
// its line for the broker, as mosquitto takes it: PBKDF2-HMAC-SHA512, 1 round, salt 12 and hash 64 bytes, standard base64
export function keyHash(key: string, salt = randomBytes(SALT)) {
  return `$7$1$${toBase64(salt)}$${toBase64(hashOf(key, salt))}`;
}
const SALT = 12;
const hashOf = (key: string, salt: Uint8Array) => pbkdf2(sha512, utf8ToBytes(key), salt, {c: 1, dkLen: 64});

// auth.mower_proof (api 127): the mower's mac over the app's nonce with the hash of the device key as its key. b64url
export const mowerMac = (key: string, salt: Uint8Array, mowerId: string, user: string, nonce: string) =>
  toB64url(hmac(sha256, hashOf(key, salt), utf8ToBytes(`${PREFIX} mower ${mowerId} ${user} ${nonce}`)));
// whether that answer comes from the mower the key belongs to: only for the one round this app's own keys are kept with
export function mowerKnowsKey(a: {mower_id: string; user: string; key: string}, nonce: string, said: unknown): boolean {
  const {salt, rounds, proof} = (said ?? {}) as Record<string, unknown>;
  if (rounds !== 1 || typeof salt !== 'string' || typeof proof !== 'string') return false;
  try {
    const raw = fromB64url(salt);
    return raw.length === SALT && sameBytes(fromB64url(proof), fromB64url(mowerMac(a.key, raw, a.mower_id, a.user, nonce)));
  } catch {
    return false;
  }
}
