// Lightweight SVG time-series panels sharing one time axis.
import { hhmm } from '../core/derive';

export interface Series {
  key: string;
  label: string;
  color: string;
  points: Array<[number, number | undefined]>; // [ts, value]
  dashed?: boolean;
  step?: boolean;
  area?: boolean;
  width?: number;
}

export interface Mark { ts: number; label: string }

export function Axis({ from, to }: { from: number; to: number }) {
  const ticks = Array.from({ length: 5 }, (_, i) => from + ((to - from) * i) / 4);
  const secs = to - from < 15 * 60000;
  const fmt = (t: number) => {
    const d = new Date(t);
    return secs ? hhmm(d) + ':' + String(d.getSeconds()).padStart(2, '0') : hhmm(d);
  };
  return <div className="axis mono">{ticks.map((t) => <span key={t}>{fmt(t)}</span>)}</div>;
}

export const RANGES = [
  { value: '5', label: '5 m' },
  { value: '30', label: '30 m' },
  { value: '60', label: '1 h' },
  { value: '360', label: '6 h' },
  { value: '1440', label: '24 h' },
] as const;
/** Plot range in minutes. */
export type RangeH = (typeof RANGES)[number]['value'];

// ── Combined heater chart: two temperature axes + unlabeled power band ─────────
export interface AxisSpec { min: number; max: number; ticks: number[]; color: string; label: string; log?: boolean; tickLabel?: (v: number) => string }

