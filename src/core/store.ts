import { useSyncExternalStore } from 'react';
import type {
  CommandEvent, ConnStatus, EcoSample, EcoState, HeaterSample, HeaterState,
} from './types';
import type { SeqState } from './sequence';

// Tiny external store — no dependencies. Selectors must return stable values
// (a primitive, or a slice object that is only replaced when it changes).
export function createStore<T extends object>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<T> | ((s: T) => Partial<T>)) {
      const p = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...p };
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => { listeners.delete(l); };
    },
  };
}
export type Store<T extends object> = ReturnType<typeof createStore<T>>;

export function useStore<T extends object, U>(store: Store<T>, select: (s: T) => U): U {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

export interface DeviceSlice<S> {
  conn: ConnStatus;
  state: S | null;
  lastSeen: number | null;
  error?: string;
  transport: string;
}

export interface AppState {
  heater: DeviceSlice<HeaterState>;
  eco: DeviceSlice<EcoState>;
  heaterHist: HeaterSample[];
  ecoHist: EcoSample[];
  events: CommandEvent[];
  /** Auto start-up / shut-down in progress (or the last one, until dismissed). */
  seq: SeqState | null;
}

export const HISTORY_MS = 24 * 3600 * 1000;

export const app = createStore<AppState>({
  heater: { conn: 'disconnected', state: null, lastSeen: null, transport: '' },
  eco: { conn: 'disconnected', state: null, lastSeen: null, transport: '' },
  heaterHist: [],
  ecoHist: [],
  events: [],
  seq: null,
});

export const useApp = <U,>(sel: (s: AppState) => U) => useStore(app, sel);
