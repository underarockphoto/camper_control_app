// HeaterCC / "AirHeater CC" Bluetooth protocol (a.k.a. ABBA).
// Byte layout from the community-decoded diesel-heater-ble library
// (github.com/Spettacolo83/diesel-heater-ble, ProtocolABBA). Untested on
// this specific heater — check the connection log on first use.
import type { HeaterCommand, HeaterState, HeaterStatus, TempUnit } from '../../core/types';

const STATUS: Record<number, HeaterStatus> = { 0: 'off', 1: 'heating', 2: 'cooldown', 4: 'fan', 6: 'standby' };

/** Parse a status notification (header AB BA, ≥ 21 bytes). */
export function parse(d: Uint8Array): Partial<HeaterState> | null {
  if (d.length < 21 || d[0] !== 0xab || d[1] !== 0xba) return null;
  const f = d[10] === 1;
  const s: Partial<HeaterState> = {
    status: STATUS[d[4]] ?? 'unknown',
    unit: f ? 'F' : 'C',
    voltage: d[9],
    ambientTemp: d[11] - (f ? 22 : 30),
    shellTemp: (d[12] << 8) | d[13],
    highAltitude: d[15] === 1,
  };
  if (d[5] === 0xff) {
    s.errorCode = d[6]; // byte 6 carries the E-code while in error
  } else {
    s.errorCode = 0;
    if (d[5] === 1) { s.mode = 'thermostat'; s.targetTemp = d[6]; }
    else { s.mode = 'level'; s.level = Math.max(1, Math.min(10, d[6])); }
  }
  return s;
}

/** 7 command bytes + checksum (sum & 0xff). */
export function packet(hex: string): Uint8Array {
  const b = hex.match(/../g)!.map((x) => parseInt(x, 16));
  b.push(b.reduce((a, c) => a + c, 0) & 0xff);
  return new Uint8Array(b);
}

export const STATUS_REQUEST = 'baab04cc000000';

export function tempRange(unit: TempUnit): [number, number] {
  return unit === 'F' ? [46, 97] : [8, 36];
}

/**
 * Translate a standard command into protocol hex. Needs current state because
 * the heater's power command is a toggle (same bytes for on and off).
 * Returns null when the command would have no effect.
 */
export function encode(cmd: HeaterCommand, cur: Partial<HeaterState>): string | null {
  switch (cmd.type) {
    case 'power': {
      const isOn = cur.status === 'heating';
      if (cmd.on === isOn || cur.status === 'cooldown') return null;
      return 'baab04bba10000';
    }
    case 'fanOnly': return 'baab04bba40000';
    case 'setMode': return cmd.mode === 'thermostat' ? 'baab04bbac0000' : 'baab04bbad0000';
    case 'setLevel': {
      const v = Math.max(1, Math.min(10, Math.round(cmd.level)));
      return `baab04db${v.toString(16).padStart(2, '0')}0000`;
    }
    case 'setTarget': {
      const [lo, hi] = tempRange(cur.unit ?? 'F');
      const v = Math.max(lo, Math.min(hi, Math.round(cmd.temp)));
      return `baab04db${v.toString(16).padStart(2, '0')}0000`;
    }
    case 'setUnit': return cmd.unit === 'F' ? 'baab04bba80000' : 'baab04bba70000';
    case 'toggleHighAltitude': return 'baab04bba50000';
  }
}
