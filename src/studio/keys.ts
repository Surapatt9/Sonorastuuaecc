import { useEffect } from 'react';
import { snapBeats } from '@/model/time';
import { findClip, findTrack, getProject, redo, undo } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { openPanel, setUi, useUi, type Panel } from '@/store/ui';
import { byKeyboard, mainTime } from '@/ui/focus';
import { useLatest } from '@/ui/frame';
import { copyClips, deleteClips, duplicateClips, moveClips, pasteClips, splitAt, toggleLoop, toggleMuteClips } from './actions/clips';
import { addMarker, toggleSongLoop } from './actions/project';
import { setTrack } from './actions/tracks';
import { engineNow, getEngine } from './engine';
import { liveKit } from './liveKit';
import { allKeysPlay, typedNotes } from './noteKeys';
import { typedPad } from './padKeys';
import { toggleClick } from './metronome';
import { toggleTuner } from './tuner';
import { canFind, go, isToolPage, pageNow } from './route';
import { flushSave, saveByHand } from './session';
import { stageStep } from './songLink';
import { nudgeBar, position, seek, togglePlay, toggleRecord } from './transport';

export const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
export const MOD = isMac ? '⌘' : 'Ctrl';

/* ---- which part of the studio the edit keys belong to ---- */

type Handler = (e: KeyboardEvent) => boolean;
const areas = new Map<string, Handler>();
let area = 'timeline';
/** keys go to the area that was clicked last; a handler returns true for keys it used */
export function useKeyArea(name: string, handler: Handler): { 'data-area': string; onPointerDownCapture: () => void } {
  const h = useLatest(handler);
  useEffect(() => {
    const f: Handler = (e) => h.current(e);
    areas.set(name, f);
    return () => {
      if (areas.get(name) === f) areas.delete(name);
      if (area === name) area = 'timeline';
    };
  }, [name, h]);
  return {
    'data-area': name,
    onPointerDownCapture: () => {
      area = name;
    },
  };
}

/* ---- the computer keyboard as an instrument ---- */

export { keyLetter } from './padKeys';

const held = new Map<string, number[]>();
/** what a key plays: a note, a drum or a whole chord */
export function typedPitches(code: string): number[] {
  const kit = liveKit();
  if (kit) {
    const pad = typedPad(kit, code);
    return pad === null ? [] : [pad];
  }
  const base = (useUi.getState().octave + 1) * 12;
  return typedNotes(code)
    .map((i) => base + i)
    .filter((p) => p >= 0 && p <= 127);
}
/** keys an instrument on screen has for itself, e.g. the chords of the guitar; asked before the notes */
type OwnKeys = (code: string, down: boolean, at: number) => boolean;
const ownKeys = new Set<OwnKeys>();
const ownHeld = new Map<string, OwnKeys>();
export function addOwnKeys(f: OwnKeys): () => void {
  ownKeys.add(f);
  return () => {
    ownKeys.delete(f);
    for (const [c, x] of [...ownHeld])
      if (x === f) {
        ownHeld.delete(c);
        f(c, false, performance.now());
      }
  };
}
export const pressTyped = (code: string, at: number): boolean => {
  if (ownHeld.has(code)) return true;
  for (const f of ownKeys)
    if (f(code, true, at)) {
      ownHeld.set(code, f);
      return true;
    }
  if (held.has(code)) return true;
  const pitches = typedPitches(code);
  if (!pitches.length) return false;
  held.set(code, pitches);
  void getEngine().then(async (e) => {
    await e.resume();
    if (held.get(code) !== pitches) return;
    for (const p of pitches) e.performer.noteOn(p, useSettings.getState().typingVelocity, `key-${code}`, at);
  });
  return true;
};
export const liftTyped = (code: string, at: number): void => {
  const own = ownHeld.get(code);
  if (own) {
    ownHeld.delete(code);
    own(code, false, at);
    return;
  }
  const pitches = held.get(code);
  if (!pitches) return;
  held.delete(code);
  for (const p of pitches) engineNow()?.performer.noteOff(p, `key-${code}`, at);
};
export function shiftOctave(d: number): void {
  setUi({ octave: Math.min(8, Math.max(0, useUi.getState().octave + d)) });
}
export function shiftVelocity(d: number): void {
  setSettings({ typingVelocity: Math.min(127, Math.max(10, useSettings.getState().typingVelocity + d)) });
}

