// EcoFlow Delta 2 Max over Bluetooth — NOT IMPLEMENTED YET.
//
// What exists: it finds the unit, connects, lists every service and
// characteristic into the connection log, and listens for notifications.
// That is the probe step. Once we know which protocol the Delta 2 Max speaks
// (older plain frames vs. the encrypted "V2" protocol used by ha-ef-ble,
// which needs the EcoFlow account user ID), fill in `parse` and `encode`.
import { BaseAdapter } from '../base';
import type { EcoCommand, EcoState } from '../../core/types';
import { blog, hex } from '../bleLog';

const SERVICES: BluetoothServiceUUID[] = [
  0xffe0, 0xfff0, 0xff00, 0xae00, 0xae30, 0xfee7,
  '00000001-0000-1000-8000-00805f9b34fb',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
];

export class EcoFlowBleAdapter extends BaseAdapter<EcoState, EcoCommand> {
  readonly id = 'ecoflow' as const;
  readonly transport = 'Bluetooth';
  private dev: BluetoothDevice | null = null;

  constructor(private userId: string) { super(); }

  async connect() {
    if (!navigator.bluetooth) {
      this.emitStatus('error', 'No Bluetooth in this browser — open the app in Bluefy.');
      return;
    }
    this.emitStatus('connecting');
    try {
      this.dev = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: 'EF' }],
        optionalServices: SERVICES,
      });
      this.dev.addEventListener('gattserverdisconnected', () => this.emitStatus('disconnected'));
      const server = await this.dev.gatt!.connect();
      blog('ecoflow', `connected to ${this.dev.name}; user ID ${this.userId ? 'set' : 'not set'}`);
      for (const svc of await server.getPrimaryServices()) {
        const chars = await svc.getCharacteristics().catch(() => []);
        for (const c of chars) {
          const p = c.properties;
          blog('ecoflow', `${svc.uuid} / ${c.uuid} [${['read', 'write', 'writeWithoutResponse', 'notify', 'indicate'].filter((k) => p[k as keyof typeof p]).join(',')}]`);
          if (p.notify || p.indicate) {
            c.addEventListener('characteristicvaluechanged', (ev) => {
              const v = (ev.target as BluetoothRemoteGATTCharacteristic).value!;
              blog('ecoflow', '← ' + hex(new Uint8Array(v.buffer)));
              // TODO: parse frames → this.emitState({ soc, inWatts, outWatts, outputs })
            });
            await c.startNotifications().catch(() => undefined);
          }
        }
      }
      this.emitStatus('error', 'EcoFlow protocol not built yet — services logged in Settings → Connection log');
    } catch (e) {
      this.emitStatus('error', (e as Error).message);
    }
  }

  async disconnect() {
    if (this.dev?.gatt?.connected) this.dev.gatt.disconnect();
    this.emitStatus('disconnected');
  }

  async send(cmd: EcoCommand) {
    blog('ecoflow', 'command not sent (protocol not built yet): ' + JSON.stringify(cmd));
  }
}
