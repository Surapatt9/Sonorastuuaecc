import { targetOf } from '@/audio/automation/targets';
import type { Track } from '@/model/types';
import { useUi } from '@/store/ui';
import { trace } from '../../shared/curve';

/** the curve of a track, drawn over its clips; it is edited in the panel below */
export function CurveOverlay({ track, height, from, to, px }: { track: Track; height: number; from: number; to: number; px: number }) {
  const target = useUi((s) => (s.showCurves ? s.autoTarget : null));
  const show = useUi((s) => s.showCurves);
  const lanes = track.automation ?? [];
  const lane = lanes.find((l) => l.target === target) ?? lanes.find((l) => l.enabled) ?? lanes[0];
  const def = lane && targetOf(track, lane.target)?.def;
  if (!show || !lane?.points.length || !def) return null;
  const a = Math.max(0, from);
  const y = (u: number): string => (5 + (1 - u) * (height - 12)).toFixed(1);
  const x = (b: number): string => ((b - a) * px).toFixed(1);
  const d = trace(lane.points, def, a, to, px)
    .map(([b, u], i) => `${i ? 'L' : 'M'}${x(b)} ${y(u)}`)
    .join('');
  return (
    <svg
      aria-hidden
      data-curve-of={track.id}
      className="pointer-events-none absolute top-0 z-[5] overflow-visible"
      style={{ left: a * px, width: Math.max(1, (to - a) * px), height, clipPath: 'inset(0)' }}
    >
      <path d={d} fill="none" stroke="var(--color-well)" strokeWidth={4} strokeOpacity={0.55} strokeLinejoin="round" />
      <path
        d={d}
        fill="none"
        stroke={lane.enabled ? 'var(--color-accent-high)' : 'var(--color-faint)'}
        strokeWidth={1.75}
        strokeLinejoin="round"
      />
    </svg>
  );
}
