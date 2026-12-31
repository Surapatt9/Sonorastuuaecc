import { PitchDetector, PitchFollower } from '../dsp/tuning';

export interface Reading {
  /** what is heard, wherever it lies; null while there is no clear note */
  hz: number | null;
  /** RMS of the input before it is filtered, dB of full scale */
  level: number;
}

/** Listens to one range of a signal. The filters keep the rest of the band and the room out, the detector finds the note. */
export class TunerEar {
  private readonly input: GainNode;
  private readonly whole: AnalyserNode;
  private readonly band: AnalyserNode;
  private readonly cut: BiquadFilterNode[];
  private readonly top: BiquadFilterNode[];
  private detector: PitchDetector;
  private readonly follower = new PitchFollower();
  private last: number | null = null;
  private readonly samples: Float32Array<ArrayBuffer>;
  private readonly loud = new Float32Array(2048);

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly source: AudioNode,
    band: { low: number; high: number },
  ) {
    // both inputs of an interface count: the instrument may be plugged into either
    this.input = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit' });
    this.whole = new AnalyserNode(ctx, { fftSize: 2048 });
    this.band = new AnalyserNode(ctx, { fftSize: 32768 });
    this.samples = new Float32Array(this.band.fftSize);
    const filter = (type: BiquadFilterType): BiquadFilterNode => new BiquadFilterNode(ctx, { type, Q: 0 });
    this.cut = [filter('highpass'), filter('highpass')];
    this.top = [filter('lowpass'), filter('lowpass')];
    source.connect(this.input);
    this.input.connect(this.whole);
    [...this.cut, ...this.top, this.band].reduce<AudioNode>((a, b) => a.connect(b), this.input);
    this.detector = this.listen(band);
  }
  setBand(band: { low: number; high: number }): void {
    this.follower.reset();
    this.last = null;
    this.detector = this.listen(band);
  }
  private listen({ low, high }: { low: number; high: number }): PitchDetector {
    const rate = this.ctx.sampleRate;
    for (const f of this.cut) f.frequency.value = low * 0.8;
    // the first overtones help to tell the octave
    for (const f of this.top) f.frequency.value = Math.min(high * 2.5, 7000, rate * 0.45);
    // it looks further down than the range goes, or the overtones of a low note would pass for a note inside
    return new PitchDetector(rate, Math.max(25, low / 3));
  }
  /** to be called about twenty times a second */
  read(): Reading {
    this.whole.getFloatTimeDomainData(this.loud);
    let e = 0;
    for (const v of this.loud) e += v * v;
    this.band.getFloatTimeDomainData(this.samples);
    this.last = this.detector.detect(this.samples, this.last)?.hz ?? null;
    return { hz: this.follower.push(this.last), level: 10 * Math.log10(e / this.loud.length + 1e-12) };
  }
  dispose(): void {
    try {
      this.source.disconnect(this.input);
    } catch {
      /* the device is gone already */
    }
    for (const n of [this.input, ...this.cut, ...this.top]) n.disconnect();
  }
}
