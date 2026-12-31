'use client';
import { clsx } from 'clsx';
import { Ellipsis, Pause, Play, Plus, RefreshCw, Replace, Trash2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { advise, METRICS } from '@/audio/master/match';
import { THIRDS } from '@/audio/master/tone';
import type { SoundReport } from '@/model/mastering';
import { useAudition } from '@/studio/audition';
import { pickFiles } from '@/studio/files';
import { AUDIO_ACCEPT } from '@/studio/importer';
import {
  addReference,
  analyzeReference,
  applyMatch,
  cancelTask,
  pickPreset,
  playReference,
  REFERENCE_KEY,
  removeReference,
  setMatchAmount,
  suggestedPreset,
  tryMatch,
  useMastering,
  useSongMastering,
} from '@/studio/mastering';
import { endGesture } from '@/store/project';
import { Button, IconButton } from '@/ui/Button';
import { fit, useDpr, useSize } from '@/ui/canvas';
import { Menu } from '@/ui/Menu';
import { color, FONT } from '@/ui/theme';
import { Slide } from './bits';
import { Numbers } from './numbers';

/** true when a song was chosen, whether or not it could be read */
export const chooseReference = async (): Promise<boolean> => {
  const [file] = await pickFiles(AUDIO_ACCEPT, false);
  if (file) await addReference(file);
  return !!file;
};
export const LOCAL = 'วิเคราะห์ในเครื่องนี้ ไม่ได้ใช้ AI หรือ API ภายนอก ไฟล์ไม่ถูกส่งออกไปที่ใด';

/** Balance of both songs in thirds of an octave, compared at the same loudness. */
function Spectra({ own, other }: { own: SoundReport; other: SoundReport }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const dpr = useDpr();
  useEffect(() => {
    const c = cv.current;
    if (!c || !w || !h) return;
    const g = fit(c, w, h);
    const F = THIRDS.map((f, i) => ({ f, i })).filter(({ f }) => f >= 25 && f <= 16000);
    // lifted by 2 dB per octave, music lies about level
    const level = (r: SoundReport): number[] => F.map(({ f, i }) => r.spectrum[i] - r.lufs + 2 * Math.log2(f / 1000));
    const a = level(own);
    const b = level(other);
    const top = Math.max(...a, ...b) + 2;
    const x = (k: number): number => (k / (F.length - 1)) * w;
    const y = (v: number): number => 6 + Math.min(1, Math.max(0, (top - v) / 34)) * (h - 24);
    g.font = `400 12px ${FONT}`;
    for (const f of [100, 1000, 10000]) {
      const k = F.findIndex((q) => q.f >= f);
      g.fillStyle = color('line');
      g.fillRect(Math.round(x(k)), 0, 1, h - 16);
      g.fillStyle = color('faint');
      g.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x(k) - 8, h - 3);
    }
    const line = (v: number[]): void => {
      g.beginPath();
      v.forEach((d, k) => g[k ? 'lineTo' : 'moveTo'](x(k), y(d)));
    };
    line(a);
    g.lineTo(w, h - 16);
    g.lineTo(0, h - 16);
    g.closePath();
    g.fillStyle = color('ink', 0.1);
    g.fill();
    line(a);
    g.strokeStyle = color('dim');
    g.lineWidth = 1.5;
    g.stroke();
    line(b);
    g.strokeStyle = color('accent', 1, c);
    g.lineWidth = 2;
    g.stroke();
  }, [own, other, w, h, dpr]);
  return (
    <div>
      <div ref={box} role="img" aria-label="สมดุลความถี่ของเพลงนี้เทียบกับเพลงอ้างอิง" className="h-32 w-full overflow-hidden rounded-md bg-well">
        <canvas ref={cv} className="block size-full" />
      </div>
      <p className="mt-1.5 flex gap-4 text-xs text-dim">
        <span className="flex items-center gap-1.5">
          <i aria-hidden className="h-0.5 w-4 rounded-full bg-dim" />
          เพลงนี้
        </span>
        <span className="flex items-center gap-1.5">
          <i aria-hidden className="h-0.5 w-4 rounded-full bg-accent" />
          เพลงอ้างอิง
        </span>
      </p>
    </div>
  );
}

