import { create } from 'zustand';
import type { AudioEngine } from '@/audio/engine/engine';
import { targetOf } from '@/audio/automation/targets';
import type { PerformedNote, Wheel } from '@/audio/engine/performer';
import type { Booth } from '@/audio/engine/booth';
import { Capture, joinBlocks } from '@/audio/recording/capture';
import { framed, INPUT_MESSAGES, InputError, InputStrip } from '@/audio/recording/inputs';
import { encodeWav } from '@/audio/dsp/wav';
import { addMove } from '@/model/automation';
import { uid } from '@/model/id';
import { addRecording, type RecordedPass } from '@/model/recording';
import { clipEnd } from '@/model/clips';
import { createTrack } from '@/model/project';
import { barLength, dbToGain, secondsToBeats, snapBeats } from '@/model/time';
import type { AutoPoint, Clip, Id, Project, Track } from '@/model/types';
import { isQuotaError, storage } from '@/storage';
import type { JournalSession } from '@/storage';
import { edit, findTrack, getProject, useProject } from '@/store/project';
import { useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { setUi, useUi } from '@/store/ui';
import { recordNotes } from './actions/clips';
import { spliceLane } from './actions/automation';
import { addTrack } from './actions/tracks';
import { saveFile, saveProblem } from './files';
import { getEngine } from './engine';

export type RecordStatus = 'idle' | 'preparing' | 'recording' | 'saving';
export const useRecording = create<{ status: RecordStatus; tracks: Id[]; strips: number }>(() => ({
  status: 'idle',
  tracks: [],
  strips: 0,
}));

/* ---- coming back ----
   A page around this one, as claude.ai is for an artifact, asks for the microphone itself and loads this page again once it was allowed. */

const RETURN_KEY = 'sonora:microphone';
let justLoaded = true;
function rememberTrack(track: Id | null): void {
  try {
    if (track) sessionStorage.setItem(RETURN_KEY, JSON.stringify({ track, at: Date.now() }));
    else sessionStorage.removeItem(RETURN_KEY);
  } catch {
    /* then the person finds the way back alone */
  }
}
/** the first song after such a reload opens at the track that was about to be recorded */
export function returnToMicrophone(p: Project): void {
  if (!justLoaded) return;
  justLoaded = false;
  try {
    const { track, at } = JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? '{}') as { track?: Id; at?: number };
    rememberTrack(null);
    if (!track || Date.now() - (at ?? 0) > 120_000 || !p.tracks.some((t) => t.id === track)) return;
    setUi({ track, effectsOf: track, panel: 'instrument' });
    toast('info', 'กลับมาที่แทร็กเดิมแล้ว กดเปิดไมค์อีกครั้งเพื่อเริ่ม', { ms: 9000 });
  } catch {
    /* nothing to return to */
  }
}

/* ---- inputs that are open: armed tracks show their level before anything is recorded ---- */

const strips = new Map<Id, { key: string; strip: Promise<InputStrip> }>();
export const stripOf = new Map<Id, InputStrip>();
const inputKey = (t: Track): string => JSON.stringify([t.input?.deviceId, t.input?.channel, useSettings.getState().inputProcessing]);
const monitorGain = (id: Id): number => (useUi.getState().monitoring.includes(id) ? dbToGain(useSettings.getState().monitorLevel, -60) : 0);
const bump = (): void => useRecording.setState((s) => ({ strips: s.strips + 1 }));

export function reportInputError(e: unknown): void {
  toast('error', INPUT_MESSAGES[e instanceof InputError ? e.code : 'unknown'], { ms: 10000 });
}

async function openStrip(e: AudioEngine, t: Track): Promise<InputStrip> {
  const key = inputKey(t);
  const old = strips.get(t.id);
  if (old?.key === key) return old.strip;
  if (old) closeStrip(t.id);
  if (!e.inputs.onLost)
    e.inputs.onLost = () => {
      toast('error', INPUT_MESSAGES.lost);
      if (useRecording.getState().status === 'recording') void stopRecording();
      for (const id of [...strips.keys()]) closeStrip(id);
      setUi({ armed: [], monitoring: [] });
    };
  const asks = framed && e.inputs.permission !== 'granted';
  if (asks) rememberTrack(t.id);
  const strip = InputStrip.open(e.ctx, e.inputs, t.input ?? { deviceId: '', channel: 'mono-1' }, e.graph.channel(t.id) ?? null);
  strips.set(t.id, { key, strip });
  try {
    const s = await strip;
    if (asks) rememberTrack(null);
    if (strips.get(t.id)?.strip !== strip) {
      s.close();
      return await openStrip(e, findTrack(t.id) ?? t);
    }
    s.setGain(dbToGain(t.input?.gain ?? 0, -90));
    s.setMonitor(monitorGain(t.id));
    stripOf.set(t.id, s);
    bump();
    return s;
  } catch (err) {
    if (strips.get(t.id)?.strip === strip) strips.delete(t.id);
    throw err;
  }
}
function closeStrip(id: Id): void {
  const s = strips.get(id);
  if (!s) return;
  strips.delete(id);
  stripOf.delete(id);
  void s.strip.then(
    (x) => x.close(),
    () => {},
  );
  bump();
}