/* ---- shortcuts ---- */

export const SHORTCUTS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'เล่นและบันทึก',
    keys: [
      ['Space', 'เล่น / หยุด'],
      ['R', 'บันทึกเสียง'],
      ['Enter', 'กลับไปต้นเพลง'],
      ['← →', 'เลื่อนทีละห้อง'],
      ['L', 'เปิดปิดช่วงวนซ้ำ'],
      ['C', 'เปิดปิด Metronome'],
      ['M', 'ปักหมุดที่ตำแหน่งนี้'],
    ],
  },
  {
    title: 'แก้ไข',
    keys: [
      [`${MOD} Z`, 'เลิกทำ'],
      [`${MOD} Shift Z`, 'ทำซ้ำ'],
      [`${MOD} C / X / V`, 'คัดลอก / ตัด / วาง'],
      [`${MOD} D`, 'ทำซ้ำต่อท้าย'],
      [`${MOD} A`, 'เลือกทั้งหมด'],
      ['Delete', 'ลบที่เลือก'],
      ['S', 'ตัดคลิปที่ตำแหน่งนี้'],
      ['G', 'วนซ้ำคลิป'],
      ['N', 'ปิดเปิดเสียงคลิป'],
      ['Alt ← →', 'ขยับคลิปทีละช่องกริด'],
      [`${MOD} S`, 'บันทึกทันที'],
    ],
  },
  {
    title: 'มุมมอง',
    keys: [
      ['1', 'Editor'],
      ['2', 'เครื่องดนตรี'],
      ['3', 'เอฟเฟกต์'],
      ['4', 'Mixer'],
      ['5', 'คลังเสียง'],
      ['6', 'Automation'],
      ['+ −', 'ซูม'],
      ['F', 'ซูมให้เห็นทั้งเพลง'],
      ['↑ ↓', 'เลือกแทร็ก'],
      [`${MOD} K`, 'ค้นหาเครื่องดนตรี'],
      ['T', 'Mute แทร็กที่เลือก'],
      ['O', 'Solo แทร็กที่เลือก'],
      ['Esc', 'ยกเลิกการเลือก'],
    ],
  },
  {
    title: 'Piano Roll',
    keys: [
      ['คลิกที่ว่าง', 'เพิ่มโน้ต'],
      ['ลากขอบขวา', 'ปรับความยาว'],
      ['ดับเบิลคลิก', 'ลบโน้ต'],
      ['Shift ลาก', 'เลือกเป็นกลุ่ม'],
      ['← → ↑ ↓', 'ขยับโน้ตที่เลือก'],
      ['Shift ↑ ↓', 'ขยับทีละคู่แปด'],
      ['Q', 'Quantize'],
    ],
  },
  {
    title: 'Mastering',
    keys: [
      ['Space', 'เล่น / หยุดชั่วคราว'],
      ['B', 'สลับ Original กับ Mastered'],
      ['← →', 'เลื่อนทีละ 5 วินาที'],
      ['Enter', 'หยุดและกลับไปต้นเพลง'],
    ],
  },
  {
    title: 'Setlist Mode',
    keys: [
      ['PageDown', 'เพลงถัดไป'],
      ['PageUp', 'เพลงก่อนหน้า'],
      ['C', 'เปิดปิด Metronome'],
    ],
  },
  {
    title: 'เล่นด้วยคีย์บอร์ดคอมพิวเตอร์',
    keys: [
      ['A W S E D F …', 'เล่นโน้ตหรือแผ่นกลอง'],
      ['Z X', 'ลดเพิ่มคู่แปด (ผังแถวเดียวและกลอง)'],
      ['C V', 'ลดเพิ่มน้ำหนักเสียง (ผังแถวเดียวและกลอง)'],
      ['↑ ↓', 'ลดเพิ่มคู่แปดในผังปุ่มอื่น'],
      ['1 – 7', 'คอร์ดของกีตาร์ (โหมด Chord และ Strum)'],
      ['↓ ↑', 'ตีคอร์ดลงและขึ้น (โหมด Strum)'],
      ['Shift + ตัวอักษร', 'ใช้คีย์ลัดเดิมระหว่างเปิดโหมดนี้'],
    ],
  },
];

