import type { Draft } from 'immer';
import { create } from 'zustand';
import { DecodeError } from '@/audio/assets/assetManager';
import { computePeaks, type Peaks } from '@/audio/dsp/peaks';
import { MasterBench, sides } from '@/audio/master/bench';
import type { Rendered } from '@/audio/master/jobs';
import { nearestPreset } from '@/audio/master/match';
import { EQ_PRESETS, eqBands, MASTER_PRESETS, PRESET_ORDER } from '@/audio/master/presets';
import type { Estimate } from '@/audio/master/process';
import { remainder, resolve, type Resolved } from '@/audio/master/resolve';
import { targetById } from '@/audio/master/targets';
import { renderProject } from '@/audio/render/renderProject';
import { audibleTracks, songEnd } from '@/model/clips';
import {
  defaultSettings,
  isSilent,
  MIDDLE,
  mixKey,
  newMastering,
  type EqBand,
  type EqPresetId,
  type LoudnessTargetId,
  type Mastering,
  type MasterPresetId,
  type MasterSettings,
  type MiddleStage,
  type SoundReport,
  type StageId,
} from '@/model/mastering';
import { createProject, createTrack, uniqueName } from '@/model/project';
import type { Id, ParamValue, Project } from '@/model/types';
import { isQuotaError, storage } from '@/storage';
import { edit, endGesture, getProject, undo, useProject, type EditOptions } from '@/store/project';
import { toast } from '@/store/toasts';
import { newAudioClip } from './actions/clips';
import { assetManager } from './assets';
import { engineNow, getEngine } from './engine';
import { warnType } from './importer';
import { refreshFiles } from './library';
import { useExportSource } from './exporter';
import { go } from './route';
import { flushSave, newProject } from './session';

/**
 * Mastering of the open song. The mix is rendered once by the same nodes that play the song, measured in the background,
 * and played through the real chain while settings are moved. Settings are part of the song; nothing here changes a
 * recording.
 */

export interface Mix {
  key: string;
  buffer: AudioBuffer;
  peaks: Peaks | null;
  report: SoundReport;
}
export interface Task {
  kind: 'apply' | 'render' | 'reference';
  stage: string;
  progress: number;
}
export interface Outcome {
  kind: 'apply' | 'render';
  before: SoundReport;
  after: SoundReport;
  assetId?: Id;
}
interface MasteringState {
  phase: 'idle' | 'empty' | 'mixing' | 'measuring' | 'ready' | 'error';
  progress: number;
  error: string;
  mix: Mix | null;
  /** which of the two is heard; the song itself is not changed by listening */
  mastered: boolean;
  /** both are heard equally loud */
  level: boolean;
  /** the match with the reference is tried out */
  trying: boolean;
  /** the sound in front of the equaliser */
  withoutEq: boolean;
  volume: number;
  /** the numbers that sound now */
  resolved: Resolved | null;
  /** what a try on the excerpts showed, and the loudness it was meant to reach */
  forecast: (Estimate & { aim: number | null }) | null;
  thinking: boolean;
  task: Task | null;
  outcome: Outcome | null;
}
const CLOSED = {
  phase: 'idle',
  progress: 0,
  error: '',
  mix: null,
  mastered: true,
  trying: false,
  withoutEq: false,
  resolved: null,
  forecast: null,
  thinking: false,
  task: null,
  outcome: null,
} satisfies Partial<MasteringState>;
export const useMastering = create<MasteringState>(() => ({ ...CLOSED, level: true, volume: 1 }));
const get = useMastering.getState;
const set = (s: Partial<MasteringState>): void => useMastering.setState(s);

const NONE = newMastering();
/** the mastering of a song; one that was never touched has the usual settings and is not stored */
export const masteringOf = (p: Pick<Project, 'mastering'> | null | undefined): Mastering => p?.mastering ?? NONE;
export const useSongMastering = (): Mastering => useProject((s) => s.project?.mastering ?? NONE);

export const sameSettings = (a: MasterSettings, b: MasterSettings): boolean => JSON.stringify(a) === JSON.stringify(b);
/** changed since it was put on the master bus: by hand, or because the mix is another one */
export function pending(p: Pick<Project, 'mastering' | 'bpm' | 'timeSignature' | 'tracks' | 'master'>): 'settings' | 'mix' | null {
  const { applied, settings } = masteringOf(p);
  if (!applied) return null;
  return !sameSettings(applied.settings, settings) ? 'settings' : applied.mix !== mixKey(p) ? 'mix' : null;
}

