import {scryptAsync} from '@noble/hashes/scrypt.js';
import {sha256} from '@noble/hashes/sha2.js';
import {concatBytes, randomBytes, utf8ToBytes} from '@noble/hashes/utils.js';
import {fromB64url, toB64url} from '../base64';

// SRP-6a of MowBite OS's login (FP56): RFC 5054 group 2048, g 2, SHA-256, x from scrypt of the password. numbers big-endian,
// A, B and the verifier padded to the size of N. the client refuses B outside 1..N-1 and u = 0, else it would prove
// nothing; BigInt's modPow isn't constant time, a is fresh for every login

const N = BigInt(
  '0xAC6BDB41324A9A9BF166DE5E1389582FAF72B6651987EE07FC3192943DB56050A37329CBB4A099ED8193E0757767A13DD52312AB4B03310D' +
    'CD7F48A9DA04FD50E8083969EDB767B0CF6095179A163AB3661A05FBD5FAAAE82918A9962F0B93B855F97993EC975EEAA80D740ADBF4FF74' +
    '7359D041D5C33EA71D281E446B14773BCA97B43A23FB801676BD207A436C6481F1D2B9078717461A5B9D32E688F87748544523B524B0D57D' +
    '5EA77A2775D2ECFA032CFBDBF52FB3786160279004E57AE6AF874E7303CE53299CCC041C7BC308D82A5698F3A8D0C38271AE35F8E9DBFBB6' +
    '94B5C803D89F7AE435DE236D525F54759B65E372FCD68EF20FA7111F9E4AFF73',
);
// the target has no BigInt literals
const [ZERO, ONE, TWO, EIGHT, BYTE] = [0, 1, 2, 8, 255].map(BigInt);
const g = TWO;
const SIZE = 256;

export interface Kdf {
  name: 'scrypt';
  n: number;
  r: number;
  p: number;
}
// what the app sets a password with, always; the mower's costs taken only within these bounds
export const KDF: Kdf = {name: 'scrypt', n: 2 ** 15, r: 8, p: 1};
const KDF_N = [2 ** 14, 2 ** 15, 2 ** 16];
export const kdfOk = (k: unknown): k is Kdf => {
  const o = k as Partial<Kdf> | null;
  return !!o && o.name === 'scrypt' && KDF_N.includes(o.n as number) && o.r === 8 && o.p === 1;
};
export const SALT_BYTES = 16;

const pad = (n: bigint) => {
  const out = new Uint8Array(SIZE);
  for (let i = SIZE - 1; i >= 0 && n > ZERO; i--, n >>= EIGHT) out[i] = Number(n & BYTE);
  return out;
};
const numberOf = (bytes: Uint8Array) => bytes.reduce((n, b) => (n << EIGHT) | BigInt(b), ZERO);
const hash = (...parts: Uint8Array[]) => sha256(concatBytes(...parts));
function modPow(base: bigint, exp: bigint, mod: bigint) {
  let out = ONE;
  base %= mod;
  for (; exp > ZERO; exp >>= ONE, base = (base * base) % mod) if (exp & ONE) out = (out * base) % mod;
  return out;
}
const k = numberOf(hash(pad(N), pad(g)));

// A or B off the wire: exactly 256 bytes, 1..N-1
export function element(b64: string): bigint {
  const raw = fromB64url(b64);
  const n = raw.length === SIZE ? numberOf(raw) : ZERO;
  if (n <= ZERO || n >= N) throw new Error('refused');
  return n;
}

// equal without stopping at the first byte that differs
export function sameBytes(a: Uint8Array, b: Uint8Array) {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) d |= a[i] ^ b[i];
  return d === 0;
}

export async function passwordX(password: string, salt: Uint8Array, kdf: Kdf): Promise<bigint> {
  if (!kdfOk(kdf)) throw new Error('kdf');
  return numberOf(await scryptAsync(utf8ToBytes(password.normalize('NFKC')), salt, {N: kdf.n, r: kdf.r, p: kdf.p, dkLen: 32}));
}

// what auth.set_password and auth.change_password take: the password itself never leaves the device
export async function newVerifier(password: string, salt = randomBytes(SALT_BYTES)) {
  const v = modPow(g, await passwordX(password, salt, KDF), N);
  return {salt: toB64url(salt), verifier: toB64url(pad(v)), kdf: KDF};
}

// the secret a with A for auth.start / auth.confirm_start
export function newClient(a = numberOf(randomBytes(32))) {
  if (a === ZERO) return newClient();
  return {a, A: toB64url(pad(modPow(g, a, N)))};
}

// from the mower's B: m1 to send, K for the box and the grant, and the check of the mower's m2
export function prove(x: bigint, a: bigint, B64: string) {
  const B = element(B64);
  const A = modPow(g, a, N);
  const u = numberOf(hash(pad(A), pad(B)));
  if (u === ZERO) throw new Error('refused');
  const base = (((B - ((k * modPow(g, x, N)) % N)) % N) + N) % N;
  const K = hash(pad(modPow(base, a + u * x, N)));
  const m1 = hash(pad(A), pad(B), K);
  const m2 = hash(pad(A), m1, K);
  return {K, m1: toB64url(m1), m2ok: (b64: string) => sameBytes(fromB64url(b64), m2)};
}

// the mower's half, only for the demo mower (lib/demo/auth): B from the verifier and the client's A, K, the check of m1
// and the m2 to send back
export function mowerProof(verifier: string, A64: string, b = numberOf(randomBytes(32))) {
  const v = element(verifier);
  const A = element(A64);
  const B = (k * v + modPow(g, b, N)) % N;
  const u = numberOf(hash(pad(A), pad(B)));
  if (u === ZERO) throw new Error('refused');
  const K = hash(pad(modPow((A * modPow(v, u, N)) % N, b, N)));
  const m1 = hash(pad(A), pad(B), K);
  return {B: toB64url(pad(B)), K, m1ok: (b64: string) => sameBytes(fromB64url(b64), m1), m2: toB64url(hash(pad(A), m1, K))};
}
