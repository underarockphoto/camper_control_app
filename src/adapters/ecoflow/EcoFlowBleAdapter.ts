// EcoFlow Delta 2 Max over Web Bluetooth.
// Port of the encrypt-type-7 login from rabits/ha-ef-ble (eflib/connection.py),
// proven on this unit with the Python probe:
//   1. ECDH on secp160r1 → temporary AES key (first 16 bytes of shared x) + IV (md5 of shared x)
//   2. ask for key info → decrypt sRand + seed → session key = md5(keydata[pos..+16] + sRand)
//   3. auth status request, then login with md5(userId + serial) as uppercase hex
//   4. the unit then pushes heartbeats; outputs are switched with short command packets
import { BaseAdapter } from '../base';
import type { EcoCommand, EcoState } from '../../core/types';
import { blog } from '../bleLog';
import { errText, fullUuid, knownDevice, pickDevice } from '../bleCompat';
import { concat, ecdhGenerate, ecdhShared, hexOf, md5 } from './crypto';
import { decodePacket, encodeFrame, FRAME_COMMAND, FRAME_PROTOCOL, FrameReader, Session, type Frame, type Packet } from './frames';
import { AUTH_DST, encodeCommand, PACKET_VERSION, parseInto, toEcoState, type Raw } from './delta2max';
import { KEYDATA_B64 } from './keydata';

// Service UUIDs Web Bluetooth must be told about up front. The characteristics are
// what the library looks for: 0002 = write, 0003 = notify (or Nordic UART).
const SERVICES: string[] = [
  '00000001-0000-1000-8000-00805f9b34fb',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  ...[0xffff, 0xfff0, 0xffe0, 0xff00, 0xae00, 0xae30].map(fullUuid),
];
const CHARS = [
  { notify: '00000003-0000-1000-8000-00805f9b34fb', write: '00000002-0000-1000-8000-00805f9b34fb' },
  { notify: '6e400003-b5a3-f393-e0a9-e50e24dcca9e', write: '6e400002-b5a3-f393-e0a9-e50e24dcca9e' },
];
const DEVICE_KEY = 'camper.ecoflow.deviceId';
const STEP_TIMEOUT = 8000;

const AUTH_ERRORS: Record<number, string> = {
  1: 'needs a fresh login token', 2: 'device internal error', 3: 'unknown error',
  4: 'this unit is not bound to your EcoFlow account — add it in the EcoFlow app first',
  5: 'app send data error', 6: 'wrong key — check the user ID', 7: 'too many devices connected',
};

let keydata: Uint8Array | null = null;
function keyTable(): Uint8Array {
  if (!keydata) keydata = Uint8Array.from(atob(KEYDATA_B64), (c) => c.charCodeAt(0));
  return keydata;
}

export class EcoFlowBleAdapter extends BaseAdapter<EcoState, EcoCommand> {
  readonly id = 'ecoflow' as const;
  readonly transport = 'Bluetooth';
  private dev: BluetoothDevice | null = null;
  private tx: BluetoothRemoteGATTCharacteristic | null = null;
  private rx: BluetoothRemoteGATTCharacteristic | null = null;
  private reader = new FrameReader();
  private session: Session | null = null;
  private authed = false;
  private raw: Raw = {};
  private waiters: Array<{ match: (f: Frame) => boolean; resolve: (f: Frame) => void }> = [];
  private authWaiter: ((pk: Packet) => void) | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(private userId: string, private serial: string) { super(); }

