import type { AudioInputConfig } from '@/model/types';
import type { TrackChannel } from '../engine/graph';
import { Meter, type MeterReading } from '../engine/meter';

export type MicPermission = 'unknown' | 'granted' | 'denied' | 'unsupported';
export type InputErrorCode = 'denied' | 'notfound' | 'busy' | 'insecure' | 'unsupported' | 'lost' | 'unknown';
export interface InputDevice {
  id: string;
  label: string;
}

export class InputError extends Error {
  constructor(readonly code: InputErrorCode) {
    super(code);
  }
}

/** the app is shown inside another page, as a claude.ai artifact is: that page then decides about the microphone too */
export const framed = typeof window !== 'undefined' && window.self !== window.top;

export const INPUT_MESSAGES: Record<InputErrorCode, string> = {
  denied: framed
    ? 'ยังใช้ไมโครโฟนที่นี่ไม่ได้ ถ้าเพิ่งกดอนุญาต หน้าจะโหลดใหม่แล้วเปิดไมค์ได้ ถ้าอยู่ในแอป Claude บนมือถือ ให้เปิดลิงก์นี้ในเบราว์เซอร์ หรือนำเข้าไฟล์เสียงที่อัดไว้แทน'
    : 'เบราว์เซอร์ยังไม่ได้รับอนุญาตให้ใช้ไมโครโฟน กดไอคอนข้างช่องที่อยู่เว็บ เลือก “อนุญาตไมโครโฟน” แล้วลองอีกครั้ง',
  notfound: 'ไม่พบไมโครโฟนหรือ Audio Interface เสียบอุปกรณ์แล้วลองอีกครั้ง',
  busy: 'เปิดอุปกรณ์ไม่ได้ อาจมีโปรแกรมอื่นใช้อยู่ ปิดโปรแกรมนั้นแล้วลองอีกครั้ง',
  insecure: 'เบราว์เซอร์อนุญาตให้ใช้ไมโครโฟนเฉพาะเว็บที่เป็น https',
  unsupported: 'เบราว์เซอร์นี้บันทึกเสียงไม่ได้ ลองใช้ Chrome, Edge, Firefox หรือ Safari รุ่นล่าสุด',
  lost: 'อุปกรณ์เสียงถูกถอดออก เสียงที่บันทึกไว้แล้วยังอยู่',
  unknown: 'เปิดอุปกรณ์เสียงไม่สำเร็จ ลองเลือกอุปกรณ์อื่น',
};

const codeOf = (e: unknown): InputErrorCode => {
  const n = e instanceof DOMException ? e.name : '';
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'denied';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'notfound';
  if (n === 'NotReadableError' || n === 'AbortError') return 'busy';
  return 'unknown';
};

interface OpenDevice {
  stream: MediaStream;
  node: MediaStreamAudioSourceNode;
  users: number;
  channels: number;
  latency: number;
}

/** Knows the microphones and interfaces of this computer and opens each one only once. */
export class InputManager {
  permission: MicPermission = typeof navigator !== 'undefined' && !!navigator.mediaDevices ? 'unknown' : 'unsupported';
  devices: InputDevice[] = [];
  /** let the browser clean the signal up (echo, noise); off keeps the sound natural */
  processing = false;
  private open = new Map<string, Promise<OpenDevice>>();
  private listeners = new Set<() => void>();
  onLost: ((deviceId: string) => void) | null = null;

