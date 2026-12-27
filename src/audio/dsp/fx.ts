/** Transition and texture sounds, computed sample by sample. */
export const FX_RATE = 48000;
type Stereo = [Float32Array, Float32Array];
const TAU = Math.PI * 2;
const rng = (seed: number): (() => number) => {
  let x = seed | 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) / 4294967296) * 2 - 1;
  };
};
/** state-variable filter with a cutoff that may change every sample */
class Svf {
  private a = 0;
  private b = 0;
  low = 0;
  band = 0;
  high = 0;
  run(x: number, hz: number, q: number): void {
    const g = Math.tan((Math.PI * Math.min(hz, FX_RATE * 0.45)) / FX_RATE);
    const k = 1 / q;
    const d = 1 / (1 + g * (g + k));
    const v1 = d * (this.a + g * (x - this.b));
    const v2 = this.b + g * v1;
    this.a = 2 * v1 - this.a;
    this.b = 2 * v2 - this.b;
    this.low = v2;
    this.band = v1;
    this.high = x - k * v1 - v2;
  }
}
function make(sec: number, f: (t: number, u: number, side: 0 | 1) => number, seedless = false): Stereo {
  const n = Math.round(sec * FX_RATE);
  const out: Stereo = [new Float32Array(n), new Float32Array(n)];
  for (const c of [0, 1] as const) for (let i = 0; i < n; i++) out[c][i] = f(i / FX_RATE, i / n, c);
  return seedless ? out : finish(out);
}
function finish(s: Stereo, peak = 0.9): Stereo {
  let m = 0;
  for (const c of s) for (const v of c) m = Math.max(m, Math.abs(v));
  const k = m ? peak / m : 0;
  const n = s[0].length;
  const fi = 96;
  const fo = Math.min(n >> 2, 2400);
  for (const c of s) for (let i = 0; i < n; i++) c[i] *= k * Math.min(1, i / fi, (n - 1 - i) / fo);
  return s;
}
/** a function per channel keeps filters and phases apart */
const per = (f: (side: 0 | 1) => (t: number, u: number) => number): ((t: number, u: number, side: 0 | 1) => number) => {
  const g = [f(0), f(1)];
  return (t, u, c) => g[c](t, u);
};

export const riser = (sec: number): Stereo =>
  make(
    sec,
    per((c) => {
      const n = rng(c ? 77 : 991);
      const f = new Svf();
      let ph = c * 0.3;
      return (_t, u) => {
        f.run(n(), 220 * Math.pow(48, u), 2.4);
        ph += (90 * Math.pow(9, u)) / FX_RATE;
        return (f.band * 0.9 + Math.sin(TAU * ph) * 0.12 * u) * Math.pow(u, 1.7) * (1 + 0.35 * Math.sin(TAU * (4 + 20 * u * u) * _t));
      };
    }),
  );
export const downlifter = (sec: number): Stereo =>
  make(
    sec,
    per((c) => {
      const n = rng(c ? 313 : 97);
      const f = new Svf();
      return (_t, u) => {
        f.run(n(), 9000 * Math.pow(0.02, u), 1.8);
        return f.band * Math.pow(1 - u, 1.6);
      };
    }),
  );
export const impact = (): Stereo =>
  make(
    3.2,
    per((c) => {
      const n = rng(c ? 5 : 61);
      const f = new Svf();
      let ph = 0;
      return (t) => {
        ph += (34 + 90 * Math.exp(-t * 14)) / FX_RATE;
        f.run(n(), 300 + 5200 * Math.exp(-t * 6), 0.8);
        return Math.tanh(Math.sin(TAU * ph) * 1.8) * Math.exp(-t * 2.4) + f.low * 0.7 * Math.exp(-t * 2.1) + n() * 0.5 * Math.exp(-t * 90);
      };
    }),
  );
export const subDrop = (): Stereo =>
  make(
    2.6,
    per(() => {
      let ph = 0;
      return (t, u) => {
        ph += (150 * Math.pow(0.18, u)) / FX_RATE;
        return Math.tanh(Math.sin(TAU * ph) * 1.6) * Math.pow(1 - u, 0.7) * Math.min(1, t * 200);
      };
    }),
  );
export const whoosh = (): Stereo =>
  make(
    1.4,
    per((c) => {
      const n = rng(c ? 19 : 733);
      const f = new Svf();
      return (_t, u) => {
        const x = Math.sin(Math.PI * u);
        f.run(n(), 400 + 5200 * x * x, 1.5);
        return f.band * x * x * (c ? u : 1 - u + 0.25);
      };
    }),
  );
export const zap = (): Stereo =>
  make(
    0.5,
    per(() => {
      let ph = 0;
      return (t) => {
        ph += (120 + 5200 * Math.exp(-t * 26)) / FX_RATE;
        return Math.sin(TAU * ph + 1.6 * Math.sin(TAU * ph * 1.5)) * Math.exp(-t * 9);
      };
    }),
  );
export const reverseCymbal = (sec: number): Stereo => {
  const s = make(
    sec,
    per((c) => {
      const n = rng(c ? 41 : 409);
      const f = new Svf();
      return (t) => {
        f.run(n(), 5200, 0.9);
        return f.high * Math.exp((-t * 4.4) / sec);
      };
    }),
    true,
  );
  for (const c of s) c.reverse();
  return finish(s);
};
export const vinyl = (sec: number): Stereo => {
  const s = make(
    sec,
    per((c) => {
      const n = rng(c ? 8 : 1234);
      const pop = rng(4321);
      const f = new Svf();
      let e = 0;
      let a = 0;
      return () => {
        f.run(n(), 2600, 0.7);
        if (pop() > 0.99984) {
          e = 1;
          a = 0.3 + 0.7 * Math.abs(n());
        }
        e *= 0.93;
        return f.low * 0.035 + e * a * n() * 0.8;
      };
    }),
    true,
  );
  // the ends are cross-faded so that it can be looped for a whole song
  const k = Math.round(FX_RATE * 0.25);
  for (const c of s)
    for (let i = 0; i < k; i++) {
      const w = i / k;
      c[c.length - k + i] = c[c.length - k + i] * (1 - w) + c[i] * w;
    }
  return s.map((c) => c.slice(k)) as Stereo;
};
export const rain = (sec: number): Stereo => {
  const s = make(
    sec,
    per((c) => {
      const n = rng(c ? 222 : 111);
      const f = new Svf();
      const g = new Svf();
      let e = 0;
      return () => {
        f.run(n(), 1500, 0.6);
        if (n() > 0.9975) e = Math.abs(n());
        e *= 0.985;
        g.run(n() * e, 4200, 3);
        return f.high * 0.16 + f.low * 0.1 + g.band * 0.5;
      };
    }),
    true,
  );
  const k = Math.round(FX_RATE * 0.5);
  for (const c of s)
    for (let i = 0; i < k; i++) {
      const w = i / k;
      c[c.length - k + i] = c[c.length - k + i] * Math.sqrt(1 - w) + c[i] * Math.sqrt(w);
    }
  return s.map((c) => c.slice(k)) as Stereo;
};
