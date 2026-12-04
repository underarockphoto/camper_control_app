import { useEffect, useRef, useState } from 'react';
import { useApp } from '../core/store';
import { useSettings } from '../core/settings';
import { devices, defaultHeater } from '../core/devices';
import { dur, hhmm, heatTrend } from '../core/derive';
import { exportCsv } from '../core/logger';
import { tempRange } from '../adapters/heater/abba';
import type { HeaterMode, HeaterSample } from '../core/types';
import { CardHead, StaleNote, type View } from './CardHead';
import { Seg, Icon } from './controls';
import { Axis, DualAxisPanel, RANGES, type RangeH } from './TimePlot';
import { usePending } from './usePending';
import { SeqPanel } from './SeqPanel';

const STATUS_TEXT: Record<string, string> = {
  off: 'Off', heating: 'Heating', cooldown: 'Cooling down', fan: 'Fan only', standby: 'Standby', unknown: '—',
};
const ERRORS: Record<number, string> = {
  1: 'E1 · Voltage fault', 2: 'E2 · Voltage fault', 3: 'E3 · Glow plug / igniter fault', 4: 'E4 · Fuel pump fault',
  5: 'E5 · Overheat — check hot-air inlet and outlet', 6: 'E6 · Fan fault', 7: 'E7 · Communication fault',
  8: 'E8 · Flame out — check fuel', 9: 'E9 · Sensor fault', 10: 'E10 · Failed to start — fuel not reaching burner? Retry',
  192: 'CO alarm — shut down and ventilate',
};

