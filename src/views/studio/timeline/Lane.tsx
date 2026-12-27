'use client';
import { memo, useMemo, useRef } from 'react';
import { isDrumPreset } from '@/audio/instruments/presets';
import { LIVE_BUCKET } from '@/audio/recording/capture';
import { clipEnd } from '@/model/clips';
import type { Id, Track } from '@/model/types';
import { engineNow } from '@/studio/engine';
import { liveAudio, liveNotes, livePasses, useRecording } from '@/studio/recording';
import { useUi } from '@/store/ui';
import { fit } from '@/ui/canvas';
import { useFrame } from '@/ui/frame';
import { color } from '@/ui/theme';
import { ClipView } from './ClipView';
import { CurveOverlay } from './CurveOverlay';
import { scrollLeft, STEP, TITLE_H, useTl } from './state';

const NONE: Id[] = [];
export const Lane = memo(function Lane({ track, bpm, height, width }: { track: Track; bpm: number; height: number; width: number }) {
  const px = useUi((s) => s.pxPerBeat);
  const chosen = useUi((s) => (track.clips.some((c) => s.clips.includes(c.id)) ? s.clips : NONE));
  const active = useUi((s) => s.track === track.id);
  const drag = useTl((s) => s.drag);
  const from = useTl((s) => (Math.floor(s.left / STEP) - 1) * STEP);
  const span = useTl((s) => s.width + STEP * 3);
  const live = useRecording((s) => s.status === 'recording' && s.tracks.includes(track.id));
  const ghosts = drag ? [...drag.ghosts].filter(([, g]) => g.trackId === track.id) : [];
  const drum = !!track.instrument && isDrumPreset(track.instrument.presetId);
  const shown = useMemo(() => {
    const a = from / px;
    const b = (from + span) / px;
    return track.clips.filter((c) => c.start < b && clipEnd(c, bpm) > a);
  }, [track.clips, from, span, px, bpm]);
  return (
    <div
      data-lane={track.id}
      className={active ? 'relative border-b border-line bg-ink/[0.035]' : 'relative border-b border-line'}
      style={{ width, height, '--tc': track.color } as React.CSSProperties}
    >
      {shown.map((c) =>
        drag && !drag.copy && drag.ghosts.has(c.id) ? null : (
          <ClipView
            key={c.id}
            clip={c}
            color={track.color}
            drum={drum}
            bpm={bpm}
            px={px}
            height={height}
            selected={chosen.includes(c.id)}
          />
        ),
      )}
      {ghosts.map(([id, g]) => (
        <ClipView key={`ghost-${id}`} clip={g.clip} color={track.color} drum={drum} bpm={bpm} px={px} height={height} selected ghost />
      ))}
      {!!track.automation && <CurveOverlay track={track} height={height} from={from / px} to={(from + span) / px} px={px} />}
      {live && <LiveTake track={track} height={height} />}
    </div>
  );
});

/** what is being recorded right now, drawn from the samples and notes as they arrive */
function LiveTake({ track, height }: { track: Track; height: number }) {
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const h = height - TITLE_H - 6;
  useFrame(() => {
    const el = box.current;
    const c = cv.current;
    const e = engineNow();
    if (!el || !c || !e) return;
    const t = e.transport;
    if (t.state !== 'recording' || !livePasses.length) {
      el.style.display = 'none';
      return;
    }
    const { bpm } = e.project;
    const px = useUi.getState().pxPerBeat;
    const heard = t.audibleNow();
    let pass = livePasses[0];
    for (const p of livePasses) if (p.time <= heard) pass = p;
    const beats = Math.max(0, ((heard - pass.time) * bpm) / 60);
    const w = beats * px;
    const x = pass.beat * px;
    el.style.display = '';
    el.style.left = `${x}px`;
    el.style.width = `${Math.max(2, w)}px`;
    const a = Math.max(0, scrollLeft() - x - 40);
    const b = Math.min(w, scrollLeft() + useTl.getState().width - x + 40);
    const cw = Math.max(1, b - a);
    c.style.left = `${a}px`;
    c.style.width = `${cw}px`;
    const g = fit(c, cw, h);
    g.fillStyle = color('rec-high');
    const audio = liveAudio.get(track.id);
    if (audio) {
      const { capture } = audio;
      const sr = e.ctx.sampleRate;
      const first = audio.originFrame + (pass.time - livePasses[0].time) * sr;
      const perPx = ((60 / bpm / px) * sr) / LIVE_BUCKET;
      const base = (first - capture.firstFrame) / LIVE_BUCKET;
      const n = capture.live.length / 2;
      const mid = h / 2;
      if (capture.firstFrame >= 0)
        for (let i = 0; i < cw; i++) {
          const k0 = Math.floor(base + (a + i) * perPx);
          const k1 = Math.max(k0 + 1, Math.floor(base + (a + i + 1) * perPx));
          let lo = 0;
          let hi = 0;
          for (let k = Math.max(0, k0); k < Math.min(n, k1); k++) {
            lo = Math.min(lo, capture.live[k * 2]);
            hi = Math.max(hi, capture.live[k * 2 + 1]);
          }
          g.fillRect(i, mid - hi * mid, 1, Math.max(1, (hi - lo) * mid));
        }
    } else {
      const notes = liveNotes.get(track.id) ?? [];
      const lo = Math.min(48, ...notes.map((n) => n.pitch));
      const hi = Math.max(72, ...notes.map((n) => n.pitch));
      const rh = h / (hi - lo + 1);
      const now = pass.beat + beats;
      for (const n of notes) {
        const end = n.end === Infinity ? now : n.end;
        if (end >= n.start)
          g.fillRect((n.start - pass.beat) * px - a, h - (n.pitch - lo + 1) * rh, Math.max(2, (end - n.start) * px), Math.max(2, rh - 0.5));
      }
    }
  });
  return (
    <div
      ref={box}
      aria-hidden
      className="pointer-events-none absolute top-0.5 bottom-0.5 z-4 rounded-sm bg-rec-low"
      style={{ display: 'none' }}
    >
      <div
        className="flex items-center gap-1 rounded-t-sm bg-rec px-1.5 text-2xs leading-none font-medium text-ink"
        style={{ height: TITLE_H }}
      >
        <span className="size-1.5 animate-rec rounded-full bg-ink" />
        <span className="truncate">กำลังบันทึก</span>
      </div>
      <canvas ref={cv} className="absolute" style={{ top: TITLE_H + 1, height: h }} />
    </div>
  );
}
