import type { ProjectSummary } from '@/storage';
import { barLength } from '@/model/time';

/** the song at a glance: every track is a line, every clip a block in the colour of its track */
export function Arrangement({ song, className }: { song: ProjectSummary; className?: string }) {
  const bar = barLength(song.timeSignature);
  const beats = Math.max(8 * bar, Math.ceil(song.beats / bar - 1e-6) * bar);
  const rows = Math.max(4, song.tracks.length);
  return (
    <svg aria-hidden viewBox={`0 0 ${beats} ${rows * 10}`} preserveAspectRatio="none" className={className}>
      {Array.from(
        { length: Math.floor(beats / (4 * bar)) },
        (_, i) => i > 0 && <rect key={i} x={i * 4 * bar} y={0} width={beats / 900} height={rows * 10} fill="var(--color-line)" />,
      )}
      {song.tracks.map((t, i) =>
        t.clips.map(([start, length], k) => (
          <rect
            key={`${i}.${k}`}
            x={start + beats * 0.001}
            y={i * 10 + 1}
            width={Math.max(beats * 0.004, length - beats * 0.003)}
            height={8}
            fill={t.color}
            opacity={0.9}
          />
        )),
      )}
    </svg>
  );
}