export function HeaterCard() {
  const slice = useApp((s) => s.heater);
  const hist = useApp((s) => s.heaterHist);
  const events = useApp((s) => s.events);
  const [view, setView] = useState<View>('dash');
  const [range, setRange] = useState<RangeH>('360');
  const h = slice.state ?? defaultHeater();
  const seqRunning = useApp((s) => !!s.seq?.running);
  const on = slice.conn === 'connected';

  // Optimistic setpoint with debounce so repeated taps send one command.
  const [pending, setPending] = useState<number | null>(null);
  const timer = useRef<number>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const value = pending ?? (h.mode === 'thermostat' ? h.targetTemp : h.level);
  const off = useSettings((s) => s.insideOffset);
  const [lo, hi] = h.mode === 'thermostat' ? tempRange(h.unit).map((x) => x + off) : [1, 10];
  const bump = (d: number) => {
    const v = Math.max(lo, Math.min(hi, value + d));
    setPending(v);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      await devices.heater(h.mode === 'thermostat' ? { type: 'setTarget', temp: v } : { type: 'setLevel', level: v });
      setTimeout(() => setPending(null), 1500);
    }, 600);
  };

  const heating = h.status === 'heating';
  const power = usePending(h.status, 15000);
  const fan = usePending(h.status);
  const mode = usePending(h.mode);
  const setBusy = pending !== null && pending !== (h.mode === 'thermostat' ? h.targetTemp : h.level);
  const trend = heatTrend(hist, h.targetTemp);
  const u = '°' + h.unit;

  return (
    <section className={'card' + (on ? '' : ' stale')} aria-label="Diesel heater">
      <CardHead name="Diesel heater" conn={slice.conn} view={view} onView={setView}
        onTitle={() => (on ? devices.disconnect('heater') : devices.connect('heater'))}
        right={on && <span className="status">{STATUS_TEXT[h.status]}</span>} />
      <StaleNote {...slice} />
      <SeqPanel device="heater" />
      {h.errorCode > 0 && <div className="err" role="alert">{ERRORS[h.errorCode] ?? 'Error code ' + h.errorCode}</div>}

      {view === 'dash' ? (
        <div className="body">
          <div className="ctl">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="dial">
                <button aria-label="Lower" disabled={!on} onClick={() => bump(-1)}>−</button>
                <div>
                  <div className="big">{value}<small>{h.mode === 'thermostat' ? u : '/10'}</small></div>
                  <div className="note" style={{ textAlign: 'center' }}>{setBusy ? <><span className="spin small" aria-hidden="true" /> Sending…</> : h.mode === 'thermostat' ? 'Target temperature' : 'Power level'}</div>
                </div>
                <button aria-label="Raise" disabled={!on} onClick={() => bump(1)}>+</button>
              </div>
              <Seg<HeaterMode> label="Heater mode" className={'wide' + (mode.busy ? ' busy' : '')} value={h.mode}
                onChange={(m) => on && !mode.busy && mode.run((v) => v === m, () => devices.heater({ type: 'setMode', mode: m }))}
                options={[{ value: 'level', label: 'Level' }, { value: 'thermostat', label: 'Thermostat' }]} />
            </div>
            <div className="ctl-right">
              <button className={'btn-strong' + (power.busy ? ' busy' : '')} aria-busy={power.busy}
                disabled={!on || h.status === 'cooldown' || power.busy || seqRunning}
                onClick={() => power.run(
                  heating ? (v) => v === 'cooldown' || v === 'off' || v === 'standby' : (v) => v === 'heating',
                  () => devices.heater({ type: 'power', on: !heating }))}>
                {power.busy && <span className="spin" aria-hidden="true" />}
                {power.busy ? (heating ? 'Turning off…' : 'Starting…')
                  : power.failed ? 'No response'
                  : h.status === 'cooldown' ? 'Cooling down…' : heating ? 'Turn off' : 'Turn on'}
              </button>
              <button className={'btn' + (fan.busy ? ' busy' : '')} aria-busy={fan.busy}
                disabled={!on || heating || h.status === 'cooldown' || fan.busy || seqRunning}
                onClick={() => fan.run((v) => v === 'fan', () => devices.heater({ type: 'fanOnly' }))}>
                {fan.busy && <span className="spin" aria-hidden="true" />}
                {fan.busy ? 'Starting fan…' : fan.failed ? 'No response' : 'Fan only'}
              </button>
            </div>
          </div>

          {h.mode === 'thermostat' && (
            <div className="strip">
              <span style={{ color: 'var(--accent)' }}>{Icon.thermo}</span>
              <span className="label">
                {trend.minutes === 0 ? 'At target · holding'
                  : trend.rate == null ? 'Gathering data…'
                  : `${trend.rate >= 0 ? 'Rising' : 'Falling'} ${Math.abs(trend.rate).toFixed(1)}${u} / min`}
              </span>
              {trend.minutes !== 0 && (
                <div className="times">
                  <div>
                    <div className="mono" style={{ color: 'var(--accent)' }}>{trend.minutes == null ? '--:--' : dur(trend.minutes)}</div>
                    <div className="note">to temp</div>
                  </div>
                  <div>
                    <div className="mono">{trend.eta ? hhmm(trend.eta) : '--:--'}</div>
                    <div className="note">reached by</div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="tiles">
            <div className="tile"><span className="note">Shell</span><b>{h.shellTemp ?? '—'}{u}</b></div>
            <div className="tile"><span className="note">Inside</span><b>{h.insideTemp ?? h.ambientTemp ?? '—'}{u}</b></div>
            <div className="tile"><span className="note">Supply</span><b>{h.voltage ?? '—'} V</b></div>
          </div>
        </div>
      ) : (
        <HeaterPlot range={range} setRange={setRange} hist={hist} marks={events.filter((e) => e.device === 'heater')} unit={u} />
      )}
    </section>
  );
}

function HeaterPlot(p: {
  range: RangeH; setRange: (r: RangeH) => void; unit: string;
  hist: HeaterSample[];
  marks: Array<{ ts: number; label: string }>;
}) {
  const to = Date.now();
  const from = to - Number(p.range) * 60000;
  const pts = p.hist.filter((s) => s.ts >= from - 60000);
  const hasInside = pts.some((s) => s.inside != null);
  return (
    <div className="plot body">
      <div className="plot-bar">
        <Seg<RangeH> label="Time range" className="small" value={p.range} onChange={p.setRange} options={RANGES.map((r) => ({ ...r }))} />
        <button className="small-btn" onClick={() => exportCsv()}>Export CSV</button>
      </div>
      <DualAxisPanel title="Temperatures, power & commands" from={from} to={to} height={210}
        left={{ min: -45, max: 135, ticks: [0, 25, 50, 75, 100], color: 'var(--muted)', label: 'Air ' + p.unit }}
        right={{ min: -330, max: 420, ticks: [0, 100, 200, 300, 400], color: 'var(--c-hot)', label: 'Shell ' + p.unit }}
        leftSeries={[
          { key: 'amb', label: hasInside ? 'Heater sensor' : 'Inside', color: 'var(--c-cold)', width: 2, points: pts.map((s) => [s.ts, s.ambient]) },
          { key: 'tgt', label: 'Target', color: 'var(--c-good)', dashed: true, width: 1.5, step: true, points: pts.map((s) => [s.ts, s.mode === 'thermostat' ? s.target : undefined]) },
          ...(hasInside ? [{ key: 'in', label: 'Inside', color: 'var(--c-good)', width: 3, points: pts.map((s) => [s.ts, s.inside] as [number, number | undefined]) }] : []),
        ]}
        rightSeries={[{ key: 'sh', label: 'Shell', color: 'var(--c-hot)', width: 2, points: pts.map((s) => [s.ts, s.shell]) }]}
        power={{ band: 0.2, color: 'var(--ink)', points: pts.map((s) => [s.ts, s.status === 'heating' ? s.level : 0] as [number, number]) }}
        marks={p.marks} />
      <Axis from={from} to={to} />
    </div>
  );
}
