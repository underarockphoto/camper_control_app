// Wires adapters → store → logger. The UI calls `devices.*` and reads the store.
import { app, HISTORY_MS } from './store';
import { settings } from './settings';
import { logRow, readSince, uploadPending, type UploadResult } from './logger';
import type {
  CommandEvent, DeviceAdapter, EcoCommand, EcoSample, EcoState,
  HeaterCommand, HeaterSample, HeaterState,
} from './types';
import { HeaterBleAdapter } from '../adapters/heater/HeaterBleAdapter';
import { EcoFlowBleAdapter } from '../adapters/ecoflow/EcoFlowBleAdapter';
import { MockHeater } from '../adapters/mock/MockHeater';
import { MockEcoFlow } from '../adapters/mock/MockEcoFlow';
import { BridgeAdapter } from '../adapters/bridge/BridgeAdapter';

type HeaterAdapter = DeviceAdapter<HeaterState, HeaterCommand>;
type EcoAdapter = DeviceAdapter<EcoState, EcoCommand>;

function makeAdapters(): { heater: HeaterAdapter; eco: EcoAdapter } {
  const s = settings.get();
  if (s.demoMode) return { heater: new MockHeater(), eco: new MockEcoFlow() };
  if (s.bridgeUrl) {
    return {
      heater: new BridgeAdapter<HeaterState, HeaterCommand>('heater', s.bridgeUrl),
      eco: new BridgeAdapter<EcoState, EcoCommand>('ecoflow', s.bridgeUrl),
    };
  }
  return { heater: new HeaterBleAdapter(), eco: new EcoFlowBleAdapter(s.ecoUserId, s.ecoSerial) };
}

const heaterSample = (ts: number, h: HeaterState): HeaterSample => ({
  ts, status: h.status, mode: h.mode, level: h.level, target: h.targetTemp,
  inside: h.insideTemp, ambient: h.ambientTemp, shell: h.shellTemp, voltage: h.voltage, error: h.errorCode,
});
const ecoSample = (ts: number, e: EcoState): EcoSample => ({
  ts, soc: Math.round(e.soc * 10) / 10, inAc: e.inWatts.ac, inDc: e.inWatts.dc,
  outAc: e.outWatts.ac, outDc12: e.outWatts.dc12, outUsb: e.outWatts.usb,
});

function label(cmd: HeaterCommand | EcoCommand): string {
  switch (cmd.type) {
    case 'power': return cmd.on ? 'On' : 'Off';
    case 'fanOnly': return 'Fan only';
    case 'setMode': return cmd.mode === 'thermostat' ? 'Thermostat' : 'Level mode';
    case 'setLevel': return 'Level ' + cmd.level;
    case 'setTarget': return 'Target ' + cmd.temp;
    case 'setUnit': return '°' + cmd.unit;
    case 'toggleHighAltitude': return 'High altitude';
    case 'setOutput': return `${cmd.port.toUpperCase()} ${cmd.on ? 'on' : 'off'}`;
    case 'setDischargeLimit': return 'Cutoff ' + cmd.soc + '%';
  }
}

const trim = <T extends { ts: number }>(a: T[]) => {
  const cut = Date.now() - HISTORY_MS;
  let i = 0;
  while (i < a.length && a[i].ts < cut) i++;
  return i ? a.slice(i) : a;
};

class DeviceManager {
  private a = makeAdapters();
  private gen = 0;
  private unsub: Array<() => void> = [];
  private sampler: number | undefined;
  private uploader: number | undefined;
  lastUpload: UploadResult | null = null;

  async init() {
    await this.loadHistory();
    this.bind();
    this.startSampler();
    this.startUploader();
    settings.subscribe(this.onSettings);
    // Release Bluetooth when the page goes away (reload, tab closed). Otherwise iOS can keep
    // the link open in the background, and a connected EcoFlow stops showing up in scans.
    window.addEventListener('pagehide', () => {
      this.a.heater.disconnect().catch(() => undefined);
      this.a.eco.disconnect().catch(() => undefined);
    });
    if (settings.get().demoMode) { this.seedDemo(); this.connect('heater'); this.connect('ecoflow'); }
  }

