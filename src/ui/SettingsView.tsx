import { useEffect, useState, type ReactNode } from 'react';
import { setSetting, useSettings, type AlarmSound } from '../core/settings';
import { useApp } from '../core/store';
import { devices } from '../core/devices';
import { clearLog, exportCsv, logSizeEstimate } from '../core/logger';
import { previewSound } from '../core/alarm';
import { bleLines, onBleLog } from '../adapters/bleLog';
import { hhmm } from '../core/derive';
import type { HeaterMode, TempUnit } from '../core/types';
import { Icon, Seg, Stepper, Switch } from './controls';

function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="srow">
      <div><div className="lbl">{label}</div>{hint && <div className="hint">{hint}</div>}</div>
      <div className="row-ctl">{children}</div>
    </div>
  );
}

export function SettingsView({ onDone }: { onDone: () => void }) {
  const s = useSettings((x) => x);
  const heater = useApp((x) => x.heater);
  const eco = useApp((x) => x.eco);
  const [size, setSize] = useState('—');
  const [log, setLog] = useState(bleLines());
  const [uploadMsg, setUploadMsg] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => { logSizeEstimate().then(setSize); }, []);
  useEffect(() => onBleLog(() => setLog(bleLines())), []);

  const lastUp = devices.lastUpload;
  const connText = (c: { transport: string; conn: string; lastSeen: number | null }) => `${c.transport || '—'} · ${c.conn}${c.lastSeen ? ' · seen ' + hhmm(new Date(c.lastSeen)) : ''}`;

  return (
    <div className="app">
      <header className="top">
        <button className="pill" onClick={onDone}>{Icon.back} Done</button>
        <h1 style={{ margin: 0, fontSize: 28 }}>Settings</h1>
        <div style={{ width: 96 }} />
      </header>

      <div className="settings-grid">
        <div className="col">
          <section className="group">
            <h2>Display</h2>
            <Row label="Mode follows time" hint="Applied when the app opens"><Switch on={s.modeFollowsTime} onChange={(v) => setSetting('modeFollowsTime', v)} label="Mode follows time" /></Row>
            <Row label="Dark mode from"><input className="field time" type="time" value={s.darkFrom} onChange={(e) => setSetting('darkFrom', e.target.value)} /></Row>
            <Row label="Night mode from"><input className="field time" type="time" value={s.nightFrom} onChange={(e) => setSetting('nightFrom', e.target.value)} /></Row>
            <Row label="Light mode from"><input className="field time" type="time" value={s.lightFrom} onChange={(e) => setSetting('lightFrom', e.target.value)} /></Row>
          </section>

          <section className="group">
            <h2>Heater</h2>
            <Row label="Temperature units">
              <Seg<TempUnit> label="Temperature units" className="small" value={s.unit} onChange={(u) => {
                setSetting('unit', u);
                if (heater.conn === 'connected') devices.heater({ type: 'setUnit', unit: u });
              }} options={[{ value: 'F', label: '°F' }, { value: 'C', label: '°C' }]} />
            </Row>
            <Row label="Inside temperature correction" hint={s.insideOffset
              ? `Heater sensor ${s.insideOffset > 0 ? '+' : '−'}${Math.abs(s.insideOffset)}°${s.unit} · thermostat target shifts too`
              : 'Set from a thermometer in the camper'}>
              <Stepper label="inside temperature correction" value={(s.insideOffset > 0 ? '+' : '') + s.insideOffset + '°'}
                onMinus={() => setSetting('insideOffset', Math.max(-15, s.insideOffset - 1))}
                onPlus={() => setSetting('insideOffset', Math.min(15, s.insideOffset + 1))} />
            </Row>
            <Row label="Default mode">
              <Seg<HeaterMode> label="Default heater mode" className="small" value={s.defaultMode} onChange={(m) => setSetting('defaultMode', m)}
                options={[{ value: 'thermostat', label: 'Thermostat' }, { value: 'level', label: 'Level' }]} />
            </Row>
            <Row label="High-altitude mode"
              hint={heater.conn !== 'connected' ? 'Connect the heater to change'
                : heater.state?.highAltitude == null ? 'Waiting for the heater…'
                : 'Only needed above about 5,000 ft'}>
              <Switch on={!!heater.state?.highAltitude} label="High-altitude mode" onChange={(v) => {
                // The heater only has a toggle, so send it only when the state actually differs.
                if (heater.conn === 'connected' && heater.state?.highAltitude != null && v !== heater.state.highAltitude)
                  devices.heater({ type: 'toggleHighAltitude' });
              }} />
            </Row>
          </section>

          <section className="group">
            <h2>Auto start-up &amp; shut-down</h2>
            <p className="note" style={{ margin: '0 0 4px' }}>Scheduled and low-battery runs only happen while this page is open and the iPad is awake.</p>
            <Row label="Shut down at" hint="Heater off and cooled, then AC, 12 V, USB off">
              <input className="field time" type="time" value={s.autoShutdownAt} onChange={(e) => setSetting('autoShutdownAt', e.target.value)} />
              <Switch on={s.autoShutdownOn} onChange={(v) => setSetting('autoShutdownOn', v)} label="Scheduled shut-down" />
            </Row>
            <Row label="Start up at" hint="USB, 12 V, AC on, then heater on">
              <input className="field time" type="time" value={s.autoStartupAt} onChange={(e) => setSetting('autoStartupAt', e.target.value)} />
              <Switch on={s.autoStartupOn} onChange={(v) => setSetting('autoStartupOn', v)} label="Scheduled start-up" />
            </Row>
            <Row label="Low-battery shut-down" hint={`Kept above the ${s.cutoffSoc}% auto-cutoff so the heater can finish cooling down`}>
              <Stepper label="low-battery shut-down" value={s.lowBattSoc + '%'}
                onMinus={() => setSetting('lowBattSoc', Math.max(s.cutoffSoc + 3, s.lowBattSoc - 1))}
                onPlus={() => setSetting('lowBattSoc', Math.min(60, s.lowBattSoc + 1))} />
              <Switch on={s.lowBattShutdownOn} onChange={(v) => setSetting('lowBattShutdownOn', v)} label="Low-battery shut-down" />
            </Row>
          </section>

          <section className="group">
            <h2>EcoFlow</h2>
            <Row label="Auto-cutoff" hint="Used for the cutoff time">
              <Stepper label="auto-cutoff" value={s.cutoffSoc + '%'}
                onMinus={() => setSetting('cutoffSoc', Math.max(0, s.cutoffSoc - 5))}
                onPlus={() => {
                  const c = Math.min(50, s.cutoffSoc + 5);
                  setSetting('cutoffSoc', c);
                  if (s.lowBattSoc < c + 3) setSetting('lowBattSoc', c + 3);
                }} />
            </Row>
            <Row label="Capacity" hint="Delta 2 Max = 2048 Wh, more with extra batteries">
              <Stepper label="capacity" value={s.capacityWh}
                onMinus={() => setSetting('capacityWh', Math.max(256, s.capacityWh - 256))}
                onPlus={() => setSetting('capacityWh', s.capacityWh + 256)} />
            </Row>
            <Row label="Serial number" hint="On the unit's label or in the EcoFlow app (starts R35)">
              <input className="field mono" style={{ width: 210 }} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                value={s.ecoSerial} placeholder="R351…" maxLength={16}
                onChange={(e) => setSetting('ecoSerial', e.target.value.trim().toUpperCase())} />
            </Row>
            <Row label="Account user ID" hint="Stays on this iPad">
              <input className="field" style={{ width: 150 }} type="password" autoComplete="off" value={s.ecoUserId}
                placeholder="Not set" onChange={(e) => setSetting('ecoUserId', e.target.value.trim())} />
            </Row>
          </section>
        </div>

        <div className="col">
          <section className="group">
            <h2>Alarm</h2>
            <Row label="Alarm on"><Switch on={s.alarmOn} onChange={(v) => setSetting('alarmOn', v)} label="Alarm on" /></Row>
            <Row label="Alarm time"><input className="field time" type="time" value={s.alarmTime} onChange={(e) => setSetting('alarmTime', e.target.value)} /></Row>
            <Row label="Sound" hint="Tap to preview">
              <Seg<AlarmSound> label="Alarm sound" className="small" value={s.alarmSound}
                onChange={(v) => { setSetting('alarmSound', v); previewSound(v); }}
                options={[{ value: 'chime', label: 'Chime' }, { value: 'beep', label: 'Beep' }, { value: 'loud', label: 'Loud' }]} />
            </Row>
            <Row label="Flash screen"><Switch on={s.alarmFlash} onChange={(v) => setSetting('alarmFlash', v)} label="Flash screen with alarm" /></Row>
          </section>

          <section className="group">
            <h2>Logging &amp; data</h2>
            <Row label="Log readings"><Switch on={s.logging} onChange={(v) => setSetting('logging', v)} label="Log readings" /></Row>
            <Row label="Sample every">
              <Seg<string> label="Sample interval" className="small" value={String(s.sampleSec)} onChange={(v) => setSetting('sampleSec', Number(v))}
                options={[{ value: '10', label: '10 s' }, { value: '30', label: '30 s' }, { value: '60', label: '60 s' }]} />
            </Row>
            <Row label="Upload to my site" hint={uploadMsg || (lastUp ? `Last upload ${hhmm(new Date(lastUp.at))} · ${lastUp.ok ? lastUp.sent + ' rows' : lastUp.error}` : 'Batches every minute when online')}>
              <Switch on={s.uploadOn} onChange={(v) => setSetting('uploadOn', v)} label="Upload to my site" />
            </Row>
            <div style={{ padding: '4px 0 10px', display: 'flex', gap: 8 }}>
              <input className="field text" style={{ flex: 1 }} type="url" placeholder="https://your-site/api/camper-log" value={s.uploadUrl}
                onChange={(e) => setSetting('uploadUrl', e.target.value.trim())} aria-label="Upload endpoint URL" />
              <button className="small-btn" style={{ flex: 'none', whiteSpace: 'nowrap' }} onClick={async () => {
                const r = await devices.uploadNow();
                setUploadMsg(r ? (r.ok ? `Sent ${r.sent} rows` : 'Failed: ' + r.error) : 'Set a URL first');
              }}>Send now</button>
            </div>
            <Row label="Export log"><button className="small-btn" onClick={() => exportCsv()}>Export CSV</button></Row>
            <Row label="Local log" hint={`${size} on this iPad`}>
              {confirmClear
                ? <button className="small-btn danger" onClick={async () => { await clearLog(); setConfirmClear(false); logSizeEstimate().then(setSize); }}>Tap again to clear</button>
                : <button className="small-btn danger" onClick={() => setConfirmClear(true)}>Clear</button>}
            </Row>
          </section>

          <section className="group">
            <h2>Devices</h2>
            <Row label="Diesel heater" hint={connText(heater)}><button className="small-btn" onClick={() => devices.forget('heater')}>Forget</button></Row>
            <Row label="EcoFlow Delta 2 Max" hint={connText(eco)}><button className="small-btn" onClick={() => devices.forget('ecoflow')}>Forget</button></Row>
            <Row label="Demo mode" hint="Simulated devices, nothing logged"><Switch on={s.demoMode} onChange={(v) => setSetting('demoMode', v)} label="Demo mode" /></Row>
            <div style={{ padding: '8px 0 10px' }}>
              <div className="lbl" style={{ marginBottom: 6 }}>Hub address <span className="hint">(optional — replaces Bluetooth)</span></div>
              <input className="field text" type="url" placeholder="ws://192.168.8.10:8080" value={s.bridgeUrl}
                onChange={(e) => setSetting('bridgeUrl', e.target.value.trim())} aria-label="Hub WebSocket address" />
            </div>
          </section>
        </div>
      </div>

      <section className="group">
        <h2>Connection log</h2>
        <pre className="log">{log || 'Nothing yet. Connect a device to see Bluetooth traffic here.'}</pre>
        <div style={{ paddingBottom: 10 }}>
          <button className="small-btn" onClick={() => navigator.clipboard?.writeText(log)}>Copy log</button>
        </div>
      </section>
    </div>
  );
}
