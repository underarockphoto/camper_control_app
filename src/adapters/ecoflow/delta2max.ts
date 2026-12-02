// Delta 2 / Delta 2 Max message layouts (fixed-width little-endian structs),
// offsets taken from rabits/ha-ef-ble eflib/model/*.py. Only the fields the
// dashboard uses are read; shorter payloads (older firmware) are tolerated.
import type { EcoCommand, EcoState } from '../../core/types';
import type { Packet } from './frames';

export const AUTH_DST = 0x35;
export const PACKET_VERSION = 0x02;
/** Remaining-time value the unit sends when it has no estimate. */
export const NO_ESTIMATE = 5999;

const u8 = (p: Uint8Array, o: number) => (o < p.length ? p[o] : undefined);
const u16 = (p: Uint8Array, o: number) => (o + 2 <= p.length ? p[o] | (p[o + 1] << 8) : undefined);
const u32 = (p: Uint8Array, o: number) => (o + 4 <= p.length ? new DataView(p.buffer, p.byteOffset).getUint32(o, true) : undefined);
const f32 = (p: Uint8Array, o: number) => (o + 4 <= p.length ? new DataView(p.buffer, p.byteOffset).getFloat32(o, true) : undefined);

/** Raw readings kept between packets — each heartbeat updates only its part. */
export interface Raw {
  soc?: number;            // EMS f32 display SoC (falls back to PD integer soc)
  acIn?: number; acOut?: number; acOn?: boolean;
  dcIn?: number;           // XT60 (solar / car) input: pv1 + pv2
  carOut?: number; carOn?: boolean;
  usbOut?: number; usbOn?: boolean;
  inSum?: number; outSum?: number;
  dsgMin?: number; chgMin?: number;
  minDsgSoc?: number; maxChgSoc?: number;
}

export type Heartbeat = 'pd' | 'ems' | 'inv' | 'other';

/** Update `raw` from one packet. Returns which heartbeat it was. */
export function parseInto(raw: Raw, pk: Packet): Heartbeat {
  const p = pk.payload;
  if (pk.src === 0x02 && pk.cmdSet === 0x20 && pk.cmdId === 0x02) {
    // Mr350PdHeartbeatDelta2Max
    const usb = [25, 26, 27, 28, 29, 30].map((o) => u8(p, o) ?? 0).reduce((a, b) => a + b, 0);
    if (raw.soc == null) raw.soc = u8(p, 14);
    raw.outSum = u16(p, 15) ?? raw.outSum;
    raw.inSum = u16(p, 17) ?? raw.inSum;
    raw.usbOn = u8(p, 24) != null ? u8(p, 24) === 1 : raw.usbOn;
    raw.usbOut = usb;
    raw.carOn = u8(p, 33) != null ? u8(p, 33) === 1 : raw.carOn;
    raw.carOut = u8(p, 34) ?? raw.carOut;
    const pv1 = u16(p, 120), pv2 = u16(p, 123);
    if (pv1 != null) raw.dcIn = pv1 + (pv2 ?? 0);
    return 'pd';
  }
  if (pk.src === 0x03 && pk.cmdSet === 0x20 && pk.cmdId === 0x02) {
    // DirectEmsDeltaHeartbeatPack
    const soc = f32(p, 26);
    if (soc != null && soc >= 0 && soc <= 100) raw.soc = soc;
    raw.maxChgSoc = u8(p, 12) ?? raw.maxChgSoc;
    raw.chgMin = u32(p, 17) ?? raw.chgMin;
    raw.dsgMin = u32(p, 21) ?? raw.dsgMin;
    raw.minDsgSoc = u8(p, 43) ?? raw.minDsgSoc;
    return 'ems';
  }
  if (pk.src === 0x04 && pk.cmdId === 0x02) {
    // DirectInvDeltaHeartbeatPack
    raw.acIn = u16(p, 9) ?? raw.acIn;
    raw.acOut = u16(p, 11) ?? raw.acOut;
    raw.acOn = u8(p, 45) != null ? u8(p, 45) === 1 : raw.acOn;
    return 'inv';
  }
  return 'other';
}

/** Map raw readings onto the app's standard EcoState. */
export function toEcoState(r: Raw): Partial<EcoState> {
  const s: Partial<EcoState> = { capacityWh: 2048 };
  if (r.soc != null) s.soc = Math.round(r.soc * 10) / 10;
  if (r.acIn != null || r.dcIn != null) s.inWatts = { ac: r.acIn ?? 0, dc: r.dcIn ?? 0 };
  if (r.acOut != null || r.carOut != null || r.usbOut != null) {
    s.outWatts = { ac: r.acOut ?? 0, dc12: r.carOut ?? 0, usb: r.usbOut ?? 0 };
  }
  if (r.acOn != null || r.carOn != null || r.usbOn != null) {
    s.outputs = { ac: !!r.acOn, dc12: !!r.carOn, usb: !!r.usbOn };
  }
  if (r.minDsgSoc != null) s.dischargeLimit = r.minDsgSoc;
  const dsg = r.dsgMin != null && r.dsgMin < NO_ESTIMATE ? r.dsgMin : undefined;
  if (dsg != null) s.remainMin = dsg;
  return s;
}

/** Standard command → device packet. */
export function encodeCommand(cmd: EcoCommand): Packet {
  const pk = (dst: number, cmdId: number, payload: number[]): Packet =>
    ({ src: 0x21, dst, cmdSet: 0x20, cmdId, payload: new Uint8Array(payload), version: PACKET_VERSION, dsrc: 1, ddst: 1 });
  if (cmd.type === 'setOutput') {
    const on = cmd.on ? 1 : 0;
    if (cmd.port === 'usb') return pk(0x02, 0x22, [on]);
    if (cmd.port === 'dc12') return pk(0x05, 0x51, [on]);
    return pk(0x04, 0x42, [on, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]); // AC (Delta 2 Max uses 0x04; Delta 2 uses 0x05)
  }
  return pk(0x03, 0x33, [Math.max(0, Math.min(30, Math.round(cmd.soc)))]); // discharge limit
}