/** keep open inputs in step with arming, monitoring and device choices */
function syncStrips(): void {
  const { armed, monitoring } = useUi.getState();
  const p = getProject();
  const want = new Set([...armed, ...monitoring].filter((id) => p?.tracks.some((t) => t.id === id && t.type === 'audio')));
  if (useRecording.getState().status !== 'recording') for (const id of [...strips.keys()]) if (!want.has(id)) closeStrip(id);
  for (const id of want) {
    const t = findTrack(id)!;
    const s = stripOf.get(id);
    if (strips.get(id)?.key !== inputKey(t)) {
      if (useRecording.getState().status !== 'recording')
        void getEngine()
          .then(async (e) => {
            if (e.inputs.permission !== 'granted') await saveFirst();
            return openStrip(e, t);
          })
          .catch((err: unknown) => {
            reportInputError(err);
            setUi({
              armed: useUi.getState().armed.filter((x) => x !== id),
              monitoring: useUi.getState().monitoring.filter((x) => x !== id),
            });
          });
    } else {
      s?.setGain(dbToGain(t.input?.gain ?? 0, -90));
      s?.setMonitor(monitorGain(id));
    }
  }
}
/** set by the session: saves the project */
let saveFirst: () => Promise<void> = async () => {};
export const beforePermission = (f: () => Promise<void>): void => {
  saveFirst = f;
};
/** the page may be loaded again once the microphone was allowed; nothing that was changed is lost then */
export const saveBeforePermission = (): Promise<void> => saveFirst();
let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;
  useUi.subscribe((s, prev) => {
    if (s.armed !== prev.armed || s.monitoring !== prev.monitoring) syncStrips();
  });
  useProject.subscribe((s, prev) => {
    if (s.project?.tracks !== prev.project?.tracks && strips.size) syncStrips();
  });
  useSettings.subscribe((s, prev) => {
    if ((s.inputProcessing !== prev.inputProcessing || s.monitorLevel !== prev.monitorLevel) && strips.size) syncStrips();
  });
}
export function toggleArm(id: Id): void {
  watch();
  const { armed } = useUi.getState();
  setUi({ armed: armed.includes(id) ? armed.filter((x) => x !== id) : [...armed, id], track: id });
}
/** the microphone as the recorder shows it: open for a take, with or without hearing oneself; closed, nothing is heard either */
export function setMicrophone(id: Id, open: boolean, hear: boolean): void {
  watch();
  const { armed, monitoring } = useUi.getState();
  const put = (list: Id[], on: boolean): Id[] => (on === list.includes(id) ? list : on ? [...list, id] : list.filter((x) => x !== id));
  setUi({ armed: put(armed, open), monitoring: put(monitoring, open && hear), track: id });
}
export function toggleMonitor(id: Id): void {
  watch();
  const { monitoring } = useUi.getState();
  const on = !monitoring.includes(id);
  setUi({ monitoring: on ? [...monitoring, id] : monitoring.filter((x) => x !== id) });
  if (on) toast('info', 'กำลังส่งเสียงจากไมค์ออกมาให้ได้ยิน ใส่หูฟังเพื่อไม่ให้เสียงหอน');
}

/* ---- a take in progress ---- */

export interface LiveAudio {
  capture: Capture;
  startBeat: number;
  /** context frame that belongs to the first beat */ originFrame: number;
  bpm: number;
  loopStart: number | null;
}
interface AudioJob {
  /** the audio track it ends up on */
  track: Track;
  /** an instrument that is recorded by its sound */
  played?: { from: Id; booth: Booth; made: boolean };
  capture: Capture;
  latency: number;
  journal: string;
  seq: number;
  queue: Float32Array[][];
  queued: number;
  begun: boolean;
}
/** read by the timeline while it draws */
export const liveAudio = new Map<Id, LiveAudio>();
export const liveNotes = new Map<Id, PerformedNote[]>();
/** pitch and modulation wheel of the take, by `track|wheel` */
const liveWheels = new Map<string, AutoPoint[]>();
/** passes of the loop recorded so far; the current one is the last */
export const livePasses: { time: number; beat: number }[] = [];

