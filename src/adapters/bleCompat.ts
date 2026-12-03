// Web Bluetooth helpers that behave the same in Chrome and in Bluefy (iPad).
import { blog } from './bleLog';

/** 16-bit UUID → full 128-bit lowercase string. Bluefy rejects the short numeric form. */
export const fullUuid = (n: number) => `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;

/** Bluefy sometimes rejects with a string or a bare object rather than an Error. */
const CB_ERRORS: Record<number, string> = {
  0: 'unknown Bluetooth error', 1: 'invalid parameters', 2: 'saved device handle is no longer valid',
  3: 'device not connected', 4: 'out of space', 5: 'operation cancelled', 6: 'connection timed out',
  7: 'device disconnected', 8: 'UUID not allowed', 9: 'already advertising', 10: 'connection failed',
  11: 'too many connections', 13: 'connection limit reached', 14: 'device removed its pairing',
};

export function errText(e: unknown): string {
  if (typeof e === 'number' || (typeof e === 'string' && /^\d+$/.test(e))) {
    const n = Number(e);
    return `${CB_ERRORS[n] ?? 'Bluetooth error'} (code ${n})`;
  }
  if (e instanceof Error) return /^\d+$/.test(e.message) ? errText(e.message) : e.message || e.name;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object') {
    const o = e as Record<string, unknown>;
    return String(o.message ?? o.name ?? JSON.stringify(o));
  }
  return String(e);
}

/**
 * Open the browser's device list, retrying with simpler requests if the browser
 * refuses one (Bluefy is stricter than Chrome). Stops if the person cancels.
 */
export async function pickDevice(tag: string, namePrefix: string | null, services: string[]): Promise<BluetoothDevice> {
  const tries: Array<[string, RequestDeviceOptions]> = [];
  if (namePrefix) tries.push(['name filter', { filters: [{ namePrefix }], optionalServices: services }]);
  tries.push(['all devices', { acceptAllDevices: true, optionalServices: services }]);
  tries.push(['all devices, two services', { acceptAllDevices: true, optionalServices: services.slice(0, 2) }]);
  let last: unknown;
  for (const [label, opts] of tries) {
    blog(tag, `opening device list (${label})`);
    try { return await navigator.bluetooth.requestDevice(opts); }
    catch (e) {
      last = e;
      const t = errText(e);
      blog(tag, `device list (${label}) refused: ${t}`);
      if (/cancel/i.test(t)) throw new Error('Device selection cancelled');
    }
  }
  throw new Error('This browser would not open the device list: ' + errText(last));
}

/** Remembered-device lookup; never throws (Bluefy may not support getDevices). */
export async function knownDevice(id: string | null): Promise<BluetoothDevice | null> {
  if (!id || !navigator.bluetooth.getDevices) return null;
  try { return (await navigator.bluetooth.getDevices()).find((d) => d.id === id) ?? null; }
  catch { return null; }
}
