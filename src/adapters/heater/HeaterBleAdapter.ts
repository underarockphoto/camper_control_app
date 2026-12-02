import { BaseAdapter } from '../base';
import type { HeaterCommand, HeaterState } from '../../core/types';
import { encode, packet, parse, STATUS_REQUEST } from './abba';
import { blog, hex } from '../bleLog';

// BLE services these heaters' modules commonly use. Web Bluetooth only lets us
// see services listed here.
const SERVICES: BluetoothServiceUUID[] = [0xffe0, 0xfff0, 0xffb0, 0xff00, 0xae00, 0xbd39, 0x1910, 0x18f0];
const DEVICE_KEY = 'camper.heater.deviceId';

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(msg + ' — is it on and in range? Tap again to retry.')), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}

export class HeaterBleAdapter extends BaseAdapter<HeaterState, HeaterCommand> {
  readonly id = 'heater' as const;
  readonly transport = 'Bluetooth';
  private dev: BluetoothDevice | null = null;
  private write: BluetoothRemoteGATTCharacteristic | null = null;
  private notify: BluetoothRemoteGATTCharacteristic | null = null;
  private poll: number | undefined;
  private cur: Partial<HeaterState> = {};

  async connect() {
    if (!navigator.bluetooth) {
      this.emitStatus('error', 'No Bluetooth in this browser — open the app in Bluefy.');
      return;
    }
    this.emitStatus('connecting');
    try {
      // Reconnect silently to a remembered device where the browser allows it.
      const known = localStorage.getItem(DEVICE_KEY);
      if (known && navigator.bluetooth.getDevices) {
        const list = await navigator.bluetooth.getDevices();
        this.dev = list.find((d) => d.id === known) ?? null;
      }
      if (!this.dev) {
        this.dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
      }
      localStorage.setItem(DEVICE_KEY, this.dev.id);
      this.dev.removeEventListener('gattserverdisconnected', this.onDrop);
      this.dev.addEventListener('gattserverdisconnected', this.onDrop);
      let server: BluetoothRemoteGATTServer;
      try {
        server = await withTimeout(this.dev.gatt!.connect(), 12000, 'Heater not responding');
      } catch (e) {
        // Out of range / asleep: forget it so the next tap opens the picker.
        this.forget();
        throw e;
      }
      await this.pickCharacteristics(server);
      this.notify!.addEventListener('characteristicvaluechanged', this.onData);
      await this.notify!.startNotifications();
      this.emitStatus('connected');
      blog('heater', `connected to ${this.dev.name ?? this.dev.id}`);
      await this.raw(STATUS_REQUEST);
      this.poll = window.setInterval(() => this.raw(STATUS_REQUEST, true), 2000);
    } catch (e) {
      this.emitStatus('error', (e as Error).message);
      blog('heater', 'connect failed: ' + (e as Error).message);
    }
  }

  async disconnect() {
    clearInterval(this.poll);
    if (this.dev?.gatt?.connected) this.dev.gatt.disconnect();
    this.emitStatus('disconnected');
  }

  forget() {
    localStorage.removeItem(DEVICE_KEY);
    this.dev = null;
  }

  async send(cmd: HeaterCommand) {
    const h = encode(cmd, this.cur);
    if (!h) return;
    await this.raw(h);
    setTimeout(() => this.raw(STATUS_REQUEST, true), 400);
  }

  private async raw(h: string, quiet = false) {
    if (!this.write) return;
    const p = packet(h);
    try {
      if (this.write.properties.writeWithoutResponse) await this.write.writeValueWithoutResponse(p);
      else await this.write.writeValue(p);
      if (!quiet) blog('heater', '→ ' + hex(p));
    } catch (e) {
      blog('heater', 'write failed: ' + (e as Error).message);
    }
  }

  private async pickCharacteristics(server: BluetoothRemoteGATTServer) {
    const services = await server.getPrimaryServices();
    let best: { n: BluetoothRemoteGATTCharacteristic; w: BluetoothRemoteGATTCharacteristic; rank: number } | null = null;
    for (const svc of services) {
      let chars: BluetoothRemoteGATTCharacteristic[] = [];
      try { chars = await svc.getCharacteristics(); } catch { continue; }
      blog('heater', `service ${svc.uuid}: ` + chars.map((c) => c.uuid.slice(4, 8)).join(' '));
      const n = chars.find((c) => c.properties.notify || c.properties.indicate);
      const w = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
      if (!n || !w) continue;
      const short = parseInt(svc.uuid.slice(4, 8), 16);
      const rank = SERVICES.indexOf(short as BluetoothServiceUUID);
      if (!best || (rank >= 0 && (best.rank < 0 || rank < best.rank))) best = { n, w, rank };
    }
    if (!best) throw new Error('Heater found, but no usable Bluetooth characteristics');
    this.notify = best.n;
    this.write = best.w;
  }

  private onData = (ev: Event) => {
    const v = (ev.target as BluetoothRemoteGATTCharacteristic).value!;
    const d = new Uint8Array(v.buffer);
    const s = parse(d);
    if (!s) { blog('heater', '← (unknown) ' + hex(d)); return; }
    if (s.status !== this.cur.status || s.errorCode !== this.cur.errorCode) blog('heater', '← ' + hex(d));
    this.cur = { ...this.cur, ...s };
    this.emitState(s);
  };

  private onDrop = () => {
    clearInterval(this.poll);
    this.write = this.notify = null;
    this.emitStatus('disconnected');
    blog('heater', 'disconnected');
  };
}
