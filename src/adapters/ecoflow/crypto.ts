// Small crypto toolkit for the EcoFlow BLE handshake.
// Browsers' WebCrypto has AES-CBC but not MD5 or the secp160r1 curve EcoFlow
// uses, so those two are implemented here (no dependencies).

// ── Bytes helpers ────────────────────────────────────────────────────────────
export const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export function fromHex(h: string): Uint8Array {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const ascii = (s: string) => new TextEncoder().encode(s);

// ── CRC (crc8 poly 0x07; crc16 = CRC-16/ARC) ─────────────────────────────────
const CRC8 = new Uint8Array(256);
const CRC16 = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  CRC8[i] = c;
  let d = i;
  for (let k = 0; k < 8; k++) d = d & 1 ? (d >>> 1) ^ 0xa001 : d >>> 1;
  CRC16[i] = d;
}
export function crc8(data: Uint8Array): number {
  let c = 0;
  for (const b of data) c = CRC8[c ^ b];
  return c;
}
export function crc16(data: Uint8Array): number {
  let c = 0;
  for (const b of data) c = CRC16[(c ^ b) & 0xff] ^ (c >>> 8);
  return c;
}

// ── MD5 (RFC 1321) ───────────────────────────────────────────────────────────
const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

export function md5(input: Uint8Array | string): Uint8Array {
  const msg = typeof input === 'string' ? ascii(input) : input;
  const len = msg.length;
  const padLen = ((len + 8) >> 6) * 64 + 64;
  const buf = new Uint8Array(padLen);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, (len * 8) >>> 0, true);
  dv.setUint32(padLen - 4, Math.floor((len * 8) / 2 ** 32), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let off = 0; off < padLen; off += 64) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + dv.getUint32(off + g * 4, true)) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((v, i) => ov.setUint32(i * 4, v, true));
  return out;
}

// ── secp160r1 ECDH (BigInt, affine coordinates — only a handful of ops per login) ──
const P = 0xffffffffffffffffffffffffffffffff7fffffffn;
const A = P - 3n;
const N = 0x100000000000000000001f4c8f927aed3ca752257n;
const G: Pt = [0x4a96b5688ef573284664698968c38bb913cbfc82n, 0x23a628553168947d59dcc912042351377ac5fb32n];
type Pt = [bigint, bigint] | null;

const mod = (x: bigint, m = P) => ((x % m) + m) % m;
function inv(x: bigint): bigint {
  // Fermat: x^(p-2) mod p
  let r = 1n, b = mod(x), e = P - 2n;
  while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; }
  return r;
}
function add(p: Pt, q: Pt): Pt {
  if (!p) return q;
  if (!q) return p;
  if (p[0] === q[0] && mod(p[1] + q[1]) === 0n) return null;
  const l = p[0] === q[0] && p[1] === q[1]
    ? mod((3n * p[0] * p[0] + A) * inv(2n * p[1]))
    : mod((q[1] - p[1]) * inv(q[0] - p[0]));
  const x = mod(l * l - p[0] - q[0]);
  return [x, mod(l * (p[0] - x) - p[1])];
}
function mul(k: bigint, p: Pt): Pt {
  let r: Pt = null, q = p;
  while (k > 0n) { if (k & 1n) r = add(r, q); q = add(q, q); k >>= 1n; }
  return r;
}
const toBig = (b: Uint8Array) => BigInt('0x' + (hexOf(b) || '0'));
const toBytes = (x: bigint, len: number) => fromHex(x.toString(16).padStart(len * 2, '0'));

export interface EcdhKeys { priv: bigint; pub: Uint8Array /* 40 bytes x||y */ }

export function ecdhGenerate(): EcdhKeys {
  let d = 0n;
  while (d === 0n || d >= N) d = toBig(crypto.getRandomValues(new Uint8Array(21))) % N;
  return ecdhFromPrivate(d);
}
export function ecdhFromPrivate(d: bigint): EcdhKeys {
  const q = mul(d, G)!;
  return { priv: d, pub: concat(toBytes(q[0], 20), toBytes(q[1], 20)) };
}
/** Shared secret = x coordinate of d·Q (20 bytes), same as python-ecdsa's ECDH. */
export function ecdhShared(priv: bigint, peerPub: Uint8Array): Uint8Array {
  const Q: Pt = [toBig(peerPub.subarray(0, 20)), toBig(peerPub.subarray(20, 40))];
  if (mod(Q[1] * Q[1] - (Q[0] * Q[0] * Q[0] + A * Q[0] + 0x1c97befc54bd7a8b65acf89f81d4d4adc565fa45n)) !== 0n) {
    throw new Error('EcoFlow public key is not on secp160r1');
  }
  const s = mul(priv, Q);
  if (!s) throw new Error('ECDH produced the point at infinity');
  return toBytes(s[0], 20);
}

// ── AES-128-CBC via WebCrypto ────────────────────────────────────────────────
// `buf` copies into a fresh ArrayBuffer so WebCrypto never sees a shared/sliced view.
const buf = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;

export async function aesEncrypt(key: Uint8Array, iv: Uint8Array, plain: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', buf(key), 'AES-CBC', false, ['encrypt']);
  return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: buf(iv) }, k, buf(plain))); // PKCS7-padded
}

/**
 * Decrypt full blocks without enforcing padding (WebCrypto always checks PKCS7).
 * Trick: append one extra block that decrypts to a full padding block, then strip
 * the real padding ourselves if it is valid — matching the Python library.
 */
export async function aesDecrypt(key: Uint8Array, iv: Uint8Array, cipher: Uint8Array): Promise<Uint8Array> {
  const aligned = cipher.length - (cipher.length % 16);
  if (aligned === 0) return cipher;
  const ct = cipher.subarray(0, aligned);
  const k = await crypto.subtle.importKey('raw', buf(key), 'AES-CBC', false, ['encrypt', 'decrypt']);
  const last = ct.subarray(aligned - 16);
  const extra = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: buf(last) }, k, new ArrayBuffer(0))).subarray(0, 16);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: buf(iv) }, k, buf(concat(ct, extra))));
  const p = plain[plain.length - 1];
  if (p >= 1 && p <= 16 && plain.subarray(plain.length - p).every((x) => x === p)) return plain.slice(0, plain.length - p);
  return plain;
}
