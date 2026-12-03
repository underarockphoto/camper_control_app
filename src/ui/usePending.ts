import { useEffect, useRef, useState } from 'react';

/**
 * Tracks a command until the device confirms it. `value` is the device's live
 * reading; `run(match, send)` sends the command and stays busy until `match(value)`
 * becomes true, or gives up after `timeoutMs` and flags `failed` for a few seconds.
 */
export function usePending<T>(value: T, timeoutMs = 10000) {
  const [match, setMatch] = useState<((v: T) => boolean) | null>(null);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number>();
  const failTimer = useRef<number>();

  useEffect(() => {
    if (match && match(value)) { clearTimeout(timer.current); setMatch(null); }
  }, [value, match]);
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(failTimer.current); }, []);

  const fail = () => {
    setMatch(null);
    setFailed(true);
    clearTimeout(failTimer.current);
    failTimer.current = window.setTimeout(() => setFailed(false), 3000);
  };

  const run = async (m: (v: T) => boolean, send: () => Promise<unknown>) => {
    if (m(value)) return; // already in that state
    setFailed(false);
    setMatch(() => m);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(fail, timeoutMs);
    try { await send(); } catch { clearTimeout(timer.current); fail(); }
  };

  return { busy: match !== null, failed, run };
}