  private prev = settings.get();
  private onSettings = () => {
    const s = settings.get();
    if (s.demoMode !== this.prev.demoMode || s.bridgeUrl !== this.prev.bridgeUrl || s.ecoUserId !== this.prev.ecoUserId || s.ecoSerial !== this.prev.ecoSerial) {
      this.rebuild();
    }
    if (s.sampleSec !== this.prev.sampleSec) this.startSampler();
    if (s.uploadOn !== this.prev.uploadOn || s.uploadUrl !== this.prev.uploadUrl) this.startUploader();
    this.prev = s;
  };

  private async rebuild() {
    const gen = ++this.gen;
    const old = this.a;
    this.unsub.forEach((u) => u());
    this.unsub = [];
    await Promise.allSettled([old.heater.disconnect(), old.eco.disconnect()]);
    if (gen !== this.gen) return; // a newer rebuild superseded this one
    this.a = makeAdapters();
    app.set({ heaterHist: [], ecoHist: [], events: [] });
    this.bind();
    if (settings.get().demoMode) { this.seedDemo(); this.connect('heater'); this.connect('ecoflow'); }
    else this.loadHistory();
  }

  private bind() {
    const { heater, eco } = this.a;
    app.set((s) => ({
      heater: { ...s.heater, conn: 'disconnected', transport: heater.transport, error: undefined },
      eco: { ...s.eco, conn: 'disconnected', transport: eco.transport, error: undefined },
    }));
    this.unsub = [
      heater.onState((raw) => app.set((s) => {
        const p = withOffset(raw);
        return {
          heater: { ...s.heater, lastSeen: Date.now(), state: { ...defaultHeater(), ...s.heater.state, ...p } },
        };
      })),
      heater.onStatus((conn, error) => app.set((s) => ({ heater: { ...s.heater, conn, error } }))),
      eco.onState((p) => app.set((s) => ({
        eco: { ...s.eco, lastSeen: Date.now(), state: { ...defaultEco(), ...s.eco.state, ...p } },
      }))),
      eco.onStatus((conn, error) => app.set((s) => ({ eco: { ...s.eco, conn, error } }))),
    ];
  }

  private seedDemo() {
    const h = this.a.heater.seed?.() ?? [];
    const e = this.a.eco.seed?.() ?? [];
    const first = h[0]?.ts;
    app.set({
      heaterHist: h.map((x) => heaterSample(x.ts, x.state)),
      ecoHist: e.map((x) => ecoSample(x.ts, x.state)),
      events: first ? [
        { ts: first, device: 'heater', command: { type: 'power', on: true }, reason: 'user', label: 'On · target 68' },
      ] : [],
    });
  }

  private async loadHistory() {
    try {
      const rows = await readSince(Date.now() - HISTORY_MS);
      const heaterHist: HeaterSample[] = [];
      const ecoHist: EcoSample[] = [];
      const events: CommandEvent[] = [];
      for (const r of rows) {
        const { kind, id: _id, ...rest } = r as typeof r & { id: number };
        if (kind === 'heater') heaterHist.push(rest as HeaterSample);
        else if (kind === 'eco') ecoHist.push(rest as EcoSample);
        else events.push(rest as CommandEvent);
      }
      app.set({ heaterHist, ecoHist, events });
    } catch { /* first run / private mode */ }
  }

  private startSampler() {
    clearInterval(this.sampler);
    this.sampler = window.setInterval(() => this.sample(), settings.get().sampleSec * 1000);
  }

  private sample() {
    const s = app.get();
    const ts = Date.now();
    const log = settings.get().logging;
    const patch: Partial<typeof s> = {};
    if (s.heater.conn === 'connected' && s.heater.state) {
      const row = heaterSample(ts, s.heater.state);
      patch.heaterHist = trim([...s.heaterHist, row]);
      if (log && s.heater.transport !== 'Demo') logRow({ kind: 'heater', ...row });
    }
    if (s.eco.conn === 'connected' && s.eco.state) {
      const row = ecoSample(ts, s.eco.state);
      patch.ecoHist = trim([...s.ecoHist, row]);
      if (log && s.eco.transport !== 'Demo') logRow({ kind: 'eco', ...row });
    }
    if (Object.keys(patch).length) app.set(patch);
  }

