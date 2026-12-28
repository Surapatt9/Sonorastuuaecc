import { n } from '@/model/params';
import { dbToGain } from '@/model/time';
import type { PadState, Params } from '@/model/types';
import { createEffectNode, type EffectNode } from '../effects/nodes';

const TAU = 0.012;
const has = (st: PadState | undefined, k: 'low' | 'mid' | 'high' | 'comp' | 'reverb'): boolean => !!st?.[k];
/** a pad only needs a channel of its own once something in it is switched on */
export const needsStrip = (st: PadState | undefined): boolean =>
  has(st, 'low') || has(st, 'mid') || has(st, 'high') || has(st, 'comp') || has(st, 'reverb');

/** one knob: the harder it is turned, the lower the threshold and the steeper the ratio, at about the same loudness */
export const compParams = (amount: number): Params => {
  const c = Math.min(1, Math.max(0, amount / 100));
  return { threshold: -8 - 26 * c, ratio: 2 + 6 * c, knee: 6, attack: 5, release: 90, makeup: 1 + 9 * c, mix: 100 };
};
/** the room all pads of a kit share */
const ROOM: Params = { space: 'room', decay: 1.1, predelay: 8, damping: 38, lowCut: 160, highCut: 12000, width: 100, mix: 100 };
export const ROOM_SECONDS = 1.6;

/** The channel of one drum in the drum mixer: equaliser → compressor → volume and pan → kit, with a send into the room. */
export class PadStrip {
  readonly input: GainNode;
  private readonly eq: BiquadFilterNode[];
  private readonly fader: GainNode;
  private readonly pan: StereoPannerNode;
  private readonly send: GainNode;
  private comp: EffectNode | null = null;
  private amount = 0;
  private fresh = true;

  constructor(
    private readonly ctx: BaseAudioContext,
    out: AudioNode,
    private readonly room: () => AudioNode,
    private readonly basePan: number,
  ) {
    this.input = ctx.createGain();
    this.eq = (
      [
        ['lowshelf', 140, 0],
        ['peaking', 1100, 0.8],
        ['highshelf', 6000, 0],
      ] as [BiquadFilterType, number, number][]
    ).map(([type, hz, q]) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      return f;
    });
    this.fader = ctx.createGain();
    this.pan = ctx.createStereoPanner();
    this.send = ctx.createGain();
    this.send.gain.value = 0;
    this.input.connect(this.eq[0]).connect(this.eq[1]).connect(this.eq[2]);
    this.eq[2].connect(this.fader).connect(this.pan).connect(out);
    this.pan.connect(this.send);
  }
  private wired = false;
  set(st: PadState): void {
    const { ctx, fresh } = this;
    const to = (a: AudioParam, v: number): void => {
      if (fresh) a.value = v;
      else a.setTargetAtTime(v, ctx.currentTime, TAU);
    };
    to(this.eq[0].gain, st.low ?? 0);
    to(this.eq[1].gain, st.mid ?? 0);
    to(this.eq[2].gain, st.high ?? 0);
    to(this.fader.gain, dbToGain(st.gain ?? 0, -60));
    to(this.pan.pan, Math.max(-1, Math.min(1, this.basePan + (st.pan ?? 0))));
    const wet = (st.reverb ?? 0) / 100;
    if (wet && !this.wired) {
      this.send.connect(this.room());
      this.wired = true;
    }
    to(this.send.gain, wet * wet * 2);
    const amount = st.comp ?? 0;
    if (amount !== this.amount) {
      const p = compParams(amount);
      if (!amount) {
        this.eq[2].disconnect();
        this.eq[2].connect(this.fader);
        this.comp?.dispose();
        this.comp = null;
      } else if (this.comp) this.comp.set(p, 120);
      else {
        this.comp = createEffectNode(ctx, 'compressor', p, 120, false);
        this.eq[2].disconnect();
        this.eq[2].connect(this.comp.input);
        this.comp.output.connect(this.fader);
      }
      this.amount = amount;
    }
    this.fresh = false;
  }
  dispose(): void {
    this.comp?.dispose();
    for (const x of [this.input, ...this.eq, this.fader, this.pan, this.send]) x.disconnect();
  }
}
export const createRoom = (ctx: BaseAudioContext, out: AudioNode): EffectNode => {
  const room = createEffectNode(ctx, 'reverb', ROOM, 120, false);
  room.output.connect(out);
  return room;
};
/** seconds a kit rings on because of the room of its mixer */
export const roomTail = (pads: Record<string, PadState> | undefined): number =>
  pads && Object.values(pads).some((s) => n(s as Params, 'reverb') > 0) ? ROOM_SECONDS : 0;
