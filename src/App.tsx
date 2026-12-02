import { useEffect, useState } from 'react';
import { SettingsView } from './ui/SettingsView';
import { unlockAudio, useAlarm } from './core/alarm';
import { useSettings } from './core/settings';
import { useApp } from './core/store';
import { Main } from './ui/Main';
import { AlarmAlert } from './ui/components/AlarmAlert';
export default function App() {
  const [view, setView] = useState<'home' | 'settings'>('home');
  const ringing = useAlarm();
  const flash = useSettings((s) => s.alarmFlash);
  const demo = useSettings((s) => s.demoMode);
  const last = useApp((s) => Math.max(s.heater.lastSeen ?? 0, s.eco.lastSeen ?? 0));

  // iOS needs one tap before the page may play sound.
  useEffect(() => {
    const h = () => unlockAudio();
    window.addEventListener('pointerdown', h, { once: true });
    return () => window.removeEventListener('pointerdown', h);
  }, []);

  

  

  return (
    <>
      {view === 'settings' ? (<SettingsView onDone={() => setView('home')} />) : (<Main setView={setView} demo={demo} last={last}/>)}
      {ringing && <AlarmAlert flash={flash}/>}
    </>
  );
}
