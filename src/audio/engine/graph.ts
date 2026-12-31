import { audibleTracks } from '@/model/clips';
import { activeMaster, type ChainSettings } from '@/model/mastering';
import { dbToGain } from '@/model/time';
import type { Id, InstrumentState, Project, Track } from '@/model/types';
import { restValue, targetsOf } from '../automation/targets';
import { write } from '../automate';
import type { Instrument } from '../instruments/types';
import { MasterNode } from '../master/node';
import { loadWorklet } from '../worklets/load';
import { Booth } from './booth';
import { EffectChain } from './chain';
import { Leaving } from './leaving';
import { Meter } from './meter';
import { InstrumentUnit } from './unit';

const TAU = 0.012;
const MAX_COMP = 0.8;

/** −1.5 dB at the sides: the middle ground between mono sources (which add up) and wide ones (which do not) */
export const panTrim = (pan: number): number => Math.pow(10, (-1.5 * Math.abs(pan)) / 20);

/**
 * One track: instrument or clips → effects → fader and pan → master.
 *
 * Tracks whose effects take less time than those of others are held back before their effects: clips by a delay, notes
 * and curves by being scheduled later. What is played or sung by hand is never held back.
 */
export class TrackChannel {
  readonly input: GainNode;
  readonly chain: EffectChain;
  readonly meter: Meter | null;
  private unit: InstrumentUnit | null = null;
  private readonly leaving: Leaving;
  /** where the clips of an audio track come in */
  readonly clips: DelayNode;
  /** seconds that notes and curves of this track have to be scheduled later than the song says */
  lead = 0;
  private readonly fader: GainNode;
  /** open while this track's instrument is recorded as audio */
  booth: Booth | null = null;
  /** volume and pan curves have their own nodes behind the fader; they exist once a curve does */
  private curve: { gain: GainNode; pan: StereoPannerNode } | null = null;
  private readonly dest: AudioNode;
  private readonly changed: () => void;
  private readonly pan: StereoPannerNode;
  private track: Track | null = null;
  private audible: boolean | null = null;
  private bpm = 0;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly live: boolean,
    dest: AudioNode,
    onLatency: () => void,
  ) {
    this.dest = dest;
    this.changed = onLatency;
    this.input = ctx.createGain();
    this.chain = new EffectChain(ctx, live, onLatency);
    this.leaving = new Leaving(ctx, live);
    this.clips = ctx.createDelay(MAX_COMP);
    this.clips.delayTime.value = 0;
    this.clips.connect(this.input);
    this.fader = ctx.createGain();
    this.fader.channelCount = 2;
    this.fader.channelCountMode = 'explicit';
    this.pan = ctx.createStereoPanner();
    this.input.connect(this.chain.input);
    this.chain.output.connect(this.fader).connect(this.pan).connect(dest);
    this.meter = live ? new Meter(ctx, this.pan) : null;
  }

  get instrument(): Instrument | null {
    return this.unit?.instrument ?? null;
  }

  /** what the hands of the player sound through */
  get played(): Instrument | null {
    return this.booth?.instrument ?? this.instrument;
  }
  /** the expression pedal of whoever plays */
  express(v: number, at: number, jump = false): void {
    if (this.booth) this.booth.express(v, at, jump);
    else this.unit?.express(v, at, 0, jump);
  }
  openBooth(): Booth | null {
    const t = this.track;
    if (!this.booth && t?.instrument) this.booth = new Booth(this.ctx, { ...t, instrument: t.instrument }, this.bpm, this.fader);
    return this.booth;
  }
  /** what still rings fades out by itself */
  closeBooth(): void {
    const b = this.booth;
    this.booth = null;
    if (b) setTimeout(() => b.dispose(), 4000);
  }

  private set(a: AudioParam, v: number): void {
    if (!this.live || !this.track) a.value = v;
    else a.setTargetAtTime(v, this.ctx.currentTime, TAU);
  }

  sync(t: Track, audible: boolean, bpm: number): void {
    const prev = this.track;
    if (!prev || prev.volume !== t.volume || prev.pan !== t.pan || this.audible !== audible) {
      this.set(this.fader.gain, audible ? dbToGain(t.volume) * panTrim(t.pan) : 0);
      this.set(this.pan.pan, t.pan);
    }
    if (!prev || prev.effects !== t.effects || this.bpm !== bpm) this.chain.sync(t.effects, bpm);
    if (prev?.instrument !== t.instrument || this.bpm !== bpm) this.syncInstrument(t.instrument, bpm);
    if (this.booth && (prev?.effects !== t.effects || prev?.instrument !== t.instrument || this.bpm !== bpm)) this.booth.sync(t, bpm);
    if (prev?.automation !== t.automation) this.release(prev, t);
    this.track = t;
    this.audible = audible;
    this.bpm = bpm;
  }

  private syncInstrument(state: InstrumentState | undefined, bpm: number): void {
    if (!state) {
      this.dropInstrument();
      return;
    }
    if (this.unit?.presetId === state.presetId) {
      this.unit.sync(state, bpm);
      return;
    }
    this.dropInstrument();
    this.unit = new InstrumentUnit(this.ctx, this.live, state, bpm, this.changed);
    this.unit.output.connect(this.input);
    this.changed();
  }
  private dropInstrument(): void {
    const old = this.unit;
    if (!old) return;
    this.unit = null;
    this.leaving.add(old);
  }
  stopNotes(t: number): void {
    this.instrument?.stopAll(t);
    this.leaving.stopAll(t);
    this.booth?.stopNotes(t);
  }

  /** curves that are gone or switched off hand their control back to the knob */
  private release(prev: Track | null, t: Track): void {
    const on = (x: Track | null): string[] => (x?.automation ?? []).filter((l) => l.enabled && l.points.length).map((l) => l.target);
    const now = new Set(on(t));
    const gone = on(prev).filter((id) => !now.has(id));
    if (!gone.length) return;
    const at = this.ctx.currentTime;
    this.cancelCurves(at);
    for (const id of gone) this.automate(id, restValue(t, id), at, true);
  }
  /** one step of an automation curve; `at` is the moment the song says, before any effect has delayed the sound */
  automate(target: string, value: number, when: number, jump: boolean): void {
    const [kind, a, b] = target.split(':');
    const own = this.unit?.chain.latency ?? 0;
    // the sound reaches the fader later than it leaves the instrument
    const at = when + this.lead + (kind === 'volume' || kind === 'pan' ? this.latency : kind === 'fx' ? own : 0);
    this.booth?.automate(kind, a, b, value, when + this.lead, own, jump);
    switch (kind) {
      case 'volume':
        write(this.curves().gain.gain, dbToGain(value), at, jump);
        break;
      case 'pan':
        write(this.curves().pan.pan, value / 100, at, jump);
        break;
      case 'pitch':
        this.instrument?.bend?.(value, at, 1, jump);
        break;
      case 'mod':
        this.instrument?.wheel?.(value / 100, at, 1, jump);
        break;
      case 'expression':
        this.unit?.express(value / 100, at, 1, jump);
        break;
      case 'inst':
        this.instrument?.param?.(a, value, at, jump);
        break;
      case 'ifx':
        this.unit?.chain.node(a)?.param?.(b, value, at, jump);
        break;
      case 'fx':
        this.chain.node(a)?.param?.(b, value, at, jump);
        break;
    }
  }
  private curves(): { gain: GainNode; pan: StereoPannerNode } {
    if (!this.curve) {
      this.curve = { gain: this.ctx.createGain(), pan: this.ctx.createStereoPanner() };
      this.pan.disconnect(this.dest);
      this.pan.connect(this.curve.gain).connect(this.curve.pan).connect(this.dest);
      this.meter?.from(this.curve.pan);
    }
    return this.curve;
  }
  /** forget what curves have written ahead of `at` */
  cancelCurves(at: number): void {
    if (this.curve) for (const a of [this.curve.gain.gain, this.curve.pan.pan]) a.cancelScheduledValues(at);
    this.unit?.cancelControl(at);
    this.booth?.cancelControl(at);
  }
  /** can this curve do anything here? */
  has(target: string): boolean {
    return !!this.track && targetsOf(this.track).some((x) => x.id === target);
  }

  get latency(): number {
    return this.chain.latency + (this.unit?.chain.latency ?? 0);
  }
  compensate(seconds: number): void {
    const v = Math.min(MAX_COMP, Math.max(0, seconds));
    this.lead = v;
    if (Math.abs(this.clips.delayTime.value - v) > 1e-6) this.clips.delayTime.value = v;
  }

  dispose(): void {
    const { ctx } = this;
    if (this.live) this.fader.gain.setTargetAtTime(0, ctx.currentTime, 0.005);
    const end = () => {
      this.booth?.dispose();
      this.unit?.dispose();
      this.leaving.dispose();
      this.chain.dispose();
      this.meter?.dispose();
      for (const x of [this.input, this.clips, this.fader, this.pan, this.curve?.gain, this.curve?.pan]) x?.disconnect();
    };
    if (this.live) setTimeout(end, 60);
    else end();
  }
}

