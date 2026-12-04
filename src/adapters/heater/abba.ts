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
 * Translate a standard command into protocol hex packets (sent in order).
 * Needs current state because the heater's power command is a toggle (same
 * bytes for on and off) and power level only moves one step per command.
 * Returns [] when the command would have no effect.
 * Command bytes checked against diesel-heater-ble ProtocolABBA.build_command.
 */
export function encode(cmd: HeaterCommand, cur: Partial<HeaterState>): string[] {
  switch (cmd.type) {
    case 'power': {
      const isOn = cur.status === 'heating';
      if (cmd.on === isOn || cur.status === 'cooldown') return [];
      return ['baab04bba10000'];
    }
    case 'fanOnly': return ['baab04bba40000'];
    // AD = constant-temperature (thermostat), AC = level.
    case 'setMode': return [cmd.mode === 'thermostat' ? 'baab04bbad0000' : 'baab04bbac0000'];
    case 'setLevel': {
      // No "set level N" command: A2 = level up, A3 = level down, one step each.
      const v = Math.max(1, Math.min(10, Math.round(cmd.level)));
      const from = cur.level ?? v;
      const n = Math.abs(v - from);
      return Array(n).fill(v > from ? 'baab04bba20000' : 'baab04bba30000');
    }
    case 'setTarget': {
      const unit = cur.unit ?? 'F';
      const [lo, hi] = tempRange(unit);
      const v = Math.max(lo, Math.min(hi, Math.round(cmd.temp)));
      // Last byte tells the heater which unit the target is in (01 = °F).
      return [`baab04db${v.toString(16).padStart(2, '0')}00${unit === 'F' ? '01' : '00'}`];
    }
    case 'setUnit': return [cmd.unit === 'F' ? 'baab04bba80000' : 'baab04bba70000'];
    case 'toggleHighAltitude': return ['baab04bba50000'];
  }
}
