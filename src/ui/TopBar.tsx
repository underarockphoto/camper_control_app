import { useEffect, useState } from 'react';
import { hhmm } from '../core/derive';
import { setTheme, useTheme, type Theme } from '../core/theme';
import { setSetting, useSettings } from '../core/settings';
import { Icon, Seg, Switch } from './controls';
import { appConfig } from '../config';
export function TopBar({ onSettings }: { onSettings: () => void }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(t);
  }, []);
  const theme = useTheme();
  const alarmOn = useSettings((s) => s.alarmOn);
  const alarmTime = useSettings((s) => s.alarmTime);
  const [editAlarm, setEditAlarm] = useState(false);
 const Clock = ()=>{
  return(
  <div className="clock">
          <span className="mono">{hhmm(now)}</span>
          <span className="muted" style={{ fontSize: 15 }}>
            {now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
          </span>
        </div>
  )
 }
 const SetAlarmButton = ()=>{
  return(
<button className={'pill' + (alarmOn ? ' on' : '')} onClick={() => setEditAlarm(true)}
          aria-label={alarmOn ? `Alarm set for ${alarmTime}. Change alarm` : 'Set alarm'}>
          {Icon.alarm}
          <span className={alarmOn ? 'mono' : ''}>{alarmOn ? alarmTime : 'Set alarm'}</span>
        </button>
  )
 }
 const SettingsButton = ()=>{
  return( <button className="round" aria-label="Settings" onClick={onSettings}>{Icon.gear}</button>)
 }
 const ThemeToggles = ()=>{
  return(
    <Seg<Theme> label="Display mode" className="round-seg" value={theme} onChange={setTheme} options={[
          { value: 'light', label: Icon.sun, aria: 'Light mode' },
          { value: 'dark', label: Icon.moon, aria: 'Dark mode' },
          { value: 'night', label: Icon.bed, aria: 'Night mode' },
        ]} />
  )
 }
  return (
    <header className="top">
      <div className="top-left">
        <h1>{appConfig.name}</h1>
        <div className="vr" />
        <Clock/>
      </div>
      <div className="top-right">
        <SetAlarmButton/>
        <ThemeToggles/>
        <SettingsButton/>
      </div>
      {editAlarm && <AlarmDialog onClose={() => setEditAlarm(false)} />}
    </header>
  );
}

function AlarmDialog({ onClose }: { onClose: () => void }) {
  const on = useSettings((s) => s.alarmOn);
  const time = useSettings((s) => s.alarmTime);
  const [t, setT] = useState(time);
  const [enabled, setEnabled] = useState<boolean>(true);
  const save = () => { setSetting('alarmTime', t); setSetting('alarmOn', enabled); onClose(); };
  return (
    <div className="scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Alarm" onClick={(e) => e.stopPropagation()}>
        <h2>Alarm</h2>
        <div className="srow">
          <label className="lbl" htmlFor="alarm-t">Wake at</label>
          <input id="alarm-t" className="field time" type="time" value={t} onChange={(e) => setT(e.target.value)} />
        </div>
        <div className="srow">
          <span className="lbl">Alarm on</span>
          <Switch on={enabled} onChange={setEnabled} label="Alarm on" />
        </div>
        <p className="note" style={{ margin: 0 }}>Keep this page open and the iPad awake — a web page can only ring while it's on screen.</p>
        <div className="actions">
          {on && <button className="small-btn" onClick={() => { setSetting('alarmOn', false); onClose(); }}>Turn off</button>}
          <button className="small-btn" onClick={onClose}>Cancel</button>
          <button className="small-btn" style={{ background: 'var(--strong)', color: 'var(--strong-ink)', borderColor: 'transparent' }} onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
}