/** set by the timeline */
export const timeline: { zoom: (factor: number) => void; fit: () => void } = { zoom: () => {}, fit: () => {} };

/** the event belongs to something that is typed into; a list that was used with the mouse does not keep Space for itself */
const inField = (e: KeyboardEvent): boolean => {
  // no instanceof: a tool may live in a window of its own, where elements have other constructors
  const t = e.target as HTMLElement | null;
  if (t?.tagName === 'SELECT' && e.code === 'Space' && !byKeyboard()) return false;
  return (
    !!t &&
    (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) &&
    !(t.tagName === 'INPUT' && /^(range|checkbox|radio|button)$/.test((t as HTMLInputElement).type))
  );
};
const panel = (p: Panel): void => openPanel(useUi.getState().panel === p ? null : p);
const say = (verb: string, what: string | null): void => {
  if (what) toast('info', `${verb}: ${what}`, { ms: 1600 });
};
export const doUndo = (): void => say('เลิกทำ', undo());
export const doRedo = (): void => say('ทำซ้ำ', redo());

export const allClips = (): string[] => getProject()?.tracks.flatMap((t) => t.clips.map((c) => c.id)) ?? [];
export function splitHere(): void {
  const u = useUi.getState();
  const p = getProject();
  if (!p) return;
  const at = position();
  const ids = u.clips.length ? u.clips : (p.tracks.find((t) => t.id === u.track)?.clips.map((c) => c.id) ?? []);
  splitAt(ids, at);
}
export function cutClips(): void {
  const { clips } = useUi.getState();
  if (copyClips(clips, true)) deleteClips(clips);
}

/** the keys of the arrangement; also the fallback for every other area */
function timelineKeys(e: KeyboardEvent): boolean {
  const u = useUi.getState();
  const p = getProject();
  if (!p) return false;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey)
    switch (e.code) {
      case 'KeyC':
        return copyClips(u.clips) > 0;
      case 'KeyX':
        cutClips();
        return true;
      case 'KeyV':
        return pasteClips(position());
      case 'KeyD':
        duplicateClips(u.clips);
        return true;
      case 'KeyA':
        setUi({ clips: allClips() });
        return true;
      default:
        return false;
    }
  if (e.altKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight') && u.clips.length) {
    const grid = snapBeats(useSettings.getState().snap, p.timeSignature) || 0.0625;
    const found = u.clips.map(findClip).filter((x): x is NonNullable<typeof x> => !!x);
    const d = Math.max(e.code === 'ArrowLeft' ? -grid : grid, -Math.min(...found.map((f) => f.clip.start)));
    if (d)
      moveClips(
        found.map((f) => ({ id: f.clip.id, start: f.clip.start + d, trackId: f.track.id })),
        false,
      );
    return true;
  }
  switch (e.code) {
    case 'Delete':
    case 'Backspace':
      if (!u.clips.length) return false;
      deleteClips(u.clips);
      return true;
    case 'Escape':
      setUi({ clips: [], tool: 'select' });
      return true;
    case 'ArrowUp':
    case 'ArrowDown': {
      const i = p.tracks.findIndex((t) => t.id === u.track);
      const n = p.tracks[Math.min(p.tracks.length - 1, Math.max(0, i + (e.code === 'ArrowUp' ? -1 : 1)))];
      if (n) {
        setUi({ track: n.id, effectsOf: n.id });
        document.querySelector(`[data-track="${n.id}"]`)?.scrollIntoView({ block: 'nearest' });
      }
      return !!n;
    }
    default:
      return false;
  }
}

