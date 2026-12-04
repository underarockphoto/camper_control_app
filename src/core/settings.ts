import { createStore, useStore } from './store';
import type { HeaterMode, TempUnit } from './types';

export type AlarmSound = 'chime' | 'beep' | 'loud';

export interface Settings {
  // Display
  modeFollowsTime: boolean;
  darkFrom: string;   // "HH:MM"
  nightFrom: string;
  lightFrom: string;
  // Heater
  unit: TempUnit;
  defaultMode: HeaterMode;
  /** Added to the heater's temperature sensor (and its thermostat target), in `unit`. */
  insideOffset: number;
  // EcoFlow
  cutoffSoc: number;
  capacityWh: number;
  ecoUserId: string;
  /** Full 16-character serial (Web Bluetooth can't read it from the advert). */
  ecoSerial: string;
  // Automation
  autoShutdownOn: boolean;
  autoShutdownAt: string;
  autoStartupOn: boolean;
  autoStartupAt: string;
  /** Run the shut-down sequence when the battery falls to lowBattSoc. */
  lowBattShutdownOn: boolean;
  lowBattSoc: number;
  // Alarm
  alarmOn: boolean;
  alarmTime: string;
  alarmSound: AlarmSound;
  alarmFlash: boolean;
  // Logging
  logging: boolean;
  sampleSec: number;
  uploadOn: boolean;
  uploadUrl: string;
  // Transport
  demoMode: boolean;
  bridgeUrl: string; // ws://… — when set, devices come from a hub instead of Bluetooth
}

const DEFAULTS: Settings = {
  modeFollowsTime: true,
  darkFrom: '19:00',
  nightFrom: '22:00',
  lightFrom: '07:00',
  unit: 'F',
  defaultMode: 'thermostat',
  insideOffset: 0,
  cutoffSoc: 15,
  capacityWh: 2048,
  ecoUserId: '',
  ecoSerial: '',
  autoShutdownOn: false,
  autoShutdownAt: '23:00',
  autoStartupOn: false,
  autoStartupAt: '06:00',
  lowBattShutdownOn: true,
  lowBattSoc: 20,
  alarmOn: false,
  alarmTime: '06:30',
  alarmSound: 'chime',
  alarmFlash: true,
  logging: true,
  sampleSec: 30,
  uploadOn: false,
  uploadUrl: '',
  demoMode: false,
  bridgeUrl: '',
};

const KEY = 'camper.settings.v1';

function load(): Settings {
  let saved: Partial<Settings> = {};
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) saved = JSON.parse(raw);
  } catch { /* storage unavailable */ }
  const s = { ...DEFAULTS, ...saved };
  // ?demo (or ?demo=1) turns demo on, ?demo=0 turns it off — always wins over saved settings.
  const q = new URLSearchParams(location.search).get('demo');
  if (q !== null) s.demoMode = q !== '0';
  return s;
}

export const settings = createStore<Settings>(load());

settings.subscribe(() => {
  try { localStorage.setItem(KEY, JSON.stringify(settings.get())); } catch { /* ignore */ }
});

export const useSettings = <U,>(sel: (s: Settings) => U) => useStore(settings, sel);
export const setSetting = <K extends keyof Settings>(k: K, v: Settings[K]) =>
  settings.set({ [k]: v } as unknown as Partial<Settings>);
