import type { ReactNode } from 'react';

export function Seg<T extends string>(p: {
  value: T; options: Array<{ value: T; label: ReactNode; aria?: string }>;
  onChange: (v: T) => void; label: string; className?: string;
}) {
  return (
    <div role="group" aria-label={p.label} className={'seg ' + (p.className ?? '')}>
      {p.options.map((o) => (
        <button key={o.value} aria-label={o.aria} aria-pressed={o.value === p.value} onClick={() => p.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch(p: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className="switch" aria-label={p.label} aria-pressed={p.on} onClick={() => p.onChange(!p.on)} />;
}

export function Stepper(p: { value: ReactNode; onMinus: () => void; onPlus: () => void; label: string }) {
  return (
    <div className="stepper">
      <button aria-label={'Lower ' + p.label} onClick={p.onMinus}>−</button>
      <span className="mono">{p.value}</span>
      <button aria-label={'Raise ' + p.label} onClick={p.onPlus}>+</button>
    </div>
  );
}

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
export const Icon = {
  sun: <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>,
  moon: <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" {...S}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>,
  bed: <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" {...S}><path d="M3 18h18M5 18v-5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5M7 11V8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v3" /><path d="M15 3h3l-3 3h3" /></svg>,
  alarm: <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" {...S}><circle cx="12" cy="13" r="7" /><path d="M12 10v3l2 2M5 3L2 6M19 3l3 3" /></svg>,
  gear: <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>,
  grid: <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" {...S}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>,
  chart: <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" {...S}><path d="M3 3v18h18" /><path d="M7 15l4-5 3 3 5-7" /></svg>,
  down: <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" {...S} strokeWidth={2.5}><path d="M12 5v14M5 12l7 7 7-7" /></svg>,
  up: <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" {...S} strokeWidth={2.5}><path d="M12 19V5M5 12l7-7 7 7" /></svg>,
  plug: <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" {...S}><path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4" /></svg>,
  thermo: <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" {...S}><path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z" /><path d="M12 9v7" /></svg>,
  back: <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" {...S} strokeWidth={2.2}><path d="M15 18l-6-6 6-6" /></svg>,
};
