/**
 * Drum and effect sounds computed sample by sample. They are rendered once per kit into buffers, so a busy beat costs
 * no more than playing back recordings.
 */
const TAU = Math.PI * 2;

export type DrumVoice =
  | { type: 'kick'; f0?: number; f1?: number; sweep?: number; decay?: number; click?: number; drive?: number; hold?: number }
  | { type: 'snare'; f0?: number; tone?: number; toneDecay?: number; noiseDecay?: number; noiseHz?: number; snap?: number; drive?: number }
  | { type: 'clap'; hz?: number; decay?: number; spread?: number }
  | { type: 'hat'; decay?: number; hz?: number; noise?: number; tune?: number }
  | { type: 'cymbal'; decay?: number; hz?: number; tune?: number; ping?: number }
  | { type: 'tom'; f0?: number; decay?: number; sweep?: number; noise?: number }
  | { type: 'cowbell' }
  | { type: 'rim'; hz?: number }
  | { type: 'shaker'; decay?: number; hz?: number }
  | { type: 'conga'; f0?: number; decay?: number; slap?: number }
  | { type: 'clave'; hz?: number }
  /** loose rivets dancing on a cymbal; meant as a second layer */
  | { type: 'rivets'; decay?: number; hz?: number };

class Rng {
  constructor(private x: number) {}
  next(): number {
    let x = this.x;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.x = x;
    return ((x >>> 0) / 4294967296) * 2 - 1;
  }
}

