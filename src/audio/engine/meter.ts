export interface MeterReading {
  peakL: number;
  peakR: number;
  rmsL: number;
  rmsR: number;
}

/** Reads real signal levels. Nothing is computed unless somebody asks. */
export class Meter {
  private readonly split: ChannelSplitterNode;
  private readonly l: AnalyserNode;
  private readonly r: AnalyserNode;
  private static readonly buf = new Float32Array(2048);

  constructor(
    ctx: BaseAudioContext,
    private source: AudioNode,
  ) {
    this.split = ctx.createChannelSplitter(2);
    this.l = ctx.createAnalyser();
    this.r = ctx.createAnalyser();
    for (const a of [this.l, this.r]) a.fftSize = 2048;
    // a mono source has to reach both sides
    this.split.channelCount = 2;
    this.split.channelCountMode = 'explicit';
    source.connect(this.split);
    this.split.connect(this.l, 0);
    this.split.connect(this.r, 1);
  }
  /** measure somewhere else from now on */
  from(source: AudioNode): void {
    this.source.disconnect(this.split);
    this.source = source;
    source.connect(this.split);
  }
  read(): MeterReading {
    const out: MeterReading = { peakL: 0, peakR: 0, rmsL: 0, rmsR: 0 };
    const one = (a: AnalyserNode): [number, number] => {
      const d = Meter.buf;
      a.getFloatTimeDomainData(d);
      let p = 0;
      let e = 0;
      for (let i = 0; i < d.length; i++) {
        const v = d[i];
        const x = v < 0 ? -v : v;
        if (x > p) p = x;
        e += v * v;
      }
      return [p, Math.sqrt(e / d.length)];
    };
    [out.peakL, out.rmsL] = one(this.l);
    [out.peakR, out.rmsR] = one(this.r);
    return out;
  }
  dispose(): void {
    this.split.disconnect();
    this.l.disconnect();
    this.r.disconnect();
  }
}
