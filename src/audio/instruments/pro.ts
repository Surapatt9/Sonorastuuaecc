import { n } from '@/model/params';
import { dbToGain } from '@/model/time';
import type { Params } from '@/model/types';
import { EV, PolySynth, type SynthEvent } from '../dsp/polysynth';
import { hasWorklets, loadWorklet } from '../worklets/load';
import type { SynthMessage, SynthOptions } from '../worklets/synth.worklet';
import { Finish } from './finish';
import { proSlot, proValue, proVector } from './proParams';
import type { Instrument, Voice } from './types';

/**
 * SONORA PRO SYNTH as an instrument of the studio. Everything it plays is a list of timed events for the audio thread:
 * sent right away while playing live, handed over in one piece for an export.
 */
export class ProInstrument implements Instrument {
  readonly output: AudioNode;
  readonly ready: Promise<void>;
  private readonly gain: GainNode;
  private readonly finish: Finish;
  private readonly live: boolean;
  private node: AudioWorkletNode | null = null;
  /** without AudioWorklet the same synth runs on the page */
  private local: { synth: PolySynth; node: ScriptProcessorNode } | null = null;
  private source: AudioBufferSourceNode | null = null;
  private queue: SynthEvent[] = [];
  private flushing = false;
  private p: Params = {};
  private bpm = 120;
  private values: number[] = [];
  private ids = 0;
  private sounding = 0;
  private disposed = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    trimDb: number,
  ) {
    this.gain = ctx.createGain();
    this.gain.gain.value = dbToGain(trimDb);
    this.finish = new Finish(ctx, true);
    this.gain.connect(this.finish.input);
    this.output = this.finish.output;
    this.live = !(typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext);
    if (!this.live) this.ready = loadWorklet(ctx, 'synth').then(() => {});
    else if (hasWorklets(ctx, 'synth')) {
      this.ready = Promise.resolve();
      queueMicrotask(() => this.start());
    } else
      this.ready = loadWorklet(ctx, 'synth').then(() => {
        this.start();
      });
  }

  private options(): AudioWorkletNodeOptions {
    const o: SynthOptions = { values: this.values, events: this.queue, live: this.live };
    this.queue = [];
    return { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: o };
  }
  private start(): void {
    if (this.disposed || this.node || this.local) return;
    if (hasWorklets(this.ctx, 'synth')) {
      this.node = new AudioWorkletNode(this.ctx, 'sonora-synth', this.options());
      this.node.port.onmessage = (e: MessageEvent<number>) => {
        this.sounding = e.data;
      };
      this.node.connect(this.gain);
      return;
    }
    const synth = new PolySynth(this.ctx.sampleRate);
    synth.set(this.values);
    synth.load(this.queue);
    this.queue = [];
    const node = this.ctx.createScriptProcessor(1024, 0, 2);
    node.onaudioprocess = (e) => {
      const l = e.outputBuffer.getChannelData(0);
      const r = e.outputBuffer.getChannelData(1);
      l.fill(0);
      r.fill(0);
      synth.render(l, r, Math.round(e.playbackTime * this.ctx.sampleRate), l.length);
      this.sounding = synth.active;
    };
    node.connect(this.gain);
    this.local = { synth, node };
  }
  commit(): void {
    if (this.live || this.node || this.source) return;
    if (hasWorklets(this.ctx, 'synth')) {
      this.node = new AudioWorkletNode(this.ctx, 'sonora-synth', this.options());
      this.node.connect(this.gain);
      return;
    }
    const { sampleRate: rate, length } = this.ctx as OfflineAudioContext;
    const synth = new PolySynth(rate);
    synth.set(this.values);
    synth.load(this.queue);
    const buffer = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: rate });
    synth.render(buffer.getChannelData(0), buffer.getChannelData(1), 0, length);
    this.source = this.ctx.createBufferSource();
    this.source.buffer = buffer;
    this.source.connect(this.gain);
    this.source.start(0);
  }

  private send(m: SynthMessage): void {
    if (this.node) this.node.port.postMessage(m);
    else if (this.local) {
      const { synth } = this.local;
      if (m.type === 'set') synth.set(m.values);
      else if (m.type === 'events') m.list.forEach((e) => synth.push(e));
      else if (m.type === 'cancelNotes') synth.cancelNotes(m.time);
      else if (m.type === 'cancelControl') synth.cancelControl(m.time);
    }
  }
  /** events of the same moment travel together */
  private push(e: SynthEvent): void {
    this.queue.push(e);
    if (this.flushing || !this.live) return;
    this.flushing = true;
    queueMicrotask(() => this.flush());
  }
  private flush(): void {
    this.flushing = false;
    if (!this.queue.length || !(this.node || this.local)) return;
    const list = this.queue;
    this.queue = [];
    this.send({ type: 'events', list });
  }
  private frame(t: number): number {
    return Math.max(0, t) * this.ctx.sampleRate;
  }

  /** recordings that belong to the sound come in here: they share its level, its tone and its width */
  get input(): AudioNode {
    return this.gain;
  }
  private readonly voices = new Set<Voice>();
  get activeVoices(): number {
    return this.sounding;
  }

  setParams(p: Params): void {
    this.p = p;
    this.finish.set({ tilt: n(p, 'tone', 50), width: n(p, 'wide') });
    this.update();
  }
  setTempo(bpm: number): void {
    if (bpm === this.bpm) return;
    this.bpm = bpm;
    this.update();
  }
  private update(): void {
    const v = proVector(this.p, this.bpm);
    if (v.length === this.values.length && v.every((x, i) => x === this.values[i])) return;
    this.values = v;
    this.send({ type: 'set', values: v });
  }

  play(pitch: number, velocity: number, when: number, duration: number | null): Voice | null {
    if (this.disposed) return null;
    const at = Math.max(when, this.ctx.currentTime);
    const id = ++this.ids;
    const ring = (n(this.p, 'release', 200) / 1000) * 1.6 + 0.02;
    this.push([this.frame(at), EV.note, id, pitch, velocity, duration === null ? -1 : this.frame(Math.max(0.01, duration))]);
    const voice: Voice = {
      pitch,
      startAt: at,
      endAt: duration === null ? Infinity : at + duration + ring,
      release: (t) => {
        const end = Math.max(t, at + 0.002);
        if (voice.endAt <= end) return;
        this.push([this.frame(end), EV.off, id, 0, 0, 0]);
        voice.endAt = end + ring;
      },
      kill: (t) => {
        const end = Math.max(t, at + 0.0001);
        if (voice.endAt <= end) return;
        this.push([this.frame(end), EV.kill, id, 0, 0, 0]);
        voice.endAt = end + 0.01;
      },
    };
    const now = this.ctx.currentTime;
    if (this.voices.size > 64) for (const v of this.voices) if (v.endAt < now) this.voices.delete(v);
    this.voices.add(voice);
    return voice;
  }

  bend(semitones: number, at: number, slot: 0 | 1 = 0): void {
    this.push([this.frame(at), EV.bend, semitones, slot, 0, 0]);
  }
  wheel(value: number, at: number, slot: 0 | 1 = 0): void {
    this.push([this.frame(at), EV.wheel, value, slot, 0, 0]);
  }
  param(key: string, value: number, at: number, jump = false): void {
    if (key === 'tone' || key === 'wide') return this.finish.param(key === 'tone' ? 'tilt' : 'width', value, at, jump);
    const slot = proSlot(key);
    const i = PolySynth.index(slot);
    if (i >= 0) this.push([this.frame(at), EV.param, i, proValue(slot, { [key]: value }, this.bpm), 0, 0]);
  }
  cancelControl(at: number): void {
    this.flush();
    this.queue = this.queue.filter((e) => e[0] < this.frame(at) || (e[1] !== EV.param && e[1] !== EV.bend && e[1] !== EV.wheel));
    this.send({ type: 'cancelControl', time: this.frame(at) });
    this.finish.cancel(at);
  }

  stopAll(t: number): void {
    this.cancelFrom(t);
    this.push([this.frame(t), EV.stop, 0, 0, 0, 0]);
    for (const v of this.voices) v.endAt = Math.min(v.endAt, t + 0.01);
    this.voices.clear();
  }
  cancelFrom(t: number): void {
    this.flush();
    this.queue = this.queue.filter((e) => e[1] !== EV.note || e[0] < this.frame(t));
    this.send({ type: 'cancelNotes', time: this.frame(t) });
  }

  dispose(): void {
    this.disposed = true;
    this.send({ type: 'dispose' });
    if (this.node) this.node.port.onmessage = null;
    this.node?.disconnect();
    if (this.local) {
      this.local.node.onaudioprocess = null;
      this.local.node.disconnect();
    }
    this.source?.disconnect();
    this.gain.disconnect();
    this.finish.dispose();
  }
}