type FilterType = 'lowpass' | 'highpass' | 'bandpass';
/** RBJ biquad */
export function biquad(x: Float32Array, type: FilterType, f: number | ((i: number) => number), q: number, sr: number): Float32Array {
  const out = new Float32Array(x.length);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0,
    b0 = 0,
    b1 = 0,
    b2 = 0,
    a1 = 0,
    a2 = 0;
  const coeffs = (fc: number) => {
    const w = TAU * Math.min(0.47, Math.max(10, fc) / sr);
    const cs = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    const a0 = 1 + al;
    if (type === 'lowpass') {
      b0 = (1 - cs) / 2 / a0;
      b1 = (1 - cs) / a0;
      b2 = b0;
    } else if (type === 'highpass') {
      b0 = (1 + cs) / 2 / a0;
      b1 = -(1 + cs) / a0;
      b2 = b0;
    } else {
      b0 = al / a0;
      b1 = 0;
      b2 = -al / a0;
    }
    a1 = (-2 * cs) / a0;
    a2 = (1 - al) / a0;
  };
  if (typeof f === 'number') coeffs(f);
  for (let i = 0; i < x.length; i++) {
    if (typeof f !== 'number' && (i & 15) === 0) coeffs(f(i));
    const v = x[i];
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

const make = (sec: number, sr: number, fn: (t: number, i: number) => number): Float32Array => {
  const a = new Float32Array(Math.ceil(sec * sr));
  for (let i = 0; i < a.length; i++) a[i] = fn(i / sr, i);
  return a;
};
const noise = (sec: number, sr: number, seed: number): Float32Array => {
  const r = new Rng(seed);
  return make(sec, sr, () => r.next());
};
const mix = (...parts: [Float32Array, number][]): Float32Array => {
  const a = new Float32Array(Math.max(...parts.map(([p]) => p.length)));
  for (const [p, g] of parts) for (let i = 0; i < p.length; i++) a[i] += p[i] * g;
  return a;
};
const shape = (x: Float32Array, sr: number, env: (t: number) => number): Float32Array => {
  for (let i = 0; i < x.length; i++) x[i] *= env(i / sr);
  return x;
};

/** scale to `peak`, remove clicks at both ends */
function finish(x: Float32Array, sr: number, peak = 0.92): Float32Array {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  const g = m ? peak / m : 1;
  const a = Math.min(16, x.length);
  const f = Math.min(x.length >> 2, Math.round(sr * 0.01));
  for (let i = 0; i < x.length; i++) x[i] *= g * (i < a ? i / a : 1) * (i > x.length - f ? (x.length - i) / f : 1);
  return x;
}

/** six clashing square waves: the metal in every analogue hi-hat */
function metal(sec: number, sr: number, tune: number): Float32Array {
  const f = [205.3, 304.4, 369.6, 522.7, 540, 800].map((v) => v * tune);
  return make(sec, sr, (t) => {
    let s = 0;
    for (const x of f) s += Math.sin(TAU * x * t) > 0 ? 1 : -1;
    return s / 6;
  });
}

export function renderDrum(v: DrumVoice, sr: number): Float32Array {
  switch (v.type) {
    case 'kick': {
      const { f0 = 50, f1 = 190, sweep = 0.035, decay = 0.45, click = 0.4, drive = 1.6, hold = 0 } = v;
      const len = hold + decay * 1.9 + 0.05;
      let ph = 0;
      const body = make(len, sr, (t) => {
        ph += (TAU * (f0 + (f1 - f0) * Math.exp(-t / sweep) + f1 * 1.4 * Math.exp(-t / 0.004))) / sr;
        const e = t < hold ? 1 : Math.exp(-((t - hold) / decay) * 3.2);
        return Math.tanh(Math.sin(ph) * e * drive) / Math.tanh(drive);
      });
      const c = shape(biquad(noise(0.03, sr, 7), 'highpass', 2200, 0.7, sr), sr, (t) => Math.exp(-t / 0.0022));
      return finish(mix([body, 1], [c, click]), sr);
    }
    case 'snare': {
      const { f0 = 185, tone = 0.6, toneDecay = 0.11, noiseDecay = 0.17, noiseHz = 1800, snap = 0.6, drive = 1.2 } = v;
      const len = Math.max(toneDecay, noiseDecay) * 2.6 + 0.05;
      let a = 0,
        z = 0;
      const body = make(len, sr, (t) => {
        const bend = 1 + 0.7 * Math.exp(-t / 0.012);
        a += (TAU * f0 * bend) / sr;
        z += (TAU * f0 * 1.78 * bend) / sr;
        return (Math.sin(a) + 0.55 * Math.sin(z)) * Math.exp((-t / toneDecay) * 2.6);
      });
      const hiss = shape(biquad(noise(len, sr, 11), 'highpass', noiseHz, 0.8, sr), sr, (t) => Math.exp((-t / noiseDecay) * 2.6));
      const crack = shape(biquad(noise(0.04, sr, 12), 'bandpass', 4200, 0.9, sr), sr, (t) => Math.exp(-t / 0.004));
      const x = mix([body, tone], [hiss, 0.8], [crack, snap * 2]);
      for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * drive);
      return finish(x, sr);
    }
    case 'clap': {
      const { hz = 1150, decay = 0.16, spread = 0.0105 } = v;
      const src = biquad(noise(decay * 2.4 + spread * 3, sr, 23), 'bandpass', hz, 1.1, sr);
      return finish(
        biquad(
          shape(src, sr, (t) => {
            const k = Math.min(3, Math.floor(t / spread));
            const u = t - k * spread;
            return k < 3 ? Math.exp(-u / 0.0032) : Math.exp((-u / decay) * 2.8);
          }),
          'highpass',
          500,
          0.7,
          sr,
        ),
        sr,
      );
    }
    case 'hat': {
      const { decay = 0.05, hz = 8200, noise: nz = 0.45, tune = 1.55 } = v;
      const len = decay * 2.6 + 0.02;
      const x = mix([biquad(metal(len, sr, tune), 'bandpass', hz * 1.1, 0.9, sr), 1], [noise(len, sr, 31), nz * 0.35]);
      return finish(
        shape(biquad(biquad(x, 'highpass', hz * 0.82, 0.8, sr), 'highpass', hz * 0.7, 0.7, sr), sr, (t) => Math.exp((-t / decay) * 2.6)),
        sr,
        0.8,
      );
    }
    case 'cymbal': {
      const { decay = 1.4, hz = 5200, tune = 1.9, ping = 0.2 } = v;
      const len = decay * 2.1;
      const x = mix(
        [biquad(metal(len, sr, tune), 'highpass', hz, 0.7, sr), 0.8],
        [biquad(noise(len, sr, 37), 'highpass', hz * 1.1, 0.7, sr), 0.55],
        [make(len, sr, (t) => Math.sin(TAU * 3170 * t) * Math.exp(-t / 0.12)), ping],
      );
      return finish(
        shape(x, sr, (t) => 0.55 * Math.exp((-t / decay) * 2.4) + 0.45 * Math.exp(-t / 0.05)),
        sr,
        0.8,
      );
    }
    case 'tom': {
      const { f0 = 110, decay = 0.32, sweep = 0.05, noise: nz = 0.12 } = v;
      let ph = 0;
      const len = decay * 2.3;
      const body = make(len, sr, (t) => {
        ph += (TAU * f0 * (1 + 0.85 * Math.exp(-t / sweep))) / sr;
        return Math.tanh(1.4 * Math.sin(ph)) * Math.exp((-t / decay) * 2.8);
      });
      return finish(
        mix([body, 1], [shape(biquad(noise(0.09, sr, 41), 'bandpass', 900, 0.8, sr), sr, (t) => Math.exp(-t / 0.018)), nz * 4]),
        sr,
      );
    }
    case 'cowbell':
      return finish(
        biquad(
          make(
            0.42,
            sr,
            (t) =>
              ((Math.sin(TAU * 540 * t) > 0 ? 1 : -1) + (Math.sin(TAU * 800 * t) > 0 ? 1 : -1)) *
              (0.6 * Math.exp(-t / 0.012) + 0.4 * Math.exp(-t / 0.09)),
          ),
          'bandpass',
          1800,
          0.8,
          sr,
        ),
        sr,
        0.8,
      );
    case 'rim': {
      const { hz = 1720 } = v;
      return finish(
        mix(
          [make(0.07, sr, (t) => (Math.sin(TAU * hz * t) + 0.6 * Math.sin(TAU * hz * 0.27 * t)) * Math.exp(-t / 0.009)), 1],
          [shape(biquad(noise(0.02, sr, 43), 'highpass', 3000, 0.7, sr), sr, (t) => Math.exp(-t / 0.0015)), 0.7],
        ),
        sr,
        0.85,
      );
    }
    case 'shaker': {
      const { decay = 0.07, hz = 6200 } = v;
      return finish(
        shape(
          biquad(noise(decay * 2.4, sr, 47), 'bandpass', hz, 0.8, sr),
          sr,
          (t) => Math.min(1, t / 0.012) * Math.exp((-Math.max(0, t - 0.012) / decay) * 3),
        ),
        sr,
        0.75,
      );
    }
    case 'conga': {
      const { f0 = 210, decay = 0.2, slap = 0.25 } = v;
      let ph = 0;
      return finish(
        mix(
          [
            make(decay * 2.4, sr, (t) => {
              ph += (TAU * f0 * (1 + 0.18 * Math.exp(-t / 0.02))) / sr;
              return (Math.sin(ph) + 0.18 * Math.sin(ph * 2.3)) * Math.exp((-t / decay) * 2.6);
            }),
            1,
          ],
          [shape(biquad(noise(0.05, sr, 53), 'bandpass', 2400, 1, sr), sr, (t) => Math.exp(-t / 0.005)), slap * 3],
        ),
        sr,
      );
    }
    case 'rivets': {
      const { decay = 1.1, hz = 7400 } = v;
      const r = new Rng(61);
      const out = new Float32Array(Math.ceil(decay * 3 * sr));
      // each rivet bounces at its own pace, ever faster and softer, as it does on a vibrating plate
      for (let k = 0; k < 7; k++) {
        let t = 0.012 + 0.02 * Math.abs(r.next());
        let gap = 0.05 + 0.018 * r.next();
        const f = hz * (1 + 0.32 * r.next());
        while (t < decay * 2.6 && gap > 0.012) {
          const g = Math.exp((-t / decay) * 1.9) * (0.6 + 0.4 * Math.abs(r.next()));
          const from = Math.round(t * sr);
          for (let i = 0; i < sr * 0.012 && from + i < out.length; i++) {
            const u = i / sr;
            out[from + i] += g * (Math.sin(TAU * f * u) + 0.6 * Math.sin(TAU * f * 1.47 * u)) * Math.exp(-u / 0.0022);
          }
          t += gap * (1 + 0.25 * r.next());
          gap *= 0.985;
        }
      }
      return finish(biquad(out, 'highpass', 3500, 0.7, sr), sr, 0.8);
    }
    case 'clave': {
      const { hz = 2480 } = v;
      return finish(
        make(0.09, sr, (t) => Math.sin(TAU * hz * t) * Math.exp(-t / 0.016)),
        sr,
        0.8,
      );
    }
  }
}

/** dusty sampler: narrow band, coarse steps, a little saturation */
export function lofi(x: Float32Array, sr: number, hz = 5200, bits = 9): Float32Array {
  const y = biquad(biquad(x, 'lowpass', hz, 0.9, sr), 'highpass', 70, 0.7, sr);
  const q = 2 ** (bits - 1);
  const hold = Math.max(1, Math.round(sr / 22050));
  let h = 0;
  for (let i = 0; i < y.length; i++) {
    if (i % hold === 0) h = Math.round(Math.tanh(y[i] * 1.7) * q) / q;
    y[i] = h;
  }
  return finish(biquad(y, 'lowpass', hz * 1.4, 0.7, sr), sr, 0.88);
}

/** tape machine: rounded highs, a little weight around 120 Hz, transients leaned on */
export function tape(x: Float32Array, sr: number, hz = 6000): Float32Array {
  const low = biquad(x, 'bandpass', 120, 0.6, sr);
  const y = biquad(biquad(x, 'lowpass', hz, 0.6, sr), 'highpass', 38, 0.7, sr);
  let peak = 0;
  for (let i = 0; i < y.length; i++) {
    y[i] += low[i] * 0.45;
    peak = Math.max(peak, Math.abs(y[i]));
  }
  const k = 2.1 / (peak || 1);
  for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * k + 0.08) - 0.0798;
  return finish(biquad(y, 'lowpass', hz * 1.5, 0.7, sr), sr, 0.9);
}