export function TaskBar({ kind, bare }: { kind: 'reference' | 'apply' | 'render'; bare?: boolean }) {
  const task = useMastering((s) => s.task);
  if (task?.kind !== kind) return null;
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div
          role="progressbar"
          aria-label={task.stage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(task.progress * 100)}
          className="h-2 overflow-hidden rounded-full bg-well"
        >
          <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${task.progress * 100}%` }} />
        </div>
        <p role="status" className="mt-1.5 flex justify-between text-sm text-dim">
          <span className="truncate">{task.stage}</span>
          <span className="tabular-nums">{Math.round(task.progress * 100)}%</span>
        </p>
      </div>
      {!bare && (
        <IconButton label="ยกเลิก" size={38} onClick={cancelTask}>
          <X size={17} />
        </IconButton>
      )}
    </div>
  );
}

export function ReferencePanel() {
  const { reference: ref, settings } = useSongMastering();
  const { mix, trying, task } = useMastering();
  const playing = useAudition() === REFERENCE_KEY;
  const busy = task?.kind === 'reference';
  if (!ref)
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <p className="max-w-prose text-sm text-dim">
          เลือกเพลงที่ชอบเสียงของมัน ระบบจะวัดโทน ความดัง ความกว้าง และไดนามิกจากไฟล์จริง แล้วพาเพลงของคุณเข้าไปใกล้ลักษณะนั้น ใช้เทียบลักษณะเสียงเท่านั้น
          ไม่ได้คัดลอกเสียงหรือทำนองมา
        </p>
        {busy ? (
          <TaskBar kind="reference" />
        ) : (
          <Button look="primary" size="lg" icon={<Plus size={18} />} className="self-start" onClick={() => void chooseReference()}>
            เพิ่มเพลงอ้างอิง
          </Button>
        )}
        <p className="text-xs text-dim">{LOCAL}</p>
      </div>
    );
  const own = mix?.report ?? null;
  const near = own ? suggestedPreset() : null;
  const applied = settings.match.on;
  return (
    <div className="@container flex min-h-0 flex-1 flex-col gap-4 sm:overflow-y-auto">
      <div className="grid gap-x-8 gap-y-4 @2xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              aria-label={playing ? 'หยุดเพลงอ้างอิง' : 'ฟังเพลงอ้างอิง'}
              data-tip="ฟังเพลงอ้างอิงที่ความดังเท่ากับเพลงนี้"
              onClick={() => void playReference()}
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-control hover:bg-hover"
            >
              {playing ? (
                <Pause size={17} fill="currentColor" strokeWidth={0} />
              ) : (
                <Play size={17} fill="currentColor" strokeWidth={0} className="ml-0.5" />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-sm font-semibold">{ref.name}</h3>
              <p className="text-xs text-dim">เพลงอ้างอิง</p>
            </div>
            <Menu
              align="end"
              items={[
                { label: 'เปลี่ยนเพลงอ้างอิง', icon: <Replace size={15} />, run: () => void chooseReference() },
                { label: 'วิเคราะห์อีกครั้ง', icon: <RefreshCw size={15} />, run: () => void analyzeReference() },
                'sep',
                { label: 'เอาเพลงอ้างอิงออก', icon: <Trash2 size={15} />, danger: true, run: removeReference },
              ]}
            >
              <IconButton label="จัดการเพลงอ้างอิง" size={40}>
                <Ellipsis size={18} />
              </IconButton>
            </Menu>
          </div>
          <TaskBar kind="reference" />
          <div className="shrink-0">
            <div className="flex items-baseline justify-between">
              <h3 className="text-sm font-semibold">Match Intensity</h3>
              <span className="text-sm text-dim tabular-nums">{settings.match.amount}%</span>
            </div>
            <Slide label="Match Intensity" value={settings.match.amount} onChange={setMatchAmount} onEnd={endGesture} />
            <div className="mt-1 flex flex-wrap gap-2">
              {applied ? (
                <Button className="h-10! flex-1" onClick={() => applyMatch(false)}>
                  เลิกใช้ Match
                </Button>
              ) : (
                <>
                  <Button
                    className={clsx('h-10! flex-1', trying && 'bg-accent-low! text-accent-high!')}
                    aria-pressed={trying}
                    disabled={!own || busy}
                    onClick={() => tryMatch(!trying)}
                  >
                    {trying ? 'หยุดลองฟัง' : 'Preview Match'}
                  </Button>
                  <Button look="primary" className="h-10! flex-1" disabled={!own || busy} onClick={() => applyMatch(true)}>
                    Apply Match
                  </Button>
                </>
              )}
            </div>
            <p role="status" className="mt-2 text-xs text-dim">
              {applied
                ? 'ใช้อยู่ในการตั้งค่านี้ กด Apply ด้านล่างเพื่อใส่ในเพลง'
                : trying
                  ? 'กำลังลองฟัง ยังไม่ได้บันทึก'
                  : 'กด Preview Match เพื่อฟังก่อน แล้วค่อยใช้จริง'}
            </p>
          </div>
          {own && (
            <div>
              <h3 className="text-sm font-semibold">ค่าที่แนะนำ</h3>
              <dl className="mt-1.5 grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
                {advise(settings, own, ref.report).map((x) => (
                  <div key={x.id} className="contents">
                    <dt className="text-dim">{x.title}</dt>
                    <dd>
                      {x.text}
                      {x.id === 'preset' && near && near !== settings.preset && (
                        <button
                          type="button"
                          onClick={() => pickPreset(near)}
                          className="ml-2 rounded-xs text-accent-high underline underline-offset-4"
                        >
                          ใช้ Preset นี้
                        </button>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>
        {own && (
          <div className="flex min-w-0 flex-col gap-4">
            <Spectra own={own} other={ref.report} />
            <Numbers a={own} b={ref.report} names={['เพลงนี้', 'อ้างอิง']} only={METRICS.map((m) => m.id)} />
          </div>
        )}
      </div>
      <p className="text-xs text-dim">{LOCAL} ใช้เทียบลักษณะเสียงเท่านั้น ไม่ได้คัดลอกเสียงหรือทำนอง</p>
    </div>
  );
}