  async connect() {
    if (!navigator.bluetooth) { this.emitStatus('error', 'No Bluetooth in this browser — open the app in Bluefy or Chrome.'); return; }
    if (!this.userId) { this.emitStatus('error', 'Set your EcoFlow user ID in Settings → EcoFlow first.'); return; }
    if (!/^R35\w{13}$/i.test(this.serial)) {
      this.emitStatus('error', 'Set the unit\'s 16-character serial number in Settings → EcoFlow (starts with R35).');
      return;
    }
    this.emitStatus('connecting');
    try {
      this.dev = await knownDevice(localStorage.getItem(DEVICE_KEY));
      const remembered = !!this.dev;
      if (!this.dev) this.dev = await pickDevice('ecoflow', 'EF-', SERVICES);
      localStorage.setItem(DEVICE_KEY, this.dev.id);
      this.dev.removeEventListener('gattserverdisconnected', this.onDrop);
      this.dev.addEventListener('gattserverdisconnected', this.onDrop);
      blog('ecoflow', `connecting to ${this.dev.name ?? this.dev.id}`);
      let server: BluetoothRemoteGATTServer;
      try {
        server = await withTimeout(this.dev.gatt!.connect(), 12000, 'EcoFlow not responding');
      } catch (e) {
        if (!remembered) throw e;
        // The saved handle went stale (e.g. after a reload in Bluefy): forget it and pick again.
        blog('ecoflow', `saved device failed (${errText(e)}) — choosing again`);
        this.forget();
        this.dev = await pickDevice('ecoflow', 'EF-', SERVICES);
        localStorage.setItem(DEVICE_KEY, this.dev.id);
        this.dev.addEventListener('gattserverdisconnected', this.onDrop);
        server = await withTimeout(this.dev.gatt!.connect(), 12000, 'EcoFlow not responding');
      }
      await this.findChars(server);
      this.reader.reset();
      this.session = null;
      this.authed = false;
      this.raw = {};
      this.rx!.addEventListener('characteristicvaluechanged', this.onData);
      await this.rx!.startNotifications();
      await this.login();
    } catch (e) {
      const msg = errText(e);
      blog('ecoflow', 'connect failed: ' + msg);
      if (!/cancel/i.test(msg)) localStorage.removeItem(DEVICE_KEY); // next tap opens the list
      if (this.dev?.gatt?.connected) this.dev.gatt.disconnect();
      this.emitStatus('error', msg);
    }
  }

  async disconnect() {
    this.authed = false;
    if (this.dev?.gatt?.connected) this.dev.gatt.disconnect();
    this.emitStatus('disconnected');
  }

  forget() {
    localStorage.removeItem(DEVICE_KEY);
    this.dev = null;
  }

  async send(cmd: EcoCommand) {
    if (!this.authed || !this.session) { blog('ecoflow', 'not connected — command dropped'); return; }
    const pk = encodeCommand(cmd);
    blog('ecoflow', `→ ${JSON.stringify(cmd)} (cmd ${pk.cmdSet.toString(16)}/${pk.cmdId.toString(16)} → ${pk.dst.toString(16)})`);
    await this.write(await this.session.wrap(pk));
  }

  // ── Login ──────────────────────────────────────────────────────────────────
  private async login() {
    // 1. Public key exchange
    const keys = ecdhGenerate();
    blog('ecoflow', 'key exchange');
    const pubReply = this.nextFrame((f) => f.type === FRAME_COMMAND && f.payload[0] === 0x01 && f.payload.length >= 43);
    await this.write(encodeFrame(FRAME_COMMAND, concat(new Uint8Array([0x01, 0x00]), keys.pub)));
    const pr = (await pubReply).payload;
    const size = ({ 1: 52, 2: 56, 3: 64, 4: 64 } as Record<number, number>)[pr[2]] ?? 40;
    if (size !== 40) throw new Error(`Unsupported EcoFlow key size ${size} (curve type ${pr[2]})`);
    const shared = ecdhShared(keys.priv, pr.subarray(3, 43));
    const iv = md5(shared);
    const temp = new Session(shared.slice(0, 16), iv);

    // 2. Session key
    blog('ecoflow', 'requesting session key');
    const keyReply = this.nextFrame((f) => f.type === FRAME_COMMAND && f.payload[0] === 0x02 && f.payload.length >= 33);
    await this.write(encodeFrame(FRAME_COMMAND, new Uint8Array([0x02])));
    const info = await temp.decrypt((await keyReply).payload.subarray(1));
    const srand = info.subarray(0, 16), seed = info.subarray(16, 18);
    const pos = seed[0] * 0x10 + ((seed[1] - 1) & 0xff) * 0x100;
    const kd = keyTable().subarray(pos, pos + 16);
    if (kd.length < 16) throw new Error('Session key seed out of range');
    this.session = new Session(md5(concat(kd, srand)), iv);

    // 3. Auth status, then login
    blog('ecoflow', 'authenticating');
    const pkt = (cmdId: number, payload: Uint8Array): Packet =>
      ({ src: 0x21, dst: AUTH_DST, cmdSet: 0x35, cmdId, payload, dsrc: 1, ddst: 1, version: PACKET_VERSION });
    const status = this.nextAuth(0x89);
    await this.write(await this.session.wrap(pkt(0x89, new Uint8Array(0))));
    await status;
    const token = hexOf(md5(this.userId + this.serial.toUpperCase())).toUpperCase();
    const result = this.nextAuth(0x86);
    await this.write(await this.session.wrap(pkt(0x86, new TextEncoder().encode(token))));
    const reply = await result;
    const code = reply.payload[0] ?? 0;
    if (code !== 0) throw new Error(`EcoFlow login refused (${code}): ${AUTH_ERRORS[code] ?? 'unknown'}`);
    this.authed = true;
    blog('ecoflow', 'authenticated');
    this.emitStatus('connected');
  }

