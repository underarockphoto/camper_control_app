// Simulated EcoFlow: solar follows the time of day, loads follow the outputs.
import { BaseAdapter } from '../base';
import type { EcoCommand, EcoState } from '../../core/types';

const CAP = 2048;

function solarAt(ts: number) {
  const d = new Date(ts);
  const h = d.getHours() + d.getMinutes() / 60;
  return Math.max(0, Math.sin((Math.PI * (h - 7)) / 10)) * 160;
}

function step(s: EcoState, ts: number, dtSec: number) {
  s.inWatts.dc = Math.round(solarAt(ts) * (0.9 + Math.random() * 0.2));
  s.outWatts.ac = s.outputs.ac ? Math.round(105 + Math.random() * 15) : 0;
  s.outWatts.dc12 = s.outputs.dc12 ? Math.round(36 + Math.random() * 8) : 0;
  s.outWatts.usb = s.outputs.usb ? Math.round(10 + Math.random() * 6) : 0;
  const net = s.inWatts.ac + s.inWatts.dc - s.outWatts.ac - s.outWatts.dc12 - s.outWatts.usb;
  s.soc = Math.max(0, Math.min(100, s.soc + (net * dtSec) / 3600 / CAP * 100));
}

export class MockEcoFlow extends BaseAdapter<EcoState, EcoCommand> {
  readonly id = 'ecoflow' as const;
  readonly transport = 'Demo';
  private timer: number | undefined;
  private s: EcoState = {
    soc: 92, inWatts: { ac: 0, dc: 0 }, outWatts: { ac: 0, dc12: 0, usb: 0 },
    outputs: { ac: true, dc12: true, usb: false }, capacityWh: CAP,
  };

  seed() {
    const out: Array<{ ts: number; state: EcoState }> = [];
    const start = Date.now() - 6 * 3600e3;
    for (let t = 0; t <= 6 * 3600; t += 30) {
      step(this.s, start + t * 1000, 30);
      if (t % 60 === 0) out.push({ ts: start + t * 1000, state: structuredClone(this.s) });
    }
    return out;
  }

  async connect() {
    clearInterval(this.timer);
    this.emitStatus('connecting');
    await new Promise((r) => setTimeout(r, 500));
    this.emitStatus('connected');
    this.emitState(structuredClone(this.s));
    this.timer = window.setInterval(() => {
      step(this.s, Date.now(), 2);
      this.emitState(structuredClone(this.s));
    }, 2000);
  }

  async disconnect() {
    clearInterval(this.timer);
    this.emitStatus('disconnected');
  }

  async send(cmd: EcoCommand) {
    // Simulate Bluetooth round-trip so the 'waiting' states are visible in demo mode.
    await new Promise((r) => setTimeout(r, 900 + Math.random() * 700));
    if (cmd.type === 'setOutput') this.s.outputs[cmd.port] = cmd.on;
    if (cmd.type === 'setDischargeLimit') this.s.dischargeLimit = cmd.soc;
    step(this.s, Date.now(), 0);
    this.emitState(structuredClone(this.s));
  }
}
