import { zip, type AsyncZippable } from 'fflate';
import { create } from 'zustand';
import { encodeWav, type BitDepth } from '@/audio/dsp/wav';
import { getPreset, isDrumPreset } from '@/audio/instruments/presets';
import { MasterBench, sides } from '@/audio/master/bench';
import { resolve } from '@/audio/master/resolve';
import { targetById } from '@/audio/master/targets';
import type { EncodeJob, Normalize } from '@/audio/render/encode';
import { encode } from '@/audio/render/encodeClient';
import { renderProject, tailSeconds } from '@/audio/render/renderProject';
import { assetIdsOf, audibleTracks, songEnd } from '@/model/clips';
import { activeMaster, mixKey, type LoudnessTargetId, type RenderedMaster, type SoundReport } from '@/model/mastering';
import { targetOf } from '@/audio/automation/targets';
import { writeMidi } from '@/model/midiFile';
import { keyShort } from '@/model/theory';
import { barLength, beatsToSeconds } from '@/model/time';
import type { Id, Project, Track } from '@/model/types';
import { setSettings, useSettings } from '@/store/settings';
import { assetManager } from './assets';
import { getEngine } from './engine';
import { safeName } from './files';

export type ExportFormat = 'mp3' | 'wav' | 'flac' | 'midi' | 'stems';
export type ExportRange = 'song' | 'loop' | 'custom';
export interface ExportOptions {
  format: ExportFormat;
  sampleRate: number;
  bitDepth: BitDepth;
  kbps: number;
  normalize: Normalize;
  /** a mastered song keeps the loudness of its mastering, or gets that of a platform */
  masterLevel: 'own' | 'target';
  target: LoudnessTargetId;
  mono: boolean;
  tail: boolean;
}
/** choices of one export that belong to the song, not to the person */
export interface ExportSpan {
  range: ExportRange;
  /** bars, counted from 1; `to` is included */ from: number;
  to: number;
  title: string;
  /** the song with its mastering, the mix alone, or a master that was rendered to a file */
  source: 'master' | 'mix' | Id;
}

const DEFAULTS: ExportOptions = {
  format: 'mp3',
  sampleRate: 44100,
  bitDepth: 24,
  kbps: 320,
  normalize: 'stream',
  masterLevel: 'own',
  target: 'spotify',
  mono: false,
  tail: true,
};
const KEY = 'sonora.export';
const read = (): ExportOptions => {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ExportOptions>) };
  } catch {
    return DEFAULTS;
  }
};
export const useExportOptions = create<ExportOptions>(() => (typeof window === 'undefined' ? DEFAULTS : read()));
export function setExport(patch: Partial<ExportOptions>): void {
  // MP3 has no 96 kHz
  const next = { ...useExportOptions.getState(), ...patch };
  if (next.format === 'mp3' && next.sampleRate > 48000) next.sampleRate = 48000;
  // and FLAC no numbers with a point
  if (next.format === 'flac' && next.bitDepth === 32) next.bitDepth = 24;
  useExportOptions.setState(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* remembered until the page closes */
  }
}

/** what the export page starts with, when it is opened from a rendered master */
export const useExportSource = create<{ source: Id | null }>(() => ({ source: null }));

export interface Exported {
  blob: Blob;
  name: string;
  format: ExportFormat;
  seconds: number;
  /** measured on what was written; for MP3 the peaks are those of the file as players hear it */
  loudness?: number;
  peakDb?: number;
  gainDb?: number;
  report?: SoundReport;
  /** the sound went through the mastering of the song, or is a rendered master */
  mastered?: boolean;
  /** the finished file, decoded again: what is drawn and played is exactly what was written */
  buffer?: AudioBuffer;
  tracks?: number;
}
interface ExportState {
  status: 'idle' | 'working' | 'done' | 'error';
  stage: string;
  progress: number;
  result: Exported | null;
  error: string;
}
export const useExport = create<ExportState>(() => ({ status: 'idle', stage: '', progress: 0, result: null, error: '' }));
let running: AbortController | null = null;
export function resetExport(): void {
  running?.abort();
  running = null;
  useExport.setState({ status: 'idle', stage: '', progress: 0, result: null, error: '' });
}