/* ---- what is heard ---- */

/** the settings of the song, and the match while it is tried out */
function heard(): MasterSettings {
  const m = masteringOf(getProject());
  return get().trying && m.reference ? { ...m.settings, match: { ...m.settings.match, on: true } } : m.settings;
}
const noEq = (s: MasterSettings): MasterSettings => ({
  ...s,
  stages: { ...s.stages, eq: { ...s.stages.eq, on: false }, cut: { ...s.stages.cut, on: false } },
});

let bench: MasterBench | null = null;
/** how much more drive each preset needed than was calculated, learned from the estimates */
const pushes = new Map<MasterPresetId, number>();
/** how the tone filters have to be trimmed so that the whole chain, and not only they, ends up at the reference */
const trims = new Map<string, number[]>();
let trim: number[] = [];
const trimKey = (s: MasterSettings, reference: Id): string => [s.preset, s.intensity, s.match.amount, reference].join();
let known = '';
let timer: ReturnType<typeof setTimeout> | undefined;

/** what was learned about one mix does not hold for another */
function forget(): void {
  known = '';
  pushes.clear();
  trims.clear();
  trim = [];
}

function numbers(s: MasterSettings, push = pushes.get(s.preset) ?? 0): Resolved | null {
  const { mix } = get();
  const ref = masteringOf(getProject()).reference;
  // until the right one is found, the last one is nearer than none
  return mix && resolve(s, mix.report, ref?.report ?? null, push, ref ? (trims.get(trimKey(s, ref.assetId)) ?? trim) : []);
}
/** hand the settings to the chain that plays, and look again how loud the song becomes with them */
function refresh(): void {
  const e = engineNow();
  const s = heard();
  const r = numbers(s);
  if (!r || !e) return;
  const key = JSON.stringify([s, masteringOf(getProject()).reference?.assetId]);
  set({ resolved: r });
  e.player.set((get().withoutEq ? numbers(noEq(s))! : r).chain);
  if (key !== known) {
    known = key;
    set({ thinking: true });
    clearTimeout(timer);
    timer = setTimeout(
      () =>
        void look().catch(() => {
          // no forecast then; what is heard does not need one
          if (key === known) set({ thinking: false });
        }),
      120,
    );
  }
  balance();
}
/** loudness of the result, as far as it is known: a change of the goal moves it by as much */
export function loudnessNow(s = get()): number | null {
  const { forecast: f, resolved: r, mix } = s;
  if (!mix || !r) return null;
  if (!f) return r.aim ?? mix.report.lufs;
  return f.lufs + (r.aim !== null && f.aim !== null ? r.aim - f.aim : 0);
}
/** the louder of the two is turned down to the other, so that louder does not pass for better */
function balance(): void {
  const { mix, mastered, level } = get();
  const e = engineNow();
  if (!mix || !e) return;
  const d = level ? (loudnessNow() ?? mix.report.lufs) - mix.report.lufs : 0;
  const gain = (db: number): number => (Number.isFinite(db) ? 10 ** (Math.min(0, db) / 20) : 1);
  e.player.hear(masteringOf(getProject()).on && mastered, gain(d), gain(-d));
}
async function look(): Promise<void> {
  const s = heard();
  const at = known;
  const b = bench;
  const src = get().mix?.report;
  const ref = s.match.on ? masteringOf(getProject()).reference : null;
  if (!b || !src) return;
  if (ref && !trims.has(trimKey(s, ref.assetId))) {
    // without what was changed by hand, or the reference would take it back
    const plain: MasterSettings = { ...defaultSettings(), preset: s.preset, intensity: s.intensity, match: s.match };
    let found: number[] = [];
    for (let round = 0; round < 2; round++) {
      const o = resolve(plain, src, ref.report, pushes.get(s.preset) ?? 0, found);
      const x = await b.estimate(o.chain, { aim: o.aim!, most: o.most }, true);
      if (!x?.change || at !== known || b !== bench) return;
      found = remainder(plain, src, ref.report, x.change).map((v, i) => v + (found[i] ?? 0));
    }
    trims.set(trimKey(s, ref.assetId), found);
    trim = found;
  }
  const r = numbers(s)!;
  const goal = r.aim === null ? null : { aim: r.aim, most: r.most };
  const e = await b.estimate(r.chain, goal);
  if (!e || at !== known || b !== bench) return;
  if (goal) pushes.set(s.preset, e.drive - (numbers(s, 0)!.chain.values.limiter.drive as number));
  set({ forecast: { ...e, aim: r.aim }, thinking: false });
  refresh();
  // while nothing else happens: the other presets, so that they have their loudness from the first moment
  for (const preset of PRESET_ORDER) {
    if (pushes.has(preset)) continue;
    const o = numbers({ ...s, preset, stages: s.stages.cut ? { cut: s.stages.cut } : {}, order: undefined }, 0)!;
    if (o.aim === null) return;
    const x = await b.estimate(o.chain, { aim: o.aim, most: o.most });
    if (!x || at !== known || b !== bench) return;
    pushes.set(preset, x.drive - (o.chain.values.limiter.drive as number));
  }
}