let jobs: AudioJob[] = [];
let midiTracks: Id[] = [];
let midiKey = '';
let stopping: Promise<void> | null = null;

const inputLatency = (e: AudioEngine, s: InputStrip): number =>
  e.transport.outputLatency + s.latency + e.graph.latency + useSettings.getState().latencyOffset / 1000;

/** which tracks the record button will record: armed ones, else the selected one, else a new audio track */
export function recordTargets(): Track[] {
  const p = getProject();
  if (!p) return [];
  const { armed, track } = useUi.getState();
  const list = p.tracks.filter((t) => armed.includes(t.id));
  if (list.length) return list;
  const sel = p.tracks.find((t) => t.id === track);
  return sel ? [sel] : [];
}

/** the track sounds by itself, so its sound can be recorded */
const sounds = (t: Track): boolean =>
  t.type !== 'audio' && !!t.instrument && (t.type !== 'midi' || !t.midiOut || t.midiOut.type === 'internal');

/** seconds between a moment of the song and the performance to it in the recording */
function playedLatency(e: AudioEngine, t: Track, booth: Booth): number {
  // an arpeggio stands on the grid and waits for slower tracks like everything else there
  if (t.instrument?.arp?.enabled) return e.graph.trackLatency;
  return booth.latency + e.transport.outputLatency + e.graph.latency;
}
/**
 * The audio track for what is played on an instrument from `beat` on: the one of the last take while it is free there,
 * else another one, so that playing over a part adds a layer.
 */
function trackForPlaying(from: Track, beat: number): { track: Track; made: boolean } {
  const p = getProject()!;
  const old = p.tracks.filter((t) => t.playedOn === from.id && t.clips.every((c) => clipEnd(c, p.bpm) <= beat + 1e-3)).at(-1);
  if (old) return { track: old, made: false };
  const track: Track = {
    ...createTrack(p.tracks, { type: 'audio', name: `${from.name} Audio`, color: from.color }),
    volume: from.volume,
    pan: from.pan,
    solo: from.solo,
    playedOn: from.id,
  };
  const last = p.tracks.reduce((n, t, i) => (t.id === from.id || t.playedOn === from.id ? i : n), 0);
  edit('บันทึกเสียง', (d) => void d.tracks.splice(last + 1, 0, track), { merge: midiKey, sticky: true });
  return { track, made: true };
}

