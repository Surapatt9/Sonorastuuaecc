import type { ChainSettings } from '@/model/mastering';
import { loadWorklet } from '../worklets/load';
import type { Reductions } from './chain';
import { MasterNode } from './node';

const FADE = 0.012;

/**
 * Plays a finished mix through the mastering chain while its settings are changed. Original and result run side by side
 * inside the node, so switching between them is seamless.
 */
export class MasterPlayer {
  /** what is heard, for meters */
  readonly output: GainNode;
  /** in front of the chain, for the spectrum of the mix */
  readonly input: GainNode;
  private unit: MasterNode | null = null;
  private buffer: AudioBuffer | null = null;
  private voice: { src: AudioBufferSourceNode; gain: GainNode; at: number; from: number } | null = null;
  private stoppedAt = 0;
  private chain: ChainSettings | null = null;
  private sound = { mastered: true, original: 1, result: 1 };
  private readonly listeners = new Set<() => void>();
  reductions: Reductions = [0, 0, 0, 0, 0, 0, 0];

  constructor(
    private readonly ctx: AudioContext,
    dest: AudioNode,
  ) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.output.connect(dest);
  }

  /** false when this browser cannot process sound while it plays */
  async prepare(): Promise<boolean> {
    if (this.unit) return true;
    if (!(await loadWorklet(this.ctx, 'master')) || this.unit || !this.chain) return !!this.unit;
    const unit = new MasterNode(this.ctx, { chain: this.chain, ...this.sound, warm: true, meter: true });
    unit.onmeter = (r) => (this.reductions = r);
    this.input.connect(unit.node).connect(this.output);
    this.unit = unit;
    return true;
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

  load(buffer: AudioBuffer | null): void {
    if (buffer === this.buffer) return;
    this.stop();
    this.buffer = buffer;
    this.emit();
  }
  set(chain: ChainSettings): void {
    this.chain = chain;
    this.unit?.set(chain);
  }
  hear(mastered: boolean, original = 1, result = 1): void {
    this.sound = { mastered, original, result };
    this.unit?.side(mastered, original, result);
  }
  set volume(v: number) {
    this.output.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015);
  }

  get playing(): boolean {
    return !!this.voice;
  }
  get duration(): number {
    return this.buffer?.duration ?? 0;
  }
  /** seconds into the song */
  get position(): number {
    const v = this.voice;
    if (!v) return this.stoppedAt;
    return Math.max(0, Math.min(this.duration, v.from + this.ctx.currentTime - v.at));
  }

  async play(from = this.stoppedAt): Promise<boolean> {
    if (!this.buffer || !(await this.prepare()) || !this.buffer) return false;
    this.leave();
    const start = from >= this.duration - 0.05 ? 0 : Math.max(0, from);
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    const gain = this.ctx.createGain();
    const t = this.ctx.currentTime + 0.005;
    gain.gain.setValueAtTime(start > 0.01 ? 0 : 1, t);
    if (start > 0.01) gain.gain.linearRampToValueAtTime(1, t + FADE);
    src.connect(gain).connect(this.input);
    src.start(t, start);
    const voice = { src, gain, at: t, from: start };
    this.voice = voice;
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
      if (this.voice !== voice) return;
      this.voice = null;
      this.stoppedAt = 0;
      this.emit();
    };
    this.emit();
    return true;
  }
  /** lets go of what plays, without a click */
  private leave(): void {
    const v = this.voice;
    if (!v) return;
    this.voice = null;
    const t = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setTargetAtTime(0, t, FADE / 3);
    v.src.stop(t + FADE * 2);
  }
  pause(): void {
    if (!this.voice) return;
    this.stoppedAt = this.position;
    this.leave();
    this.emit();
  }
  /** back to the beginning */
  stop(): void {
    const was = this.voice || this.stoppedAt;
    this.leave();
    this.stoppedAt = 0;
    if (was) this.emit();
  }
  seek(to: number): void {
    const at = Math.max(0, Math.min(this.duration, to));
    if (this.voice) void this.play(at);
    else {
      this.stoppedAt = at;
      this.emit();
    }
  }

  /** gives the memory of the song back */
  close(): void {
    this.stop();
    this.buffer = null;
    this.unit?.dispose();
    this.unit = null;
    this.input.disconnect();
    this.reductions = [0, 0, 0, 0, 0, 0, 0];
    this.emit();
  }
}