/**
 * The whole mixer as audio nodes. It mirrors a project document and touches only what changed, and it is the same code
 * for the speakers and for exports, so what you hear is what you get.
 */
export class MixGraph {
  readonly masterInput: GainNode;
  readonly masterChain: EffectChain;
  readonly masterFader: GainNode;
  readonly masterMeter: Meter | null;
  /** the way from the fader to the speakers: straight on, or through the mastering of the song */
  private readonly straight: GainNode;
  private mastering: { node: MasterNode; gain: GainNode } | null = null;
  private wanted: ChainSettings | null = null;
  private readonly out: GainNode;
  private channels = new Map<Id, TrackChannel>();
  private project: Project | null = null;
  audible = new Set<Id>();

  /** call after `prepare(ctx)` */
  constructor(
    readonly ctx: BaseAudioContext,
    readonly live: boolean,
    dest: AudioNode = ctx.destination,
  ) {
    this.masterInput = ctx.createGain();
    this.masterInput.channelCount = 2;
    this.masterInput.channelCountMode = 'explicit';
    this.masterChain = new EffectChain(ctx, live, () => {});
    this.masterFader = ctx.createGain();
    this.straight = ctx.createGain();
    this.out = ctx.createGain();
    this.masterInput.connect(this.masterChain.input);
    this.masterChain.output.connect(this.masterFader).connect(this.straight).connect(this.out).connect(dest);
    this.masterMeter = live ? new Meter(ctx, this.out) : null;
  }