/* ---- the mix ---- */

let opening: AbortController | null = null;
let unwatch: (() => void) | null = null;

/** the last mix stays at hand while the browser has room for it, e.g. for the way back from the export page */
let last: { key: string; buffer: WeakRef<AudioBuffer> } | null = null;

async function mixdown(p: Project, signal: AbortSignal, onProgress: (f: number) => void): Promise<AudioBuffer> {
  const { channels, sampleRate } = await renderProject({
    project: p,
    from: 0,
    to: songEnd(p),
    tail: true,
    sampleRate: assetManager.sampleRate,
    loadBuffer: (id) => assetManager.load(id),
    signal,
    onProgress,
  });
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: channels[0].length, sampleRate });
  channels.forEach((c, i) => buffer.copyToChannel(c, i));
  return buffer;
}

const fail = (error: string): void => set({ phase: 'error', error, mix: null, resolved: null });

/** render the song as it is now, measure it and get ready to play it */
async function readMix(): Promise<void> {
  const p = getProject();
  opening?.abort();
  const ctl = new AbortController();
  opening = ctl;
  const { signal } = ctl;
  const on = (s: Partial<MasteringState>): void => {
    if (!signal.aborted) set(s);
  };
  if (!p) return;
  forget();
  clearTimeout(timer);
  engineNow()?.player.load(null);
  set({ mix: null, resolved: null, forecast: null, thinking: false, error: '', progress: 0 });
  if (!p.tracks.some((t) => t.clips.length)) return set({ phase: 'empty' });
  const open = audibleTracks(p.tracks);
  if (!p.tracks.some((t) => t.clips.length && open.has(t.id))) return fail('ทุกแทร็กถูก Mute อยู่ เปิดเสียงใน Studio อย่างน้อยหนึ่งแทร็กก่อน');
  set({ phase: 'mixing' });
  try {
    const e = await getEngine();
    signal.throwIfAborted();
    e.transport.stop();
    e.preview.stop();
    const key = mixKey(p);
    const buffer = (last?.key === key && last.buffer.deref()) || (await mixdown(p, signal, (f) => on({ progress: f * 0.8 })));
    signal.throwIfAborted();
    last = { key, buffer: new WeakRef(buffer) };
    on({ phase: 'measuring', progress: 0.8 });
    if (!bench) {
      const b = await MasterBench.start();
      // the page was closed meanwhile, or the song has changed once more
      if (signal.aborted) return b.close();
      bench = b;
    }
    const { l, r } = sides(buffer);
    const report = await bench.open(l, r, buffer.sampleRate, (f) => on({ progress: 0.8 + f * 0.2 }), signal);
    signal.throwIfAborted();
    if (isSilent(report)) return fail('มิกซ์นี้ยังเงียบอยู่ ลองเพิ่มระดับเสียงใน Mixer ก่อน');
    set({ phase: 'ready', progress: 1, mix: { key, buffer, peaks: null, report } });
    e.player.load(buffer);
    refresh();
    void e.player.prepare().then((ok) => {
      if (!ok && !signal.aborted) toast('warning', 'เบราว์เซอร์นี้ฟังเสียง Mastering แบบสดไม่ได้ แต่ยังกด Apply และส่งออกไฟล์ได้');
    });
    const peaks = await computePeaks(
      [0, 1].map((c) => buffer.getChannelData(c)),
      buffer.sampleRate,
      () => new Promise((r) => setTimeout(r)),
    );
    const { mix } = get();
    if (!signal.aborted && mix?.buffer === buffer) set({ mix: { ...mix, peaks } });
  } catch (err) {
    if (signal.aborted) return;
    fail(
      err instanceof Error && err.message === 'missing'
        ? 'ไฟล์เสียงบางไฟล์ในเพลงนี้หายไป กลับไปลบคลิปที่ขึ้นว่าไม่พบไฟล์แล้วลองใหม่'
        : noMemory(err)
          ? 'หน่วยความจำไม่พอสำหรับเพลงยาวขนาดนี้ ปิดแท็บอื่นแล้วลองใหม่'
          : 'เตรียมเสียงมิกซ์ไม่สำเร็จ ลองอีกครั้ง',
    );
  }
}
const noMemory = (e: unknown): boolean => /memory|allocation|array buffer|too large/i.test(String(e));