export async function startRecording(): Promise<void> {
  if (useRecording.getState().status !== 'idle' || !getProject()) return;
  watch();
  useRecording.setState({ status: 'preparing' });
  let targets = recordTargets();
  if (!targets.length) {
    const t = addTrack({ type: 'audio', name: 'เสียงร้อง' });
    if (t) targets = [t];
  }
  const fail = (): void => {
    useRecording.setState({ status: 'idle', tracks: [] });
    syncStrips();
  };
  let e: AudioEngine;
  try {
    e = await getEngine();
  } catch {
    fail();
    return;
  }
  if (!(await e.resume())) {
    toast('error', 'เบราว์เซอร์ยังไม่ยอมเปิดเสียง คลิกในหน้านี้หนึ่งครั้งแล้วลองใหม่');
    fail();
    return;
  }
  if (e.transport.rolling) e.transport.stop();
  const audio = targets.filter((t) => t.type === 'audio');
  const { instrumentRecord, monitorInstruments } = useSettings.getState();
  const played = instrumentRecord === 'audio' ? targets.filter(sounds) : [];
  if ((audio.length || played.length) && !e.canRecord) {
    toast('error', INPUT_MESSAGES.unsupported);
    fail();
    return;
  }
  let opened: InputStrip[];
  // the first permission question may reload the page on some hosts: nothing may be lost then
  if (audio.length && e.inputs.permission !== 'granted') await saveFirst();
  try {
    opened = await Promise.all(audio.map((t) => openStrip(e, t)));
  } catch (err) {
    reportInputError(err);
    fail();
    return;
  }
  // what is played has to go to an instrument that is being recorded
  if (played.length && !targets.some((t) => t.id === useUi.getState().track)) setUi({ track: played[0].id, effectsOf: played[0].id });
  const booths = played.map((t) => {
    const booth = e.graph.channel(t.id)!.openBooth()!;
    booth.setMonitor(monitorInstruments);
    return booth;
  });
  await e.graph.ready().catch(() => {});
  const p = getProject();
  if (!p) {
    fail();
    return;
  }

  livePasses.length = 0;
  midiKey = `rec-${uid()}`;
  jobs = audio.map((track, i) => {
    const strip = opened[i];
    const capture = new Capture(e.ctx, strip);
    return { track, capture, latency: inputLatency(e, strip), journal: uid(), seq: 0, queue: [], queued: 0, begun: false };
  });
  played.forEach((track, i) => {
    const booth = booths[i];
    const capture = new Capture(e.ctx, booth);
    jobs.push({
      track,
      played: { from: track.id, booth, made: false },
      capture,
      latency: playedLatency(e, track, booth),
      journal: uid(),
      seq: 0,
      queue: [],
      queued: 0,
      begun: false,
    });
  });
  for (const j of jobs) j.capture.start();
  midiTracks = targets.filter((t) => t.type !== 'audio' && !played.includes(t)).map((t) => t.id);
  liveNotes.clear();
  liveWheels.clear();
  for (const id of midiTracks) liveNotes.set(id, []);

  const t = e.transport;
  const sr = e.ctx.sampleRate;
  t.onWrap = (time, beat) => {
    livePasses.push({ time, beat });
    setTimeout(
      () => {
        commitNotes();
        commitWheels();
      },
      Math.max(0, time - e.ctx.currentTime) * 1000 + 30,
    );
  };
  t.play({ record: true, countInBars: useSettings.getState().countInBars });
  livePasses.push({ time: t.startTime, beat: t.startBeat });
  const loop = p.loop.enabled && t.startBeat < p.loop.end ? p.loop.start : null;
  for (const j of jobs) {
    if (j.played) {
      const to = trackForPlaying(j.track, t.startBeat);
      j.track = to.track;
      j.played.made = to.made;
    }
    const origin = Math.round((t.startTime + j.latency) * sr);
    j.capture.keepFrom = origin - Math.round(sr * 1.5);
    liveAudio.set(j.track.id, { capture: j.capture, startBeat: t.startBeat, originFrame: origin, bpm: p.bpm, loopStart: loop });
    j.capture.onBlock = (data) => journal(e, j, data, origin, p.id, p.name, t.startBeat, p.bpm);
  }
  const early = Math.min(0.25, 30 / p.bpm);
  // a track that is played on its own keyboard while others are recorded joins the take
  const join = (id?: Id): Id[] => {
    if (!id) return midiTracks;
    if (played.some((x) => x.id === id)) return [];
    if (!midiTracks.includes(id)) {
      midiTracks.push(id);
      liveNotes.set(id, []);
      useRecording.setState((s) => ({ tracks: [...s.tracks, id] }));
    }
    return [id];
  };
  e.performer.sink = {
    beat: (time) => {
      const x = time - e.graph.latency;
      return x < t.startTime - early ? null : t.beatAt(x);
    },
    exact: (time) => (time < t.startTime - 1e-3 ? null : t.beatAt(time)),
    from: t.startBeat,
    begin: (n) => {
      for (const id of join(n.track)) liveNotes.get(id)?.push(n);
    },
    drop: (n) => {
      for (const [id, list] of liveNotes)
        if (list.includes(n))
          liveNotes.set(
            id,
            list.filter((x) => x !== n),
          );
    },
    wheel: (w, value, before, beat, track) => {
      for (const id of join(midiTracks.length ? (track && midiTracks.includes(track) ? track : undefined) : track)) {
        const key = `${id}|${w}`;
        // what is played now replaces the curve that is there
        e.sequencer.held.add(key);
        const list = liveWheels.get(key) ?? [];
        liveWheels.set(key, list);
        addMove(list, beat, value, before);
      }
    },
  };
  useRecording.setState({ status: 'recording', tracks: [...new Set([...targets.map((x) => x.id), ...jobs.map((j) => j.track.id)])] });
  if (audio.length)
    setTimeout(() => {
      for (const j of jobs)
        if (!j.played && j.capture.frames > sr && j.capture.live.every((v) => v === 0))
          toast('warning', `แทร็ก “${j.track.name}” ไม่มีสัญญาณเข้า ตรวจว่าไมค์ไม่ได้ปิดเสียงอยู่`);
    }, 3500);
}

