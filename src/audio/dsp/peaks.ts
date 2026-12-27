/** Min/max overview of real sample data, used to draw every waveform in the app. */
export interface PeakLevel {
  bucket: number;
  data: Int8Array[];
}
export interface Peaks {
  length: number;
  sampleRate: number;
  levels: PeakLevel[];
}

export const BASE_BUCKET = 128;
const toInt8 = (v: number, up: boolean): number => {
  const x = v * 127;
  const r = up ? Math.ceil(x) : Math.floor(x);
  return r > 127 ? 127 : r < -127 ? -127 : r;
};

/** `data[c]` holds [min, max] pairs. Work is sliced so a long file never blocks the interface. */
export async function computePeaks(
  channels: Float32Array[],
  sampleRate: number,
  pause: () => Promise<void> = async () => {},
): Promise<Peaks> {
  const length = channels[0]?.length ?? 0;
  const count = Math.ceil(length / BASE_BUCKET);
  const base: Int8Array[] = [];
  let budget = 0;
  for (const ch of channels) {
    const out = new Int8Array(count * 2);
    for (let i = 0; i < count; i++) {
      let lo = 0,
        hi = 0;
      const e = Math.min(length, (i + 1) * BASE_BUCKET);
      for (let j = i * BASE_BUCKET; j < e; j++) {
        const v = ch[j];
        if (v < lo) lo = v;
        else if (v > hi) hi = v;
      }
      out[i * 2] = toInt8(lo, false);
      out[i * 2 + 1] = toInt8(hi, true);
      budget += BASE_BUCKET;
      if (budget > 2_000_000) {
        budget = 0;
        await pause();
      }
    }
    base.push(out);
  }
  const levels: PeakLevel[] = [{ bucket: BASE_BUCKET, data: base }];
  while (levels[levels.length - 1].data[0]?.length > 2048) levels.push(reduce(levels[levels.length - 1]));
  return { length, sampleRate, levels };
}

function reduce(l: PeakLevel, factor = 4): PeakLevel {
  return {
    bucket: l.bucket * factor,
    data: l.data.map((d) => {
      const n = Math.ceil(d.length / 2 / factor);
      const out = new Int8Array(n * 2);
      for (let i = 0; i < n; i++) {
        let lo = 0,
          hi = 0;
        for (let j = i * factor; j < Math.min(d.length / 2, (i + 1) * factor); j++) {
          if (d[j * 2] < lo) lo = d[j * 2];
          if (d[j * 2 + 1] > hi) hi = d[j * 2 + 1];
        }
        out[i * 2] = lo;
        out[i * 2 + 1] = hi;
      }
      return out;
    }),
  };
}

/** min and max of samples [from, to) as −1…1, taken from the coarsest level that is still exact enough */
export function peakRange(p: Peaks, channel: number, from: number, to: number): [number, number] {
  const span = to - from;
  let level = p.levels[0];
  for (const l of p.levels) if (l.bucket <= span) level = l;
  const d = level.data[Math.min(channel, level.data.length - 1)];
  if (!d) return [0, 0];
  const a = Math.max(0, Math.floor(from / level.bucket));
  const b = Math.min(d.length / 2, Math.max(a + 1, Math.ceil(to / level.bucket)));
  let lo = 0,
    hi = 0;
  for (let i = a; i < b; i++) {
    if (d[i * 2] < lo) lo = d[i * 2];
    if (d[i * 2 + 1] > hi) hi = d[i * 2 + 1];
  }
  return [lo / 127, hi / 127];
}