/** song range in beats */
export function exportRange(p: Project, s: ExportSpan): [number, number] {
  const bar = barLength(p.timeSignature);
  const end = Math.max(bar, Math.ceil(songEnd(p) / bar - 1e-6) * bar);
  if (s.range === 'loop') return [p.loop.start, p.loop.end];
  if (s.range === 'custom') {
    const a = Math.max(1, Math.min(s.from, s.to));
    return [(a - 1) * bar, Math.max(a, s.to) * bar];
  }
  return [0, end];
}
export const stemTracks = (p: Project): Track[] => {
  const heard = audibleTracks(p.tracks);
  return p.tracks.filter((t) => t.clips.length && heard.has(t.id) && !(t.type === 'midi' && t.midiOut && t.midiOut.type !== 'internal'));
};
export const isSound = (f: ExportFormat): boolean => f === 'mp3' || f === 'wav' || f === 'flac';
/** the rendered master that was chosen, for the formats that have one */
export const masterFile = (p: Project, o: Pick<ExportOptions, 'format'>, s: Pick<ExportSpan, 'source'>): RenderedMaster | undefined =>
  isSound(o.format) ? p.mastering?.masters.find((m) => m.assetId === s.source) : undefined;
/** the mastering on the master bus goes into the file */
export const isMastered = (p: Project, o: Pick<ExportOptions, 'format'>, s: Pick<ExportSpan, 'source'>): boolean =>
  isSound(o.format) && s.source === 'master' && !!activeMaster(p);
const notesOf = (p: Project): Track[] => p.tracks.filter((t) => t.clips.some((c) => c.kind === 'midi' && c.notes.length));
export const exportSeconds = (p: Project, o: ExportOptions, s: ExportSpan): number => {
  const file = masterFile(p, o, s);
  if (file) return file.after.seconds;
  const [a, b] = exportRange(p, s);
  return beatsToSeconds(b - a, p.bpm) + (o.tail && o.format !== 'midi' ? Math.min(4, tailSeconds(p)) : 0);
};
/** bytes, near enough to decide between formats */
export function estimate(p: Project, o: ExportOptions, s: ExportSpan): number {
  const sec = exportSeconds(p, o, s);
  const wav = sec * o.sampleRate * (o.bitDepth / 8);
  switch (o.format) {
    case 'mp3':
      return (sec * o.kbps * 1000) / 8;
    case 'wav':
      return wav * (o.mono ? 1 : 2);
    case 'flac':
      return wav * (o.mono ? 1 : 2) * 0.62;
    case 'stems':
      return sec * assetManager.sampleRate * (o.bitDepth / 8) * 2 * stemTracks(p).length;
    default:
      return 200 + notesOf(p).reduce((n, t) => n + t.clips.reduce((k, c) => k + (c.kind === 'midi' ? c.notes.length * 9 : 0), 0), 0);
  }
}
/** why this song cannot be exported like this, or null */
export function exportProblem(p: Project, o: ExportOptions, s?: Pick<ExportSpan, 'source'>): string | null {
  if (s && masterFile(p, o, s)) return null;
  if (o.format === 'midi') return notesOf(p).length ? null : 'เพลงนี้ยังไม่มีโน้ต MIDI มีแต่เสียงที่อัดหรือนำเข้า เลือก WAV หรือ MP3 แทน';
  if (!p.tracks.some((t) => t.clips.length)) return 'เพลงนี้ยังไม่มีคลิป กลับไปใส่เสียงก่อนแล้วค่อยส่งออก';
  return stemTracks(p).length ? null : 'ทุกแทร็กถูก Mute อยู่ ไฟล์ที่ได้จะเงียบ เปิดเสียงอย่างน้อยหนึ่งแทร็กก่อน';
}

/** General MIDI channels: drums on 10, everything else on its own */
export function midiInfo(p: Project): (t: Track) => { channel: number; program: number; drum: boolean } {
  const map = new Map<string, { channel: number; program: number; drum: boolean }>();
  let next = 0;
  for (const t of p.tracks) {
    const pre = getPreset(t.instrument?.presetId ?? '');
    const drum = !!t.instrument && isDrumPreset(t.instrument.presetId);
    if (!drum && next === 9) next++;
    map.set(t.id, { channel: drum ? 9 : next % 16, program: pre.program, drum });
    if (!drum) next++;
  }
  return (t) => map.get(t.id) ?? { channel: 0, program: 0, drum: false };
}
const zipped = (files: AsyncZippable): Promise<Uint8Array> =>
  new Promise((ok, no) => zip(files, { level: 0 }, (e, d) => (e ? no(e) : ok(d))));

