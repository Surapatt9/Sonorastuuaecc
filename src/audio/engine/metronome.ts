import { clicksBetween, type Click, type ClickPattern } from '@/model/click';
import { beatsToSeconds } from '@/model/time';
import type { TimeSignature } from '@/model/types';
import { renderDrum, type DrumVoice } from '../dsp/drums';
import { Ticker } from './ticker';

export const CLICK_SOUNDS = [
  ['wood', 'ไม้เคาะ'],
  ['beep', 'บี๊ป'],
  ['tick', 'ติ๊กแห้ง'],
  ['clave', 'Clave'],
  ['rim', 'Rimshot'],
  ['cowbell', 'Cowbell'],
  ['hat', 'Hi-Hat'],
  ['shaker', 'Shaker'],
] as const;
export type ClickSound = (typeof CLICK_SOUNDS)[number][0];
export const isClickSound = (s: unknown): s is ClickSound => CLICK_SOUNDS.some(([id]) => id === s);

const DRUMS: Partial<Record<ClickSound, DrumVoice>> = {
  clave: { type: 'clave' },
  rim: { type: 'rim' },
  cowbell: { type: 'cowbell' },
  hat: { type: 'hat', decay: 0.045 },
  shaker: { type: 'shaker', decay: 0.05 },
};

/** Clicks for the metronome and the count-in. They go straight to the speakers, never into the mix or a recording. */
export class Metronome {
  readonly output: GainNode;
  private readonly buffers = new Map<string, AudioBuffer>();
  private playing: { src: AudioBufferSourceNode; gain: GainNode; at: number }[] = [];
  sound: ClickSound = 'wood';
  /** the first beat of a bar; 'same' only makes it higher and louder */
  accentSound: ClickSound | 'same' = 'same';
  pattern: ClickPattern = { subdivision: 1, swing: 0, accents: [] };

  constructor(
    private readonly ctx: BaseAudioContext,
    dest: AudioNode,
  ) {
    this.output = ctx.createGain();
    this.output.connect(dest);
  }

  private buffer(sound: ClickSound): AudioBuffer {
    let b = this.buffers.get(sound);
    if (!b) {
      const sr = this.ctx.sampleRate;
      const voice = DRUMS[sound];
      const len = Math.round(sr * 0.07);
      const d = voice ? renderDrum(voice, sr) : new Float32Array(len);
      if (!voice)
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const on = Math.min(1, t / 0.0006);
          const w = 2 * Math.PI * t;
          d[i] =
            sound === 'beep'
              ? on * Math.exp(-t * 62) * Math.sin(w * 880)
              : sound === 'tick'
                ? on * Math.exp(-t * 480) * (Math.sin(w * 2600) + 0.6 * Math.sin(w * 4100))
                : on * (Math.exp(-t * 130) * Math.sin(w * 1250) + 0.45 * Math.exp(-t * 210) * Math.sin(w * 1250 * 2.71));
        }
      b = new AudioBuffer({ length: d.length, numberOfChannels: 1, sampleRate: sr });
      b.getChannelData(0).set(d);
      this.buffers.set(sound, b);
    }
    return b;
  }

  click(at: number, c: Pick<Click, 'level' | 'kind'>): void {
    const own = c.kind === 'bar' && this.accentSound !== 'same';
    const level = Math.max(0, c.level);
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer(own ? (this.accentSound as ClickSound) : this.sound);
    // stronger beats are louder and higher; a sound of its own needs no second pitch
    src.playbackRate.value = c.kind === 'sub' ? 0.84 : own ? 1 : [1, 1.3, 1.72][level];
    const gain = this.ctx.createGain();
    gain.gain.value = c.kind === 'sub' ? 0.24 : [0.42, 0.6, 0.85][level];
    src.connect(gain).connect(this.output);
    src.start(at);
    const item = { src, gain, at };
    this.playing.push(item);
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
      this.playing = this.playing.filter((x) => x !== item);
    };
  }
  /** all clicks of a stretch of the song */
  schedule(from: number, to: number, ts: TimeSignature, timeAt: (beat: number) => number): void {
    for (const c of clicksBetween(from, to, ts, this.pattern)) this.click(timeAt(c.beat), c);
  }
  /** forget clicks that have not sounded yet */
  cancel(): void {
    const t = this.ctx.currentTime;
    for (const x of this.playing)
      if (x.at > t) {
        x.gain.gain.value = 0;
        x.src.stop();
      }
  }
  setVolume(v: number): void {
    this.output.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01);
  }
}

const AHEAD = 0.12;
/** The metronome on its own, with no song running: the same clicks, placed ahead of time on the audio clock. */
export class FreeClick {
  running = false;
  private bpm = 120;
  private ts: TimeSignature = { beats: 4, unit: 4 };
  /** `beat` is heard at context time `time` */
  private anchor = { time: 0, beat: 0 };
  private cursor = 0;
  private ahead = AHEAD;
  private last = 0;
  private readonly listeners = new Set<() => void>();
  private readonly ticker = new Ticker(() => this.tick());

  constructor(
    private readonly ctx: AudioContext,
    private readonly metronome: Metronome,
    private readonly latency: () => number,
  ) {}
  on(l: () => void): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }
  start(bpm: number, ts: TimeSignature): void {
    if (this.running) return;
    this.bpm = bpm;
    this.ts = ts;
    this.anchor = { time: this.ctx.currentTime + 0.06, beat: 0 };
    this.cursor = 0;
    this.last = this.ctx.currentTime;
    this.running = true;
    this.tick();
    this.ticker.start();
    this.listeners.forEach((l) => l());
  }
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.ticker.stop();
    this.metronome.cancel();
    this.listeners.forEach((l) => l());
  }
  /** a new tempo takes over from the next click on, without a hole */
  set(bpm: number, ts: TimeSignature): void {
    if (bpm === this.bpm && ts.beats === this.ts.beats && ts.unit === this.ts.unit) return;
    if (this.running) {
      this.anchor = { time: this.timeAt(this.cursor), beat: this.cursor };
      if (ts.beats !== this.ts.beats || ts.unit !== this.ts.unit) {
        // begin a new bar
        this.anchor.beat = 0;
        this.cursor = 0;
      }
    }
    this.bpm = bpm;
    this.ts = ts;
  }
  private timeAt(beat: number): number {
    return this.anchor.time + beatsToSeconds(beat - this.anchor.beat, this.bpm);
  }
  /** where the listener is, in beats since the start */
  position(): number {
    if (!this.running) return 0;
    const t = this.ctx.currentTime - this.latency();
    return Math.max(0, this.anchor.beat + ((t - this.anchor.time) * this.bpm) / 60);
  }
  private tick(): void {
    if (!this.running) return;
    const now = this.ctx.currentTime;
    const gap = now - this.last;
    this.last = now;
    this.ahead = Math.min(1.2, Math.max(AHEAD, gap * 2 + 0.04, this.ahead * 0.995));
    const late = now - this.timeAt(this.cursor);
    if (late > 0.25) this.cursor += (late * this.bpm) / 60;
    const to = this.anchor.beat + ((now + this.ahead - this.anchor.time) * this.bpm) / 60;
    if (to <= this.cursor) return;
    this.metronome.schedule(this.cursor, to, this.ts, (b) => this.timeAt(b));
    this.cursor = to;
  }
}
