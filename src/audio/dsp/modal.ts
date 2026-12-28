/** One way a bar, bell or glass vibrates: frequency relative to the note, level in dB, seconds until it is 60 dB down. */
export type Mode = readonly [ratio: number, db: number, seconds: number];

/** how long a note of `modes` is worth keeping, seconds */
export const ringTime = (modes: readonly Mode[], hz: number, sr: number, stretch: number, longest: number): number =>
  Math.min(
    longest,
    Math.max(0.05, ...modes.filter(([r]) => r * hz < sr * 0.45).map(([, db, t]) => t * stretch * Math.max(0.3, 1 + db / 60))),
  );

/** Rings a set of modes once. */
export function strike(modes: readonly Mode[], hz: number, sr: number, seconds: number, stretch: number): Float32Array<ArrayBuffer> {
  const n = Math.ceil(seconds * sr);
  const out = new Float32Array(n);
  modes.forEach(([ratio, db, t60]) => {
    const f = hz * ratio;
    if (f > sr * 0.45) return;
    const w = (2 * Math.PI * f) / sr;
    const r = Math.pow(0.001, 1 / (Math.max(0.02, t60 * stretch) * sr));
    const a = 10 ** (db / 20);
    const c1 = 2 * r * Math.cos(w);
    const c2 = -r * r;
    let y1 = (-a * Math.sin(w)) / r;
    let y2 = (-a * Math.sin(2 * w)) / (r * r);
    for (let i = 0; i < n; i++) {
      const y = c1 * y1 + c2 * y2;
      out[i] += y;
      y2 = y1;
      y1 = y;
    }
  });
  // no click at either end
  const up = Math.min(n, Math.round(sr * 0.0008));
  for (let i = 0; i < up; i++) out[i] *= i / up;
  const down = Math.min(n >> 1, Math.round(sr * 0.25));
  for (let i = 0; i < down; i++) out[n - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / down);
  return out;
}

/**
 * The same in stereo. Glass and metal are never perfectly round, so every mode has a twin a few cents away; it is heard to
 * the left and to the right with opposite sign, which beats and gives width but leaves nothing hollow in mono.
 */
export function strikeWide(modes: readonly Mode[], hz: number, sr: number, seconds: number, stretch: number, beat: number, amount = 0.38) {
  const mid = strike(modes, hz, sr, seconds, stretch);
  const twin = strike(modes, hz * 2 ** (beat / 1200), sr, seconds, stretch);
  return [mid.map((v, i) => v + amount * twin[i]), mid.map((v, i) => v - amount * twin[i])];
}

/** Answer of a rack of tuned glasses to a click: three octaves of notes that ring along with whatever is played. */
export function sympathetic(sr: number, seconds: number): Float32Array<ArrayBuffer>[] {
  const modes: Mode[] = Array.from({ length: 37 }, (_, i) => [2 ** (i / 12), -i * 0.16, 2.6 - i * 0.035]);
  const both = strikeWide(modes, 261.63, sr, seconds, 1, 6, 0.7);
  return both.map((d) => {
    const g = 1 / Math.sqrt(d.reduce((e, v) => e + v * v, 1e-9));
    return d.map((v) => v * g);
  });
}