/** the page is open: read the mix, and again whenever the song changes, e.g. by undo */
export function openMastering(): () => void {
  let again: ReturnType<typeof setTimeout> | undefined;
  void readMix();
  let key = mixKey(getProject()!);
  unwatch?.();
  const off = useProject.subscribe((s, prev) => {
    if (!s.project || s.project === prev.project) return;
    if (s.project.mastering !== prev.project?.mastering) refresh();
    const next = mixKey(s.project);
    if (next === key) return;
    key = next;
    clearTimeout(again);
    again = setTimeout(() => void readMix(), 250);
  });
  unwatch = off;
  return () => {
    off();
    clearTimeout(again);
    clearTimeout(timer);
    opening?.abort();
    working?.abort();
    bench?.close();
    bench = null;
    forget();
    engineNow()?.player.close();
    set(CLOSED);
  };
}
export const retryMix = (): void => void readMix();

/* ---- listening ---- */

export async function togglePlayer(): Promise<void> {
  const e = await getEngine().catch(() => null);
  if (!e) return;
  if (e.player.playing) {
    e.player.pause();
    return;
  }
  await e.resume();
  if (!(await e.player.play()) && get().phase === 'ready')
    toast('error', 'เบราว์เซอร์นี้เล่นเสียง Mastering แบบสดไม่ได้ ใช้ Chrome, Edge หรือ Safari รุ่นปัจจุบัน');
}
export const stopPlayer = (): void => engineNow()?.player.stop();
export const seekPlayer = (seconds: number): void => engineNow()?.player.seek(seconds);
/** listen to the mix or to the result; the result also switches the mastering on */
export function hear(mastered: boolean): void {
  set({ mastered });
  if (mastered && !masteringOf(getProject()).on) setMasterOn(true);
  balance();
}
export function setLevel(level: boolean): void {
  set({ level });
  balance();
}
export function setVolume(volume: number): void {
  set({ volume });
  const e = engineNow();
  if (e) e.player.volume = volume;
}
export function hearWithoutEq(withoutEq: boolean): void {
  set({ withoutEq });
  refresh();
}

/* ---- settings ---- */

const change = (label: string, recipe: (m: Draft<Mastering>) => void, o?: EditOptions): boolean =>
  edit(
    label,
    (d) => {
      d.mastering ??= newMastering() as Draft<Mastering>;
      recipe(d.mastering);
    },
    o,
  );