export function DualAxisPanel(p: {
  from: number; to: number; height: number; title: string;
  refLines?: Array<{ value: number; color: string; label?: string }>;
  left: AxisSpec; right: AxisSpec;
  leftSeries: Series[]; rightSeries: Series[];
  /** Power level 0–10 drawn in a bottom band with no axis; numbers sit on the line. */
  power?: { points: Array<[number, number]>; color: string; band: number };
  marks?: Mark[];
}) {
  const span = p.to - p.from;
  const x = (ts: number) => ((ts - p.from) / span) * 1000;
  const yOf = (a: AxisSpec) => (v: number) => a.log
    ? 100 - ((Math.log10(Math.max(a.min, v)) - Math.log10(a.min)) / (Math.log10(a.max) - Math.log10(a.min))) * 100
    : 100 - ((v - a.min) / (a.max - a.min)) * 100;
  const yL = yOf(p.left), yR = yOf(p.right);
  const bandTop = 100 - (p.power?.band ?? 0) * 100;
  const yP = (v: number) => 100 - (v / 10.5) * (100 - bandTop);

  const path = (pts: Array<[number, number | undefined]>, y: (v: number) => number, step = false) => {
    let d = '', started = false;
    for (const [ts, v] of pts) {
      if (v == null || ts < p.from) { started = false; continue; }
      const X = x(ts).toFixed(1), Y = Math.max(-2, Math.min(102, y(v))).toFixed(1);
      d += !started ? `M${X} ${Y}` : step ? ` H${X} V${Y}` : ` L${X} ${Y}`;
      started = true;
    }
    return d;
  };

  // Label each plateau of the power line (ignoring brief blips), thinned so labels don't collide.
  const powerLabels: Array<{ ts: number; v: number }> = [];
  if (p.power) {
    const segs: Array<{ start: number; end: number; v: number }> = [];
    for (const [ts, v] of p.power.points) {
      if (ts < p.from) continue;
      const cur = segs.at(-1);
      if (cur && cur.v === v) cur.end = ts;
      else segs.push({ start: ts, end: ts, v });
    }
    segs.forEach((g, i) => {
      const long = (g.end - g.start) / span >= 0.03 || i === segs.length - 1;
      const prev = powerLabels.at(-1);
      if (long && (!prev || (prev.v !== g.v && ((g.start - prev.ts) / span > 0.06 || Math.abs(prev.v - g.v) >= 3)))) powerLabels.push({ ts: g.start, v: g.v });
    });
  }
  const last = (s: Series) => [...s.points].reverse().find(([ts, v]) => v != null && ts >= p.from)?.[1];
  // Label + current value at the right end of each line, nudged apart so they never overlap.
  const ends = [
    ...p.leftSeries.map((s) => ({ s, y: yL })),
    ...p.rightSeries.map((s) => ({ s, y: yR })),
  ].flatMap(({ s, y }) => {
    const v = last(s);
    return v == null ? [] : [{ key: s.key, text: `${s.label} ${Math.round(v)}`, color: s.color, px: (y(v) / 100) * p.height }];
  }).sort((a, b) => a.px - b.px);
  const GAP = 15;
  for (let i = 1; i < ends.length; i++) if (ends[i].px - ends[i - 1].px < GAP) ends[i].px = ends[i - 1].px + GAP;
  const over = ends.length ? ends[ends.length - 1].px - (p.height - 2) : 0;
  if (over > 0) for (let i = ends.length - 1; i >= 0; i--) {
    ends[i].px -= over;
    if (i > 0 && ends[i].px - ends[i - 1].px < GAP) ends[i - 1].px = ends[i].px - GAP;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div className="panel-h">
        <b>{p.title}</b>
      </div>
      <div className="axis-titles">
        <span style={{ color: p.left.color }}>{p.left.label}</span>
        <span style={{ color: p.right.color }}>{p.right.label}</span>
      </div>
      <div className="dual">
        <div className="yaxis left" style={{ color: p.left.color }}>
          {p.left.ticks.map((t) => <span key={t} style={{ top: `${yL(t)}%` }}>{p.left.tickLabel?.(t) ?? t}</span>)}
        </div>
        <div className="chart" style={{ height: p.height, flex: 1 }}>
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
            {p.left.ticks.map((t) => <path key={t} d={`M0 ${yL(t)}H1000`} stroke="var(--tile)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
            {p.refLines?.map((r, i) => <path key={'r' + i} d={`M0 ${yL(r.value)}H1000`} stroke={r.color} strokeWidth="1.5" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />)}
            {p.leftSeries.filter((s) => s.area).map((s) => {
              const d = path(s.points, yL);
              const pts = s.points.filter(([ts, v]) => v != null && ts >= p.from);
              return d && pts.length ? <path key={'a' + s.key} d={`${d} L${x(pts.at(-1)![0])} 100 L${x(pts[0][0])} 100 Z`} fill={s.color} fillOpacity="0.05" /> : null;
            })}
            {p.power && <rect x="0" y={bandTop} width="1000" height={100 - bandTop} fill="var(--seg)" opacity="0.7" />}
            {p.marks?.filter((m) => m.ts >= p.from).map((m, i) => (
              <path key={i} d={`M${x(m.ts)} 0V100`} stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
            ))}
            {p.power && <path d={path(p.power.points, yP, true)} stroke={p.power.color} strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />}
            {p.rightSeries.map((s) => <path key={s.key} d={path(s.points, yR, s.step)} stroke={s.color} strokeWidth={s.width ?? 2.5} fill="none" vectorEffect="non-scaling-stroke" strokeDasharray={s.dashed ? '6 5' : undefined} />)}
            {p.leftSeries.map((s) => <path key={s.key} d={path(s.points, yL, s.step)} stroke={s.color} strokeWidth={s.width ?? 2.5} fill="none" vectorEffect="non-scaling-stroke" strokeDasharray={s.dashed ? '6 5' : undefined} />)}
          </svg>
          {ends.map((e) => (
            <span key={'e' + e.key} className="endlabel" style={{ top: e.px, color: e.color }}>{e.text}</span>
          ))}
          {p.refLines?.filter((r) => r.label).map((r, i) => (
            <span key={'rl' + i} className="plabel" style={{ left: '0.5%', top: `${yL(r.value)}%`, color: r.color }}>{r.label}</span>
          ))}
          {powerLabels.map((l, i) => (
            <span key={i} className="plabel" style={{ left: `${x(l.ts) / 10}%`, top: `${yP(l.v)}%` }}>{l.v}</span>
          ))}
          {p.marks?.filter((m) => m.ts >= p.from).slice(-6).map((m, i) => (
            <span key={'m' + i} className="mark top" style={{ left: `${(x(m.ts) / 10).toFixed(2)}%` }}>{m.label}</span>
          ))}
        </div>
        <div className="yaxis right" style={{ color: p.right.color }}>
          {p.right.ticks.map((t) => <span key={t} style={{ top: `${yR(t)}%` }}>{p.right.tickLabel?.(t) ?? t}</span>)}
        </div>
      </div>
    </div>
  );
}
