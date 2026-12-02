import type { ReactNode } from 'react';
import type { ConnStatus } from '../core/types';
import { Icon, Seg } from './controls';
import { hhmm } from '../core/derive';

export type View = 'dash' | 'plot';

export function CardHead(p: {
  name: string; conn: ConnStatus; onTitle: () => void; right?: ReactNode;
  view: View; onView: (v: View) => void;
}) {
  const on = p.conn === 'connected';
  const busy = p.conn === 'connecting';
  return (
    <div className="card-head">
      <h2>
        <button className={'title-btn' + (on ? '' : ' off')} onClick={p.onTitle}
          aria-label={on ? `${p.name} connected. Tap to disconnect` : `Connect ${p.name}`}>
          <span className={'dot' + (on ? ' on' : busy ? ' busy' : '')} />
          {p.name}
          {!on && <span className="connect-tag">{busy ? 'Connecting…' : 'Tap to connect'}</span>}
        </button>
      </h2>
      <div className="head-right">
        {p.right}
        <Seg label={`${p.name} view`} value={p.view} onChange={p.onView} options={[
          { value: 'dash', label: Icon.grid, aria: 'Dashboard' },
          { value: 'plot', label: Icon.chart, aria: 'Time plot' },
        ]} />
      </div>
    </div>
  );
}

export function StaleNote({ conn, lastSeen, error, transport }: { conn: ConnStatus; lastSeen: number | null; error?: string; transport: string }) {
  if (conn === 'connected') return null;
  if (error) return <div className="err">{error}</div>;
  if (lastSeen) return <div className="note">Not connected · last seen {hhmm(new Date(lastSeen))} · readings below are stale</div>;
  return <div className="note">Not connected{transport ? ` (${transport})` : ''}. Tap the title to connect.</div>;
}