export function setMasterOn(on: boolean): void {
  if (on) set({ mastered: true });
  change(on ? 'เปิด Mastering' : 'ปิด Mastering', (m) => {
    m.on = on;
  });
  balance();
}
/** a preset brings its own processing; the equaliser and the reference stay */
export function pickPreset(id: MasterPresetId): void {
  set({ mastered: true });
  change(`Mastering Preset ${MASTER_PRESETS[id].name}`, (m) => {
    m.on = true;
    if (m.settings.preset === id) return;
    m.settings.preset = id;
    m.settings.stages = m.settings.stages.cut ? { cut: m.settings.stages.cut } : {};
    delete m.settings.order;
  });
  balance();
}
export const setIntensity = (v: number): void => {
  change('Mastering Intensity', (m) => void (m.settings.intensity = Math.round(Math.max(0, Math.min(100, v)))), {
    merge: 'master-intensity',
  });
};
export function setBand(i: number, patch: Partial<EqBand>): void {
  change(
    'ปรับ EQ ของ Mastering',
    (m) => {
      Object.assign(m.settings.eq.bands[i], patch);
      m.settings.eq.preset = 'custom';
    },
    { merge: `master-eq-${i}-${Object.keys(patch).join()}` },
  );
}
export function setCut(key: 'low' | 'high', v: number): void {
  setStageParam('cut', key, Math.round(v));
}
export function pickEq(id: EqPresetId): void {
  const report = get().mix?.report ?? null;
  const low = EQ_PRESETS.find((x) => x.id === id)?.low;
  change('เลือก EQ Preset', (m) => {
    m.settings.eq.preset = id;
    if (id === 'custom') return;
    m.settings.eq.bands = eqBands(id, report);
    m.settings.stages.cut = low ? { params: { low } } : undefined;
    if (!low) delete m.settings.stages.cut;
  });
}
export function resetEq(): void {
  change('Reset EQ', (m) => {
    m.settings.eq = defaultSettings().eq;
    delete m.settings.stages.cut;
    delete m.settings.stages.eq;
  });
}
/** bypass: neither filters nor equaliser touch the sound */
export function setEqOn(on: boolean): void {
  change(on ? 'เปิด EQ' : 'ปิด EQ', (m) => {
    for (const id of ['cut', 'eq'] as const) m.settings.stages[id] = { ...m.settings.stages[id], on };
  });
}
export function setStageOn(id: StageId, on: boolean): void {
  change('ปรับขั้นตอน Mastering', (m) => void (m.settings.stages[id] = { ...m.settings.stages[id], on }));
}
export function setStageParam(id: StageId, key: string, v: ParamValue): void {
  change(
    'ปรับขั้นตอน Mastering',
    (m) => {
      const s = (m.settings.stages[id] ??= {});
      s.params = { ...s.params, [key]: v };
    },
    { merge: `master-${id}-${key}` },
  );
}
export function resetStage(id: StageId): void {
  change('คืนค่าตาม Preset', (m) => {
    delete m.settings.stages[id];
  });
}
export function moveStage(from: number, to: number): void {
  change('เรียง Processing Chain', (m) => {
    const order: MiddleStage[] = [...(m.settings.order ?? MIDDLE)];
    order.splice(to, 0, ...order.splice(from, 1));
    if (order.every((id, i) => id === MIDDLE[i])) delete m.settings.order;
    else m.settings.order = order;
  });
}
export const setTarget = (id: LoudnessTargetId | null): void => {
  change('เป้าหมายความดัง', (m) => {
    m.settings.target = id;
    // a drive that was set by hand would win over the target
    const x = m.settings.stages.limiter;
    if (x?.params) delete x.params.drive;
  });
};
/** what the limiter goes for, in words */
export const targetName = (s: MasterSettings): string => targetById(s.target)?.name ?? `ตาม Preset ${MASTER_PRESETS[s.preset].name}`;

const undoToast = (text: string): void => {
  toast('info', text, { ms: 8000, action: { label: 'เลิกทำ', run: () => void undo() } });
};
/** back to the usual settings; the song sounds like its mix again. The reference and finished files stay. */
export function resetMastering(): void {
  const was = !!masteringOf(getProject()).applied;
  set({ trying: false, withoutEq: false });
  if (
    change('Reset Mastering', (m) => {
      m.settings = defaultSettings();
      m.applied = null;
    })
  )
    undoToast(was ? 'คืนค่า Mastering แล้ว เพลงกลับไปเป็นเสียงมิกซ์เดิม' : 'คืนค่า Mastering แล้ว');
}
/** throw away what was tried since the last time it was applied */
export function backToApplied(): void {
  change('กลับไปใช้ค่าที่ Apply ไว้', (m) => {
    if (m.applied) m.settings = m.applied.settings;
  });
}

/* ---- reference ---- */

