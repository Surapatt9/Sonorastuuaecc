'use client';
import { useEngine } from '@/studio/engine';
import { flushSave } from '@/studio/session';
import { setSettings, useSettings } from '@/store/settings';
import { Select } from '@/ui/Fields';

const SIZES = [0, 128, 256, 512, 1024, 2048];

/** How much sound is prepared ahead. The browser takes it as a wish, so what it really uses is shown underneath. */
export function BufferSize() {
  const size = useSettings((s) => s.bufferSize);
  const mode = useSettings((s) => s.latencyMode);
  const { engine, started } = useEngine();
  const now = engine ? Math.round(engine.ctx.baseLatency * engine.ctx.sampleRate) : 0;
  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span>Buffer Size</span>
        <Select label="Buffer Size" value={size} onChange={(e) => setSettings({ bufferSize: Number(e.target.value) })} className="w-36">
          {SIZES.map((n) => (
            <option key={n} value={n}>
              {n ? `${n} samples` : 'อัตโนมัติ'}
            </option>
          ))}
        </Select>
      </div>
      <p className="mt-1 text-xs text-dim tabular-nums">
        ค่าน้อยตอบสนองไว ค่ามากเสียงไม่กระตุก
        {now > 0 && ` ตอนนี้ใช้ ${now} samples (${((now / engine!.ctx.sampleRate) * 1000).toFixed(1)} ms)`}{' '}
        {engine && (started?.size !== size || (!size && started.mode !== mode)) && (
          <button
            type="button"
            className="rounded-xs text-accent-high underline underline-offset-4"
            onClick={() => void flushSave().then(() => window.location.reload())}
          >
            โหลดหน้าใหม่เพื่อใช้ค่านี้
          </button>
        )}
      </p>
    </div>
  );
}
