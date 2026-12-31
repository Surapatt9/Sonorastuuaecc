import { Mp3Encoder } from '@breezystack/lamejs';
import type { ChainSettings, MasterSettings, SoundReport } from '@/model/mastering';
import { encodeFlac } from '../dsp/flac';
import { measureLoudness, type LoudnessReport } from '../dsp/loudness';
import { resample } from '../dsp/resample';
import { encodeWav, type BitDepth } from '../dsp/wav';
import { openChain } from '../master/chain';
import { complete, finish, master, measure, type Stereo } from '../master/process';
import { resolve } from '../master/resolve';

/** `target` aims at the loudness in the job, e.g. that of a streaming service */
export type Normalize = 'none' | 'peak' | 'stream' | 'loud' | 'target';
/** the song's mastering: fixed numbers, or settings that are worked out anew for the mix as it is now */
export type MasterJob = { chain: ChainSettings } | { settings: MasterSettings; reference: SoundReport | null; trim?: number[] };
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
  format: 'wav' | 'mp3' | 'flac';
  targetRate: number;
  bitDepth: BitDepth;
  kbps: number;
  mono: boolean;
  normalize: Normalize;
  /** LUFS and dBTP for `normalize: 'target'` */
  target?: { lufs: number; peak: number };
  master?: MasterJob;
  /** keep peaks below this, dBTP, even when nothing else is changed */
  guard?: number;
  tags?: Tags;
}
export interface EncodeResult {
  data: ArrayBuffer;
  mime: string;
  seconds: number;
  before: LoudnessReport;
  after: LoudnessReport;
  gainDb: number;
  /** everything measured on what was written, before a lossy format takes its share */
  report: SoundReport;
}
export type Progress = (fraction: number, stage: 'resample' | 'master' | 'level' | 'encode') => void;

export const NORMALIZE_TARGETS: Record<Normalize, { lufs?: number; peak?: number }> = {
  none: {},
  peak: { peak: -1 },
  stream: { lufs: -14, peak: -1 },
  loud: { lufs: -9.5, peak: -1 },
  target: { lufs: -14, peak: -1 },
};

/** raise or lower the mix to its target; loud targets go through the look-ahead limiter so nothing clips */
function level(
  ch: Float32Array[],
  rate: number,
  mode: Normalize,
  t: { lufs?: number; peak?: number },
): { before: LoudnessReport; after: LoudnessReport; gainDb: number } {
  const before = measureLoudness(ch, rate);
  if (mode === 'none' || !Number.isFinite(before.peakDb)) return { before, after: before, gainDb: 0 };
  if (t.lufs === undefined || !Number.isFinite(before.integrated)) {
    const gainDb = (t.peak ?? -1) - before.peakDb;
    const g = 10 ** (gainDb / 20);
    for (const c of ch) for (let i = 0; i < c.length; i++) c[i] *= g;
    return { before, after: { integrated: before.integrated + gainDb, peakDb: before.peakDb + gainDb }, gainDb };
  }
  const src = ch.map((c) => c.slice());
  let gainDb = t.lufs - before.integrated;
  let after = before;
  // limiting takes a little loudness away again: correct once or twice
  for (let pass = 0; pass < 3; pass++) {
    ch.forEach((c, k) => c.set(src[k]));
    limit(ch, rate, gainDb, t.peak ?? -1);
    after = measureLoudness(ch, rate);
    const miss = t.lufs - after.integrated;
    if (Math.abs(miss) < 0.2 || (miss < 0 && pass > 0)) break;
    gainDb = Math.min(gainDb + miss, 30);
  }
  return { before, after, gainDb };
}

/** gain and ceiling in place; peaks between the samples count too, and what stays below the ceiling is not touched */
function limit(ch: Float32Array[], rate: number, gain: number, ceiling: number): void {
  const chain = openChain();
  chain.on.limiter = chain.on.truepeak = true;
  chain.values.limiter = { drive: gain, release: 90 };
  chain.values.truepeak = { ceiling };
  complete(finish({ l: ch[0], r: ch[1] ?? ch[0].slice() }, rate, chain));
}

/** the last step of the song: every stage of its mastering, in place */
function mastered(s: Stereo, rate: number, job: EncodeJob, progress: Progress): void {
  const m = job.master!;
  const aim = job.normalize === 'target' ? job.target : undefined;
  let chain: ChainSettings;
  let goal: { aim: number; most: number } | null = null;
  if ('chain' in m) chain = m.chain;
  else {
    const r = resolve(m.settings, complete(measure(s, rate)).report, m.reference, 0, m.trim);
    chain = r.chain;
    goal = r.aim === null ? null : { aim: r.aim, most: r.most };
  }
  if (aim) {
    chain = { ...chain, on: { ...chain.on, limiter: true, truepeak: true }, values: { ...chain.values, truepeak: { ceiling: aim.peak } } };
    goal = { aim: aim.lufs, most: aim.lufs > -11 ? 10 : 7 };
  }
  const steps = master(s, rate, chain, goal);
  for (let last = -1; ;) {
    const step = steps.next();
    if (step.done) return;
    if (step.value - last > 0.01) progress((last = step.value), 'master');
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

const mono = (ch: Float32Array[]): Float32Array[] => {
  if (ch.length < 2) return ch;
  const m = new Float32Array(ch[0].length);
  for (let i = 0; i < m.length; i++) m[i] = (ch[0][i] + ch[1][i]) / 2;
  return [m];
};
const MIME = { wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac' } as const;

export function encodeAudio(job: EncodeJob, progress: Progress = () => {}): EncodeResult {
  const rate = job.targetRate;
  let ch = job.channels;
  // mastering works on the stereo image, so both sides are brought together only behind it
  if (job.mono && !job.master) ch = mono(ch);
  if (rate !== job.sampleRate) ch = ch.map((c, k) => resample(c, job.sampleRate, rate, (f) => progress((k + f) / ch.length, 'resample')));
  else ch = ch.map((c) => c.slice());
  if (job.master) {
    progress(0, 'master');
    if (ch.length < 2) ch = [ch[0], ch[0].slice()];
    mastered({ l: ch[0], r: ch[1] }, rate, job, progress);
    if (job.mono) ch = mono(ch);
  }
  progress(0, 'level');
  const mode = job.master ? 'none' : job.normalize;
  const target = mode === 'target' && job.target ? job.target : NORMALIZE_TARGETS[mode];
  const levels = level(ch, rate, mode, target);
  if (job.guard !== undefined) limit(ch, rate, 0, job.guard);
  const { report } = complete(measure({ l: ch[0], r: ch[1] ?? ch[0] }, rate));
  progress(0, 'encode');
  const { tags } = job;
  const data =
    job.format === 'wav'
      ? encodeWav(ch, rate, job.bitDepth)
      : job.format === 'flac'
        ? encodeFlac(
            ch,
            rate,
            job.bitDepth === 16 ? 16 : 24,
            {
              TITLE: tags?.title,
              ARTIST: tags?.artist,
              BPM: tags?.bpm ? String(Math.round(tags.bpm)) : undefined,
              INITIALKEY: tags?.key,
              ENCODER: 'SONORA STUDIO',
            },
            (f) => progress(f, 'encode'),
          )
        : mp3(ch, rate, job.kbps, tags, progress);
  progress(1, 'encode');
  const after = job.guard !== undefined || job.master ? { integrated: report.lufs, peakDb: report.peak } : levels.after;
  return { data, mime: MIME[job.format], seconds: ch[0].length / rate, ...levels, after, report };
}
