import { write } from '../automate';

/**
 * Pitch bend and modulation wheel for instruments made of native nodes. The bus carries one signal that every voice adds
 * to its pitch. Voices are only connected once a wheel moves, because a pitch that is driven from outside costs far more.
 */
export class PitchBus {
  readonly output: GainNode;
  private readonly hand: ConstantSourceNode;
  private readonly lane: ConstantSourceNode;
  private readonly vibrato: GainNode[];
  private readonly voices = new Set<{ connect: () => void; wired: boolean }>();
  private active = false;

  /** `scale` turns semitones into what the voices add: cents, or a change of playback rate */
  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly lfo: AudioNode,
    private readonly scale: (semitones: number) => number,
  ) {
    this.output = ctx.createGain();
    const source = (): ConstantSourceNode => {
      const c = ctx.createConstantSource();
      c.offset.value = 0;
      c.connect(this.output);
      c.start();
      return c;
    };
    this.hand = source();
    this.lane = source();
    this.vibrato = [0, 1].map(() => {
      const g = ctx.createGain();
      g.gain.value = 0;
      lfo.connect(g).connect(this.output);
      return g;
    });
  }

  private wake(): void {
    if (this.active) return;
    this.active = true;
    for (const v of this.voices) this.wire(v);
  }
  private wire(v: { connect: () => void; wired: boolean }): void {
    if (v.wired) return;
    v.wired = true;
    v.connect();
  }
  /** returns what to call when the voice has ended */
  add(connect: () => void, disconnect: () => void): () => void {
    const v = { connect, wired: false };
    this.voices.add(v);
    if (this.active) this.wire(v);
    return () => {
      this.voices.delete(v);
      if (v.wired) disconnect();
    };
  }

  private move(a: AudioParam, value: number, at: number, slot: number, jump: boolean): void {
    const t = Math.max(at, this.ctx.currentTime);
    if (slot) write(a, value, t, jump);
    // a hand on the wheel arrives in steps: glide between them
    else a.setTargetAtTime(value, t, 0.006);
  }
  bend(semitones: number, at: number, slot: 0 | 1, jump: boolean): void {
    if (semitones) this.wake();
    if (this.active) this.move((slot ? this.lane : this.hand).offset, this.scale(semitones), at, slot, jump);
  }
  wheel(value: number, at: number, slot: 0 | 1, jump: boolean): void {
    if (value) this.wake();
    if (this.active) this.move(this.vibrato[slot].gain, this.scale(value * 0.5), at, slot, jump);
  }
  cancel(at: number): void {
    this.lane.offset.cancelScheduledValues(at);
    this.vibrato[1].gain.cancelScheduledValues(at);
  }
  dispose(): void {
    for (const c of [this.hand, this.lane]) {
      c.stop();
      c.disconnect();
    }
    for (const g of this.vibrato) {
      this.lfo.disconnect(g);
      g.disconnect();
    }
    this.output.disconnect();
  }
}
