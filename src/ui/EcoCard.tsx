import { useState } from 'react';
import { useApp } from '../core/store';
import { useSettings } from '../core/settings';
import { devices, defaultEco } from '../core/devices';
import { deriveEco, dur, hhmm } from '../core/derive';
import { exportCsv } from '../core/logger';
import type { EcoOutput, EcoSample } from '../core/types';
import { CardHead, StaleNote, type View } from './CardHead';
import { Icon, Seg } from './controls';
import { Axis, Panel, RANGES, type RangeH } from './TimePlot';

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
  const [range, setRange] = useState<RangeH>('6');
  const e = slice.state ?? defaultEco();
  const on = slice.conn === 'connected';
  const d = deriveEco(e, cutoff, capacity);
  const soc = Math.round(e.soc);
  const f = FLOW[d.flow];

  const toggle = (port: EcoOutput) => on && devices.eco({ type: 'setOutput', port, on: !e.outputs[port] });

  return (
    <section className={'card' + (on ? '' : ' stale')} aria-label="EcoFlow Delta 2 Max">
      <CardHead name="EcoFlow Delta 2 Max" conn={slice.conn} view={view} onView={setView}
        onTitle={() => (on ? devices.disconnect('ecoflow') : devices.connect('ecoflow'))} />
      <StaleNote {...slice} />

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
              <button key={p} aria-pressed={e.outputs[p]} disabled={!on} onClick={() => toggle(p)}>
                {{ ac: 'AC', dc12: '12 V', usb: 'USB' }[p]} · {e.outputs[p] ? 'On' : 'Off'}
              </button>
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
  const from = to - Number(p.range) * 3600e3;
  const pts = p.hist.filter((s) => s.ts >= from - 60000);
  const watts = pts.flatMap((s) => [s.inAc + s.inDc, s.outAc + s.outDc12 + s.outUsb]);
  const wMax = Math.max(100, Math.ceil((Math.max(0, ...watts) * 1.15) / 50) * 50);
  return (
    <div className="plot body">
      <div className="plot-bar">
        <Seg<RangeH> label="Time range" className="small" value={p.range} onChange={p.setRange} options={RANGES.map((r) => ({ ...r }))} />
        <button className="small-btn" onClick={() => exportCsv()}>Export CSV</button>
      </div>
      <Panel title="Battery %" from={from} to={to} min={0} max={100} height={130}
        refLines={[{ value: p.cutoff, color: 'var(--ink)' }]} series={[
          { key: 'soc', label: 'Battery', color: 'var(--accent)', area: true, width: 3, points: pts.map((s) => [s.ts, s.soc]) },
        ]} />
      <Panel title="Watts" from={from} to={to} min={0} max={wMax} height={140} series={[
        { key: 'in', label: 'In', color: 'var(--ok)', width: 3, points: pts.map((s) => [s.ts, s.inAc + s.inDc]) },
        { key: 'out', label: 'Out', color: 'var(--accent)', width: 3, points: pts.map((s) => [s.ts, s.outAc + s.outDc12 + s.outUsb]) },
      ]} />
      <Axis from={from} to={to} />
    </div>
  );
}
