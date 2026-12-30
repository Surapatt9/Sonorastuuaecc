'use client';
import { clsx } from 'clsx';
import { LoaderCircle, Play, Square } from 'lucide-react';
import type { InstrumentState } from '@/model/types';
import { auditionPreset, useAudition } from '@/studio/audition';
import { useSoundState } from '@/studio/useSound';

/** A few notes that show a sound, without choosing it. Pressed again it is quiet. */
export function PreviewButton({
  id,
  name,
  state,
  tag = `preset-${id}`,
  size = 26,
  calm,
  onPress,
  className,
}: {
  id: string;
  name: string;
  /** the sound as it was changed, instead of as it comes */
  state?: InstrumentState;
  /** tells sounds apart that were made from the same preset */
  tag?: string;
  size?: number;
  /** in view only while the mouse is on the row, a `group`, or while it plays */
  calm?: boolean;
  onPress?: () => void;
  className?: string;
}) {
  const playing = useAudition() === tag;
  const loading = useSoundState(id) === 'loading' && playing;
  const label = playing ? `หยุด ${name}` : `ฟัง ${name}`;
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={playing ? 'หยุด' : 'ฟังตัวอย่าง'}
      onClick={() => {
        onPress?.();
        void auditionPreset(id, state, tag);
      }}
      style={{ width: size, height: size }}
      className={clsx(
        'flex shrink-0 items-center justify-center rounded-sm transition',
        playing ? 'bg-accent text-on-accent' : 'text-accent hover:bg-hover',
        calm && !playing && 'pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100',
        className,
      )}
    >
      {loading ? (
        <LoaderCircle size={size * 0.5} className="animate-spin" />
      ) : playing ? (
        <Square size={size * 0.4} fill="currentColor" />
      ) : (
        <Play size={size * 0.46} fill="currentColor" strokeLinejoin="round" />
      )}
    </button>
  );
}
