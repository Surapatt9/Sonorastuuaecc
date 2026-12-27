const N = 4096;

/** transfer curve of each distortion type; input −1…1 */
export function distortionCurve(mode: string, amount: number): Float32Array<ArrayBuffer> {
  const c = new Float32Array(N);
  const d = Math.max(0, Math.min(1, amount));
  for (let i = 0; i < N; i++) {
    const x = (i / (N - 1)) * 2 - 1;
    let y: number;
    if (mode === 'hard') {
      const k = 1 + d * 22;
      y = Math.max(-1, Math.min(1, x * k));
    } else if (mode === 'fuzz') {
      const k = 4 + d * 60;
      const g = Math.max(0, Math.abs(x) - 0.004 * d);
      y = Math.sign(x) * (1 - Math.exp(-g * k)) * (x < 0 ? 0.82 : 1);
    } else if (mode === 'crush') {
      const steps = Math.pow(2, 8 - d * 6);
      y = Math.round(x * steps) / steps;
    } else if (mode === 'tube') {
      const k = 1 + d * 16;
      const b = 0.16 * d;
      const u = k * (x + b);
      const z = k * b;
      y = u >= 0 ? 1 - Math.exp(-u) : -(1 - Math.exp(u * 0.86));
      y -= 1 - Math.exp(-z);
    } else {
      const k = 1 + d * 18;
      y = Math.tanh(k * x) / Math.tanh(k);
    }
    c[i] = y;
  }
  if (mode === 'tube') {
    let m = 0;
    for (const v of c) m = Math.max(m, Math.abs(v));
    if (m > 0) for (let i = 0; i < N; i++) c[i] /= m;
  }
  return c;
}

/** gain that keeps a −18 dBFS signal about as loud as it was before the curve */
export function curveMakeup(curve: Float32Array): number {
  const A = 0.178;
  let e = 0;
  const M = 256;
  for (let i = 0; i < M; i++) {
    const x = A * Math.sin((2 * Math.PI * i) / M);
    const p = ((x + 1) / 2) * (N - 1);
    const j = Math.floor(p);
    const f = p - j;
    const y = curve[j] * (1 - f) + curve[Math.min(N - 1, j + 1)] * f;
    e += y * y;
  }
  const rms = Math.sqrt(e / M);
  return rms > 0 ? Math.min(4, A / Math.SQRT2 / rms) : 1;
}
