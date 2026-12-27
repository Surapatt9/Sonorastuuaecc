/** Phaser and flanger. Both feed back into themselves, which native nodes can only do with a whole block of delay. */
const TAU = Math.PI * 2;
export const MOD_PARAMS = ['rate', 'depth', 'feedback', 'center', 'width'] as const;
export type ModValues = Record<(typeof MOD_PARAMS)[number], number>;

/** all-pass stages swept by a slow sine; mixed with the dry sound they cut moving notches */
export class Phaser {
  private phase = 0;
  private readonly z = new Float64Array(24);
  private readonly last = new Float64Array(2);
  stages = 6;

  constructor(private readonly sr: number) {}

  /** `center` in Hz, `depth`, `feedback` and `width` from 0 to 1 */
  process(l: Float32Array | null, r: Float32Array | null, ol: Float32Array, or: Float32Array, p: ModValues): void {
    const { z, last, sr } = this;
    const n = ol.length;
    const fb = Math.min(0.92, Math.max(0, p.feedback));
    for (let c = 0; c < 2; c++) {
      const x = c ? (r ?? l) : l;
      const out = c ? or : ol;
      const offset = c * p.width * 0.5;
      // the sweep is slow: working out the coefficient four times per block is plenty
      const step = Math.max(1, n >> 2);
      let y = last[c];
      for (let i = 0; i < n; i += step) {
        const s = Math.sin(TAU * (this.phase + offset + (p.rate * i) / sr));
        const f = Math.min(sr * 0.45, Math.max(20, p.center * Math.pow(2, s * p.depth * 2.2)));
        const t = Math.tan((Math.PI * f) / sr);
        const a = (t - 1) / (t + 1);
        const end = Math.min(n, i + step);
        for (let j = i; j < end; j++) {
          let v = (x ? x[j] : 0) + y * fb;
          for (let k = 0; k < this.stages; k++) {
            const q = c * 12 + k;
            const w = a * v + z[q];
            z[q] = v - a * w;
            v = w;
          }
          y = v;
          out[j] = v;
        }
      }
      last[c] = Math.abs(y) < 1e-15 ? 0 : y;
    }
    for (let i = 0; i < 24; i++) if (Math.abs(z[i]) < 1e-15) z[i] = 0;
    this.phase = (this.phase + (p.rate * n) / sr) % 1;
  }
}

/** a very short moving delay with feedback */
export class Flanger {
  private readonly size: number;
  private readonly buf: Float32Array[];
  private w = 0;
  private phase = 0;

  constructor(private readonly sr: number) {
    this.size = Math.ceil(sr * 0.03);
    this.buf = [new Float32Array(this.size), new Float32Array(this.size)];
  }

  /** `center` is the middle of the sweep in seconds, `feedback` from −1 to 1 */
  process(l: Float32Array | null, r: Float32Array | null, ol: Float32Array, or: Float32Array, p: ModValues): void {
    const { size, sr } = this;
    const n = ol.length;
    const fb = Math.min(0.94, Math.max(-0.94, p.feedback));
    const mid = Math.min(0.012, Math.max(0.0002, p.center));
    for (let c = 0; c < 2; c++) {
      const x = c ? (r ?? l) : l;
      const out = c ? or : ol;
      const b = this.buf[c];
      let w = this.w;
      for (let i = 0; i < n; i++) {
        const s = Math.sin(TAU * (this.phase + (p.rate * i) / sr + c * p.width * 0.25));
        let pos = w - Math.max(1.5, mid * (1 + s * p.depth * 0.95) * sr);
        if (pos < 0) pos += size;
        const k = pos | 0;
        const f = pos - k;
        const y0 = b[(k + size - 1) % size];
        const y1 = b[k];
        const y2 = b[(k + 1) % size];
        const y3 = b[(k + 2) % size];
        const c1 = 0.5 * (y2 - y0);
        const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
        const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
        const v = ((c3 * f + c2) * f + c1) * f + y1;
        const q = (x ? x[i] : 0) + v * fb;
        b[w] = Math.abs(q) < 1e-15 ? 0 : q;
        out[i] = v;
        if (++w >= size) w = 0;
      }
    }
    this.w = (this.w + n) % size;
    this.phase = (this.phase + (p.rate * n) / sr) % 1;
  }
}
