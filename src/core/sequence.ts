// Auto start-up / shut-down sequences.
//
// Shut down:  heater off → wait for cool-down to finish → AC off → 12 V off → USB off
// Start up:   USB on → 12 V on → AC on → connect heater → heater on
//
// The heater runs from the EcoFlow's AC output, so AC is never switched off
// until the heater has finished cooling down. Bluetooth is connected
// automatically where needed and never disconnected afterwards.
import { app } from './store';
import { settings } from './settings';
import { devices } from './devices';
import type { EcoOutput, HeaterStatus } from './types';

export type SeqKind = 'startup' | 'shutdown';
export type StepState = 'pending' | 'active' | 'done' | 'skipped' | 'failed';
export type StepDevice = 'heater' | 'ecoflow';

export interface SeqStep {
  id: string;
  device: StepDevice;
  label: string;
  state: StepState;
  /** Live detail while active, or the reason it failed/skipped. */
  detail?: string;
}

export interface SeqState {
  kind: SeqKind;
  /** Why it started: 'button', 'schedule', 'low battery'. */
  trigger: string;
  steps: SeqStep[];
  running: boolean;
  /** Set when the sequence stopped early. */
  error?: string;
  startedAt: number;
  endedAt?: number;
}

const OUTPUT_NAME: Record<EcoOutput, string> = { ac: 'AC', dc12: '12 V', usb: 'USB' };
const OFF_STATES: HeaterStatus[] = ['off', 'standby'];

// Timings
const COOLDOWN_MAX_MS = 25 * 60_000;   // give up waiting for cool-down after this
const SETTLE_MS = 20_000;              // heater must report "off" this long before AC is cut
const WATTS_IDLE = 12;                 // AC draw below this = heater not running (fallback)
const WATTS_IDLE_MS = 60_000;
const OUTPUT_CONFIRM_MS = 15_000;
const HEATER_BOOT_MS = 8_000;          // heater's Bluetooth needs a moment after power-up

class Cancelled extends Error {}
class StepFailed extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class SequenceRunner {
  private token = 0;

  get current() { return app.get().seq; }
  get busy() { return !!app.get().seq?.running; }

  start(kind: SeqKind, trigger: string) {
    if (this.busy) return false;
    const steps: SeqStep[] = kind === 'shutdown'
      ? [
          step('connect', 'ecoflow', 'Connect EcoFlow'),
          step('heaterOff', 'heater', 'Turn heater off'),
          step('cooldown', 'heater', 'Wait for cool-down to finish'),
          step('ac', 'ecoflow', 'AC off'),
          step('dc12', 'ecoflow', '12 V off'),
          step('usb', 'ecoflow', 'USB off'),
        ]
      : [
          step('connect', 'ecoflow', 'Connect EcoFlow'),
          step('usb', 'ecoflow', 'USB on'),
          step('dc12', 'ecoflow', '12 V on'),
          step('ac', 'ecoflow', 'AC on'),
          step('heaterConnect', 'heater', 'Connect heater'),
          step('heaterOn', 'heater', 'Turn heater on'),
        ];
    app.set({ seq: { kind, trigger, steps, running: true, startedAt: Date.now() } });
    const token = ++this.token;
    (kind === 'shutdown' ? this.shutdown(token) : this.startup(token)).then(
      () => this.finish(token),
      (e) => this.finish(token, e),
    );
    return true;
  }

  cancel() {
    if (!this.busy) return;
    this.token++;
    const s = app.get().seq!;
    app.set({
      seq: {
        ...s, running: false, endedAt: Date.now(), error: 'Cancelled',
        steps: s.steps.map((x) => (x.state === 'active' ? { ...x, state: 'skipped', detail: 'Cancelled' } : x)),
      },
    });
  }

  dismiss() { if (!this.busy) app.set({ seq: null }); }

  // ── Sequences ──────────────────────────────────────────────────────────────

