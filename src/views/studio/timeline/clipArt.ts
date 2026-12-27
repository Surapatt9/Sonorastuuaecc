import { clipPasses, playedNotes } from '@/model/clips';
import { beatsToSeconds, dbToGain, secondsToBeats } from '@/model/time';
import type { AudioClip, MidiClip } from '@/model/types';
import { assetManager } from '@/studio/assets';
import { drawWave } from '@/ui/waveform';

/** `x0…x1`: the part of the clip, in px, that this canvas covers */
export interface Slice {
  x0: number;
  x1: number;
  h: number;
  px: number;
  ink: string;
  mark: string;
}

export function drawMidiClip(g: CanvasRenderingContext2D, c: MidiClip, s: Slice, drum: boolean): void {
  const from = c.start + s.x0 / s.px;
  const to = c.start + s.x1 / s.px;
  const notes = [...playedNotes({ ...c, muted: false }, from, to, 'overlap'), ...playedNotes({ ...c, muted: false }, from, to)];
  if (c.notes.length) {
    let lo = 127;
    let hi = 0;
    for (const n of c.notes) {
      if (n.pitch < lo) lo = n.pitch;
      if (n.pitch > hi) hi = n.pitch;
    }
    // drums: one row per sound that is used; melodies: at least an octave, so single notes do not fill the clip
    const rows = drum ? [...new Set(c.notes.map((n) => n.pitch))].sort((a, b) => a - b) : null;
    if (!rows && hi - lo < 12) {
      const pad = (12 - hi + lo) / 2;
      lo -= Math.floor(pad);
      hi += Math.ceil(pad);
    }
    const count = rows ? Math.max(4, rows.length) : hi - lo + 1;
    const top = 3;
    const room = s.h - top * 2;
    const rh = room / count;
    const nh = Math.max(1.5, Math.min(rows ? 7 : 5, rh - 0.6));
    g.fillStyle = s.ink;
    for (const n of notes) {
      const row = rows ? rows.indexOf(n.pitch) : n.pitch - lo;
      const x = (n.start - c.start) * s.px - s.x0;
      const w = drum ? Math.max(1.5, Math.min(4, 0.12 * s.px)) : Math.max(1.5, (n.end - n.start) * s.px - 0.75);
      g.globalAlpha = 0.45 + 0.55 * (n.velocity / 127);
      g.fillRect(x, top + room - (row + 0.5) * rh - nh / 2, w, nh);
    }
    g.globalAlpha = 1;
  }
  if (c.loop) {
    g.fillStyle = s.mark;
    let i = 0;
    for (const p of clipPasses(c)) {
      if (i++) {
        const x = (p.at - c.start) * s.px - s.x0;
        if (x > -2 && x < s.x1 - s.x0 + 2) g.fillRect(x - 0.5, 0, 1, s.h);
      }
      if (i > 4000) break;
    }
  }
}

/** fade level 0–1, the same straight lines the engine plays */
export function fadeShape(c: Pick<AudioClip, 'fadeIn' | 'fadeOut' | 'duration'>, sec: number): number {
  const k = c.fadeIn + c.fadeOut > c.duration ? c.duration / (c.fadeIn + c.fadeOut) : 1;
  const a = c.fadeIn * k;
  const b = c.fadeOut * k;
  return Math.max(0, Math.min(1, a > 0 ? sec / a : 1, b > 0 ? (c.duration - sec) / b : 1));
}

export function drawAudioClip(g: CanvasRenderingContext2D, c: AudioClip, bpm: number, s: Slice): void {
  const buffer = assetManager.buffer(c.assetId);
  const peaks = assetManager.peaks(c.assetId);
  const secPerPx = beatsToSeconds(1 / s.px, bpm);
  const w = s.x1 - s.x0;
  if (buffer && peaks) {
    const start = s.x0 * secPerPx;
    drawWave(g, {
      source: { buffer, peaks },
      sampleRate: buffer.sampleRate,
      channels: buffer.numberOfChannels,
      offset: c.offset + start,
      secPerPx,
      loop: c.loop,
      x0: 0,
      x1: Math.min(w, (c.duration - start) / secPerPx),
      top: 0,
      height: s.h,
      color: s.ink,
      gain: dbToGain(c.gain),
      shape: c.fadeIn || c.fadeOut ? (x) => fadeShape(c, start + x * secPerPx) : undefined,
      split: s.h > 78,
    });
  } else {
    g.fillStyle = s.mark;
    g.fillRect(0, s.h / 2, w, 1);
  }
  if (c.loop) {
    g.fillStyle = s.mark;
    const first = (c.loop.start + c.loop.length - (c.offset < c.loop.start + c.loop.length ? c.offset : c.loop.start)) / secPerPx;
    const every = c.loop.length / secPerPx;
    if (every > 3)
      for (let x = first; x < c.duration / secPerPx - 1; x += every) if (x >= s.x0 && x <= s.x1) g.fillRect(x - s.x0 - 0.5, 0, 1, s.h);
  }
  const line = (a: [number, number], b: [number, number]): void => {
    g.beginPath();
    g.moveTo(...a);
    g.lineTo(...b);
    g.stroke();
  };
  g.strokeStyle = s.ink;
  g.lineWidth = 1.25;
  const px = (sec: number): number => secondsToBeats(sec, bpm) * s.px - s.x0;
  if (c.fadeIn > 0.005) line([px(0), s.h], [px(c.fadeIn), 0]);
  if (c.fadeOut > 0.005) line([px(c.duration - c.fadeOut), 0], [px(c.duration), s.h]);
}
