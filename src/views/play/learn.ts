import { useEffect, useRef, useState } from 'react';
import { targetKey, type Target } from '@/audio/engine/performer';
import type { DrumKit } from '@/audio/instruments/kits';
import { noteName } from '@/model/theory';
import { engineNow, getEngine } from '@/studio/engine';
import { allKeysPlay, assignNoteKey, NOTE_RANGE } from '@/studio/noteKeys';
import { assignKey, assignMidi, canAssign, keyLetter, padId, whyNot } from '@/studio/padKeys';
import { useUi } from '@/store/ui';
import { useLatest } from '@/ui/frame';

/** while it is on, the next key of the computer goes to `assign` instead of playing */
function useNextKey(
  box: React.RefObject<HTMLElement | null>,
  on: boolean,
  assign: (code: string) => string,
  say: (x: string) => void,
  all = false,
): void {
  const live = useLatest({ assign, say });
  useEffect(() => {
    if (!on) return;
    live.current.say('');
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Tab' || e.key === 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!canAssign(e.code, all)) {
        const why = whyNot(e.code);
        if (why) {
          live.current.say(why);
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      live.current.say(live.current.assign(e.code));
    };
    const win = box.current?.ownerDocument.defaultView ?? window;
    win.addEventListener('keydown', key, true);
    return () => win.removeEventListener('keydown', key, true);
  }, [on, box, live, all]);
}

/** choose a drum, then press the key or hit the pad that should play it */
export function useDrumLearning(box: React.RefObject<HTMLElement | null>, kit: DrumKit, note: number, on: boolean): string {
  const [said, say] = useState('');
  const live = useLatest({ note, kit });
  const name = (): string => live.current.kit.pads.find((p) => p.note === live.current.note)?.name ?? '';
  useNextKey(
    box,
    on,
    (code) => {
      assignKey(padId(live.current.kit, live.current.note), code);
      return `${name()} เล่นด้วยปุ่ม ${keyLetter(code)}`;
    },
    say,
  );
  useEffect(() => {
    if (!on) return;
    let gone = false;
    const midi = (pitch: number): boolean => {
      const { kit: k, note: n } = live.current;
      assignMidi(padId(k, n), pitch);
      say(`${k.pads.find((p) => p.note === n)?.name ?? ''} เล่นด้วยแพด MIDI หมายเลข ${pitch}`);
      return true;
    };
    void getEngine()
      .then((e) => {
        if (!gone) e.midi.onNote = midi;
      })
      .catch(() => {});
    return () => {
      gone = true;
      const m = engineNow()?.midi;
      if (m?.onNote === midi) m.onNote = null;
    };
  }, [on, live]);
  return on ? said || 'กดกลองที่ต้องการ แล้วกดปุ่มคีย์บอร์ดหรือตีแพด MIDI ที่จะใช้เล่น' : '';
}

/** play a note on the instrument, then press the key that should play it */
export function useNoteLearning(box: React.RefObject<HTMLElement | null>, to: Target, on: boolean): string {
  const [said, say] = useState('');
  const picked = useRef<number | null>(null);
  const key = targetKey(to);
  useNextKey(
    box,
    on,
    (code) => {
      const p = picked.current;
      if (p === null) return 'กดโน้ตบนเครื่องดนตรีก่อน แล้วค่อยกดปุ่ม';
      const offset = p - (useUi.getState().octave + 1) * 12;
      if (offset < NOTE_RANGE[0] || offset > NOTE_RANGE[1]) return `${noteName(p)} อยู่ไกลจาก Octave นี้เกินไป เลื่อน Octave เข้าใกล้ก่อน`;
      assignNoteKey(offset, code);
      return `${noteName(p)} เล่นด้วยปุ่ม ${keyLetter(code)}`;
    },
    say,
    allKeysPlay(),
  );
  useEffect(() => {
    if (!on) return;
    picked.current = null;
    let off: (() => void) | undefined;
    let gone = false;
    void getEngine()
      .then((e) => {
        if (gone) return;
        off = e.performer.on((x) => {
          if (x.type !== 'key' || !x.on || x.target !== key) return;
          picked.current = x.pitch;
          say(`เลือก ${noteName(x.pitch)} แล้ว กดปุ่มที่จะใช้เล่น`);
        });
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, [on, key]);
  return on ? said || 'กดโน้ตบนเครื่องดนตรี แล้วกดปุ่มคีย์บอร์ดที่จะใช้เล่น' : '';
}
