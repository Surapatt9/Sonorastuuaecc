import { useCallback, useEffect, useRef } from 'react';
import { create } from 'zustand';
import { hzToNote, noteToHz } from '@/audio/dsp/tuning';
import { instrumentFromPreset } from '@/audio/instruments/presets';
import { InputError, type InputErrorCode } from '@/audio/recording/inputs';
import { TunerEar } from '@/audio/tuner/ear';
import { bandOf, rangeOf, type Band } from '@/model/tuning';
import type { Id } from '@/model/types';
import { useSettings } from '@/store/settings';
import { useWindows } from '@/store/windows';
import { engineNow, getEngine } from './engine';
import { saveBeforePermission, stripOf, useRecording } from './recording';

/** The tuner's microphone. It is the one the recorder uses, opened by the same manager. */
export const useTuner = create<{ status: 'off' | 'opening' | 'on'; error: InputErrorCode | null }>(() => ({ status: 'off', error: null }));

export const tunerBand = (): Band => {
  const s = useSettings.getState();
  return bandOf(s.tunerRange, { low: s.tunerLow, high: s.tunerHigh });
};
const inBand = (hz: number, b: Band): boolean => hz >= b.low * 0.97 && hz <= b.high * 1.03;

interface Open {
  listener: Listener;
  close: () => void;
  alive: () => boolean;
}
let open: Open | null = null;
/** counts every start and stop, so that a microphone that opens too late is closed again */
let turn = 0;

export async function startTuner(): Promise<void> {
  const mine = ++turn;
  shut();
  useTuner.setState({ status: 'opening', error: null });
  try {
    const e = await getEngine();
    void e.resume();
    if (e.inputs.permission !== 'granted') await saveBeforePermission();
    const device = await e.inputs.acquire(useSettings.getState().tunerDevice);
    if (mine !== turn) return device.release();
    const listener = new Listener(e.ctx, device.node, tunerBand());
    let lost = false;
    const gone = (): void => void (lost = true);
    const [track] = device.stream.getAudioTracks();
    track.addEventListener('ended', gone);
    open = {
      listener,
      close: () => {
        track.removeEventListener('ended', gone);
        listener.dispose();
        device.release();
      },
      alive: () => !lost && track.readyState === 'live',
    };
    useTuner.setState({ status: 'on' });
  } catch (e) {
    if (mine === turn) useTuner.setState({ status: 'off', error: e instanceof InputError ? e.code : 'unknown' });
  }
}
function shut(): void {
  open?.close();
  open = null;
}
export function stopTuner(): void {
  turn++;
  shut();
  useTuner.setState({ status: 'off', error: null });
}
export const toggleTuner = (): void => (useTuner.getState().status === 'off' ? void startTuner() : stopTuner());
/** another device or range while it listens */
useSettings.subscribe((s, old) => {
  if (s.tunerDevice !== old.tunerDevice || s.inputProcessing !== old.inputProcessing) {
    if (useTuner.getState().status !== 'off') void startTuner();
  } else if (s.tunerRange !== old.tunerRange || s.tunerLow !== old.tunerLow || s.tunerHigh !== old.tunerHigh) {
    open?.listener.setBand(tunerBand());
  }
});
if (typeof document !== 'undefined') {
  // nobody looks at a hidden page, so its microphone is closed; a window of its own stays in sight
  let timer: ReturnType<typeof setTimeout> | undefined;
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (document.hidden && open && useWindows.getState().open.tuner !== 'popup') timer = setTimeout(stopTuner, 20_000);
  });
}

/* ---- what it hears ---- */

export interface Tuned {
  hz: number;
  note: number;
  cents: number;
  /** false while the last note is only remembered */
  now: boolean;
}
export interface TunerView {
  tuned: Tuned | null;
  /** a clear note that lies outside the chosen range */
  outside: number | null;
  /** dB of full scale */
  level: number;
}
const NOTHING: TunerView = { tuned: null, outside: null, level: -120 };
const EVERY = 45;
/** the last note stays in sight for a moment after the string has faded */
const REMEMBER = 2500;

/** listens to one microphone and says what it hears in the chosen range */
export class Listener {
  private readonly ear: TunerEar;
  private view = NOTHING;
  private readAt = 0;
  private heardAt = 0;

  constructor(
    ctx: BaseAudioContext,
    source: AudioNode,
    private band: Band,
  ) {
    this.ear = new TunerEar(ctx, source, band);
  }
  setBand(band: Band): void {
    this.band = band;
    this.ear.setBand(band);
    this.view = NOTHING;
    this.heardAt = 0;
  }
  /** for the frame loop: measures again when it is time to, else what it said last */
  now(now = performance.now()): TunerView {
    if (now - this.readAt < EVERY) return this.view;
    this.readAt = now;
    const { hz, level } = this.ear.read();
    if (hz !== null && inBand(hz, this.band)) {
      this.heardAt = now;
      this.view = { tuned: { hz, ...hzToNote(hz, useSettings.getState().tunerPitch), now: true }, outside: null, level };
    } else {
      const old = this.view.tuned && now - this.heardAt < REMEMBER ? { ...this.view.tuned, now: false } : null;
      this.view = { tuned: old, outside: hz, level };
    }
    return this.view;
  }
  dispose(): void {
    this.ear.dispose();
  }
}

export function tunerNow(): TunerView {
  if (!open) return NOTHING;
  if (!open.alive()) {
    turn++;
    shut();
    useTuner.setState({ status: 'off', error: 'lost' });
    return NOTHING;
  }
  return open.listener.now();
}

/** The tuner of the recorder: it hears the open microphone of a track, after its channel and gain, and opens none of its own. */
export function useTrackTuner(id: Id | undefined, range: string | undefined): { on: boolean; read: () => TunerView } {
  const strip = useRecording(() => (id ? stripOf.get(id) : undefined));
  const listener = useRef<Listener | null>(null);
  useEffect(() => {
    const e = engineNow();
    const band = range && rangeOf(range);
    if (!strip || !band || !e) return;
    const l = new Listener(e.ctx, strip.output, band);
    listener.current = l;
    return () => {
      listener.current = null;
      l.dispose();
    };
  }, [strip, range]);
  const read = useCallback(() => listener.current?.now() ?? NOTHING, []);
  return { on: !!strip && !!range, read };
}

/** an open string as it should sound, played by a recording of the instrument */
export async function playString(note: number, preset: string): Promise<void> {
  const e = await getEngine();
  await e.resume();
  const key = `tuner-${preset}-${note}`;
  if (e.preview.playing === key) return e.preview.stop();
  const off = 12 * Math.log2(noteToHz(note, useSettings.getState().tunerPitch) / noteToHz(note));
  await e.preview.phrase(instrumentFromPreset(preset), [[0, note, 100, 2.6]], key, off);
}
export const stopString = (): void => {
  const p = engineNow()?.preview;
  if (p?.playing?.startsWith('tuner-')) p.stop();
};
