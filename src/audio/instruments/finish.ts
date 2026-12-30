import { write } from '../automate';
import { rack, resonanceSend } from './resonator';
import { RAMP } from './toneStage';

/** what the sound panel of the keyboard sets behind an instrument */
export interface FinishSettings {
  /** 50 leaves the sound alone; less takes the upper partials away, more adds new ones */
  brightness: number;
  /** 50 leaves the sound alone; less leans to the lows, more to the highs */
  tilt: number;
  /** open strings or glasses that ring along, 0–100 */
  resonance: number;
  /** percent. A stereo sound is itself at 100; a mono one at 0, and is spread out from there */
  width: number;
  /** stereo tremolo, 0–100 */
  autopan: number;
  /** speed of the stereo tremolo in Hz */
  rate: number;
}
type Key = keyof FinishSettings;

const shelfOf = (v: number): number => (v < 50 ? ((v - 50) / 50) * 22 : ((v - 50) / 50) * 7);
const exciteOf = (v: number): number => (v > 50 ? ((v - 50) / 50) ** 1.3 * 0.55 : 0);
const lowOf = (v: number): number => (v < 50 ? ((50 - v) / 50) * 4 : ((50 - v) / 50) * 7);
const highOf = (v: number): number => (v < 50 ? ((v - 50) / 50) * 14 : ((v - 50) / 50) * 9);
/** left → left, left → right, right → left, right → right */
const sides = (percent: number): [same: number, other: number] => [(1 + percent / 100) / 2, (1 - percent / 100) / 2];
const spreadOf = (percent: number): number => (percent / 100) * 0.6;
/** recordings are full of partials for the strings to answer, so they need less than the glasses do */
const ringOf = (percent: number): number => resonanceSend(percent) * 0.2;

/** both halves of a wave folded up: an octave above whatever goes in, in proportion to it */
const FOLD = Float32Array.from({ length: 1025 }, (_, i) => Math.abs(i / 512 - 1));

/**
 * The last stage of an instrument: brightness, tone, resonance, stereo width and stereo tremolo. While all of them are at
 * rest the sound goes straight through, sample by sample; the parts are only built once one of them is heard.
 */
export class Finish {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly direct: GainNode;
  private chain: {
    wet: GainNode;
    shelf: BiquadFilterNode;
    low: BiquadFilterNode;
    high: BiquadFilterNode;
    bus: GainNode;
    split: ChannelSplitterNode;
    cross: GainNode[];
    merge: ChannelMergerNode;
    pan: StereoPannerNode;
  } | null = null;
  private exciter: { gain: GainNode; nodes: AudioNode[] } | null = null;
  private spread: { left: GainNode; right: GainNode; nodes: AudioNode[] } | null = null;
  private sway: { lfo: OscillatorNode; depth: GainNode } | null = null;
  private ring: { send: GainNode; room: ConvolverNode } | null = null;
  private rate = 5;

  constructor(
    private readonly ctx: BaseAudioContext,
    /** the sound that comes in is the same on both sides */
    private readonly mono: boolean,
  ) {
    this.input = ctx.createGain();
    this.direct = ctx.createGain();
    this.output = ctx.createGain();
    this.input.connect(this.direct).connect(this.output);
  }

  private rest(key: Key): number {
    return key === 'brightness' || key === 'tilt' ? 50 : key === 'width' ? (this.mono ? 0 : 100) : key === 'rate' ? 5 : 0;
  }
  private get to(): (a: AudioParam, v: number) => void {
    const t = this.ctx.currentTime;
    return t === 0
      ? (a, v) => {
          a.value = v;
        }
      : (a, v) => a.setTargetAtTime(v, t, RAMP);
  }