  private async shutdown(t: number) {
    const reason = this.reason();

    // EcoFlow: needed to switch outputs off at the end.
    const ecoOk = await this.run(t, 'connect', async () => {
      if (!(await this.ensure('ecoflow'))) throw new StepFailed('Could not connect — tap the EcoFlow title');
    }, true);

    // Heater off.
    const heaterReached = await this.ensure('heater');
    await this.run(t, 'heaterOff', async () => {
      if (!heaterReached) { this.detail(t, 'heaterOff', 'Heater not reachable — watching AC power instead'); return 'skip'; }
      await this.until(t, () => this.heaterStatus() !== 'unknown', 10_000, 'No status from the heater');
      const st = this.heaterStatus();
      if (st === 'heating') await devices.heater({ type: 'power', on: false }, reason);
      else if (st === 'fan') await devices.heater({ type: 'fanOnly' }, reason);
      else return 'skip'; // already off or cooling down
    });

    // Wait until it has really stopped. The heater reports cool-down (status 2)
    // and then off/standby; if it isn't reachable, fall back to AC draw.
    await this.run(t, 'cooldown', async () => {
      const deadline = Date.now() + COOLDOWN_MAX_MS;
      let offSince = 0;
      for (;;) {
        this.check(t);
        const h = app.get().heater;
        const e = app.get().eco.state;
        const watts = e ? e.outWatts.ac : undefined;
        const viaHeater = h.conn === 'connected' && h.state;
        const isOff = viaHeater
          ? OFF_STATES.includes(h.state!.status)
          : watts != null && watts < WATTS_IDLE;
        const need = viaHeater ? SETTLE_MS : WATTS_IDLE_MS;
        offSince = isOff ? offSince || Date.now() : 0;
        const parts: string[] = [];
        if (viaHeater) {
          parts.push(h.state!.status === 'cooldown' ? 'Cooling down' : statusText(h.state!.status));
          if (h.state!.shellTemp != null) parts.push(`shell ${h.state!.shellTemp}°${h.state!.unit}`);
        }
        if (watts != null) parts.push(`AC ${Math.round(watts)} W`);
        if (offSince) parts.push(`confirming ${Math.ceil((need - (Date.now() - offSince)) / 1000)} s`);
        this.detail(t, 'cooldown', parts.join(' · '));
        if (offSince && Date.now() - offSince >= need) return;
        if (!viaHeater && watts == null) throw new StepFailed('Can\'t see the heater or AC power — AC left on');
        if (Date.now() > deadline) throw new StepFailed('Still running after 25 min — AC left on so the heater can finish');
        await sleep(2000);
      }
    });

    if (!ecoOk) throw new StepFailed('EcoFlow not connected — outputs left on');
    for (const port of ['ac', 'dc12', 'usb'] as EcoOutput[]) {
      await this.run(t, port, () => this.setOutput(t, port, false, reason));
    }
  }

