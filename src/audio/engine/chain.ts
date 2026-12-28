import type { EffectInstance, Params } from '@/model/types';
import { createEffectNode, type EffectNode } from '../effects/nodes';

interface Slot {
  effect: EffectInstance;
  node: EffectNode;
  params: Params;
  bpm: number;
}

/**
 * Insert effects of a channel. Knob moves go straight to the running nodes; adding, removing, reordering or bypassing
 * an effect rewires the chain behind a fade of a few milliseconds.
 */
export class EffectChain {
  readonly input: GainNode;
  readonly output: GainNode;
  private slots = new Map<string, Slot>();
  private wired: string[] | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private dry = false;
  private want: { effects: EffectInstance[]; bpm: number } = { effects: [], bpm: 120 };

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly live: boolean,
    private readonly onLatency: () => void,
  ) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
  }

  get latency(): number {
    return (this.wired ?? []).reduce((n, id) => n + (this.slots.get(id)?.node.latency ?? 0), 0);
  }
  node(effectId: string): EffectNode | undefined {
    return this.slots.get(effectId)?.node;
  }

  /** let the sound pass untouched, to compare; the effects keep their settings and come back with `false` */
  compare(dry: boolean): void {
    if (this.dry === dry) return;
    this.dry = dry;
    this.sync(this.want.effects, this.want.bpm);
  }
  private get active(): EffectInstance[] {
    return this.dry ? [] : this.want.effects.filter((e) => e.enabled);
  }

  sync(effects: EffectInstance[], bpm: number): void {
    this.want = { effects, bpm };
    const on = this.active;
    const order = on.map((e) => e.id);
    let moved = false;
    for (const e of on) {
      const s = this.slots.get(e.id);
      if (s && (s.params !== e.params || s.bpm !== bpm)) {
        const late = s.node.latency;
        s.node.set(e.params, bpm);
        moved ||= s.node.latency !== late;
        s.params = e.params;
        s.bpm = bpm;
      }
    }
    if (moved) this.onLatency();
    if (this.wired && order.length === this.wired.length && order.every((id, i) => id === this.wired![i])) return;
    if (!this.live || !this.wired || this.ctx.state !== 'running') {
      this.rewire();
      return;
    }
    if (this.timer) return;
    const t = this.ctx.currentTime;
    this.output.gain.setTargetAtTime(0, t, 0.003);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.rewire();
      const n = this.ctx.currentTime;
      this.output.gain.cancelScheduledValues(n);
      this.output.gain.setTargetAtTime(1, n + 0.004, 0.004);
    }, 18);
  }

  private rewire(): void {
    const { bpm } = this.want;
    const on = this.active;
    this.input.disconnect();
    for (const s of this.slots.values()) s.node.output.disconnect();
    const keep = new Set(on.map((e) => e.id));
    for (const [id, s] of this.slots)
      if (!keep.has(id)) {
        s.node.dispose();
        this.slots.delete(id);
      }
    let tail: AudioNode = this.input;
    for (const e of on) {
      let s = this.slots.get(e.id);
      if (!s) {
        s = { effect: e, node: createEffectNode(this.ctx, e.type, e.params, bpm, this.live), params: e.params, bpm };
        this.slots.set(e.id, s);
      }
      tail.connect(s.node.input);
      tail = s.node.output;
    }
    tail.connect(this.output);
    this.wired = on.map((e) => e.id);
    this.onLatency();
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.input.disconnect();
    this.output.disconnect();
    for (const s of this.slots.values()) s.node.dispose();
    this.slots.clear();
  }
}
