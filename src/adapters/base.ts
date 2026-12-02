import type { ConnStatus, DeviceAdapter, DeviceId, Unsubscribe } from '../core/types';

/** Shared listener plumbing for adapters. */
export abstract class BaseAdapter<S, C> implements DeviceAdapter<S, C> {
  abstract readonly id: DeviceId;
  abstract readonly transport: string;
  private stateL = new Set<(p: Partial<S>) => void>();
  private statusL = new Set<(s: ConnStatus, e?: string) => void>();

  abstract connect(): Promise<void>;
  abstract disconnect(): Promise<void>;
  abstract send(cmd: C): Promise<void>;

  onState(cb: (p: Partial<S>) => void): Unsubscribe {
    this.stateL.add(cb);
    return () => { this.stateL.delete(cb); };
  }
  onStatus(cb: (s: ConnStatus, e?: string) => void): Unsubscribe {
    this.statusL.add(cb);
    return () => { this.statusL.delete(cb); };
  }
  protected emitState(p: Partial<S>) { this.stateL.forEach((l) => l(p)); }
  protected emitStatus(s: ConnStatus, e?: string) { this.statusL.forEach((l) => l(s, e)); }
}
