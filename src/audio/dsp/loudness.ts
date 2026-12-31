/** ITU-R BS.1770 / EBU R128 integrated loudness, plus sample peak. */

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function shelf(fs: number): Biquad {
  const f0 = 1681.974450955533;
  const G = 3.999843853973347;
  const Q = 0.7071752369554196;
  const K = Math.tan((Math.PI * f0) / fs);
  const Vh = 10 ** (G / 20);
  const Vb = Vh ** 0.4996667741545416;
  const a0 = 1 + K / Q + K * K;
  return {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
}
function highpass(fs: number): Biquad {
  const f0 = 38.13547087602444;
  const Q = 0.5003270373238773;
  const K = Math.tan((Math.PI * f0) / fs);
  const a0 = 1 + K / Q + K * K;
  return { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
}

/** both filters as [b0, b1, b2, a1, a2] of the shelf and [a1, a2] of the high-pass, whose numerator is 1 −2 1 */
export function kFilter(fs: number): Float64Array {
  const a = shelf(fs);
  const b = highpass(fs);
  return Float64Array.of(a.b0, a.b1, a.b2, a.a1, a.a2, b.a1, b.a2);
}

export interface LoudnessReport {
  integrated: number;
  peakDb: number;
}

export function measureLoudness(channels: Float32Array[], fs: number): LoudnessReport {
  const hop = Math.round(fs * 0.1);
  const frames = channels[0]?.length ?? 0;
  const hops = Math.floor(frames / hop);
  const energy = new Float64Array(Math.max(1, hops));
  let peak = 0;
  const S = shelf(fs);
  const H = highpass(fs);
  for (const x of channels) {
    let s1 = 0,
      s2 = 0,
      h1 = 0,
      h2 = 0,
      acc = 0,
      k = 0,
      idx = 0;
    for (let i = 0; i < frames; i++) {
      const v = x[i];
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
      const w = v - S.a1 * s1 - S.a2 * s2;
      const y = S.b0 * w + S.b1 * s1 + S.b2 * s2;
      s2 = s1;
      s1 = w;
      const u = y - H.a1 * h1 - H.a2 * h2;
      const z = u - 2 * h1 + h2;
      h2 = h1;
      h1 = u;
      acc += z * z;
      if (++k === hop) {
        if (idx < hops) energy[idx] += acc / hop;
        idx++;
        acc = 0;
        k = 0;
      }
    }
  }
  const blocks: number[] = [];
  for (let i = 0; i + 4 <= hops; i++) blocks.push((energy[i] + energy[i + 1] + energy[i + 2] + energy[i + 3]) / 4);
  const lufs = (e: number) => -0.691 + 10 * Math.log10(e + 1e-15);
  const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  const loud = blocks.filter((e) => lufs(e) > -70);
  let integrated = -Infinity;
  if (loud.length) {
    const rel = lufs(mean(loud)) - 10;
    const g = loud.filter((e) => lufs(e) > rel);
    integrated = lufs(mean(g.length ? g : loud));
  }
  return { integrated, peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity };
}
