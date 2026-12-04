// Shows the auto start-up / shut-down progress inside a device card.
// Each card lists only its own steps; both share the title and Cancel.
import { useEffect, useState } from 'react';
import { useApp } from '../core/store';
import { hhmm } from '../core/derive';
import { sequence, type SeqKind, type SeqStep, type StepDevice } from '../core/sequence';

const MARK: Record<SeqStep['state'], string> = { pending: '○', active: '', done: '✓', skipped: '–', failed: '✕' };

export function SeqPanel({ device }: { device: StepDevice }) {
  const seq = useApp((s) => s.seq);
  // Finished runs fade out on their own after a while (errors stay until dismissed).
  const [, force] = useState(0);
  useEffect(() => {
    if (!seq || seq.running || seq.error) return;
    const t = setTimeout(() => { sequence.dismiss(); force((n) => n + 1); }, 60_000);
    return () => clearTimeout(t);
  }, [seq]);
  if (!seq) return null;

  const mine = seq.steps.filter((s) => s.device === device);
  const verb = seq.kind === 'shutdown' ? 'Shut down' : 'Start up';
  const title = seq.running
    ? (seq.kind === 'shutdown' ? 'Shutting down…' : 'Starting up…')
    : seq.error ? `${verb} stopped` : `${verb} complete`;

  return (
    <div className={'seq' + (seq.running ? ' running' : seq.error ? ' failed' : ' done')} role="status" aria-live="polite">
      <div className="seq-head">
        <b>{seq.running && <span className="spin small" aria-hidden="true" />}{title}</b>
        <span className="note">{seq.trigger} · {hhmm(new Date(seq.startedAt))}</span>
        {seq.running
          ? <button className="small-btn" onClick={() => sequence.cancel()}>Cancel</button>
          : <button className="small-btn" onClick={() => sequence.dismiss()}>Dismiss</button>}
      </div>
      <ol className="seq-steps">
        {mine.map((s) => (
          <li key={s.id} className={s.state}>
            <span className="mark" aria-hidden="true">{s.state === 'active' ? <span className="spin small" /> : MARK[s.state]}</span>
            <span>{s.label}</span>
            {s.detail && <span className="note">{s.detail}</span>}
          </li>
        ))}
      </ol>
      {seq.error && !seq.running && <div className="note seq-err">{seq.error}</div>}
    </div>
  );
}

/** "Start up" / "Shut down" buttons with a confirm step. */
export function SeqButtons() {
  const running = useApp((s) => !!s.seq?.running);
  const [ask, setAsk] = useState<SeqKind | null>(null);
  return (
    <>
      <button className="pill" disabled={running} onClick={() => setAsk('startup')}>Start up</button>
      <button className="pill" disabled={running} onClick={() => setAsk('shutdown')}>Shut down</button>
      {ask && (
        <div className="scrim" onClick={() => setAsk(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={ask === 'startup' ? 'Start up' : 'Shut down'} onClick={(e) => e.stopPropagation()}>
            <h2>{ask === 'startup' ? 'Start up?' : 'Shut down?'}</h2>
            <p className="note" style={{ margin: 0, fontSize: 15 }}>
              {ask === 'startup'
                ? 'Turns on USB, 12 V and AC, connects the heater, then starts it.'
                : 'Turns the heater off and waits for its cool-down to finish, then turns off AC, 12 V and USB. Bluetooth stays connected.'}
            </p>
            <div className="actions">
              <button className="small-btn" onClick={() => setAsk(null)}>Cancel</button>
              <button className="small-btn" style={{ background: 'var(--strong)', color: 'var(--strong-ink)', borderColor: 'transparent' }}
                onClick={() => { sequence.start(ask, 'button'); setAsk(null); }}>
                {ask === 'startup' ? 'Start up' : 'Shut down'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