  static async prepare(ctx: BaseAudioContext): Promise<boolean> {
    const [effects] = await Promise.all([loadWorklet(ctx, 'effects'), loadWorklet(ctx, 'synth')]);
    return effects;
  }
  /** offline only: every note has been scheduled for the instruments that need to know them all */
  commit(): void {
    for (const c of this.channels.values()) c.instrument?.commit?.();
  }

  sync(p: Project): void {
    const prev = this.project;
    if (prev === p) return;
    this.project = p;
    if (prev?.master !== p.master || prev.bpm !== p.bpm) {
      this.masterChain.sync(p.master.effects, p.bpm);
      const v = dbToGain(p.master.volume);
      if (!this.live || !prev) this.masterFader.gain.value = v;
      else this.masterFader.gain.setTargetAtTime(v, this.ctx.currentTime, TAU);
    }
    // files are mastered after the mix, at their own sample rate; here it runs along with the song
    if (this.live && prev?.mastering !== p.mastering) this.syncMastering(activeMaster(p)?.chain ?? null);
    if (prev?.tracks === p.tracks && prev.bpm === p.bpm) return;
    this.audible = audibleTracks(p.tracks);
    const ids = new Set(p.tracks.map((t) => t.id));
    for (const [id, c] of this.channels)
      if (!ids.has(id)) {
        c.dispose();
        this.channels.delete(id);
      }
    for (const t of p.tracks) {
      let c = this.channels.get(t.id);
      if (!c) {
        c = new TrackChannel(this.ctx, this.live, this.masterInput, () => this.align());
        this.channels.set(t.id, c);
      }
      c.sync(t, this.audible.has(t.id), p.bpm);
    }
    this.align();
  }

