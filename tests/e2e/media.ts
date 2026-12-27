import { execFileSync } from 'node:child_process';

/** exported files are checked with ffmpeg, a program that knows nothing about this app */
export const hasFfmpeg = ((): boolean => {
  try {
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
export interface Probe {
  codec: string;
  rate: number;
  channels: number;
  seconds: number;
  bits: number;
  sampleFormat: string;
  bitRate: number;
  format: string;
  tags: Record<string, string>;
}
export function probe(file: string): Probe {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).toString()) as {
    streams: Record<string, string>[];
    format: Record<string, unknown> & { tags?: Record<string, string> };
  };
  const s = j.streams.find((x) => x.codec_type === 'audio')!;
  return {
    codec: s.codec_name,
    rate: Number(s.sample_rate),
    channels: Number(s.channels),
    seconds: Number(j.format.duration),
    bits: Number(s.bits_per_raw_sample ?? s.bits_per_sample),
    sampleFormat: s.sample_fmt,
    bitRate: Number(j.format.bit_rate),
    format: String(j.format.format_name),
    tags: j.format.tags ?? {},
  };
}
/** samples as a computer program would read them, both channels averaged into one */
export function pcm(file: string, rate = 44100): Float32Array {
  const mono = probe(file).channels === 2 ? 'pan=mono|c0=0.5*c0+0.5*c1' : 'anull';
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-af', mono, '-f', 'f32le', '-ac', '1', '-ar', String(rate), '-'], {
    maxBuffer: 1 << 30,
  });
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength >> 2);
}
export const rms = (x: Float32Array, from = 0, to = x.length): number => {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, to - from));
};
export const db = (x: number): number => 20 * Math.log10(Math.max(1e-9, x));
/** strength of one frequency (Goertzel, Hann window), as amplitude of a sine */
export function tone(x: Float32Array, hz: number, from: number, to: number, rate = 44100): number {
  const n = to - from;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    const p = (2 * Math.PI * hz * i) / rate;
    re += x[from + i] * w * Math.cos(p);
    im += x[from + i] * w * Math.sin(p);
  }
  return (4 * Math.hypot(re, im)) / n;
}
