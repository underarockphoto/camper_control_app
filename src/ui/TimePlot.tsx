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

export function Panel(p: {
  title: string; series: Series[]; from: number; to: number; min: number; max: number;
  height: number; marks?: Mark[]; refLines?: Array<{ value: number; color: string }>;
}) {
  const x = (ts: number) => ((ts - p.from) / (p.to - p.from)) * 1000;
  const y = (v: number) => 100 - ((v - p.min) / (p.max - p.min)) * 100;
  const path = (s: Series) => {
    let d = '';
    let prevY: number | null = null;
    let started = false;
    for (const [ts, v] of s.points) {
      if (v == null || ts < p.from) { started = false; continue; }
      const X = x(ts).toFixed(1);
      const Y = Math.max(-2, Math.min(102, y(v))).toFixed(1);
      if (!started) { d += `M${X} ${Y}`; started = true; }
      else if (s.step && prevY != null) d += ` H${X} V${Y}`;
      else d += ` L${X} ${Y}`;
      prevY = Number(Y);
    }
    return d;
  };
  const last = (s: Series) => [...s.points].reverse().find(([, v]) => v != null)?.[1];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div className="panel-h">
        <b>{p.title}</b>
        <span className="legend">
          {p.series.filter((s) => !s.key.startsWith('_')).map((s) => (
            <span key={s.key}>
              <i className={s.dashed ? 'dashed' : ''} style={s.dashed ? { borderColor: s.color } : { background: s.color }} />
              {s.label}{last(s) != null ? ' ' + fmt(last(s)!) : ''}
            </span>
          ))}
        </span>
      </div>
      <div className="chart" style={{ height: p.height }}>
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 25H1000M0 50H1000M0 75H1000" stroke="var(--tile)" strokeWidth="1" vectorEffect="non-scaling-stroke" fill="none" />
          {p.refLines?.map((r, i) => (
            <path key={i} d={`M0 ${y(r.value)}H1000`} stroke={r.color} strokeWidth="1.5" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />
          ))}
          {p.marks?.filter((m) => m.ts >= p.from).map((m, i) => (
            <path key={i} d={`M${x(m.ts)} 0V100`} stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          ))}
          {p.series.map((s) => {
            const d = path(s);
            if (!d) return null;
            return (
              <g key={s.key}>
                {s.area && <path d={d + ` L${x(s.points.at(-1)![0])} 100 L${x(Math.max(p.from, s.points[0][0]))} 100 Z`} fill={s.color} fillOpacity="0.12" />}
                <path d={d} stroke={s.color} strokeWidth={s.width ?? 2.5} fill="none" vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round" strokeDasharray={s.dashed ? '6 5' : undefined} />
              </g>
            );
          })}
        </svg>
        {p.marks?.filter((m) => m.ts >= p.from).slice(-6).map((m, i) => (
          <span key={i} className="mark" style={{ left: `${(x(m.ts) / 10).toFixed(2)}%` }}>{m.label}</span>
        ))}
      </div>
    </div>
  );
}

const fmt = (v: number) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toString();

export function Axis({ from, to }: { from: number; to: number }) {
  const ticks = Array.from({ length: 5 }, (_, i) => from + ((to - from) * i) / 4);
  return <div className="axis mono">{ticks.map((t) => <span key={t}>{hhmm(new Date(t))}</span>)}</div>;
}

export const RANGES = [
  { value: '1', label: '1 h' },
  { value: '6', label: '6 h' },
  { value: '24', label: '24 h' },
] as const;
export type RangeH = (typeof RANGES)[number]['value'];
