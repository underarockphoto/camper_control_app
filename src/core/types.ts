// ─────────────────────────────────────────────────────────────────────────────
// Standard data model. Every device adapter (Bluetooth, mock, bridge/hub)
// translates its raw protocol into these shapes, and receives these commands.
// The UI only ever sees these types.
// ─────────────────────────────────────────────────────────────────────────────

export type DeviceId = 'heater' | 'ecoflow';
export type ConnStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type TempUnit = 'F' | 'C';

// ── Heater ───────────────────────────────────────────────────────────────────
export type HeaterStatus = 'off' | 'heating' | 'cooldown' | 'fan' | 'standby' | 'unknown';
export type HeaterMode = 'thermostat' | 'level';

export interface HeaterState {
  status: HeaterStatus;
  mode: HeaterMode;
  /** Power level 1–10 (meaningful in level mode). */
  level: number;
  /** Target temperature in `unit` (meaningful in thermostat mode). */
  targetTemp: number;
  unit: TempUnit;
  /** Heater's own sensor (sits at the heater — outside in this install). */
  ambientTemp?: number;
  /** Inside-the-camper temperature from a separate sensor, if available. */
  insideTemp?: number;
  /** Heat-exchanger ("shell") temperature in `unit`. */
  shellTemp?: number;
  /** Supply voltage, volts. */
  voltage?: number;
  /** 0 = no fault. Otherwise the heater's E-code number (e.g. 10 = E10). */
  errorCode: number;
  highAltitude?: boolean;
}

export type HeaterCommand =
  | { type: 'power'; on: boolean }
  | { type: 'setMode'; mode: HeaterMode }
  | { type: 'setLevel'; level: number }
  | { type: 'setTarget'; temp: number }
  | { type: 'fanOnly' }
  | { type: 'setUnit'; unit: TempUnit }
  | { type: 'toggleHighAltitude' };

// ── EcoFlow ──────────────────────────────────────────────────────────────────
export type EcoOutput = 'ac' | 'dc12' | 'usb';

export interface EcoState {
  /** State of charge, 0–100 %. */
  soc: number;
  /** Input watts by source. `dc` = 12 V car / solar (XT60) input. */
  inWatts: { ac: number; dc: number };
  /** Output watts by port group. */
  outWatts: { ac: number; dc12: number; usb: number };
  /** Whether each output group is switched on. */
  outputs: { ac: boolean; dc12: boolean; usb: boolean };
  /** Usable capacity in Wh if the device reports it (Delta 2 Max ≈ 2048). */
  capacityWh?: number;
  /** Device-side discharge limit %, if reported. */
  dischargeLimit?: number;
  /** Device's own remaining-time estimate in minutes, if reported. */
  remainMin?: number;
}

export type EcoCommand =
  | { type: 'setOutput'; port: EcoOutput; on: boolean }
  | { type: 'setDischargeLimit'; soc: number };

// ── Adapter contract ─────────────────────────────────────────────────────────
export type Unsubscribe = () => void;

export interface DeviceAdapter<S, C> {
  readonly id: DeviceId;
  /** Human label for the transport, e.g. "Bluetooth", "Demo", "Hub". */
  readonly transport: string;
  /** Must be called from a user tap when using Web Bluetooth. */
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  send(cmd: C): Promise<void>;
  /** Partial updates are merged into the current state by the app. */
  onState(cb: (patch: Partial<S>) => void): Unsubscribe;
  onStatus(cb: (status: ConnStatus, error?: string) => void): Unsubscribe;
  /** Optional: history to pre-fill the plots (demo / hub with storage). */
  seed?(): Array<{ ts: number; state: S }>;
}

// ── Bridge (hub / WebSocket) wire format ─────────────────────────────────────
// The same JSON messages a future ESP32/Pi hub would speak.
export type BridgeMessage =
  | { type: 'state'; device: DeviceId; ts: number; data: Partial<HeaterState> | Partial<EcoState> }
  | { type: 'status'; device: DeviceId; status: ConnStatus; error?: string }
  | { type: 'command'; device: DeviceId; command: HeaterCommand | EcoCommand };

// ── Logged samples ───────────────────────────────────────────────────────────
export interface HeaterSample {
  ts: number;
  status: HeaterStatus;
  mode: HeaterMode;
  level: number;
  target: number;
  inside?: number;
  ambient?: number;
  shell?: number;
  voltage?: number;
  error: number;
}

export interface EcoSample {
  ts: number;
  soc: number;
  inAc: number;
  inDc: number;
  outAc: number;
  outDc12: number;
  outUsb: number;
}

export interface CommandEvent {
  ts: number;
  device: DeviceId;
  command: HeaterCommand | EcoCommand;
  /** Why it was sent: "user", or an automation reason. */
  reason: string;
  label: string;
}
