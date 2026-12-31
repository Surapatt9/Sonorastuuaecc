'use client';
import { METRICS, type Metric } from '@/audio/master/match';
import type { SoundReport } from '@/model/mastering';

const show = (r: SoundReport, id: Metric, digits: number): string => {
  const v = r[id];
  return Number.isFinite(v) ? v.toFixed(digits).replace('-', '−') : '−∞';
};
/** measured numbers of two pieces side by side */
export function Numbers({
  a,
  b,
  names,
  only,
  children,
}: {
  a: SoundReport;
  b: SoundReport | null;
  names: [string, string];
  only?: Metric[];
  /** what stands below the names, e.g. how a number was found */ children?: React.ReactNode;
}) {
  const rows = METRICS.filter((m) => !only || only.includes(m.id));
  return (
    <table className="w-full text-sm tabular-nums">
      <thead>
        <tr className="text-xs text-dim">
          <td />
          <th scope="col" className="w-24 pb-1.5 text-right font-medium max-sm:w-18">
            {names[0]}
          </th>
          <th scope="col" className="w-24 pb-1.5 text-right font-medium max-sm:w-18">
            {names[1]}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => (
          <tr key={m.id}>
            <th scope="row" data-tip={m.hint} className="py-1 pr-2 text-left font-normal text-dim">
              {m.name} <span className="text-xs text-faint">{m.unit}</span>
            </th>
            <td className="py-1 text-right">{show(a, m.id, m.digits)}</td>
            <td className="py-1 text-right font-semibold">
              {b ? show(b, m.id, m.digits) : <span className="font-normal text-faint">–</span>}
            </td>
          </tr>
        ))}
        {children}
      </tbody>
    </table>
  );
}
