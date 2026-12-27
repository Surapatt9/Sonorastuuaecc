/**
 * Band-limited sample-rate conversion: a Kaiser-windowed sinc evaluated from a finely tabulated kernel.
 * Browsers resample AudioBufferSourceNodes with linear interpolation, which is audible on exports, so the final mix
 * goes through this instead.
 */
const TABLE = 512;

function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 32; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
    if (term < sum * 1e-12) break;
  }
  return sum;
}

function kernel(half: number, cutoff: number, beta: number): Float64Array {
  const out = new Float64Array(half * TABLE + 2);
  const i0 = besselI0(beta);
  for (let i = 0; i <= half * TABLE; i++) {
    const x = i / TABLE;
    const w = besselI0(beta * Math.sqrt(Math.max(0, 1 - (x / half) ** 2))) / i0;
    const a = Math.PI * x * cutoff;
    out[i] = cutoff * (x === 0 ? 1 : Math.sin(a) / a) * w;
  }
  return out;
}

export function resample(input: Float32Array, from: number, to: number, onProgress?: (f: number) => void): Float32Array {
  if (from === to) return input;
  const ratio = to / from;
  const cutoff = Math.min(1, ratio) * 0.968;
  const half = Math.ceil(32 / Math.min(1, ratio));
  const h = kernel(half, cutoff, 9);
  const n = Math.round(input.length * ratio);
  const out = new Float32Array(n);
  const step = from / to;
  for (let i = 0; i < n; i++) {
    const pos = i * step;
    const c = Math.floor(pos);
    const frac = pos - c;
    let acc = 0;
    const lo = Math.max(0, c - half + 1);
    const hi = Math.min(input.length - 1, c + half);
    for (let j = lo; j <= hi; j++) {
      const d = Math.abs(j - c - frac) * TABLE;
      const k = d | 0;
      acc += input[j] * (h[k] + (h[k + 1] - h[k]) * (d - k));
    }
    out[i] = acc;
    if (onProgress && (i & 0x3ffff) === 0) onProgress(i / n);
  }
  return out;
}