  /** the parts a setting needs; they begin at rest and fade in */
  private open(key: Key, value: number): void {
    const { ctx } = this;
    const gain = (v: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    const filter = (type: BiquadFilterType, hz: number, q = 0.7): BiquadFilterNode => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      return f;
    };
    if (key === 'rate' || value === this.rest(key)) return;
    if (key === 'resonance') {
      if (this.ring) return;
      const send = gain(0);
      const room = ctx.createConvolver();
      room.normalize = false;
      room.buffer = rack(ctx.sampleRate);
      this.input.connect(send).connect(room).connect(this.output);
      this.ring = { send, room };
      return;
    }
    if (!this.chain) {
      const wet = gain(0);
      const bus = gain(1);
      bus.channelCount = 2;
      bus.channelCountMode = 'explicit';
      const c = {
        wet,
        shelf: filter('highshelf', 2000),
        low: filter('lowshelf', 320),
        high: filter('highshelf', 2600),
        bus,
        split: ctx.createChannelSplitter(2),
        cross: [1, 0, 0, 1].map(gain),
        merge: ctx.createChannelMerger(2),
        pan: ctx.createStereoPanner(),
      };
      this.input.connect(c.shelf).connect(c.low).connect(c.high).connect(bus).connect(c.split);
      c.cross.forEach((g, i) => {
        c.split.connect(g, i >> 1);
        g.connect(c.merge, 0, i & 1);
      });
      c.merge.connect(c.pan).connect(wet).connect(this.output);
      this.chain = c;
      this.to(wet.gain, 1);
      this.to(this.direct.gain, 0);
    }
    const c = this.chain;
    if (key === 'brightness' && value > 50 && !this.exciter) {
      const from = filter('highpass', 1400);
      const fold = ctx.createWaveShaper();
      fold.curve = FOLD;
      const above = filter('highpass', 3200);
      const g = gain(0);
      this.input.connect(from).connect(fold).connect(above).connect(g).connect(c.low);
      this.exciter = { gain: g, nodes: [from, fold, above, g] };
    }
    if (key === 'width' && this.mono && !this.spread) {
      // the same sound with its phase turned differently in every octave, added on one side and taken away on the other:
      // wide in stereo, and exactly the original again in mono
      const turns = [190, 480, 1150, 2700, 6100].map((hz, i) => filter('allpass', hz, i % 2 ? 0.55 : 0.8));
      const left = gain(0);
      const right = gain(0);
      let last: AudioNode = c.high;
      for (const x of turns) last = last.connect(x);
      last.connect(left).connect(c.merge, 0, 0);
      last.connect(right).connect(c.merge, 0, 1);
      for (const x of [...turns, left, right]) {
        x.channelCount = 1;
        x.channelCountMode = 'explicit';
      }
      this.spread = { left, right, nodes: [...turns, left, right] };
    }
    if (key === 'autopan' && !this.sway) {
      const lfo = ctx.createOscillator();
      lfo.type = 'triangle';
      lfo.frequency.value = this.rate;
      const depth = gain(0);
      lfo.connect(depth).connect(c.pan.pan);
      lfo.start();
      this.sway = { lfo, depth };
    }
  }

  /** the values behind one setting */
  private targets(key: Key, v: number): [AudioParam, number][] {
    const c = this.chain;
    switch (key) {
      case 'brightness':
        return [
          ...(c ? [[c.shelf.gain, shelfOf(v)] as [AudioParam, number]] : []),
          ...(this.exciter ? [[this.exciter.gain.gain, exciteOf(v)] as [AudioParam, number]] : []),
        ];
      case 'tilt':
        return c
          ? [
              [c.low.gain, lowOf(v)],
              [c.high.gain, highOf(v)],
            ]
          : [];
      case 'width': {
        if (this.mono)
          return this.spread
            ? [
                [this.spread.left.gain, spreadOf(v)],
                [this.spread.right.gain, -spreadOf(v)],
              ]
            : [];
        const [same, other] = sides(v);
        return c ? c.cross.map((g, i) => [g.gain, i === 0 || i === 3 ? same : other]) : [];
      }
      case 'autopan':
        return this.sway ? [[this.sway.depth.gain, (v / 100) * 0.95]] : [];
      case 'rate':
        return this.sway ? [[this.sway.lfo.frequency, v]] : [];
      case 'resonance':
        return this.ring ? [[this.ring.send.gain, ringOf(v)]] : [];
    }
  }

  set(s: Partial<FinishSettings>): void {
    this.rate = s.rate ?? this.rate;
    const { to } = this;
    for (const key of ['brightness', 'tilt', 'resonance', 'width', 'autopan', 'rate'] as const) {
      const v = s[key] ?? this.rest(key);
      this.open(key, v);
      for (const [a, x] of this.targets(key, v)) to(a, x);
    }
  }
  /** one step of an automation curve */
  param(key: Key, value: number, at: number, jump: boolean): void {
    this.open(key, value);
    for (const [a, x] of this.targets(key, value)) write(a, x, at, jump);
  }
  /** everything `param` may have written ahead of time */
  cancel(at: number): void {
    for (const key of ['brightness', 'tilt', 'resonance', 'width', 'autopan', 'rate'] as const)
      for (const [a] of this.targets(key, 0)) a.cancelScheduledValues(at);
  }

  dispose(): void {
    this.sway?.lfo.stop();
    const c = this.chain;
    for (const x of [
      this.input,
      this.direct,
      this.output,
      ...(c ? [c.wet, c.shelf, c.low, c.high, c.bus, c.split, ...c.cross, c.merge, c.pan] : []),
      ...(this.exciter?.nodes ?? []),
      ...(this.spread?.nodes ?? []),
      ...(this.sway ? [this.sway.lfo, this.sway.depth] : []),
      ...(this.ring ? [this.ring.send, this.ring.room] : []),
    ])
      x.disconnect();
  }
}
