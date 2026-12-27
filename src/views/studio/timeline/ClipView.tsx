'use client';
import { clsx } from 'clsx';
import { Layers, Repeat, VolumeX } from 'lucide-react';
import { memo, useEffect, useRef } from 'react';
import { clipLength } from '@/model/clips';
import { secondsToBeats } from '@/model/time';
import type { Clip } from '@/model/types';
import { assetManager } from '@/studio/assets';
import { useAssetVersion } from '@/studio/useAsset';
import { fit, useDpr } from '@/ui/canvas';
import { drawAudioClip, drawMidiClip } from './clipArt';
import { STEP, TITLE_H, useTl } from './state';

export const clipColors = {
  body: 'color-mix(in oklab, var(--tc) 27%, var(--color-well))',
  bar: 'color-mix(in oklab, var(--tc) 80%, var(--color-well))',
  ink: (c: string) => `color-mix(in oklab, ${c} 86%, white)`,
  mark: (c: string) => `color-mix(in oklab, ${c} 45%, transparent)`,
};

interface Props {
  clip: Clip;
  color: string;
  drum: boolean;
  bpm: number;
  px: number;
  height: number;
  selected: boolean;
  ghost?: boolean;
}

/** One clip on the timeline. Only the part near the visible window is drawn, so long songs stay light. */
export const ClipView = memo(function ClipView({ clip, color, drum, bpm, px, height, selected, ghost }: Props) {
  const cv = useRef<HTMLCanvasElement>(null);
  const dpr = useDpr();
  const x = clip.start * px;
  const w = Math.max(3, clipLength(clip, bpm) * px);
  const h = Math.max(8, height - TITLE_H - 6);
  // short clips are drawn whole; long ones in pieces that follow the view
  const x0 = useTl((s) =>
    w <= s.width + STEP * 3 ? 0 : Math.min(Math.max(0, w - s.width - STEP * 2), Math.max(0, Math.floor((s.left - x) / STEP - 1) * STEP)),
  );
  const x1 = useTl((s) => Math.min(w, w <= s.width + STEP * 3 ? w : x0 + s.width + STEP * 3));
  const version = useAssetVersion(clip.kind === 'audio' ? clip.assetId : null);
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const g = fit(c, x1 - x0, h);
    const s = { x0, x1, h, px, ink: clipColors.ink(color), mark: clipColors.mark(color) };
    if (clip.kind === 'midi') drawMidiClip(g, clip, s, drum);
    else drawAudioClip(g, clip, bpm, s);
  }, [clip, color, drum, bpm, px, h, x0, x1, dpr, version]);
  const missing = clip.kind === 'audio' && assetManager.missing(clip.assetId);
  const tiny = w < 26;
  return (
    <div
      data-clip={clip.id}
      role="button"
      aria-label={`คลิป ${clip.name}`}
      aria-pressed={selected}
      className={clsx(
        'group/clip absolute top-0.5 bottom-0.5 rounded-sm outline-solid',
        selected ? 'touch-none outline-[1.5px] outline-ink' : 'outline-0',
        ghost && 'opacity-80 shadow-clip',
        clip.muted && 'opacity-45 saturate-50',
      )}
      style={{ left: x, width: w, background: clipColors.body, zIndex: ghost ? 5 : selected ? 2 : 1 }}
    >
      <div
        className="absolute inset-x-0 top-0 rounded-t-sm"
        style={{ height: TITLE_H, background: selected ? 'color-mix(in oklab, var(--tc) 92%, white)' : clipColors.bar }}
      >
        {!tiny && (
          <div
            className="pointer-events-none sticky flex h-full w-fit items-center gap-1 px-1.5 text-2xs leading-none font-medium text-well"
            style={{ left: useTl.getState().header, maxWidth: w - 4 }}
          >
            {clip.muted && <VolumeX size={12} className="shrink-0" />}
            <span className="truncate pt-px">{clip.name}</span>
            {clip.loop && <Repeat size={11} strokeWidth={2.6} className="shrink-0" />}
            {clip.kind === 'audio' && (clip.takes?.length ?? 0) > 1 && (
              <span className="flex shrink-0 items-center gap-0.5">
                <Layers size={11} strokeWidth={2.4} />
                {clip.takes!.length}
              </span>
            )}
          </div>
        )}
      </div>
      <canvas
        ref={cv}
        aria-hidden
        className="pointer-events-none absolute"
        style={{ left: x0, top: TITLE_H + 1, width: x1 - x0, height: h }}
      />
      {missing && !tiny && <span className="absolute inset-x-1 bottom-1 truncate text-2xs text-rec-high">ไม่พบไฟล์เสียงนี้ในเครื่อง</span>}
      {w > 14 && (
        <>
          <i
            data-part="start"
            className={clsx('absolute bottom-0 left-0 w-2 cursor-w-resize touch-none', w < 40 && 'w-1')}
            style={{ top: TITLE_H }}
          />
          <i
            data-part="end"
            className={clsx('absolute right-0 bottom-0 w-2 cursor-e-resize touch-none', w < 40 && 'w-1')}
            style={{ top: TITLE_H }}
          />
          {w > 44 && (
            <i
              data-part="loop"
              data-tip="ลากเพื่อเล่นวนซ้ำ"
              className="absolute top-0 right-0 flex w-4 cursor-alias touch-none items-center justify-center text-well/0 transition-colors group-hover/clip:text-well/80"
              style={{ height: TITLE_H }}
            >
              <Repeat size={11} strokeWidth={2.6} />
            </i>
          )}
        </>
      )}
      {clip.kind === 'audio' && w > 60 && height > 60 && (
        <>
          <Fade part="fadeIn" at={secondsToBeats(clip.fadeIn, bpm) * px} label="ลากเพื่อ Fade in" />
          <Fade part="fadeOut" at={w - secondsToBeats(clip.fadeOut, bpm) * px} label="ลากเพื่อ Fade out" />
        </>
      )}
    </div>
  );
});
const Fade = ({ part, at, label }: { part: string; at: number; label: string }) => (
  <i
    data-part={part}
    data-tip={label}
    className="absolute flex size-3.5 cursor-ew-resize touch-none items-center justify-center opacity-0 transition-opacity group-hover/clip:opacity-100 group-aria-pressed/clip:opacity-100"
    style={{ top: TITLE_H - 1, left: part === 'fadeIn' ? at : at - 14 }}
  >
    <span className="size-2 rounded-xs bg-ink shadow-clip" />
  </i>
);
