// IndexedDB log of samples and commands, CSV export, and batched upload
// to an endpoint on your own site (e.g. API Gateway → Lambda → S3/DynamoDB).
import type { CommandEvent, EcoSample, HeaterSample } from './types';

type Row =
  | ({ kind: 'heater' } & HeaterSample)
  | ({ kind: 'eco' } & EcoSample)
  | ({ kind: 'command' } & CommandEvent);

const DB = 'camper-log';
const STORE = 'rows';
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        const s = r.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        s.createIndex('ts', 'ts');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}

export async function logRow(row: Row): Promise<void> {
  try {
    const d = await db();
    d.transaction(STORE, 'readwrite').objectStore(STORE).add(row);
  } catch { /* logging must never break the app */ }
}

export async function readSince(ts: number): Promise<Array<Row & { id: number }>> {
  const d = await db();
  return new Promise((res, rej) => {
    const out: Array<Row & { id: number }> = [];
    const req = d.transaction(STORE).objectStore(STORE).index('ts').openCursor(IDBKeyRange.lowerBound(ts));
    req.onsuccess = () => {
      const c = req.result;
      if (c) { out.push(c.value); c.continue(); } else res(out);
    };
    req.onerror = () => rej(req.error);
  });
}

async function readAfterId(id: number, limit = 2000): Promise<Array<Row & { id: number }>> {
  const d = await db();
  return new Promise((res, rej) => {
    const out: Array<Row & { id: number }> = [];
    const req = d.transaction(STORE).objectStore(STORE).openCursor(IDBKeyRange.lowerBound(id, true));
    req.onsuccess = () => {
      const c = req.result;
      if (c && out.length < limit) { out.push(c.value); c.continue(); } else res(out);
    };
    req.onerror = () => rej(req.error);
  });
}

export async function clearLog(): Promise<void> {
  const d = await db();
  await new Promise<void>((res, rej) => {
    const t = d.transaction(STORE, 'readwrite');
    t.objectStore(STORE).clear();
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
  localStorage.removeItem(UPLOAD_KEY);
}

export async function logSizeEstimate(): Promise<string> {
  try {
    const e = await navigator.storage?.estimate?.();
    if (e?.usage != null) return (e.usage / 1048576).toFixed(1) + ' MB';
  } catch { /* ignore */ }
  return '—';
}

// ── CSV ──────────────────────────────────────────────────────────────────────
const COLS = [
  'time', 'kind',
  'status', 'mode', 'level', 'target', 'inside', 'ambient', 'shell', 'voltage', 'error',
  'soc', 'inAc', 'inDc', 'outAc', 'outDc12', 'outUsb',
  'device', 'command', 'reason',
] as const;

function toCsv(rows: Row[]): string {
  const esc = (v: unknown) => {
    if (v == null) return '';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [COLS.join(',')];
  for (const r of rows) {
    const rec = r as unknown as Record<string, unknown>;
    lines.push(COLS.map((c) => (c === 'time' ? new Date(r.ts).toISOString() : esc(rec[c]))).join(','));
  }
  return lines.join('\n');
}

export async function exportCsv(hours = 24 * 30): Promise<void> {
  const rows = await readSince(Date.now() - hours * 3600e3);
  const csv = toCsv(rows);
  const name = `camper-log-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`;
  const file = new File([csv], name, { type: 'text/csv' });
  // iPad: the share sheet is the most reliable way out of a web view.
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: name }); return; } catch { /* fall through */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ── Upload ───────────────────────────────────────────────────────────────────
const UPLOAD_KEY = 'camper.upload.lastId';
export interface UploadResult { ok: boolean; sent: number; at: number; error?: string }

export async function uploadPending(url: string): Promise<UploadResult> {
  const last = Number(localStorage.getItem(UPLOAD_KEY) || 0);
  const rows = await readAfterId(last);
  if (!rows.length) return { ok: true, sent: 0, at: Date.now() };
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'camper-control', rows }),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    localStorage.setItem(UPLOAD_KEY, String(rows[rows.length - 1].id));
    return { ok: true, sent: rows.length, at: Date.now() };
  } catch (e) {
    return { ok: false, sent: 0, at: Date.now(), error: (e as Error).message };
  }
}
