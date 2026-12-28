/** In-place complex FFT, sized once and reused: nothing is allocated on the audio thread. */
export class Fft {
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly rev: Uint32Array;

  constructor(readonly size: number) {
    if (size < 2 || size & (size - 1)) throw new Error('size must be a power of two');
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / size);
    }
    this.rev = new Uint32Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.rev[i] = r;
    }
  }

  forward(re: Float64Array, im: Float64Array): void {
    const { size: n, rev, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j <= i) continue;
      const a = re[i];
      re[i] = re[j];
      re[j] = a;
      const b = im[i];
      im[i] = im[j];
      im[j] = b;
    }
    for (let i = 0; i < n; i += 2) {
      const a = re[i + 1];
      const b = im[i + 1];
      re[i + 1] = re[i] - a;
      im[i + 1] = im[i] - b;
      re[i] += a;
      im[i] += b;
    }
    for (let len = 4; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = n / len;
      for (let i = 0; i < n; i += len)
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const p = i + j;
          const q = p + half;
          const a = re[q] * cos[k] - im[q] * sin[k];
          const b = re[q] * sin[k] + im[q] * cos[k];
          re[q] = re[p] - a;
          im[q] = im[p] - b;
          re[p] += a;
          im[p] += b;
        }
    }
  }
  /** not scaled: divide by `size` where the result is used */
  inverse(re: Float64Array, im: Float64Array): void {
    this.forward(im, re);
  }
}
