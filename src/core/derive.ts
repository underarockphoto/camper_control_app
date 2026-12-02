// Derived numbers shown on the dashboard. First-pass math — refine once
// there is real logged data.
import type { EcoState, HeaterSample } from './types';

export const pad2 = (n: number) => String(Math.floor(n)).padStart(2, '0');
export const hhmm = (d: Date) => pad2(d.getHours()) + ':' + pad2(d.getMinutes());
/** Minutes → "HH:MM" duration. */
export const dur = (min: number) => pad2(min / 60) + ':' + pad2(min % 60);

// ── EcoFlow ──────────────────────────────────────────────────────────────────
export type EcoFlowState = 'draining' | 'charging' | 'passthrough' | 'idle';

export interface EcoDerived {
  inTotal: number;
  outTotal: number;
  net: number;
  flow: EcoFlowState;
  /** Minutes until cutoff (draining) or full (charging). */
  minutes: number | null;
  eta: Date | null;
}

export function deriveEco(s: EcoState, cutoffSoc: number, capacityWh: number): EcoDerived {
  const inTotal = s.inWatts.ac + s.inWatts.dc;
  const outTotal = s.outWatts.ac + s.outWatts.dc12 + s.outWatts.usb;
  const net = inTotal - outTotal;
  const cap = s.capacityWh ?? capacityWh;
  let flow: EcoFlowState = 'idle';
  // Full and plugged in: small differences are the unit topping up, not draining.
  if (s.soc >= 99 && s.inWatts.ac > 0 && net >= -50) flow = 'passthrough';
  else if (net > 3) flow = 'charging';
  else if (net < -3) flow = 'draining';

  let minutes: number | null = null;
  if (flow === 'draining') {
    const wh = Math.max(0, (s.soc - cutoffSoc) / 100) * cap;
    minutes = Math.round((wh / -net) * 60);
  } else if (flow === 'charging') {
    const wh = Math.max(0, (100 - s.soc) / 100) * cap;
    minutes = Math.round((wh / net) * 60);
  }
  if (minutes != null && (!isFinite(minutes) || minutes > 99 * 60)) minutes = null;
  const eta = minutes != null ? new Date(Date.now() + minutes * 60000) : null;
  return { inTotal, outTotal, net, flow, minutes, eta };
}

// ── Heater: rate of change and time to target ────────────────────────────────
export interface HeatTrend {
  /** Degrees per minute (in the heater's unit). */
  rate: number | null;
  minutes: number | null;
  eta: Date | null;
  current: number | null;
}

/** Linear regression over the last `windowMin` minutes of the room temperature. */
export function heatTrend(hist: HeaterSample[], target: number, windowMin = 10): HeatTrend {
  const since = Date.now() - windowMin * 60000;
  const pts = hist
    .filter((h) => h.ts >= since)
    .map((h) => ({ t: h.ts / 60000, v: h.inside ?? h.ambient }))
    .filter((p): p is { t: number; v: number } => p.v != null);
  if (pts.length < 3) return { rate: null, minutes: null, eta: null, current: pts.at(-1)?.v ?? null };
  const n = pts.length;
  const mt = pts.reduce((a, p) => a + p.t, 0) / n;
  const mv = pts.reduce((a, p) => a + p.v, 0) / n;
  const num = pts.reduce((a, p) => a + (p.t - mt) * (p.v - mv), 0);
  const den = pts.reduce((a, p) => a + (p.t - mt) ** 2, 0);
  const rate = den ? num / den : 0;
  const current = pts[n - 1].v;
  let minutes: number | null = null;
  if (current >= target - 0.3) minutes = 0;
  else if (rate > 0.02) minutes = Math.round((target - current) / rate);
  if (minutes != null && minutes > 24 * 60) minutes = null;
  const eta = minutes != null ? new Date(Date.now() + minutes * 60000) : null;
  return { rate, minutes, eta, current };
}
