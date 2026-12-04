import { useState } from 'react';
import { useApp } from '../core/store';
import { useSettings } from '../core/settings';
import { devices, defaultEco } from '../core/devices';
import { deriveEco, dur, hhmm } from '../core/derive';
import { exportCsv } from '../core/logger';
import type { EcoOutput, EcoSample } from '../core/types';
import { CardHead, StaleNote, type View } from './CardHead';
import { Icon, Seg } from './controls';
import { Axis, DualAxisPanel, RANGES, type RangeH } from './TimePlot';
import { usePending } from './usePending';
import { SeqPanel } from './SeqPanel';

const FLOW = {
  draining: { icon: Icon.down, text: 'Draining' },
  charging: { icon: Icon.up, text: 'Charging' },
  passthrough: { icon: Icon.plug, text: 'Pass-through' },
  idle: { icon: Icon.plug, text: 'Idle' },
};

export function EcoCard() {
  const slice = useApp((s) => s.eco);
  const hist = useApp((s) => s.ecoHist);
  const cutoff = useSettings((s) => s.cutoffSoc);
  const capacity = useSettings((s) => s.capacityWh);
  const [view, setView] = useState<View>('dash');
  const [range, setRange] = useState<RangeH>('360');
  const e = slice.state ?? defaultEco();
  const on = slice.conn === 'connected';
  const d = deriveEco(e, cutoff, capacity);
  const soc = Math.round(e.soc);
  const f = FLOW[d.flow];

  return (
    <section className={'card' + (on ? '' : ' stale')} aria-label="EcoFlow Delta 2 Max">
      <CardHead name="EcoFlow Delta 2 Max" conn={slice.conn} view={view} onView={setView}
        onTitle={() => (on ? devices.disconnect('ecoflow') : devices.connect('ecoflow'))} />
      <StaleNote {...slice} />
      <SeqPanel device="ecoflow" />

      {view === 'dash' ? (
        <div className="body">
          <div className="soc-row">
            <div className="big">{slice.state ? soc : '—'}<small>%</small></div>
            {d.flow === 'passthrough' ? (
              <div className="muted" style={{ fontSize: 17, paddingBottom: 8 }}>Full · holding on shore power</div>
            ) : (
              <div className="time-pair">
                <div style={{ textAlign: 'right' }}>
                  <div className="mono" style={{ color: 'var(--accent)' }}>{d.minutes == null ? '--:--' : dur(d.minutes)}</div>
                  <div className="note">{d.flow === 'charging' ? 'to full' : 'remaining'}</div>
                </div>
                <div className="vr" />
                <div style={{ textAlign: 'right' }}>
                  <div className="mono">{d.eta ? hhmm(d.eta) : '--:--'}</div>
                  <div className="note">{d.flow === 'charging' ? 'full by' : 'hits cutoff'}</div>
                </div>
              </div>
            )}
          </div>

          <div>
            <div className="socbar" role="meter" aria-label="Battery" aria-valuenow={soc} aria-valuemin={0} aria-valuemax={100}>
              <div className="mask" style={{ width: `${100 - Math.max(0, Math.min(100, e.soc))}%` }} />
            </div>
            <div className="cutoff">
              <i style={{ left: `${cutoff}%` }} />
              <span style={{ left: `${cutoff}%` }}>Auto-cutoff {cutoff}%</span>
            </div>
          </div>

          <div className={'flow ' + d.flow}>
            {f.icon}
            <b>{f.text}</b>
            <span style={{ marginLeft: 'auto' }}>
              {d.flow === 'passthrough' ? 'Shore power running loads' : `${d.net > 0 ? '+' : d.net < 0 ? '−' : ''}${Math.abs(d.net)} W net`}
            </span>
          </div>

          <div className="io">
            <div>
              <div className="tot"><span>In</span><b>{d.inTotal} W</b></div>
              <div className="row"><span className="muted">120 V AC</span><span>{e.inWatts.ac} W</span></div>
              <div className="row"><span className="muted">12 V / Solar</span><span>{e.inWatts.dc} W</span></div>
            </div>
            <div>
              <div className="tot"><span>Out</span><b>{d.outTotal} W</b></div>
              <div className="row"><span className="muted">AC</span><span>{e.outWatts.ac} W</span></div>
              <div className="row"><span className="muted">12 V</span><span>{e.outWatts.dc12} W</span></div>
              <div className="row"><span className="muted">USB</span><span>{e.outWatts.usb} W</span></div>
            </div>
          </div>

          <div className="outs">
            {(['ac', 'dc12', 'usb'] as const).map((p) => (
              <OutputButton key={p} port={p} on={e.outputs[p]} enabled={on} />
            ))}
          </div>
        </div>
      ) : (
        <EcoPlot hist={hist} range={range} setRange={setRange} cutoff={cutoff} />
      )}
    </section>
  );
}