/** about once a second the newest audio is written to disk */
function journal(
  e: AudioEngine,
  j: AudioJob,
  data: Float32Array[],
  origin: number,
  projectId: Id,
  projectName: string,
  beat: number,
  bpm: number,
): void {
  j.queue.push(data);
  j.queued += data[0].length;
  if (j.queued < e.ctx.sampleRate) return;
  const blocks = j.queue;
  const n = j.queued;
  j.queue = [];
  j.queued = 0;
  const joined = Array.from({ length: j.capture.channels }, (_, c) => {
    const out = new Float32Array(n);
    let o = 0;
    for (const b of blocks) {
      out.set(b[c], o);
      o += b[c].length;
    }
    return out;
  });
  const seq = j.seq++;
  const first = !j.begun;
  j.begun = true;
  void storage()
    .then(async (s) => {
      if (first)
        await s.journal.begin({
          id: j.journal,
          projectId,
          projectName,
          trackId: j.track.id,
          trackName: j.track.name,
          startedAt: Date.now(),
          sampleRate: e.ctx.sampleRate,
          channels: j.capture.channels,
          beat,
          bpm,
          lead: Math.max(0, origin - j.capture.firstFrame),
        });
      await s.journal.append(j.journal, seq, joined);
    })
    .catch(() => {
      /* the take is still complete in memory */
    });
}

function commitNotes(final = false): void {
  const p = getProject();
  if (!p) return;
  const grid = snapBeats(useSettings.getState().recordQuantize, p.timeSignature);
  for (const id of midiTracks) {
    const all = liveNotes.get(id) ?? [];
    const done = all.filter((n) => final || n.end !== Infinity);
    if (!done.length) continue;
    liveNotes.set(
      id,
      all.filter((n) => !done.includes(n)),
    );
    recordNotes(
      id,
      done.map((n) => {
        // a note held across the loop point ends there
        const end = n.end === Infinity || n.end <= n.start ? (p.loop.enabled && n.end < n.start ? p.loop.end : n.start + 0.25) : n.end;
        const start = grid ? Math.round(n.start / grid) * grid : n.start;
        return { pitch: n.pitch, velocity: n.velocity, start, end: start + Math.max(0.05, end - n.start) };
      }),
      midiKey,
    );
  }
}

function commitWheels(): void {
  const takes = [...liveWheels];
  liveWheels.clear();
  for (const [key, points] of takes) {
    const [id, w] = key.split('|') as [Id, Wheel];
    const t = findTrack(id);
    const def = t && targetOf(t, w)?.def;
    // the pedal goes back down after the take, or whatever comes later on this track would stay silent
    if (w === 'expression' && points[points.length - 1].value < 100) addMove(points, points[points.length - 1].beat + 8, 100, 100);
    if (def) spliceLane(id, w, points, def, { merge: midiKey, sticky: true });
  }
}

export function stopRecording(): Promise<void> {
  if (stopping) return stopping;
  if (useRecording.getState().status !== 'recording') return Promise.resolve();
  stopping = finish().finally(() => {
    stopping = null;
  });
  return stopping;
}

/** a file holds nothing above full scale, instruments may go beyond: make it fit and say by how many dB it has to be raised again */
function fitIn(b: AudioBuffer): number {
  const sides = Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c));
  let peak = 0;
  for (const x of sides) for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak < 0.99) return 0;
  const k = 0.99 / peak;
  for (const x of sides) for (let i = 0; i < x.length; i++) x[i] *= k;
  return -20 * Math.log10(k);
}