  private async startup(t: number) {
    const reason = this.reason();
    await this.run(t, 'connect', async () => {
      if (!(await this.ensure('ecoflow'))) throw new StepFailed('Could not connect — tap the EcoFlow title, then try again');
    });
    for (const port of ['usb', 'dc12', 'ac'] as EcoOutput[]) {
      await this.run(t, port, () => this.setOutput(t, port, true, reason));
    }

    await this.run(t, 'heaterConnect', async () => {
      if (app.get().heater.conn === 'connected') return 'skip';
      // The heater's Bluetooth only comes up once AC is on; give it a few tries.
      for (let i = 0; i < 4; i++) {
        this.detail(t, 'heaterConnect', i ? `Retry ${i} of 3…` : 'Waiting for the heater to power up…');
        await this.wait(t, i ? 5000 : HEATER_BOOT_MS);
        if (await this.ensure('heater')) return;
      }
      throw new StepFailed('Heater not responding — tap the heater title to connect, then turn it on');
    });

    await this.run(t, 'heaterOn', async () => {
      // Wait for the first status reading so the toggle command isn't sent blind.
      await this.until(t, () => this.heaterStatus() !== 'unknown', 10_000, 'No status from the heater');
      if (this.heaterStatus() === 'heating') return 'skip';
      if (this.heaterStatus() === 'cooldown') {
        this.detail(t, 'heaterOn', 'Finishing a cool-down first…');
        await this.until(t, () => OFF_STATES.includes(this.heaterStatus()), COOLDOWN_MAX_MS, 'Cool-down didn\'t finish');
      }
      await devices.heater({ type: 'power', on: true }, reason);
      this.detail(t, 'heaterOn', 'Waiting for the heater to start…');
      await this.until(t, () => this.heaterStatus() === 'heating', 30_000, 'Heater didn\'t start — check it and try again');
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private reason() { const s = app.get().seq!; return `${s.kind} (${s.trigger})`; }
  private heaterStatus(): HeaterStatus { return app.get().heater.state?.status ?? 'unknown'; }

  /** Connect a device if needed. Never disconnects. Returns whether it is connected. */
  private async ensure(id: 'heater' | 'ecoflow') {
    const key = id === 'heater' ? 'heater' : 'eco';
    if (app.get()[key].conn === 'connected') return true;
    try { await devices.connect(id); } catch { /* reported on the card */ }
    // connect() can return while a picker or retry is still settling.
    for (let i = 0; i < 10 && app.get()[key].conn === 'connecting'; i++) await sleep(500);
    return app.get()[key].conn === 'connected';
  }

  private async setOutput(t: number, port: EcoOutput, on: boolean, reason: string) {
    const e = app.get().eco;
    if (e.conn !== 'connected') throw new StepFailed('EcoFlow disconnected');
    if (e.state?.outputs[port] === on) return 'skip' as const;
    for (let attempt = 0; attempt < 2; attempt++) {
      await devices.eco({ type: 'setOutput', port, on }, reason);
      try {
        await this.until(t, () => app.get().eco.state?.outputs[port] === on, OUTPUT_CONFIRM_MS, '');
        return;
      } catch (err) {
        if (err instanceof Cancelled) throw err;
        this.detail(t, port, 'No confirmation — retrying');
      }
    }
    throw new StepFailed(`EcoFlow didn't confirm ${OUTPUT_NAME[port]} ${on ? 'on' : 'off'}`);
  }

  private async until(t: number, ok: () => boolean, ms: number, failMsg: string) {
    const end = Date.now() + ms;
    while (!ok()) {
      this.check(t);
      if (Date.now() > end) throw new StepFailed(failMsg);
      await sleep(500);
    }
  }

  private async wait(t: number, ms: number) {
    const end = Date.now() + ms;
    while (Date.now() < end) { this.check(t); await sleep(Math.min(500, end - Date.now())); }
  }

  private check(t: number) { if (t !== this.token) throw new Cancelled(); }

  /** Run one step; returns false if it failed and `soft` was set (sequence continues). */
  private async run(t: number, id: string, fn: () => Promise<unknown>, soft = false): Promise<boolean> {
    this.check(t);
    this.patch(t, id, { state: 'active', detail: undefined });
    try {
      const r = await fn();
      this.check(t);
      this.patch(t, id, r === 'skip' ? { state: 'skipped', detail: this.stepOf(id)?.detail ?? 'Already done' } : { state: 'done', detail: undefined });
      return true;
    } catch (e) {
      if (e instanceof Cancelled) throw e;
      const msg = (e as Error).message || 'Failed';
      this.patch(t, id, { state: 'failed', detail: msg });
      if (soft) return false;
      throw new StepFailed(msg);
    }
  }

  private stepOf(id: string) { return app.get().seq?.steps.find((s) => s.id === id); }

  private detail(t: number, id: string, detail: string) { this.patch(t, id, { detail }); }

  private patch(t: number, id: string, p: Partial<SeqStep>) {
    if (t !== this.token) return;
    const s = app.get().seq;
    if (!s) return;
    app.set({ seq: { ...s, steps: s.steps.map((x) => (x.id === id ? { ...x, ...p } : x)) } });
  }

  private finish(t: number, e?: unknown) {
    if (t !== this.token || e instanceof Cancelled) return;
    const s = app.get().seq;
    if (!s) return;
    app.set({
      seq: {
        ...s, running: false, endedAt: Date.now(),
        error: e ? (e as Error).message : undefined,
        steps: s.steps.map((x) => (x.state === 'pending' ? { ...x, state: 'skipped', detail: e ? 'Not run' : undefined } : x)),
      },
    });
  }
}

function step(id: string, device: StepDevice, label: string): SeqStep {
  return { id, device, label, state: 'pending' };
}

function statusText(s: HeaterStatus) {
  return ({ off: 'Off', heating: 'Heating', cooldown: 'Cooling down', fan: 'Fan only', standby: 'Standby', unknown: '—' } as const)[s];
}

export const sequence = new SequenceRunner();

// ── Automatic triggers: scheduled times and low battery ──────────────────────

const RUN_KEY = 'camper.sequence.lastRun';

function lastRuns(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(RUN_KEY) || '{}'); } catch { return {}; }
}
function markRun(kind: SeqKind, day: string) {
  try { localStorage.setItem(RUN_KEY, JSON.stringify({ ...lastRuns(), [kind]: day })); } catch { /* ignore */ }
}

const minutesOf = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

let lowArmed = true;

function tick() {
  const s = settings.get();
  const now = new Date();
  const day = now.toDateString();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  // Scheduled: fire within 5 minutes after the set time, once per day.
  for (const [kind, on, at] of [
    ['shutdown', s.autoShutdownOn, s.autoShutdownAt],
    ['startup', s.autoStartupOn, s.autoStartupAt],
  ] as Array<[SeqKind, boolean, string]>) {
    if (!on || !at) continue;
    const diff = nowMin - minutesOf(at);
    if (diff >= 0 && diff < 5 && lastRuns()[kind] !== day && !sequence.busy) {
      markRun(kind, day);
      sequence.start(kind, 'schedule');
    }
  }

  // Low battery: shut down once when SoC falls to the threshold while discharging.
  const eco = app.get().eco;
  if (s.lowBattShutdownOn && eco.conn === 'connected' && eco.state) {
    const e = eco.state;
    const charging = e.inWatts.ac + e.inWatts.dc > e.outWatts.ac + e.outWatts.dc12 + e.outWatts.usb;
    const anythingOn = e.outputs.ac || e.outputs.dc12 || e.outputs.usb;
    if (e.soc > s.lowBattSoc + 5) lowArmed = true;
    if (lowArmed && e.soc <= s.lowBattSoc && !charging && anythingOn && !sequence.busy) {
      lowArmed = false;
      sequence.start('shutdown', 'low battery');
    }
  }
}

export function startTriggers() {
  setInterval(tick, 15_000);
  setTimeout(tick, 3000);
}
