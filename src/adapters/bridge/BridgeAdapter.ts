// Talks to a hub (ESP32, Raspberry Pi, Home Assistant add-on…) over a
// WebSocket using the BridgeMessage JSON format in core/types.ts.
// The hub does the Bluetooth; the iPad just shows and sends.
import { BaseAdapter } from '../base';
import type { BridgeMessage, DeviceId } from '../../core/types';

export class BridgeAdapter<S, C> extends BaseAdapter<S, C> {
  readonly transport = 'Hub';
  private ws: WebSocket | null = null;
  private closing = false;

  constructor(readonly id: DeviceId, private url: string) { super(); }

  async connect() {
    this.closing = false;
    this.emitStatus('connecting');
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => this.emitStatus('connected');
    ws.onerror = () => this.emitStatus('error', 'Cannot reach hub at ' + this.url);
    ws.onclose = () => {
      this.emitStatus('disconnected');
      if (!this.closing) setTimeout(() => this.connect(), 5000);
    };
    ws.onmessage = (e) => {
      let m: BridgeMessage;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.device !== this.id) return;
      if (m.type === 'state') this.emitState(m.data as Partial<S>);
      if (m.type === 'status') this.emitStatus(m.status, m.error);
    };
  }

  async disconnect() {
    this.closing = true;
    this.ws?.close();
  }

  async send(cmd: C) {
    const m = { type: 'command', device: this.id, command: cmd };
    this.ws?.send(JSON.stringify(m));
  }
}
