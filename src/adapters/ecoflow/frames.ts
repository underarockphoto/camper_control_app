// EcoFlow BLE framing (ported from rabits/ha-ef-ble eflib: encpacket.py, packet.py,
// frame_assembler.py). Two layers:
//   EncPacket: 5A 5A | type<<4 | 01 | len(LE16) | payload | crc16      (BLE wire)
//   Packet:    AA | ver | len(LE16) | crc8 | product | seq(4) | 00 00 | src dst [dsrc ddst] cmdSet cmdId | payload | crc16
import { aesDecrypt, aesEncrypt, concat, crc16, crc8 } from './crypto';

export const FRAME_COMMAND = 0x00;  // plaintext handshake frames
export const FRAME_PROTOCOL = 0x01; // encrypted Packet frames

export interface Packet {
  src: number; dst: number; cmdSet: number; cmdId: number;
  payload: Uint8Array;
  dsrc?: number; ddst?: number;
  version: number;
  seq?: Uint8Array;
}

const le16 = (n: number) => new Uint8Array([n & 0xff, (n >> 8) & 0xff]);

export function encodePacket(p: Packet): Uint8Array {
  const head = concat(new Uint8Array([0xaa, p.version]), le16(p.payload.length));
  const parts = [
    head, new Uint8Array([crc8(head), 0x0d]), p.seq ?? new Uint8Array(4), new Uint8Array([0, 0, p.src, p.dst]),
  ];
  if (p.version >= 3) parts.push(new Uint8Array([p.dsrc ?? 1, p.ddst ?? 1]));
  parts.push(new Uint8Array([p.cmdSet, p.cmdId]), p.payload);
  const body = concat(...parts);
  return concat(body, le16(crc16(body)));
}

export function decodePacket(d: Uint8Array): Packet | null {
  if (d.length < 18 || d[0] !== 0xaa) return null;
  const ver = d[1] & 0x0f;
  if (ver !== 2 && ver !== 3) return null;
  if (crc8(d.subarray(0, 4)) !== d[4]) return null;
  const len = d[2] | (d[3] << 8);
  const start = ver === 2 ? 16 : 18;
  const end = start + len;
  if (d.length < end + 2) return null;
  if (crc16(d.subarray(0, end)) !== (d[end] | (d[end + 1] << 8))) return null;
  return {
    version: d[1], seq: d.slice(6, 10), src: d[12], dst: d[13],
    ...(ver === 2 ? { cmdSet: d[14], cmdId: d[15] } : { dsrc: d[14], ddst: d[15], cmdSet: d[16], cmdId: d[17] }),
    payload: d.slice(start, end),
  } as Packet;
}

export function encodeFrame(frameType: number, payload: Uint8Array): Uint8Array {
  const head = concat(new Uint8Array([0x5a, 0x5a, frameType << 4, 0x01]), le16(payload.length + 2));
  const body = concat(head, payload);
  return concat(body, le16(crc16(body)));
}

export interface Frame { type: number; payload: Uint8Array }

function validAt(d: Uint8Array, i: number): boolean {
  if (i + 8 > d.length) return false;
  const end = i + 6 + (d[i + 4] | (d[i + 5] << 8));
  if (end > d.length || end < i + 8) return false;
  return crc16(d.subarray(i, end - 2)) === (d[end - 2] | (d[end - 1] << 8));
}

/** Collects BLE notifications and yields complete, CRC-valid EncPacket frames. */
export class FrameReader {
  private buf = new Uint8Array(0);

  push(chunk: Uint8Array): Frame[] {
    let d = concat(this.buf, chunk);
    const out: Frame[] = [];
    const find = (from: number) => {
      for (let i = from; i < d.length - 1; i++) if (d[i] === 0x5a && d[i + 1] === 0x5a) return i;
      return -1;
    };
    for (;;) {
      const s = find(0);
      if (s < 0) { d = d.length && d[d.length - 1] === 0x5a ? d.slice(-1) : new Uint8Array(0); break; }
      if (s > 0) d = d.slice(s);
      if (d.length < 8) break;
      const plen = d[4] | (d[5] << 8);
      if (plen > 10000) { d = d.slice(2); continue; }
      const end = 6 + plen;
      if (end > d.length) {
        // Either a frame still arriving, or a false 5A5A inside encrypted bytes. Only skip
        // ahead if a later prefix starts a complete, CRC-valid frame; otherwise wait.
        let next = find(2);
        while (next >= 0 && !validAt(d, next)) next = find(next + 1);
        if (next >= 0) { d = d.slice(next); continue; }
        break;
      }
      const payload = d.slice(6, end - 2);
      const crc = d[end - 2] | (d[end - 1] << 8);
      if (crc16(concat(d.subarray(0, 6), payload)) !== crc) { d = d.slice(2); continue; }
      out.push({ type: d[2] >> 4, payload });
      d = d.slice(end);
    }
    this.buf = d;
    return out;
  }

  reset() { this.buf = new Uint8Array(0); }
}

/** Session cipher: AES-128-CBC with a fixed IV, as the device uses. */
export class Session {
  constructor(public key: Uint8Array, public iv: Uint8Array) {}
  encrypt(b: Uint8Array) { return aesEncrypt(this.key, this.iv, b); }
  decrypt(b: Uint8Array) { return aesDecrypt(this.key, this.iv, b); }
  async wrap(p: Packet) { return encodeFrame(FRAME_PROTOCOL, await this.encrypt(encodePacket(p))); }
}