/** what the encoder does to the sound on its way into the file */
function finishOf(p: Project, o: ExportOptions, s: ExportSpan, guard: boolean): Partial<EncodeJob> {
  const target = targetById(o.target) ?? undefined;
  const aim = target && { lufs: target.lufs, peak: target.peak };
  // MP3 lets peaks grow a little, so they need more room there
  const limit = guard ? { guard: o.format === 'mp3' ? -2 : -1 } : {};
  const m = isMastered(p, o, s) ? activeMaster(p) : null;
  if (!m && !masterFile(p, o, s)) return { normalize: o.normalize, target: aim, ...limit };
  const level = o.masterLevel === 'target' ? { normalize: 'target' as const, target: aim } : { normalize: 'none' as const };
  if (!m) return { ...level, ...limit };
  // the numbers that were found for the song hold for every part of it; a mix that has changed since is measured anew
  const same = m.mix === mixKey(p) || s.range !== 'song';
  const reference = p.mastering?.reference?.report ?? null;
  // what was learned on the way to the reference is taken along
  const plain = resolve(m.settings, m.before, reference).chain.tone;
  return {
    ...level,
    ...limit,
    master: same ? { chain: m.chain } : { settings: m.settings, reference, trim: m.chain.tone.map((v, i) => v - plain[i]) },
  };
}

/** the peaks of an MP3 as its players hear them: they differ from what went in */
async function listenBack(b: AudioBuffer, signal: AbortSignal): Promise<SoundReport> {
  const bench = await MasterBench.start();
  try {
    const { l, r } = sides(b);
    return await bench.measure(l, r, b.sampleRate, undefined, signal);
  } finally {
    bench.close();
  }
}

/**
 * Mix the song down with the same instruments and effects that play it, and write a real file. `guard` keeps every peak
 * below the ceiling, for a file that turned out too hot.
 */
