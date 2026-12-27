/**
 * Stereo echo with filtered feedback. It runs in the AudioWorklet because feedback loops built from native nodes gain
 * an extra render block per repeat in some browsers, which makes echoes drift away from the beat.
 */
export interface DelayParams {
  time: number;
  feedback: number;
  pingpong: number;
  lowCut: number;
  highCut: number;
}

interface Filter {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}
function butterworth(type: 'low' | 'high', hz: number, sr: number): Filter {
  const w = (2 * Math.PI * Math.min(hz, sr * 0.49)) / sr;
  const c = Math.cos(w);
  const alpha = Math.sin(w) * Math.SQRT1_2;
  const a0 = 1 + alpha;
  const k = type === 'low' ? (1 - c) / 2 : (1 + c) / 2;
  return { b0: k / a0, b1: (type === 'low' ? 2 * k : -2 * k) / a0, b2: k / a0, a1: (-2 * c) / a0, a2: (1 - alpha) / a0 };
}

export class StereoDelay {
  static readonly MAX = 5.1;
  private readonly size: number;
  private readonly bl: Float32Array;
  private readonly br: Float32Array;
  private w = 0;
  private cur = -1;
  private target = 1;
  private fb = 0;
  private fbTarget = 0;
  private cross = false;
  private lp: Filter;
  private hp: Filter;
  /** two filters per side, two states each */
  private readonly z = new Float64Array(8);

  constructor(private readonly sr: number) {
    this.size = Math.ceil(sr * StereoDelay.MAX) + 4;
    this.bl = new Float32Array(this.size);
    this.br = new Float32Array(this.size);
    this.lp = butterworth('low', 8000, sr);
    this.hp = butterworth('high', 100, sr);
  }

  set(p: Partial<DelayParams>): void {
    if (p.time !== undefined) this.target = Math.max(1, Math.min(this.size - 3, Math.round(p.time * this.sr)));
    if (this.cur < 0) this.cur = this.target;
    if (p.feedback !== undefined) this.fbTarget = Math.min(0.95, Math.max(0, p.feedback));
    if (p.pingpong !== undefined) this.cross = p.pingpong > 0.5;
    if (p.highCut !== undefined) this.lp = butterworth('low', p.highCut, this.sr);
    if (p.lowCut !== undefined) this.hp = butterworth('high', p.lowCut, this.sr);
  }

  /** writes only the echoes; the dry signal goes around */
  process(l: Float32Array | null, r: Float32Array | null, ol: Float32Array, or: Float32Array): void {
    const { bl, br, size, z, lp, hp } = this;
    let { w, cur, fb } = this;
    for (let i = 0; i < ol.length; i++) {
      // the time glides like a tape machine when it is changed, and rests on whole samples
      if (cur !== this.target) {
        cur += (this.target - cur) * 0.0005;
        if (Math.abs(this.target - cur) < 0.01) cur = this.target;
      }
      fb += (this.fbTarget - fb) * 0.002;
      let pos = w - cur;
      if (pos < 0) pos += size;
      const a = pos | 0;
      const f = pos - a;
      const b = a + 1 >= size ? 0 : a + 1;
      let y = bl[a] + (bl[b] - bl[a]) * f;
      let v = br[a] + (br[b] - br[a]) * f;
      let t = hp.b0 * y + z[0];
      z[0] = hp.b1 * y - hp.a1 * t + z[1];
      z[1] = hp.b2 * y - hp.a2 * t;
      y = t;
      t = lp.b0 * y + z[2];
      z[2] = lp.b1 * y - lp.a1 * t + z[3];
      z[3] = lp.b2 * y - lp.a2 * t;
      y = t;
      t = hp.b0 * v + z[4];
      z[4] = hp.b1 * v - hp.a1 * t + z[5];
      z[5] = hp.b2 * v - hp.a2 * t;
      v = t;
      t = lp.b0 * v + z[6];
      z[6] = lp.b1 * v - lp.a1 * t + z[7];
      z[7] = lp.b2 * v - lp.a2 * t;
      v = t;
      const x = l ? l[i] : 0;
      const q = r ? r[i] : x;
      if (this.cross) {
        bl[w] = (x + q) * 0.5 + fb * v;
        br[w] = fb * y;
      } else {
        bl[w] = x + fb * y;
        br[w] = q + fb * v;
      }
      ol[i] = y;
      or[i] = v;
      if (++w >= size) w = 0;
    }
    for (let i = 0; i < 8; i++) if (Math.abs(z[i]) < 1e-15) z[i] = 0;
    this.w = w;
    this.cur = cur;
    this.fb = fb;
  }
}