  constructor(private readonly ctx: AudioContext) {
    if (this.permission === 'unsupported') return;
    navigator.mediaDevices.addEventListener?.('devicechange', () => {
      void this.refresh();
    });
    void navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((s) => {
        const apply = (): void => {
          if (s.state === 'granted') {
            this.permission = 'granted';
            void this.refresh();
          } else {
            // in a frame this is also the answer before anybody was asked, so there only a refused call counts
            if (s.state === 'denied') this.permission = framed ? this.permission : 'denied';
            else if (this.permission !== 'granted') this.permission = 'unknown';
            this.emit();
          }
        };
        apply();
        s.onchange = apply;
      })
      .catch(() => {});
  }
  on(l: () => void): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }
  private emit(): void {
    this.listeners.forEach((l) => l());
  }

  async refresh(): Promise<void> {
    try {
      const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
      // labels stay empty until the microphone has been allowed
      this.devices = all
        .filter((d) => d.deviceId && d.deviceId !== 'communications')
        .map((d) => ({ id: d.deviceId === 'default' ? '' : d.deviceId, label: d.label }))
        .filter((d, i, a) => d.label && a.findIndex((x) => x.id === d.id) === i);
      if (this.devices.length && this.permission === 'unknown') this.permission = 'granted';
    } catch {
      /* keep the old list */
    }
    this.emit();
  }

  /** is any microphone open? */
  get inUse(): boolean {
    return this.open.size > 0;
  }
  private key(id: string): string {
    return `${id}|${this.processing}`;
  }

  private async start(id: string): Promise<OpenDevice> {
    if (!window.isSecureContext) throw new InputError('insecure');
    if (!navigator.mediaDevices) throw new InputError('unsupported');
    const audio: MediaTrackConstraints = {
      deviceId: id ? { exact: id } : undefined,
      echoCancellation: this.processing,
      noiseSuppression: this.processing,
      autoGainControl: false,
      channelCount: { ideal: 2 },
      ...({ latency: { ideal: 0 } } as object),
    };
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio });
    } catch (e) {
      const code = codeOf(e);
      if (code === 'denied') {
        this.permission = 'denied';
        this.emit();
      }
      throw new InputError(code);
    }
    this.permission = 'granted';
    void this.refresh();
    const track = stream.getAudioTracks()[0];
    const set = track.getSettings() as MediaTrackSettings & { latency?: number };
    const node = this.ctx.createMediaStreamSource(stream);
    track.onended = () => {
      this.open.delete(this.key(id));
      this.onLost?.(id);
      void this.refresh();
    };
    return { stream, node, users: 0, channels: set.channelCount ?? 1, latency: set.latency ?? 0.01 };
  }

  async acquire(id: string): Promise<OpenDevice & { release: () => void }> {
    const key = this.key(id);
    let p = this.open.get(key);
    if (!p) {
      p = this.start(id);
      this.open.set(key, p);
      p.catch(() => this.open.delete(key));
    }
    const d = await p;
    d.users++;
    let released = false;
    return {
      ...d,
      release: () => {
        if (released) return;
        released = true;
        if (--d.users > 0) return;
        // closing the device also turns off the browser's recording light
        if (this.open.get(key) === p) this.open.delete(key);
        d.stream.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
        d.node.disconnect();
      },
    };
  }
}

/** One track's way in: device → channel choice → input gain → meter, recorder and monitor */
export class InputStrip {
  readonly output: GainNode;
  private readonly meter: Meter;
  private readonly monitor: GainNode;
  private readonly nodes: AudioNode[];
  readonly channels: 1 | 2;

  private constructor(
    private readonly ctx: AudioContext,
    private readonly device: OpenDevice & { release: () => void },
    cfg: AudioInputConfig,
    dest: TrackChannel | null,
  ) {
    this.channels = cfg.channel === 'stereo' ? 2 : 1;
    const split = ctx.createChannelSplitter(2);
    device.node.connect(split);
    this.output = ctx.createGain();
    this.output.channelCount = this.channels;
    this.output.channelCountMode = 'explicit';
    if (cfg.channel === 'stereo') {
      const merge = ctx.createChannelMerger(2);
      split.connect(merge, 0, 0);
      split.connect(merge, device.channels > 1 ? 1 : 0, 1);
      merge.connect(this.output);
      this.nodes = [split, merge];
    } else {
      split.connect(this.output, cfg.channel === 'mono-2' && device.channels > 1 ? 1 : 0);
      this.nodes = [split];
    }
    this.meter = new Meter(ctx, this.output);
    this.monitor = ctx.createGain();
    this.monitor.gain.value = 0;
    this.output.connect(this.monitor);
    if (dest) this.monitor.connect(dest.input);
  }
  static async open(ctx: AudioContext, inputs: InputManager, cfg: AudioInputConfig, dest: TrackChannel | null): Promise<InputStrip> {
    return new InputStrip(ctx, await inputs.acquire(cfg.deviceId), cfg, dest);
  }

  get latency(): number {
    return this.device.latency;
  }
  /** does the device deliver a second channel? */
  get stereoDevice(): boolean {
    return this.device.channels > 1;
  }
  level(): MeterReading {
    return this.meter.read();
  }
  setGain(g: number): void {
    this.output.gain.setTargetAtTime(g, this.ctx.currentTime, 0.01);
  }
  /** how loud the player hears the input; 0 is off */
  setMonitor(gain: number): void {
    this.monitor.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.01);
  }
  close(): void {
    try {
      this.device.node.disconnect(this.nodes[0]);
    } catch {
      /* already gone */
    }
    this.nodes.forEach((n) => n.disconnect());
    this.output.disconnect();
    this.monitor.disconnect();
    this.meter.dispose();
    this.device.release();
  }
}