function shortcut(e: KeyboardEvent): boolean {
  const u = useUi.getState();
  const p = getProject();
  const mod = e.ctrlKey || e.metaKey;
  if (!p) return false;
  if (mod && !e.altKey)
    switch (e.code) {
      case 'KeyZ':
        if (e.shiftKey) doRedo();
        else doUndo();
        return true;
      case 'KeyY':
        doRedo();
        return true;
      case 'KeyS':
        void saveByHand();
        return true;
      default:
        return false;
    }
  if (mod || e.altKey) return false;
  if (e.key === '?') {
    setUi({ dialog: 'shortcuts' });
    return true;
  }
  switch (e.code) {
    case 'Space':
      togglePlay();
      return true;
    case 'KeyR':
      toggleRecord();
      return true;
    case 'Enter':
    case 'NumpadEnter':
    case 'Home':
      void seek(0);
      return true;
    case 'ArrowLeft':
      nudgeBar(-1);
      return true;
    case 'ArrowRight':
      nudgeBar(1);
      return true;
    case 'KeyL':
      toggleSongLoop();
      return true;
    case 'KeyC':
      setSettings({ metronome: !useSettings.getState().metronome });
      return true;
    case 'KeyM':
      addMarker(Math.round(position() * 4) / 4, `ท่อน ${p.markers.length + 1}`);
      return true;
    case 'KeyS':
      splitHere();
      return true;
    case 'KeyF':
      timeline.fit();
      return true;
    case 'Equal':
    case 'NumpadAdd':
      timeline.zoom(1.3);
      return true;
    case 'Minus':
    case 'NumpadSubtract':
      timeline.zoom(1 / 1.3);
      return true;
    case 'Digit1':
      panel('editor');
      return true;
    case 'Digit2':
      panel('instrument');
      return true;
    case 'Digit3':
      panel('effects');
      return true;
    case 'Digit4':
      panel('mixer');
      return true;
    case 'Digit6':
      panel('automation');
      return true;
    case 'Digit5':
      setUi({ browser: u.browser ? null : 'instruments' });
      return true;
    case 'KeyT':
      if (u.track) {
        const t = findTrack(u.track);
        if (t) setTrack(t.id, { mute: !t.mute });
      }
      return true;
    case 'KeyO':
      if (u.track) {
        const t = findTrack(u.track);
        if (t) setTrack(t.id, { solo: !t.solo });
      }
      return true;
    case 'KeyG':
      if (u.clips.length) toggleLoop(u.clips);
      return true;
    case 'KeyN':
      if (u.clips.length) toggleMuteClips(u.clips);
      return true;
    default:
      return false;
  }
}

/** on the pages of the tools: play, record and undo, and nothing that would change clips nobody can see there */
let toolRecord: (() => void) | null = null;
export const setToolRecord = (f: (() => void) | null): void => {
  toolRecord = f;
};
function toolKeys(e: KeyboardEvent): boolean {
  const mod = e.ctrlKey || e.metaKey;
  if (mod) return !e.altKey && ['KeyZ', 'KeyY', 'KeyS'].includes(e.code) && shortcut(e);
  if (e.altKey) return false;
  if (e.code === 'Space') {
    if (getProject() && pageNow() !== 'metronome') togglePlay();
    else if (pageNow() === 'tuner') toggleTuner();
    else void toggleClick();
    return true;
  }
  if (pageNow() === 'stage') {
    // page keys are what a foot switch for sheet music sends
    if (e.code === 'PageDown' || e.code === 'PageUp') {
      if (!e.repeat) void stageStep(e.code === 'PageDown' ? 1 : -1);
      return true;
    }
    if (e.code === 'KeyC') {
      void toggleClick();
      return true;
    }
  }
  if (e.code === 'KeyR' && toolRecord) {
    toolRecord();
    return true;
  }
  return ['Enter', 'ArrowLeft', 'ArrowRight'].includes(e.code) && shortcut(e);
}