let working: AbortController | null = null;
export const cancelTask = (): void => working?.abort();
function begin(kind: Task['kind'], stage: string): { signal: AbortSignal; say: (stage: string, f: number) => void; end: () => void } {
  working?.abort();
  const ctl = new AbortController();
  working = ctl;
  set({ task: { kind, stage, progress: 0 }, outcome: null });
  ctl.signal.addEventListener('abort', () => {
    if (working === ctl) {
      working = null;
      set({ task: null });
    }
  });
  return {
    signal: ctl.signal,
    say: (text, progress) => {
      if (working === ctl) set({ task: { kind, stage: text, progress } });
    },
    end: () => {
      if (working !== ctl) return;
      working = null;
      set({ task: null });
    },
  };
}
async function measure(buffer: AudioBuffer, say: (f: number) => void, signal: AbortSignal): Promise<SoundReport> {
  const own = await MasterBench.start();
  try {
    signal.throwIfAborted();
    const { l, r } = sides(buffer);
    return await own.measure(l, r, buffer.sampleRate, say, signal);
  } finally {
    own.close();
  }
}

/** a stored file that nothing needs after all */
const discard = (id: Id): void => {
  assetManager.forget(id);
  void storage()
    .then((s) => s.assets.remove(id))
    .catch(() => {});
};

/** take a song from the device as reference; it is only measured and listened to, nothing of it gets into the song */
export async function addReference(file: File): Promise<void> {
  const p = getProject();
  if (!p) return;
  const { signal, say, end } = begin('reference', 'กำลังอ่านไฟล์');
  let stored: Id | null = null;
  try {
    await getEngine().catch(() => null);
    const meta = await assetManager.addFile(file, file.name, p.id);
    stored = meta.id;
    signal.throwIfAborted();
    const buffer = await assetManager.load(meta.id);
    const report = await measure(buffer, (f) => say('กำลังวิเคราะห์เสียง', f), signal);
    assetManager.forget(meta.id);
    if (isSilent(report)) {
      toast('error', `“${file.name}” เงียบทั้งไฟล์ เลือกเพลงอื่น`);
      return;
    }
    if (getProject()?.id !== p.id) return;
    change('เพิ่มเพลงอ้างอิง', (m) => {
      m.reference = { assetId: meta.id, name: file.name.replace(/\.[a-z0-9]{2,5}$/i, ''), report };
      m.settings.match.on = false;
    });
    stored = null;
    set({ trying: false });
    void refreshFiles();
  } catch (e) {
    if (signal.aborted) return;
    if (e instanceof DecodeError) warnType(file.name);
    else
      toast(
        'error',
        isQuotaError(e)
          ? 'พื้นที่เก็บข้อมูลเต็ม ลบไฟล์เสียงที่ไม่ใช้แล้วลองใหม่'
          : noMemory(e)
            ? 'ไฟล์นี้ยาวเกินกว่าที่หน่วยความจำรับได้ เลือกไฟล์ที่สั้นลง'
            : `วิเคราะห์ “${file.name}” ไม่สำเร็จ`,
      );
  } finally {
    // nothing uses a file that was not taken
    if (stored) discard(stored);
    end();
  }
}
/** measure the reference once more, from its file */
export async function analyzeReference(): Promise<void> {
  const ref = masteringOf(getProject()).reference;
  if (!ref) return;
  const { signal, say, end } = begin('reference', 'กำลังอ่านไฟล์');
  try {
    const buffer = await assetManager.load(ref.assetId);
    signal.throwIfAborted();
    const report = await measure(buffer, (f) => say('กำลังวิเคราะห์เสียง', f), signal);
    assetManager.forget(ref.assetId);
    change('วิเคราะห์เพลงอ้างอิง', (m) => {
      if (m.reference?.assetId === ref.assetId) m.reference.report = report;
    });
    toast('success', 'วิเคราะห์เพลงอ้างอิงแล้ว', { ms: 1800 });
  } catch {
    if (!signal.aborted) toast('error', `เปิดไฟล์ “${ref.name}” ไม่ได้ เลือกไฟล์อ้างอิงใหม่`);
  } finally {
    end();
  }
}
export function removeReference(): void {
  engineNow()?.preview.stop();
  set({ trying: false });
  if (
    change('เอาเพลงอ้างอิงออก', (m) => {
      m.reference = null;
      m.settings.match.on = false;
    })
  )
    undoToast('เอาเพลงอ้างอิงออกแล้ว');
}
export const REFERENCE_KEY = 'mastering-reference';
/** play the reference, as loud as the song is heard here */
export async function playReference(): Promise<void> {
  const ref = masteringOf(getProject()).reference;
  const { mix, level, volume } = get();
  if (!ref) return;
  try {
    const e = await getEngine();
    if (e.preview.playing === REFERENCE_KEY) return e.preview.stop();
    await e.resume();
    const buffer = await assetManager.load(ref.assetId);
    e.player.pause();
    const other = level ? (mix?.report.lufs ?? ref.report.lufs) : (loudnessNow() ?? ref.report.lufs);
    e.preview.buffer(buffer, REFERENCE_KEY, 0, Math.min(1, 10 ** ((other - ref.report.lufs) / 20)) * volume);
  } catch {
    toast('error', `เปิดไฟล์ “${ref.name}” ไม่ได้ เลือกไฟล์อ้างอิงใหม่`);
  }
}
export const setMatchAmount = (v: number): void => {
  change('Match Intensity', (m) => void (m.settings.match.amount = Math.round(Math.max(0, Math.min(100, v)))), { merge: 'master-match' });
};
/** listen to the match without keeping it */
export function tryMatch(trying: boolean): void {
  set(trying ? { trying, mastered: true } : { trying });
  if (trying && !masteringOf(getProject()).on) setMasterOn(true);
  refresh();
}
export function applyMatch(on: boolean): void {
  set({ trying: false });
  change(on ? 'ใช้ Reference Matching' : 'เลิกใช้ Reference Matching', (m) => {
    m.settings.match.on = on;
    if (on) m.on = true;
  });
  refresh();
}
/** the preset whose sound is nearest to the reference */
export function suggestedPreset(): MasterPresetId | null {
  const { mix } = get();
  const m = masteringOf(getProject());
  return mix && m.reference ? nearestPreset(m.settings, mix.report, m.reference.report) : null;
}