  private startUploader() {
    clearInterval(this.uploader);
    const s = settings.get();
    if (!s.uploadOn || !s.uploadUrl) return;
    const run = async () => { if (navigator.onLine) this.lastUpload = await uploadPending(settings.get().uploadUrl); };
    run();
    this.uploader = window.setInterval(run, 60000);
  }

  async uploadNow() {
    const url = settings.get().uploadUrl;
    if (!url) return null;
    this.lastUpload = await uploadPending(url);
    return this.lastUpload;
  }

  async connect(id: 'heater' | 'ecoflow') {
    const key = id === 'heater' ? 'heater' : 'eco';
    const conn = app.get()[key].conn;
    if (conn === 'connecting' || conn === 'connected') return; // ignore double taps
    const ad = id === 'heater' ? this.a.heater : this.a.eco;
    const gen = this.gen;
    // Never leave a card spinning: give up after 25 s (covers a Bluetooth picker left open too).
    const timer = window.setTimeout(() => {
      if (gen !== this.gen || app.get()[key].conn !== 'connecting') return;
      ad.disconnect().catch(() => undefined);
      app.set((s) => ({ [key]: { ...s[key], conn: 'error', error: 'Connection timed out — tap the title to try again.' } }) as Partial<typeof s>);
    }, 25000);
    try { await ad.connect(); } finally { clearTimeout(timer); }
  }
  disconnect(id: 'heater' | 'ecoflow') { return id === 'heater' ? this.a.heater.disconnect() : this.a.eco.disconnect(); }
  forget(id: 'heater' | 'ecoflow') {
    const ad = id === 'heater' ? this.a.heater : this.a.eco;
    (ad as { forget?: () => void }).forget?.();
    return ad.disconnect();
  }

  private record(device: 'heater' | 'ecoflow', command: HeaterCommand | EcoCommand, reason: string) {
    const ev: CommandEvent = { ts: Date.now(), device, command, reason, label: label(command) };
    app.set((s) => ({ events: trim([...s.events, ev]) }));
    const tr = device === 'heater' ? app.get().heater.transport : app.get().eco.transport;
    if (settings.get().logging && tr !== 'Demo') logRow({ kind: 'command', ...ev });
  }

  async heater(cmd: HeaterCommand, reason = 'user') {
    this.record('heater', cmd, reason);
    // Targets are shown corrected; the heater regulates on its raw sensor.
    const off = settings.get().insideOffset;
    await this.a.heater.send(cmd.type === 'setTarget' && off ? { ...cmd, temp: cmd.temp - off } : cmd);
  }

  async eco(cmd: EcoCommand, reason = 'user') {
    this.record('ecoflow', cmd, reason);
    await this.a.eco.send(cmd);
  }
}

/**
 * Calibration: the heater's sensor reads low/high, so shift its reading and the
 * thermostat target by the same offset. Not applied in demo mode, where the
 * simulated heater already reports the true inside temperature.
 */
function withOffset(p: Partial<HeaterState>): Partial<HeaterState> {
  const off = settings.get().insideOffset;
  if (!off || app.get().heater.transport === 'Demo') return p;
  const q = { ...p };
  if (q.ambientTemp != null) q.ambientTemp += off;
  if (q.targetTemp != null) q.targetTemp += off;
  return q;
}

export function defaultHeater(): HeaterState {
  return { status: 'unknown', mode: settings.get().defaultMode, level: 5, targetTemp: 68, unit: settings.get().unit, errorCode: 0 };
}
export function defaultEco(): EcoState {
  return { soc: 0, inWatts: { ac: 0, dc: 0 }, outWatts: { ac: 0, dc12: 0, usb: 0 }, outputs: { ac: false, dc12: false, usb: false } };
}

export const devices = new DeviceManager();
