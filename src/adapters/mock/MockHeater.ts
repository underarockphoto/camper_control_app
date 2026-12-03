// Simulated heater with a simple thermal model, so the UI can be used
// without hardware (Settings → Demo mode, or open the app with ?demo).
import { BaseAdapter } from '../base';
import type { HeaterCommand, HeaterState } from '../../core/types';

interface Sim { inside: number; outside: number; shell: number; power: number; s: HeaterState }

function step(m: Sim, dtSec: number) {
  const s = m.s;
  const dt = dtSec / 60;
  // Controller: thermostat modulates power, level mode holds it.
  let want = 0;
  if (s.status === 'heating') {
    if (s.mode === 'level') want = s.level;
    else {
      const err = s.targetTemp - m.inside;
      want = err > 1.5 ? 10 : Math.max(2, Math.min(10, 6.6 + err * 2.5));
    }
  }
  m.power += (want - m.power) * Math.min(1, dt * 1.5);
  const gain = 2.0 * (m.power / 10);            // °F/min at full power
  const loss = 0.04 * (m.inside - m.outside);   // °F/min
  m.inside += (gain - loss) * dt;
  m.outside += (Math.random() - 0.5) * 0.02;
  const shellTarget = s.status === 'heating' ? 120 + 23 * m.power : 40;
  m.shell += (shellTarget - m.shell) * Math.min(1, dt * 0.8);
  if (s.status === 'cooldown' && m.shell < 90) s.status = 'off';
  s.insideTemp = Math.round(m.inside * 10) / 10;
  s.ambientTemp = Math.round(m.outside);
  s.shellTemp = Math.round(m.shell);
  s.voltage = Math.round((12.9 + Math.random() * 0.2) * 10) / 10;
  // In thermostat mode, report the effective power level the controller chose.
  if (s.mode === 'thermostat' && s.status === 'heating') s.level = Math.max(1, Math.round(m.power));
}

export class MockHeater extends BaseAdapter<HeaterState, HeaterCommand> {
  readonly id = 'heater' as const;
  readonly transport = 'Demo';
  private timer: number | undefined;
  private sim: Sim = {
    inside: 50, outside: 36, shell: 40, power: 0,
    s: { status: 'off', mode: 'thermostat', level: 6, targetTemp: 68, unit: 'F', errorCode: 0, voltage: 13 },
  };

  seed() {
    // Two hours of history: heater switched on 2 h ago, thermostat at 68 °F.
    const out: Array<{ ts: number; state: HeaterState }> = [];
    const start = Date.now() - 2 * 3600e3;
    this.sim.s.status = 'heating';
    for (let t = 0; t <= 2 * 3600; t += 15) {
      step(this.sim, 15);
      if (t % 30 === 0) out.push({ ts: start + t * 1000, state: { ...this.sim.s } });
    }
    return out;
  }

  async connect() {
    clearInterval(this.timer);
    this.emitStatus('connecting');
    await new Promise((r) => setTimeout(r, 400));
    this.emitStatus('connected');
    this.emitState({ ...this.sim.s });
    this.timer = window.setInterval(() => {
      step(this.sim, 2);
      this.emitState({ ...this.sim.s });
    }, 2000);
  }

  async disconnect() {
    clearInterval(this.timer);
    this.emitStatus('disconnected');
  }

  async send(cmd: HeaterCommand) {
    // Simulate Bluetooth round-trip so the 'waiting' states are visible in demo mode.
    await new Promise((r) => setTimeout(r, 900 + Math.random() * 700));
    const s = this.sim.s;
    switch (cmd.type) {
      case 'power': s.status = cmd.on ? 'heating' : 'cooldown'; break;
      case 'fanOnly': if (s.status !== 'heating') s.status = 'fan'; break;
      case 'setMode': s.mode = cmd.mode; break;
      case 'setLevel': s.level = cmd.level; break;
      case 'setTarget': s.targetTemp = cmd.temp; break;
      case 'setUnit': s.unit = cmd.unit; break;
      case 'toggleHighAltitude': s.highAltitude = !s.highAltitude; break;
    }
    this.emitState({ ...s });
  }
}