/* ---- apply ---- */

/** the whole song through the chain, away from the page: exact numbers, and a file if one is wanted */
async function process(
  wav: boolean,
  say: (f: number) => void,
  signal: AbortSignal,
): Promise<Rendered & { settings: MasterSettings; mix: Mix }> {
  const { mix } = get();
  const settings = heard();
  const r = numbers(settings);
  if (!mix || !r) throw new Error('no mix');
  const own = await MasterBench.start();
  try {
    signal.throwIfAborted();
    const x = sides(mix.buffer);
    const goal = r.aim === null ? null : { aim: r.aim, most: r.most };
    const done = await own.render(
      { l: x.l, r: x.r, sr: mix.buffer.sampleRate, chain: r.chain, goal, wav: wav ? 24 : undefined },
      say,
      signal,
    );
    return { ...done, settings, mix };
  } finally {
    own.close();
  }
}
const failed = (e: unknown): void => {
  toast(
    'error',
    isQuotaError(e)
      ? 'พื้นที่เก็บข้อมูลเต็ม ลบไฟล์เสียงที่ไม่ใช้แล้วลองใหม่'
      : noMemory(e)
        ? 'หน่วยความจำไม่พอสำหรับเพลงยาวขนาดนี้ ปิดแท็บอื่นแล้วลองใหม่'
        : 'ประมวลผลไม่สำเร็จ ลองอีกครั้ง',
  );
};
/** put the mastering on the master bus of the song: heard in the studio, part of exports, and always reversible */
export async function applyMastering(): Promise<void> {
  const { signal, say, end } = begin('apply', 'กำลังประมวลผลทั้งเพลง');
  try {
    const x = await process(false, (f) => say('กำลังประมวลผลทั้งเพลง', f), signal);
    set({ trying: false, withoutEq: false, mastered: true });
    change('Apply Mastering', (m) => {
      m.on = true;
      m.settings = x.settings;
      m.applied = { settings: x.settings, chain: x.chain, mix: x.mix.key, before: x.mix.report, after: x.report, at: Date.now() };
    });
    end();
    set({ outcome: { kind: 'apply', before: x.mix.report, after: x.report } });
  } catch (e) {
    if (!signal.aborted) failed(e);
  } finally {
    end();
  }
}
/** a name for the next master of this song */
export const masterName = (p: Project): string =>
  uniqueName(
    `${p.name} Master`,
    masteringOf(p).masters.map((m) => m.name),
  );
