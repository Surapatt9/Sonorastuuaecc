import { create } from 'zustand';
import { AudioEngine, type LatencyMode } from '@/audio/engine/engine';
import { createProject } from '@/model/project';
import type { InstrumentState } from '@/model/types';
import { useProject } from '@/store/project';
import { useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { useUi } from '@/store/ui';
import { assetManager } from './assets';
import { watchDropouts } from './dropouts';
import { liveKit } from './liveKit';
import { mappedMidi } from './padKeys';

interface EngineState {
  engine: AudioEngine | null;
  failed: boolean;
  /** settings it was started with; others need a reload */
  started: { mode: LatencyMode; size: number } | null;
}
export const useEngine = create<EngineState>(() => ({ engine: null, failed: false, started: null }));
export const engineNow = (): AudioEngine | null => useEngine.getState().engine;

/** reasons to keep the sound going in a page that is not in view */
export const busyWith = new Set<() => boolean>();

let starting: Promise<AudioEngine> | null = null;

/** the audio engine; created the first time something needs it */
export function getEngine(): Promise<AudioEngine> {
  if (starting) return starting;
  const { latencyMode: mode, bufferSize: size } = useSettings.getState();
  starting = AudioEngine.create(mode, assetManager, size).then(
    (e) => {
      connect(e);
      useEngine.setState({ engine: e, failed: false, started: { mode, size } });
      return e;
    },
    (err: unknown) => {
      starting = null;
      useEngine.setState({ failed: true });
      toast('error', 'เปิดระบบเสียงไม่สำเร็จ ตรวจสอบว่ามีอุปกรณ์เสียงต่ออยู่ แล้วโหลดหน้านี้ใหม่');
      throw err;
    },
  );
  return starting;
}

/**
 * What the keyboard plays while no track is played; null hands it back to the selected track. `same` says that the hands
 * stay on the same instrument and only its sound changes: keys that are down are not cut off then.
 */
export function playSound(sound: InstrumentState | null, same = false): void {
  const e = engineNow();
  if (!e) return;
  const { track } = useUi.getState();
  if (sound && e.target && 'sound' in e.target && e.target.sound.presetId === sound.presetId) {
    e.target = { sound };
    // a sound that is not in a song has nobody else to tell its instrument about a new setting
    e.preview.instrument(sound);
    e.performer.syncArp(e.target);
    return;
  }
  if (same && sound && e.target && 'sound' in e.target) e.performer.leave(e.target);
  else e.performer.releaseAll();
  e.target = sound ? { sound } : track ? { track } : null;
  // it is built and loads its samples now, or the first key would stay silent
  if (sound) e.preview.instrument(sound);
}

/** keep the engine in step with the document, the settings and the selection */
function connect(e: AudioEngine): void {
  const blank = createProject();
  const project = (): void => {
    const p = useProject.getState().project;
    e.setProject(p ?? blank);
    tempo();
    e.performer.syncArp(e.target);
  };
  const tempo = (): void => {
    const p = useProject.getState().project;
    const s = useSettings.getState();
    e.freeBpm = p ? null : s.freeBpm;
    e.click.set(e.bpm, p?.timeSignature ?? { beats: s.freeBeats, unit: s.freeUnit });
  };
  project();
  useProject.subscribe((s, prev) => {
    if (s.project !== prev.project) project();
  });
  // one click at a time: the song brings its own
  e.transport.on(() => {
    if (!e.transport.rolling) return;
    e.click.stop();
    e.player.pause();
  });
  // the finished song is heard on its own
  e.player.on(() => {
    if (!e.player.playing) return;
    if (e.transport.rolling) e.transport.stop();
    e.click.stop();
    e.preview.stop();
  });
  e.preview.on(() => {
    if (e.preview.playing) e.player.pause();
  });

  const settings = (): void => {
    const s = useSettings.getState();
    e.transport.metronomeOn = s.metronome;
    e.transport.autoStop = s.autoStop;
    e.performer.transpose = s.transpose;
    e.performer.length = s.noteLength;
    e.thru = s.midiThru ? { deviceId: s.midiThru, channel: s.midiThruChannel } : null;
    e.metronome.sound = s.clickSound;
    e.metronome.accentSound = s.clickAccent;
    e.metronome.pattern = { subdivision: s.clickDivision, swing: s.clickSwing, accents: s.clickAccents };
    e.metronome.setVolume(s.clickVolume);
    tempo();
    e.inputs.processing = s.inputProcessing;
  };
  settings();
  useSettings.subscribe(settings);

  const target = (): void => {
    const { track } = useUi.getState();
    if (track !== (e.target && 'track' in e.target ? e.target.track : null)) {
      e.performer.releaseAll();
      e.target = track ? { track } : null;
    }
  };
  target();
  useUi.subscribe((s, prev) => {
    if (s.track !== prev.track) target();
  });

  // sound needs a click or key press the first time, and again after the system interrupted it
  const wake = (): void => {
    if (e.ctx.state !== 'running') void e.resume();
  };
  for (const type of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(type, wake, { capture: true, passive: true });

  e.ctx.onstatechange = () => {
    if (e.ctx.state === 'running' || idle) return;
    if (e.transport.rolling) {
      e.transport.stop();
      toast('warning', 'ระบบเสียงถูกขัดจังหวะ กดเล่นอีกครั้งเพื่อทำงานต่อ');
    }
  };
  // a hidden page that is not making music lets the audio hardware rest
  let idle = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (document.hidden)
      timer = setTimeout(() => {
        const busy =
          e.transport.rolling ||
          e.click.running ||
          e.player.playing ||
          e.inputs.inUse ||
          useUi.getState().armed.length > 0 ||
          [...busyWith].some((f) => f());
        if (!busy && e.ctx.state === 'running') {
          idle = true;
          void e.ctx.suspend();
        }
      }, 30_000);
    else if (idle) {
      idle = false;
      void e.resume();
    }
  });
  e.mapMidi = (pitch) => mappedMidi(liveKit(e), pitch);
  window.addEventListener('blur', () => e.performer.releaseKeys());
  watchDropouts(e);
}