async function finish(): Promise<void> {
  const e = await getEngine();
  const t = e.transport;
  const { ctx } = e;
  const sr = ctx.sampleRate;
  const now = ctx.currentTime;
  const heard = now - t.outputLatency;
  const origin = t.startBeat;
  e.performer.flush();
  e.performer.sink = null;
  t.onWrap = null;
  const before = heard <= t.startTime + 0.05;
  // passes that were only scheduled ahead of time never happened
  const passes = livePasses.filter((p) => p.time < heard);
  t.stop(origin);
  commitNotes(true);
  commitWheels();
  const list = jobs;
  jobs = [];
  const midi = midiTracks;
  midiTracks = [];
  useRecording.setState({ status: 'saving' });
  let made: Clip | null = null;
  let clipped = 0;
  for (const j of list) {
    await j.capture.stop(heard + j.latency + 0.02);
    if (j.played) e.graph.channel(j.played.from)?.closeBooth();
    const live = liveAudio.get(j.track.id)!;
    const buffer = before ? null : j.capture.toBuffer();
    const p = getProject();
    if (buffer && p) {
      const over = j.played ? fitIn(buffer) : 0;
      const cuts: RecordedPass[] = passes.map((x, i) => {
        const end = passes[i + 1]?.time ?? heard;
        const offset = Math.max(0, (Math.round((x.time + j.latency) * sr) - j.capture.firstFrame) / sr);
        return { start: x.beat, offset, duration: Math.min(end - x.time, buffer.duration - offset) };
      });
      const count = p.tracks.find((x) => x.id === j.track.id)?.clips.length ?? 0;
      const name = `${j.track.name} ${count + 1}`;
      const assetId = uid();
      const stored = e.assets.addBuffer(buffer, { id: assetId, name, kind: 'recording', projectId: p.id });
      edit(
        'บันทึกเสียง',
        (d) => {
          const x = d.tracks.find((k) => k.id === j.track.id);
          if (!x) return;
          const r = addRecording(x.clips as Clip[], cuts, assetId, name, d.bpm, barLength(d.timeSignature));
          if (r) {
            r.clip.gain = over;
            x.clips = r.clips;
            made = r.clip;
          }
        },
        { merge: midiKey, sticky: true },
      );
      if (!j.played) clipped += j.capture.clipped;
      try {
        await stored;
        void storage().then((s) => s.journal.remove(j.journal));
      } catch (err) {
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
        // the offer stays until the sound is safe or the person closes it
        const offer = (text: string): void => {
          toast('error', text, { ms: 0, action: { label: 'ดาวน์โหลด WAV', run: () => void rescue() } });
        };
        const rescue = async (): Promise<void> => {
          const r = await saveFile(new Blob([encodeWav(channels, sr, 24)], { type: 'audio/wav' }), `${name}.wav`);
          if (!r.ok) offer(saveProblem(r) ?? 'เสียงนี้ยังไม่ได้เก็บลงเครื่อง และจะหายเมื่อปิดหน้า');
        };
        offer(
          isQuotaError(err)
            ? 'พื้นที่เก็บข้อมูลของเบราว์เซอร์เต็ม เสียงนี้จะหายเมื่อปิดหน้า กดดาวน์โหลดเก็บไว้ก่อน'
            : 'เก็บไฟล์เสียงลงเครื่องไม่สำเร็จ กดดาวน์โหลดเก็บไว้ก่อน',
        );
      }
    } else {
      void storage().then((s) => s.journal.remove(j.journal));
      // nothing was played yet: the track that was made for it goes again
      if (j.played?.made)
        edit('บันทึกเสียง', (d) => void d.tracks.splice(0, d.tracks.length, ...d.tracks.filter((x) => x.id !== j.track.id)), {
          merge: midiKey,
          sticky: true,
        });
    }
    if (liveAudio.get(j.track.id) === live) liveAudio.delete(j.track.id);
  }
  for (const id of midi) liveNotes.delete(id);
  livePasses.length = 0;
  useRecording.setState({ status: 'idle', tracks: [] });
  syncStrips();
  if (made) {
    const c = made as Clip;
    setUi({ clips: [c.id], editing: c.id });
  }
  if (clipped > 4) toast('warning', 'เสียงที่บันทึกดังเกินจนแตกบางช่วง ลด Gain ที่ไมค์หรือ Audio Interface แล้วลองใหม่');
}

/* ---- recordings that were cut off by a crash or a closed tab ---- */

export async function unfinishedRecordings(): Promise<JournalSession[]> {
  const active = new Set(jobs.map((j) => j.journal));
  try {
    // a song that is open in another tab may be recording right now
    const open = new Set(((await navigator.locks?.query())?.held ?? []).map((l) => l.name));
    return (await (await storage()).journal.sessions()).filter((s) => !active.has(s.id) && !open.has(`sonora-${s.projectId}`));
  } catch {
    return [];
  }
}
/** the audio of a session, or null when nothing usable was written */
export async function recoverAudio(s: JournalSession): Promise<{ buffer: AudioBuffer; offset: number; beats: number } | null> {
  const buffer = joinBlocks(await (await storage()).journal.read(s.id), s.channels, s.sampleRate);
  if (!buffer) return null;
  const offset = Math.min(s.lead / s.sampleRate, buffer.duration);
  return { buffer, offset, beats: secondsToBeats(buffer.duration - offset, s.bpm) };
}
