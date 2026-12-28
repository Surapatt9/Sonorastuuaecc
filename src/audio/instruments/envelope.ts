/** Attack–decay–sustain–release on an AudioParam that always knows its own value, so it can be cut short without clicks. */
export class Envelope {
  private relAt = Infinity;
  private relFrom = 0;
  private relTau = 0.01;
  private readonly decayTau: number;

  constructor(
    private readonly p: AudioParam,
    readonly t0: number,
    private readonly a: number,
    d: number,
    private readonly sus: number,
    private readonly peak: number,
    private readonly base = 0,
  ) {
    this.decayTau = Math.max(0.001, d / 3.5);
    p.setValueAtTime(base, t0);
    if (a > 0.0005) p.linearRampToValueAtTime(peak, t0 + a);
    else p.setValueAtTime(peak, t0);
    if (sus === peak) return;
    // a very short attack may be over before the browser gets to it, and Chromium then begins the decay at the base value:
    // a note that decays to nothing would never be heard
    p.setValueAtTime(peak, t0 + a);
    p.setTargetAtTime(sus, t0 + a, this.decayTau);
  }

  valueAt(t: number): number {
    if (t >= this.relAt) return this.base + (this.relFrom - this.base) * Math.exp(-(t - this.relAt) / this.relTau);
    if (t <= this.t0) return this.base;
    if (this.a > 0.0005 && t < this.t0 + this.a) return this.base + ((this.peak - this.base) * (t - this.t0)) / this.a;
    return this.sus + (this.peak - this.sus) * Math.exp(-(t - this.t0 - this.a) / this.decayTau);
  }

  /** start falling to the base value at `t`; `seconds` is the time to reach about −43 dB */
  release(t: number, seconds: number): void {
    const at = Math.max(t, this.t0);
    const v = this.valueAt(at);
    this.p.cancelScheduledValues(at);
    if (at < this.relAt && this.a > 0.0005 && at < this.t0 + this.a) this.p.linearRampToValueAtTime(v, at);
    else this.p.setValueAtTime(v, at);
    this.relAt = at;
    this.relFrom = v;
    this.relTau = Math.max(0.001, seconds / 5);
    this.p.setTargetAtTime(this.base, at, this.relTau);
  }
}