function EcoPlot(p: { hist: EcoSample[]; range: RangeH; setRange: (r: RangeH) => void; cutoff: number }) {
  const to = Date.now();
  const from = to - Number(p.range) * 60000;
  const pts = p.hist.filter((s) => s.ts >= from - 60000);
  return (
    <div className="plot body">
      <div className="plot-bar">
        <Seg<RangeH> label="Time range" className="small" value={p.range} onChange={p.setRange} options={RANGES.map((r) => ({ ...r }))} />
        <button className="small-btn" onClick={() => exportCsv()}>Export CSV</button>
      </div>
      <DualAxisPanel title="Battery & power" from={from} to={to} height={300}
        left={{ min: 0, max: 100, ticks: [0, 25, 50, 75, 100], color: 'var(--c-batt)', label: 'Battery %' }}
        right={{ min: 1, max: 3000, log: true, ticks: [1, 10, 100, 1000], color: 'var(--muted)', label: 'Watts (log)', tickLabel: (v) => (v >= 1000 ? v / 1000 + 'k' : String(v)) }}
        refLines={[{ value: p.cutoff, color: 'var(--ink)', label: `Cutoff ${p.cutoff}%` }]}
        leftSeries={[{ key: 'soc', label: 'Battery %', color: 'var(--c-batt)', area: true, width: 3, points: pts.map((s) => [s.ts, s.soc]) }]}
        rightSeries={[
          { key: 'in', label: 'In', color: 'var(--c-good)', width: 2.5, points: pts.map((s) => [s.ts, s.inAc + s.inDc]) },
          { key: 'ac', label: 'AC out', color: 'var(--c-out1)', width: 2, points: pts.map((s) => [s.ts, s.outAc]) },
          { key: 'dc', label: '12 V out', color: 'var(--c-out2)', width: 2, points: pts.map((s) => [s.ts, s.outDc12]) },
          { key: 'usb', label: 'USB out', color: 'var(--c-out3)', width: 2, dashed: true, points: pts.map((s) => [s.ts, s.outUsb]) },
        ]} />
      <Axis from={from} to={to} />
    </div>
  );
}

const PORT_LABEL = { ac: 'AC', dc12: '12 V', usb: 'USB' } as const;

function OutputButton({ port, on, enabled }: { port: EcoOutput; on: boolean; enabled: boolean }) {
  const pending = usePending(on);
  const failed = pending.failed;
  const run = pending.run;
  // While an auto sequence runs, it owns the outputs: show its step here and block taps.
  const seqRunning = useApp((s) => !!s.seq?.running);
  const seqActive = useApp((s) => !!s.seq?.running && s.seq.steps.some((x) => x.id === port && x.state === 'active'));
  const seqWantOn = useApp((s) => s.seq?.kind === 'startup');
  const busy = pending.busy || seqActive;
  const want = seqActive ? seqWantOn : !on;
  return (
    <button aria-pressed={on} aria-busy={busy} disabled={!enabled || busy || seqRunning} className={busy ? 'busy' : failed ? 'failed' : ''}
      onClick={() => run((v) => v === want, () => devices.eco({ type: 'setOutput', port, on: want }))}>
      {busy && <span className="spin" aria-hidden="true" />}
      {PORT_LABEL[port]} · {busy ? (want ? 'Turning on…' : 'Turning off…') : failed ? 'No response' : on ? 'On' : 'Off'}
    </button>
  );
}