/** a page with a player of its own takes the keys that play; undo and saving stay the same everywhere */
let pageKeys: Handler | null = null;
export function setPageKeys(f: Handler): () => void {
  pageKeys = f;
  return () => {
    if (pageKeys === f) pageKeys = null;
  };
}
function masterKeys(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey) return !e.altKey && ['KeyZ', 'KeyY', 'KeyS'].includes(e.code) && shortcut(e);
  return pageKeys?.(e) ?? false;
}

const PRESSABLE = 'button, [role="button"], [role="tab"], [role="radio"], [role="switch"]';
const bound = new WeakSet<Window>();
/** listen in this window; a tool that was moved to a window of its own gets the same keys there */
export function startKeys(win: Window = window): void {
  if (bound.has(win)) return;
  bound.add(win);
  let swallow = false;
  win.addEventListener(
    'keydown',
    () => {
      swallow = false;
    },
    true,
  );
  // some browsers press a focused button when Space is let go, even though the key was already used to play
  win.addEventListener(
    'keyup',
    (e) => {
      if (e.code === 'Space' && swallow) {
        e.preventDefault();
        swallow = false;
      }
    },
    true,
  );
  win.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    // the search for instruments opens from everywhere, also out of a field
    if (win === window && e.code === 'KeyK' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && canFind(pageNow())) {
      e.preventDefault();
      if (!useUi.getState().dialog && !(e.target as HTMLElement).closest?.('[role="dialog"], [role="menu"]')) setUi({ dialog: 'find' });
      return;
    }
    if (inField(e)) return;
    const route = pageNow();
    const u = useUi.getState();
    const t = e.target as HTMLElement;
    if (win === window && (route === 'projects' || route === 'export')) return;
    if (u.dialog || t.closest?.('[role="dialog"], [role="menu"]')) return;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    const own = win === window && route === 'master';
    if (u.typing && !own && plain && !(e.code.startsWith('Arrow') && t.closest?.('input, [role="slider"], [role="radio"]'))) {
      const all = allKeysPlay() && !liveKit();
      if (!all && (e.code === 'KeyZ' || e.code === 'KeyX')) {
        shiftOctave(e.code === 'KeyZ' ? -1 : 1);
        e.preventDefault();
        return;
      }
      if (!all && (e.code === 'KeyC' || e.code === 'KeyV')) {
        shiftVelocity(e.code === 'KeyC' ? -10 : 10);
        e.preventDefault();
        return;
      }
      if (pressTyped(e.code, mainTime(e.timeStamp, win))) {
        e.preventDefault();
        return;
      }
      if (all && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
        shiftOctave(e.code === 'ArrowUp' ? 1 : -1);
        e.preventDefault();
        return;
      }
    }
    if (route === 'library' && win === window) return;
    // Space and Enter press the button that was reached with Tab; after a click with the mouse they play the song
    if (byKeyboard() && ((e.code === 'Space' && t.matches?.(PRESSABLE)) || (e.code === 'Enter' && t.matches?.(`a, ${PRESSABLE}`)))) return;
    if (e.repeat && ['Space', 'KeyR', 'KeyL', 'KeyC'].includes(e.code)) {
      e.preventDefault();
      return;
    }
    const here = own ? masterKeys : areas.get(area);
    if (here?.(e) || (!own && (isToolPage(route) || win !== window ? toolKeys(e) : timelineKeys(e) || shortcut(e)))) {
      e.preventDefault();
      swallow = e.code === 'Space';
    }
  });
  win.addEventListener('keyup', (e) => liftTyped(e.code, mainTime(e.timeStamp, win)));
  win.addEventListener('blur', () => {
    for (const c of [...held.keys(), ...ownHeld.keys()]) liftTyped(c, performance.now());
  });
}
export const openMaster = (): void => {
  const p = getProject();
  if (p) void flushSave().then(() => go({ page: 'master', id: p.id }));
};
export const openExport = (): void => {
  const p = getProject();
  if (p) void flushSave().then(() => go({ page: 'export', id: p.id }));
};