  private nextFrame(match: (f: Frame) => boolean): Promise<Frame> {
    return withTimeout(new Promise<Frame>((resolve) => this.waiters.push({ match, resolve })), STEP_TIMEOUT, 'EcoFlow did not answer the login step');
  }

  private nextAuth(cmdId: number): Promise<Packet> {
    return withTimeout(new Promise<Packet>((resolve) => {
      this.authWaiter = (pk) => { if (pk.cmdSet === 0x35 && pk.cmdId === cmdId) { this.authWaiter = null; resolve(pk); } };
    }), STEP_TIMEOUT, 'EcoFlow did not answer the login step');
  }

  // ── Transport ──────────────────────────────────────────────────────────────
  private write(data: Uint8Array) {
    // Serialise writes; GATT allows one operation at a time.
    const run = async () => {
      if (!this.tx) throw new Error('Not connected');
      const buf = data.slice().buffer as ArrayBuffer;
      if (this.tx.properties.write) await this.tx.writeValueWithResponse(buf);
      else await this.tx.writeValueWithoutResponse(buf);
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private async findChars(server: BluetoothRemoteGATTServer) {
    // Bluefy may return an empty list from getCharacteristics() right after connecting,
    // so ask for the exact characteristics by UUID, and retry a few times.
    for (let attempt = 1; attempt <= 4; attempt++) {
      let services: BluetoothRemoteGATTService[] = [];
      try { services = await server.getPrimaryServices(); }
      catch (e) { blog('ecoflow', `services (try ${attempt}): ${errText(e)}`); }
      for (const svc of services) {
        for (const pair of CHARS) {
          try {
            const n = await svc.getCharacteristic(pair.notify);
            const w = await svc.getCharacteristic(pair.write);
            blog('ecoflow', `using ${svc.uuid.slice(4, 8)}: notify ${n.uuid.slice(4, 8)}, write ${w.uuid.slice(4, 8)}`);
            this.rx = n; this.tx = w;
            return;
          } catch { /* not in this service */ }
        }
        const listed = await svc.getCharacteristics().catch((e) => { blog('ecoflow', 'list failed: ' + errText(e)); return [] as BluetoothRemoteGATTCharacteristic[]; });
        blog('ecoflow', `service ${svc.uuid} (try ${attempt}): ${listed.map((c) => c.uuid).join(' ') || 'nothing listed'}`);
      }
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
    throw new Error('EcoFlow found, but its data channel is not visible — send Claude the connection log');
  }


  private onData = (ev: Event) => {
    const v = (ev.target as BluetoothRemoteGATTCharacteristic).value!;
    const chunk = new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
    // Process in order: decryption is async.
    this.queueRx = this.queueRx.then(() => this.handle(chunk)).catch((e) => blog('ecoflow', 'rx error: ' + (e as Error).message));
  };
  private queueRx: Promise<void> = Promise.resolve();

  private async handle(chunk: Uint8Array) {
    for (const f of this.reader.push(chunk)) {
      const w = this.waiters.findIndex((x) => x.match(f));
      if (w >= 0) { this.waiters.splice(w, 1)[0].resolve(f); continue; }
      if (f.type !== FRAME_PROTOCOL || !this.session) continue;
      const plain = await this.session.decrypt(f.payload);
      const pk = decodePacket(plain);
      if (!pk) { blog('ecoflow', '← undecodable ' + hexOf(plain).slice(0, 80)); continue; }
      if (pk.cmdSet === 0x35 && this.authWaiter) { this.authWaiter(pk); continue; }
      if (!this.authed) continue;
      const kind = parseInto(this.raw, pk);
      if (kind !== 'other') this.emitState(toEcoState(this.raw));
    }
  }

  private onDrop = () => {
    this.authed = false;
    this.tx = this.rx = null;
    this.waiters = [];
    blog('ecoflow', 'disconnected');
    this.emitStatus('disconnected');
  };
}

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(msg)), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}

