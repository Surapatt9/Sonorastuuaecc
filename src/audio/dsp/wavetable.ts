/**
 * Band-limited single-cycle waves. Every wave exists in half-octave steps, each holding only the harmonics that still fit
 * under the Nyquist frequency at that pitch, so high notes stay free of the metallic folding of naive oscillators.
 */
export const WAVES = ['sine', 'triangle', 'sawtooth', 'square', 'pulse', 'organ', 'hollow', 'glass', 'vocal', 'noise'] as const;
export type Wave = (typeof WAVES)[number];

export const TABLE = 4096;
const TOP = 1024;
const LEVELS = 21;

const RECIPES: Partial<Record<Wave, number[]>> = {
  organ: [0, 0.8, 1, 0.55, 0.7, 0, 0.35, 0, 0.45, 0, 0, 0, 0.12, 0, 0, 0, 0.2],
  hollow: [0, 1, 0, 0.42, 0, 0.12, 0, 0.05, 0, 0.02],
  glass: [0, 1, 0.12, 0, 0.3, 0, 0, 0.16, 0, 0, 0, 0.07, 0, 0.04],
  vocal: [0, 0.6, 1, 0.75, 0.3, 0.12, 0.2, 0.28, 0.16, 0.05, 0.03],
};
/** strength of harmonic `k` */
export function harmonic(wave: Wave, k: number): number {
  switch (wave) {
    case 'sine':
      return k === 1 ? 1 : 0;
    case 'triangle':
      return k % 2 ? ((k % 4 === 1 ? 1 : -1) * 8) / (Math.PI * Math.PI * k * k) : 0;
    case 'sawtooth':
      return 2 / (Math.PI * k);
    case 'square':
      return k % 2 ? 4 / (Math.PI * k) : 0;
    case 'pulse':
      return (4 / (Math.PI * k)) * Math.sin(k * Math.PI * 0.22);
    case 'noise':
      return 0;
    default:
      return (RECIPES[wave]![k] ?? 0) * 0.62;
  }
}

/** in-place radix-2 transform with positive exponents */
function transform(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (2 * Math.PI) / len;
    const half = len >> 1;
    for (let k = 0; k < half; k++) {
      const cs = Math.cos(a * k);
      const sn = Math.sin(a * k);
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const x = re[j] * cs - im[j] * sn;
        const y = re[j] * sn + im[j] * cs;
        re[j] = re[i] - x;
        im[j] = im[i] - y;
        re[i] += x;
        im[i] += y;
      }
    }
  }
}

const cache = new Map<Wave, Float32Array[]>();
/** one table per level; the last sample repeats the first so that reading between samples never leaves the table */
export function waveTables(wave: Wave): Float32Array[] {
  let set = cache.get(wave);
  if (!set) {
    set = [];
    for (let level = 0; level < LEVELS; level++) {
      const top = Math.max(1, Math.floor(TOP / 2 ** (level / 2)));
      const re = new Float64Array(TABLE);
      const im = new Float64Array(TABLE);
      for (let k = 1; k <= top; k++) re[k] = harmonic(wave, k);
      transform(re, im);
      const t = new Float32Array(TABLE + 1);
      for (let i = 0; i < TABLE; i++) t[i] = im[i];
      t[TABLE] = t[0];
      set.push(t);
    }
    cache.set(wave, set);
  }
  return set;
}
/** which table is safe for a frequency given as cycles per sample */
export const tableLevel = (cycles: number): number =>
  Math.min(LEVELS - 1, Math.max(0, Math.ceil(2 * Math.log2(Math.max(1e-9, cycles * 2 * TOP)))));
