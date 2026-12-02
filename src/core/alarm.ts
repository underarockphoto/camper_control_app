import { createStore, useStore } from './store';
import { settings, type AlarmSound } from './settings';
import { hhmm } from './derive';

export const alarmStore = createStore<{ ringing: boolean; firedFor: string }>({ ringing: false, firedFor: '' });
export const useAlarm = () => useStore(alarmStore, (s) => s.ringing);

let ctx: AudioContext | null = null;
let loop: number | undefined;

/** iOS only allows sound after a tap — call this from the first tap. */
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AC) ctx = new AC();
  }
  ctx?.resume();
}

function tone(freq: number, start: number, len: number, vol: number, type: OscillatorType = 'sine') {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, ctx.currentTime + start);
  g.gain.linearRampToValueAtTime(vol, ctx.currentTime + start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + len);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + start);
  o.stop(ctx.currentTime + start + len + 0.05);
}

function pattern(sound: AlarmSound) {
  if (sound === 'chime') { tone(784, 0, 0.9, 0.3); tone(988, 0.35, 0.9, 0.3); tone(1175, 0.7, 1.2, 0.3); }
  if (sound === 'beep') { [0, 0.25, 0.5].forEach((t) => tone(1000, t, 0.15, 0.35, 'square')); }
  if (sound === 'loud') { [0, 0.2, 0.4, 0.6].forEach((t) => tone(1400, t, 0.16, 0.6, 'sawtooth')); }
}

export function startRinging() {
  alarmStore.set({ ringing: true });
  unlockAudio();
  const play = () => pattern(settings.get().alarmSound);
  play();
  clearInterval(loop);
  loop = window.setInterval(play, 2500);
}

export function stopRinging(snoozeMin = 0) {
  clearInterval(loop);
  alarmStore.set({ ringing: false });
  if (snoozeMin) {
    const t = new Date(Date.now() + snoozeMin * 60000);
    window.setTimeout(startRinging, t.getTime() - Date.now());
  }
}

export const previewSound = (s: AlarmSound) => { unlockAudio(); pattern(s); };

// Check every 10 s; fire once per day per alarm time.
window.setInterval(() => {
  const s = settings.get();
  if (!s.alarmOn) return;
  const now = new Date();
  const key = now.toDateString() + ' ' + s.alarmTime;
  if (hhmm(now) === s.alarmTime && alarmStore.get().firedFor !== key) {
    alarmStore.set({ firedFor: key });
    startRinging();
  }
}, 10000);
