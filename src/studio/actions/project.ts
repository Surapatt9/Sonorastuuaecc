import { clamp } from '@/model/time';
import { transposeInterval } from '@/model/theory';
import { uid } from '@/model/id';
import { MAX_BPM, MIN_BPM, type MusicalKey, type TimeSignature } from '@/model/types';
import { isDrumPreset } from '@/audio/instruments/presets';
import { edit, getProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { useRecording } from '../recording';

const busy = (): boolean => {
  if (useRecording.getState().status === 'idle') return false;
  toast('info', 'หยุดบันทึกก่อนแล้วค่อยเปลี่ยนค่านี้');
  return true;
};

export function setBpm(bpm: number): void {
  if (busy() || !Number.isFinite(bpm)) return;
  edit(
    'เปลี่ยน BPM',
    (d) => {
      d.bpm = Math.round(clamp(bpm, MIN_BPM, MAX_BPM) * 100) / 100;
    },
    { merge: 'bpm' },
  );
}
export function setTimeSignature(ts: TimeSignature): void {
  if (busy()) return;
  edit('เปลี่ยน Time Signature', (d) => {
    d.timeSignature = ts;
  });
}
/** `transpose` moves every melodic note along to the new key */
export function setKey(key: MusicalKey, transpose: boolean): void {
  const p = getProject();
  if (!p) return;
  const by = transpose ? transposeInterval(p.key, key) : 0;
  edit(by ? 'เปลี่ยนคีย์และย้ายโน้ต' : 'เปลี่ยนคีย์', (d) => {
    d.key = key;
    if (by)
      for (const t of d.tracks) {
        if (t.type === 'drum' || (t.instrument && isDrumPreset(t.instrument.presetId))) continue;
        for (const c of t.clips) if (c.kind === 'midi') for (const n of c.notes) n.pitch = clamp(n.pitch + by, 0, 127);
      }
  });
}
export function setName(name: string): void {
  if (name.trim())
    edit('เปลี่ยนชื่อเพลง', (d) => {
      d.name = name.trim();
    });
}
export function setLoop(start: number, end: number, enabled = true): void {
  const a = Math.max(0, Math.min(start, end));
  const b = Math.max(start, end);
  if (b - a < 0.25) return;
  edit(
    'ตั้งช่วงวนซ้ำ',
    (d) => {
      d.loop = { start: a, end: b, enabled };
    },
    { merge: 'loop' },
  );
}
export function toggleSongLoop(): void {
  if (busy()) return;
  edit('เปิดปิดการวนซ้ำ', (d) => {
    d.loop = { ...d.loop, enabled: !d.loop.enabled };
  });
}
export function addMarker(beat: number, name: string): void {
  edit('เพิ่มหมุด', (d) => {
    d.markers = [...d.markers.filter((m) => Math.abs(m.beat - beat) > 1e-3), { id: uid(), beat, name }].sort((a, b) => a.beat - b.beat);
  });
}
export function renameMarker(id: string, name: string): void {
  edit('แก้ชื่อหมุด', (d) => {
    const m = d.markers.find((x) => x.id === id);
    if (m) m.name = name;
  });
}
export function removeMarker(id: string): void {
  edit('ลบหมุด', (d) => {
    d.markers = d.markers.filter((m) => m.id !== id);
  });
}

/** tempo from taps: the median of the last intervals, so one bad tap does not spoil it */
export class TapTempo {
  private taps: number[] = [];
  tap(now = performance.now()): number | null {
    const last = this.taps[this.taps.length - 1];
    if (last !== undefined && now - last > 2200) this.taps = [];
    this.taps.push(now);
    if (this.taps.length > 9) this.taps.shift();
    if (this.taps.length < 3) return null;
    const gaps = this.taps
      .slice(1)
      .map((t, i) => t - this.taps[i])
      .sort((a, b) => a - b);
    const mid = gaps[Math.floor(gaps.length / 2)];
    const good = gaps.filter((g) => Math.abs(g - mid) < mid * 0.25);
    return clamp(Math.round(60000 / (good.reduce((a, b) => a + b, 0) / good.length)), MIN_BPM, MAX_BPM);
  }
  get count(): number {
    return this.taps.length;
  }
}