/** write the mastered song to a file of its own; mix and recordings stay as they are */
export async function renderMaster(name: string): Promise<void> {
  const p = getProject();
  if (!p) return;
  const { signal, say, end } = begin('render', 'กำลังประมวลผลทั้งเพลง');
  try {
    const x = await process(true, (f) => say('กำลังประมวลผลทั้งเพลง', f * 0.96), signal);
    signal.throwIfAborted();
    say('กำลังบันทึกไฟล์', 0.97);
    const meta = await assetManager.addBlob(new Blob([x.wav!], { type: 'audio/wav' }), {
      name,
      kind: 'render',
      projectId: p.id,
      sampleRate: x.mix.buffer.sampleRate,
      channels: 2,
      duration: x.mix.buffer.duration,
    });
    // given up at the last moment
    if (signal.aborted) return discard(meta.id);
    set({ trying: false, withoutEq: false });
    change('สร้างไฟล์ Master', (m) => {
      m.settings = x.settings;
      m.masters.unshift({ assetId: meta.id, name, settings: x.settings, before: x.mix.report, after: x.report, at: Date.now() });
    });
    void refreshFiles();
    end();
    set({ outcome: { kind: 'render', before: x.mix.report, after: x.report, assetId: meta.id } });
  } catch (e) {
    if (!signal.aborted) failed(e);
  } finally {
    end();
  }
}
export const clearOutcome = (): void => set({ outcome: null });

export function renameMaster(assetId: Id, name: string): void {
  change('เปลี่ยนชื่อไฟล์ Master', (m) => {
    const x = m.masters.find((y) => y.assetId === assetId);
    if (x) x.name = name;
  });
}
/** the file itself stays in the list of files until it is deleted there, so that this can be undone at any time */
export function removeMaster(assetId: Id): void {
  engineNow()?.preview.stop();
  const name = masteringOf(getProject()).masters.find((m) => m.assetId === assetId)?.name;
  if (change('เอาไฟล์ Master ออก', (m) => void (m.masters = m.masters.filter((x) => x.assetId !== assetId))))
    undoToast(`เอา “${name}” ออกจากเพลงนี้แล้ว ไฟล์ยังอยู่ในคลังไฟล์`);
}
export function takeSettingsOf(assetId: Id): void {
  change('ใช้ค่าของไฟล์ Master', (m) => {
    const x = m.masters.find((y) => y.assetId === assetId);
    if (x) m.settings = x.settings;
  });
}

/** go on to the export page, with the song as it is mastered now or with one of its files */
export const exportMaster = (assetId: Id | null): void => {
  const p = getProject();
  if (!p) return;
  useExportSource.setState({ source: assetId });
  void flushSave().then(() => go({ page: 'export', id: p.id }));
};

/* ---- songs from a file ---- */

/** a finished mix from the device: as it is, on one track, with nothing on the master bus */
export async function masterFile(file: File): Promise<Id | null> {
  await getEngine().catch(() => null);
  const open = getProject();
  const here = open && !open.tracks.some((t) => t.clips.length) ? open : null;
  try {
    const name = file.name.replace(/\.[a-z0-9]{2,5}$/i, '');
    const meta = await assetManager.addFile(file, file.name, here?.id ?? null);
    const place = (p: Project): Project => ({
      ...p,
      tracks: [...p.tracks, createTrack(p.tracks, { type: 'audio', name: name.slice(0, 28), clips: [newAudioClip(0, meta)] })],
      master: { volume: 0, effects: [] },
    });
    void refreshFiles();
    if (!here) return await newProject({ name }, place);
    edit('นำเข้าเพลงเพื่อ Mastering', (d) => {
      const next = place(getProject() ?? createProject());
      d.tracks = next.tracks as Draft<Project['tracks']>;
      d.master = next.master as Draft<Project['master']>;
    });
    endGesture();
    return here.id;
  } catch (e) {
    if (e instanceof DecodeError) warnType(file.name);
    else toast('error', isQuotaError(e) ? 'พื้นที่เก็บข้อมูลเต็ม ลบไฟล์เสียงที่ไม่ใช้แล้วลองใหม่' : `นำเข้า “${file.name}” ไม่สำเร็จ`);
    return null;
  }
}
