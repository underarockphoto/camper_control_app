// In-memory Bluetooth log, viewable in Settings → Connection log.
const lines: string[] = [];
const listeners = new Set<() => void>();

export function blog(device: string, msg: string) {
  const t = new Date().toTimeString().slice(0, 8);
  lines.push(`${t} [${device}] ${msg}`);
  if (lines.length > 400) lines.shift();
  listeners.forEach((l) => l());
}
export const bleLines = () => lines.join('\n');
export function onBleLog(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
