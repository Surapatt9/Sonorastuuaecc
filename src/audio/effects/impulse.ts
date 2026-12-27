export type Space = 'room' | 'chamber' | 'hall' | 'plate' | 'cathedral';
interface SpaceShape {
  build: number;
  early: number;
  reflections: number;
  spread: number;
  bright: number;
}
const SHAPES: Record<Space, SpaceShape> = {
  room: { build: 0.004, early: 0.9, reflections: 9, spread: 0.028, bright: 0.85 },
  chamber: { build: 0.012, early: 0.6, reflections: 12, spread: 0.045, bright: 0.9 },
  hall: { build: 0.045, early: 0.45, reflections: 14, spread: 0.085, bright: 0.75 },
  plate: { build: 0.0015, early: 0, reflections: 0, spread: 0, bright: 1 },
  cathedral: { build: 0.13, early: 0.3, reflections: 18, spread: 0.16, bright: 0.62 },
};

function random(seed: number): () => number {
  let x = seed | 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) / 4294967296) * 2 - 1;
  };
}

/**
 * Stereo room response: a burst of early reflections followed by decorrelated noise whose highs die away faster than
 * its lows. Energy is normalised so that changing the room never changes how loud the reverb is.
 */
export function buildImpulse(
  sr: number,
  space: Space,
  decay: number,
  damping: number,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const shape = SHAPES[space] ?? SHAPES.hall;
  const seconds = Math.min(12, decay * 1.15 + shape.build + 0.05);
  const len = Math.ceil(seconds * sr);
  const make = (seed: number): Float32Array<ArrayBuffer> => {
    const out = new Float32Array(len);
    const rnd = random(seed);
    const damp = damping / 100;
    const top = 16000 * shape.bright;
    const bottom = Math.max(400, top * Math.pow(0.045, damp));
    let l1 = 0;
    let l2 = 0;
    let a = 0;
    let env = 0;
    let rise = 0;
    const BLOCK = 32;
    for (let i = 0; i < len; i++) {
      if (i % BLOCK === 0) {
        const t = i / sr;
        // the cutoff falls over the first ~70 % of the tail
        const x = Math.min(1, t / (decay * 0.7));
        const f = top * Math.pow(bottom / top, Math.sqrt(x));
        a = 1 - Math.exp((-2 * Math.PI * Math.min(f, sr * 0.45)) / sr);
        env = Math.exp((-6.908 * t) / decay);
        rise = shape.build > 0 ? 1 - Math.exp((-3 * t) / shape.build) : 1;
      }
      l1 += (rnd() - l1) * a;
      l2 += (l1 - l2) * Math.min(1, a * 1.6);
      out[i] = l2 * env * rise;
    }
    if (shape.reflections) {
      let level = 0;
      for (let i = 0; i < Math.min(len, Math.round(sr * 0.1)); i++) level = Math.max(level, Math.abs(out[i]));
      for (let k = 0; k < shape.reflections; k++) {
        const t = 0.0012 + shape.spread * Math.pow((k + 0.5 + rnd() * 0.45) / shape.reflections, 1.35);
        const at = Math.round(t * sr);
        const g = level * shape.early * 3.2 * (1 - (0.75 * k) / shape.reflections) * (rnd() > 0 ? 1 : -1);
        // each reflection is a short soft click rather than a single sample
        for (let j = 0; j < 7 && at + j < len; j++) out[at + j] += g * [0.12, 0.45, 1, 0.55, 0.05, -0.12, -0.05][j];
      }
    }
    const fade = Math.min(len, Math.round(sr * 0.02));
    for (let i = 0; i < fade; i++) out[len - 1 - i] *= i / fade;
    return out;
  };
  const l = make(0x2f6e2b1);
  const r = make(0x59d2f15);
  let e = 0;
  for (let i = 0; i < len; i++) e += l[i] * l[i] + r[i] * r[i];
  const k = 1 / Math.sqrt(e / 2 || 1);
  for (let i = 0; i < len; i++) {
    l[i] *= k;
    r[i] *= k;
  }
  return [l, r];
}
