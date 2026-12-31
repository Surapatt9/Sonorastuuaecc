/**
 * Doubling and halving of the sample rate with one short symmetric filter. Every second weight of it is zero, so only the
 * samples in between have to be computed.
 */
export class Half {
  /** weights of the neighbours on one side, nearest first */
  private readonly c: Float64Array;
  private readonly K: number;
  private readonly h: Float64Array;

  /** `K` neighbours on each side; `beta` trades steepness for silence beyond the edge */
  constructor(K: number, beta: number) {
    this.K = K;
    this.c = new Float64Array(K);
    let sum = 0;
    for (let j = 0; j < K; j++) {
      const x = 2 * j + 1;
      const a = (Math.PI * x) / 2;
      const w = i0(beta * Math.sqrt(Math.max(0, 1 - (x / (2 * K)) ** 2))) / i0(beta);
      this.c[j] = (Math.sin(a) / a) * w;
      sum += 2 * this.c[j];
    }
    for (let j = 0; j < K; j++) this.c[j] /= sum;
    this.h = new Float64Array(4 * K + 1024);
  }

  /** `count` samples in, twice as many out; late by K samples of the input */
  up(x: Float64Array, count: number, y: Float64Array): void {
    const { K, c, h } = this;
    const past = 2 * K - 1;
    for (let i = 0; i < count; i++) h[past + i] = x[i];
    for (let i = 0; i < count; i++) {
      // the newest sample is h[past + i]; the new one lies between h[m] and h[m + 1]
      const m = i + K - 1;
      let v = 0;
      for (let j = 0; j < K; j++) v += c[j] * (h[m - j] + h[m + 1 + j]);
      y[2 * i] = h[m];
      y[2 * i + 1] = v;
    }
    h.copyWithin(0, count, count + past);
  }

  /** `count` samples out of twice as many; late by K − 1 samples of the output */
  down(y: Float64Array, count: number, x: Float64Array): void {
    const { K, c, h } = this;
    const past = 4 * K - 2;
    const all = 2 * count;
    for (let i = 0; i < all; i++) h[past + i] = y[i];
    for (let i = 0; i < count; i++) {
      const m = 2 * i + 2 * K;
      let v = h[m];
      for (let j = 0, k = 1; j < K; j++, k += 2) v += c[j] * (h[m - k] + h[m + k]);
      x[i] = v * 0.5;
    }
    h.copyWithin(0, all, all + past);
  }
}

function i0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 40; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
    if (term < sum * 1e-12) break;
  }
  return sum;
}