  private syncMastering(chain: ChainSettings | null): void {
    if (chain === this.wanted) return;
    this.wanted = chain;
    if (chain && this.mastering) this.mastering.node.set(chain);
    else if (!chain) this.bypass();
    else if (MasterNode.ready(this.ctx)) this.insert(chain);
    else
      void loadWorklet(this.ctx, 'master').then((ok) => {
        // meanwhile it may have been changed or switched off again
        if (ok && this.wanted && !this.mastering) this.insert(this.wanted);
      });
  }
  /** one way fades into the other, so that nothing clicks while the song plays */
  private swap(from: GainNode, to: GainNode, wait = 0): void {
    const now = this.ctx.currentTime;
    for (const [p, goal] of [[from.gain, 0] as const, [to.gain, 1] as const]) {
      // a change of mind right after the last one
      p.cancelScheduledValues(now);
      p.setTargetAtTime(goal, now + wait, 0.008);
    }
  }
  private insert(chain: ChainSettings): void {
    const node = new MasterNode(this.ctx, { chain, mastered: true, warm: false, meter: false });
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    this.masterFader.connect(node.node).connect(gain).connect(this.out);
    this.mastering = { node, gain };
    // the sound needs its time through the chain: heard any sooner, it would begin with a jump
    this.swap(this.straight, gain, node.latency + 0.03);
  }
  private bypass(): void {
    const m = this.mastering;
    if (!m) return;
    this.mastering = null;
    this.swap(m.gain, this.straight);
    setTimeout(() => {
      this.masterFader.disconnect(m.node.node);
      m.node.dispose();
      m.gain.disconnect();
    }, 120);
  }
  /** the song is heard through its mastering right now */
  get mastered(): boolean {
    return !!this.mastering;
  }

  /** effects that look ahead delay their own track; hold every other track back by the same amount */
  private align(): void {
    const max = this.trackLatency;
    for (const c of this.channels.values()) c.compensate(max - c.latency);
  }
  /** seconds the slowest track needs for its effects; every other track waits for it */
  get trackLatency(): number {
    let max = 0;
    for (const c of this.channels.values()) max = Math.max(max, c.latency);
    return max;
  }
  /** seconds between scheduling a sound and hearing it at the output */
  get latency(): number {
    return this.trackLatency + this.masterChain.latency + (this.mastering?.node.latency ?? 0);
  }

  /** the insert effects of a track or of the master */
  rack(owner: Id | 'master'): EffectChain | undefined {
    return owner === 'master' ? this.masterChain : this.channels.get(owner)?.chain;
  }
  channel(id: Id): TrackChannel | undefined {
    return this.channels.get(id);
  }
  *all(): IterableIterator<[Id, TrackChannel]> {
    yield* this.channels;
  }

  /** resolves when every instrument has its sounds; rejects with the first one that failed */
  async ready(): Promise<void> {
    await Promise.all([...this.channels.values()].flatMap((c) => [c.instrument?.ready, c.booth?.instrument.ready]));
  }

  stopNotes(t: number): void {
    for (const c of this.channels.values()) c.stopNotes(t);
  }
  cancelCurves(t: number): void {
    for (const c of this.channels.values()) c.cancelCurves(t);
  }

  dispose(): void {
    for (const c of this.channels.values()) c.dispose();
    this.channels.clear();
    this.masterChain.dispose();
    this.masterMeter?.dispose();
    this.mastering?.node.dispose();
    for (const x of [this.masterInput, this.masterFader, this.straight, this.mastering?.gain, this.out]) x?.disconnect();
  }
}