export async function runExport(p: Project, o: ExportOptions, s: ExportSpan, guard = false): Promise<void> {
  resetExport();
  const ctl = new AbortController();
  running = ctl;
  const { signal } = ctl;
  const step = (stage: string, progress: number): void => {
    if (running === ctl) useExport.setState({ status: 'working', stage, progress });
  };
  const [from, to] = exportRange(p, s);
  const title = s.title.trim() || p.name;
  const base = safeName(title);
  const { artist } = useSettings.getState();
  step('กำลังเตรียมเสียง', 0);
  try {
    let result: Exported;
    if (o.format === 'midi') {
      const data = writeMidi(p, { from, to, describe: midiInfo(p), curve: (t, target) => targetOf(t, target)?.def });
      result = {
        blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: 'audio/midi' }),
        name: `${base}.mid`,
        format: 'midi',
        seconds: beatsToSeconds(to - from, p.bpm),
        tracks: notesOf(p).length,
      };
    } else {
      // recordings are decoded at the rate of the engine, so that is also the best rate to mix at
      await getEngine().catch(() => null);
      const rate = assetManager.sampleRate;
      const loadBuffer = (id: string): Promise<AudioBuffer> => assetManager.load(id);
      if (o.format === 'stems') {
        const list = stemTracks(p);
        const files: AsyncZippable = {};
        let seconds = 0;
        for (const [i, t] of list.entries()) {
          const say = (f: number): void => step(`มิกซ์แทร็ก ${i + 1} จาก ${list.length}: ${t.name}`, ((i + f) / list.length) * 0.96);
          say(0);
          const r = await renderProject({
            project: p,
            from,
            to,
            tail: o.tail,
            sampleRate: rate,
            soloTrack: t.id,
            loadBuffer,
            signal,
            onProgress: say,
          });
          seconds = Math.max(seconds, r.channels[0].length / rate);
          files[`${String(i + 1).padStart(2, '0')} ${safeName(t.name)}.wav`] = new Uint8Array(encodeWav(r.channels, rate, o.bitDepth));
          signal.throwIfAborted();
        }
        step('กำลังรวมไฟล์', 0.97);
        const data = await zipped(files);
        result = {
          blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/zip' }),
          name: `${base} แยกแทร็ก.zip`,
          format: 'stems',
          seconds,
          tracks: list.length,
        };
      } else {
        const file = masterFile(p, o, s);
        const finish = finishOf(p, o, s, guard);
        // mastering takes about as long as the mix
        const [mixed, done] = finish.master ? [0.45, 0.8] : file ? [0.1, 0.4] : [0.62, 0.76];
        let channels: Float32Array<ArrayBuffer>[];
        let sampleRate = rate;
        if (file) {
          step('กำลังอ่านไฟล์ Master', 0.02);
          const b = await assetManager.load(file.assetId);
          sampleRate = b.sampleRate;
          channels = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i).slice());
          if (!assetIdsOf(p).has(file.assetId)) assetManager.forget(file.assetId);
        } else
          ({ channels } = await renderProject({
            project: p,
            from,
            to,
            tail: o.tail,
            sampleRate: rate,
            loadBuffer,
            signal,
            onProgress: (f) => step('กำลังมิกซ์ทุกแทร็ก', f * mixed),
          }));
        const NAMES = {
          resample: 'กำลังแปลง Sample Rate',
          master: 'กำลัง Mastering',
          level: 'กำลังวัดและปรับความดัง',
          encode: o.format === 'mp3' ? 'กำลังบีบอัดเป็น MP3' : `กำลังเขียนไฟล์ ${o.format.toUpperCase()}`,
        };
        const at = {
          resample: [mixed, finish.master ? mixed + 0.05 : done - 0.02],
          master: [mixed + 0.05, done - 0.02],
          level: [done - 0.02, done],
          encode: [done, 0.95],
        } as const;
        const e = await encode(
          {
            channels,
            sampleRate,
            format: o.format,
            targetRate: o.sampleRate,
            bitDepth: o.bitDepth,
            kbps: o.kbps,
            mono: o.mono,
            normalize: 'none',
            ...finish,
            tags: { title, artist, bpm: p.bpm, key: keyShort(p.key) },
          },
          (f, stage) => step(NAMES[stage], at[stage][0] + (at[stage][1] - at[stage][0]) * f),
          signal,
        );
        const blob = new Blob([e.data], { type: e.mime });
        step('กำลังตรวจไฟล์ที่ได้', 0.97);
        const buffer = await assetManager.decode(e.data.slice(0)).catch(() => undefined);
        const heard = o.format === 'mp3' && buffer ? await listenBack(buffer, signal) : null;
        result = {
          blob,
          name: `${base}.${o.format}`,
          format: o.format,
          seconds: e.seconds,
          loudness: e.after.integrated,
          peakDb: e.after.peakDb,
          gainDb: e.gainDb,
          report: heard ? { ...e.report, truePeak: heard.truePeak, clipped: heard.clipped } : e.report,
          mastered: !!finish.master || !!file,
          buffer,
        };
      }
    }
    signal.throwIfAborted();
    if (running === ctl) {
      running = null;
      useExport.setState({ status: 'done', stage: '', progress: 1, result, error: '' });
    }
  } catch (err) {
    if (signal.aborted || running !== ctl) return;
    running = null;
    useExport.setState({
      status: 'error',
      stage: '',
      progress: 0,
      result: null,
      error:
        err instanceof Error && err.message === 'missing'
          ? 'ไฟล์เสียงบางไฟล์ในเพลงนี้หายไป ลบคลิปที่ขึ้นว่าไม่พบไฟล์แล้วลองใหม่'
          : /memory|allocation|array buffer|too large/i.test(String(err))
            ? 'หน่วยความจำไม่พอสำหรับเพลงยาวขนาดนี้ เลือกช่วงสั้นลงหรือปิดแท็บอื่นแล้วลองใหม่'
            : 'ส่งออกไม่สำเร็จ ลองอีกครั้ง หรือเลือกช่วงที่สั้นลง',
    });
  }
}
export const setArtist = (artist: string): void => setSettings({ artist });
