import { Mp3Encoder } from '@breezystack/lamejs';
import { Limiter } from '../dsp/dynamics';
import { measureLoudness, type LoudnessReport } from '../dsp/loudness';
import { resample } from '../dsp/resample';
import { encodeWav, type BitDepth } from '../dsp/wav';

export type Normalize = 'none' | 'peak' | 'stream' | 'loud';
export interface Tags {
  title?: string;
  artist?: string;
  bpm?: number;
  key?: string;
}
export interface EncodeJob {
  channels: Float32Array[];
  /** rate the audio was rendered at */
  sampleRate: number;
  format: 'wav' | 'mp3';
  targetRate: number;
  bitDepth: BitDepth;
  kbps: number;
  mono: boolean;
  normalize: Normalize;
  tags?: Tags;
}
export interface EncodeResult {
  data: ArrayBuffer;
  mime: string;
  seconds: number;
  before: LoudnessReport;
  after: LoudnessReport;
  gainDb: number;
}
export type Progress = (fraction: number, stage: 'resample' | 'level' | 'encode') => void;

export const NORMALIZE_TARGETS: Record<Normalize, { lufs?: number; peak?: number }> = {
  none: {},
  peak: { peak: -1 },
  stream: { lufs: -14, peak: -1 },
  loud: { lufs: -9.5, peak: -1 },
};

/** raise or lower the mix to its target; loud targets go through the look-ahead limiter so nothing clips */
function level(ch: Float32Array[], rate: number, mode: Normalize): { before: LoudnessReport; after: LoudnessReport; gainDb: number } {
  const before = measureLoudness(ch, rate);
  const t = NORMALIZE_TARGETS[mode];
  if (mode === 'none' || !Number.isFinite(before.peakDb)) return { before, after: before, gainDb: 0 };
  if (t.lufs === undefined || !Number.isFinite(before.integrated)) {
    const gainDb = (t.peak ?? -1) - before.peakDb;
    const g = 10 ** (gainDb / 20);
    for (const c of ch) for (let i = 0; i < c.length; i++) c[i] *= g;
    return { before, after: { integrated: before.integrated + gainDb, peakDb: before.peakDb + gainDb }, gainDb };
  }
  const ceiling = t.peak ?? -1;
  const src = ch.map((c) => c.slice());
  let gainDb = t.lufs - before.integrated;
  let after = before;
  // limiting takes a little loudness away again: correct once or twice
  for (let pass = 0; pass < 3; pass++) {
    if (before.peakDb + gainDb <= ceiling) {
      const g = 10 ** (gainDb / 20);
      ch.forEach((c, k) => {
        for (let i = 0; i < c.length; i++) c[i] = src[k][i] * g;
      });
    } else limit(src, ch, rate, gainDb, ceiling);
    after = measureLoudness(ch, rate);
    const miss = t.lufs - after.integrated;
    if (Math.abs(miss) < 0.2 || (miss < 0 && pass > 0)) break;
    gainDb = Math.min(gainDb + miss, 30);
  }
  return { before, after, gainDb };
}

function limit(src: Float32Array[], out: Float32Array[], rate: number, gain: number, ceiling: number): void {
  const l = new Limiter(rate);
  l.set({ gain, ceiling, release: 90 });
  const L = src[0];
  const R = src[1] ?? src[0];
  const n = L.length;
  const lat = l.latency;
  const B = 4096;
  const il = new Float32Array(B);
  const ir = new Float32Array(B);
  const ol = new Float32Array(B);
  const or = new Float32Array(B);
  for (let p = 0; p < n + lat; p += B) {
    for (let i = 0; i < B; i++) {
      const k = p + i;
      il[i] = k < n ? L[k] : 0;
      ir[i] = k < n ? R[k] : 0;
    }
    l.process(il, ir, ol, or);
    for (let i = 0; i < B; i++) {
      const k = p + i - lat;
      if (k >= 0 && k < n) {
        out[0][k] = ol[i];
        if (out[1]) out[1][k] = or[i];
      }
    }
  }
}

/** ID3v2.3 with UTF-16 text, so Thai titles show up in players */
export function id3(tags: Tags): Uint8Array {
  const frames: Uint8Array[] = [];
  const add = (id: string, text: string | undefined) => {
    if (!text) return;
    const body = new Uint8Array(3 + text.length * 2);
    body[0] = 1;
    body[1] = 0xff;
    body[2] = 0xfe;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      body[3 + i * 2] = c & 255;
      body[4 + i * 2] = c >> 8;
    }
    const f = new Uint8Array(10 + body.length);
    for (let i = 0; i < 4; i++) f[i] = id.charCodeAt(i);
    new DataView(f.buffer).setUint32(4, body.length);
    f.set(body, 10);
    frames.push(f);
  };
  add('TIT2', tags.title);
  add('TPE1', tags.artist);
  add('TBPM', tags.bpm ? String(Math.round(tags.bpm)) : undefined);
  add('TKEY', tags.key);
  add('TENC', 'SONORA STUDIO');
  const size = frames.reduce((n, f) => n + f.length, 0);
  const out = new Uint8Array(10 + size);
  out.set([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127]);
  let o = 10;
  for (const f of frames) {
    out.set(f, o);
    o += f.length;
  }
  return out;
}

function mp3(ch: Float32Array[], rate: number, kbps: number, tags: Tags | undefined, progress: Progress): ArrayBuffer {
  const enc = new Mp3Encoder(ch.length, rate, kbps);
  const parts: Uint8Array[] = tags ? [id3(tags)] : [];
  const n = ch[0].length;
  const B = 1152;
  const pcm = ch.map(() => new Int16Array(B));
  for (let p = 0; p < n; p += B) {
    const len = Math.min(B, n - p);
    ch.forEach((c, k) => {
      const o = pcm[k];
      for (let i = 0; i < len; i++) {
        const x = Math.round(c[p + i] * 32767);
        o[i] = x > 32767 ? 32767 : x < -32768 ? -32768 : x;
      }
    });
    const block = pcm.map((c) => (len === B ? c : c.subarray(0, len)));
    const out = enc.encodeBuffer(block[0], block[1]);
    if (out.length) parts.push(new Uint8Array(out));
    if ((p / B) % 200 === 0) progress(p / n, 'encode');
  }
  const last = enc.flush();
  if (last.length) parts.push(new Uint8Array(last));
  const total = parts.reduce((a, x) => a + x.length, 0);
  const all = new Uint8Array(total);
  let o = 0;
  for (const x of parts) {
    all.set(x, o);
    o += x.length;
  }
  return all.buffer;
}

export function encodeAudio(job: EncodeJob, progress: Progress = () => {}): EncodeResult {
  let ch = job.channels;
  if (job.mono && ch.length > 1) {
    const m = new Float32Array(ch[0].length);
    for (let i = 0; i < m.length; i++) m[i] = (ch[0][i] + ch[1][i]) / 2;
    ch = [m];
  }
  if (job.targetRate !== job.sampleRate)
    ch = ch.map((c, k) => resample(c, job.sampleRate, job.targetRate, (f) => progress((k + f) / ch.length, 'resample')));
  else ch = ch.map((c) => c.slice());
  progress(0, 'level');
  const report = level(ch, job.targetRate, job.normalize);
  progress(0, 'encode');
  const data = job.format === 'wav' ? encodeWav(ch, job.targetRate, job.bitDepth) : mp3(ch, job.targetRate, job.kbps, job.tags, progress);
  progress(1, 'encode');
  return { data, mime: job.format === 'wav' ? 'audio/wav' : 'audio/mpeg', seconds: ch[0].length / job.targetRate, ...report };
}
