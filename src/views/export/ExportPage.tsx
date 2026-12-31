'use client';
import { clsx } from 'clsx';
import {
  ChevronLeft,
  CircleCheck,
  Disc3,
  Download,
  FileArchive,
  FileAudio,
  FileMusic,
  KeyboardMusic,
  Pause,
  Play,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { computePeaks, type Peaks } from '@/audio/dsp/peaks';
import { MASTER_PRESETS } from '@/audio/master/presets';
import { LOUDNESS_TARGETS, targetById } from '@/audio/master/targets';
import { activeMaster, mixKey, type LoudnessTargetId } from '@/model/mastering';
import { summarize } from '@/storage/summary';
import { formatTime } from '@/model/time';
import type { Project } from '@/model/types';
import { useAudition } from '@/studio/audition';
import { engineNow, getEngine } from '@/studio/engine';
import {
  estimate,
  exportProblem,
  exportRange,
  exportSeconds,
  isMastered,
  isSound,
  masterFile,
  resetExport,
  runExport,
  setExport,
  useExport,
  useExportOptions,
  useExportSource,
  type Exported,
  type ExportFormat,
  type ExportRange,
  type ExportSpan,
} from '@/studio/exporter';
import { saveFile, saveProblem, zipFor } from '@/studio/files';
import { formatBytes } from '@/studio/library';
import { go } from '@/studio/route';
import { useProject } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { Button, IconButton, Segmented, Switch } from '@/ui/Button';
import { fit, useDpr, useSize } from '@/ui/canvas';
import { NumberInput, Select } from '@/ui/Fields';
import { useFrame } from '@/ui/frame';
import { formatDb } from '@/ui/level';
import { color } from '@/ui/theme';
import { drawWave } from '@/ui/waveform';
import { AppHeader } from '../shared/AppHeader';
import { Arrangement } from '../dashboard/Arrangement';
import { Splash } from '../Splash';
import { NotFound, useOpenProject } from '../studio/Studio';

const FORMATS: { id: ExportFormat; name: string; about: string; icon: React.ReactNode }[] = [
  { id: 'mp3', name: 'MP3', about: 'ไฟล์เล็ก ส่งต่อง่าย เปิดได้ทุกเครื่อง', icon: <FileMusic size={20} /> },
  { id: 'wav', name: 'WAV', about: 'คุณภาพเต็ม สำหรับเผยแพร่หรือทำงานต่อ', icon: <FileAudio size={20} /> },
  { id: 'flac', name: 'FLAC', about: 'เสียงเท่า WAV ทุกบิต แต่ไฟล์เล็กกว่า', icon: <Disc3 size={20} /> },
  { id: 'midi', name: 'MIDI', about: 'เฉพาะโน้ต เปิดต่อในโปรแกรมทำเพลงอื่น', icon: <KeyboardMusic size={20} /> },
  { id: 'stems', name: 'แยกแทร็ก', about: 'WAV ทีละแทร็กรวมในไฟล์ ZIP', icon: <FileArchive size={20} /> },
];
const Field = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-start gap-x-4 gap-y-1.5 max-sm:grid-cols-1">
    <div className="pt-1.5">
      <p className="text-sm">{label}</p>
      {hint && <p className="text-2xs text-dim">{hint}</p>}
    </div>
    <div className="min-w-0">{children}</div>
  </div>
);
const khz = (n: number): string => `${n / 1000} kHz`;

export function ExportPage({ id }: { id: string }) {
  const state = useOpenProject(id);
  const project = useProject((s) => s.project);
  if (state === 'missing' || state === 'error') return <NotFound failed={state === 'error'} />;
  if (state !== 'ok' || !project) return <Splash />;
  return <Export key={project.id} project={project} />;
}

function Export({ project: p }: { project: Project }) {
  const o = useExportOptions();
  const { status, stage, progress, result, error } = useExport();
  const artist = useSettings((s) => s.artist);
  const [span, setSpan] = useState<ExportSpan>(() => {
    // the mastered song unless a file was asked for
    const source = p.mastering?.masters.find((m) => m.assetId === useExportSource.getState().source);
    return {
      range: 'song',
      from: 1,
      to: 8,
      title: source?.name ?? p.name,
      source: source?.assetId ?? (activeMaster(p) ? 'master' : 'mix'),
    };
  });
  const working = status === 'working';
  const total = exportRange(p, { ...span, range: 'song' })[1];
  const bar = (p.timeSignature.beats * 4) / p.timeSignature.unit;
  const bars = Math.round(total / bar);
  const problem = exportProblem(p, o, span);
  const audio = o.format !== 'midi';
  const file = masterFile(p, o, span);
  const mastered = !!file || isMastered(p, o, span);
  const [from, to] = exportRange(p, span);
  const sum = summarize(p);
  const wide = Math.max(8 * bar, Math.ceil(sum.beats / bar - 1e-6) * bar);
  useEffect(() => {
    setSpan((s) => ({ ...s, to: bars }));
    document.title = `ส่งออก ${p.name} · SONORA STUDIO`;
    void getEngine().catch(() => {});
    return () => {
      document.title = 'SONORA STUDIO';
      engineNow()?.preview.stop();
      resetExport();
      useExportSource.setState({ source: null });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const change =
    <K,>(f: (v: K) => void) =>
    (v: K): void => {
      if (status === 'done' || status === 'error') {
        engineNow()?.preview.stop();
        resetExport();
      }
      f(v);
    };
  const set = change(setExport);
  const cut = change((x: Partial<ExportSpan>) => setSpan((s) => ({ ...s, ...x })));
  const named = (source: ExportSpan['source']): string => p.mastering?.masters.find((m) => m.assetId === source)?.name ?? p.name;
  return (
    <div className="flex h-dvh flex-col bg-base">
      <AppHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[72rem] px-6 py-6 max-sm:px-3 max-sm:py-4">
          <div className="flex items-center gap-2">
            <IconButton label="กลับไปที่เพลง" size={36} onClick={() => go({ page: 'studio', id: p.id })}>
              <ChevronLeft size={21} />
            </IconButton>
            <h1 className="min-w-0 truncate text-2xl font-semibold">ส่งออก {p.name}</h1>
          </div>
          <div className="mt-5 grid grid-cols-[minmax(0,1fr)_24rem] items-start gap-8 max-lg:grid-cols-1 max-lg:gap-6">
            <fieldset disabled={working} className="flex min-w-0 flex-col gap-6 disabled:opacity-60">
              <div role="radiogroup" aria-label="ชนิดไฟล์" className="grid grid-cols-6 gap-2 max-sm:grid-cols-1">
                {FORMATS.map((f, i) => {
                  const on = f.id === o.format;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => set({ format: f.id })}
                      className={clsx(
                        'flex items-center gap-3.5 rounded-md px-4 py-3 text-left transition-colors max-sm:col-span-1',
                        i < 3 ? 'col-span-2' : 'col-span-3',
                        on ? 'bg-accent-low' : 'bg-panel hover:bg-raised',
                      )}
                    >
                      <span className={on ? 'text-accent-high' : 'text-dim'}>{f.icon}</span>
                      <span className="min-w-0">
                        <span className="block text-md font-semibold">{f.name}</span>
                        <span className={clsx('block text-xs', on ? 'text-ink/85' : 'text-dim')}>{f.about}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {isSound(o.format) && (
                <Field label="Mastering">
                  <Mastering
                    p={p}
                    span={span}
                    onPick={(source) => cut({ source, title: span.title === named(span.source) ? named(source) : span.title })}
                  />
                </Field>
              )}
              {!file && (
                <Field label="ช่วงที่ส่งออก">
                  <Segmented
                    label="ช่วงที่ส่งออก"
                    value={span.range}
                    onChange={(range: ExportRange) => cut({ range })}
                    options={[
                      { value: 'song', label: 'ทั้งเพลง' },
                      { value: 'loop', label: 'ช่วง Loop' },
                      { value: 'custom', label: 'กำหนดเอง' },
                    ]}
                  />
                  {span.range === 'custom' && (
                    <div className="mt-2 flex items-center gap-2 text-sm text-dim">
                      ห้องที่
                      <NumberInput
                        label="ห้องเริ่ม"
                        value={span.from}
                        min={1}
                        max={999}
                        onCommit={(v) => cut({ from: Math.round(v) })}
                        className="field w-16 text-center text-ink"
                      />
                      ถึง
                      <NumberInput
                        label="ห้องสุดท้าย"
                        value={span.to}
                        min={1}
                        max={999}
                        onCommit={(v) => cut({ to: Math.round(v) })}
                        className="field w-16 text-center text-ink"
                      />
                    </div>
                  )}
                  <p className="mt-1.5 text-xs text-dim tabular-nums">
                    ห้อง {Math.floor(from / bar) + 1} ถึง {Math.ceil(to / bar - 1e-6)} ยาวราว {formatTime(exportSeconds(p, o, span), 0)}
                  </p>
                </Field>
              )}
              {audio && (
                <>
                  {o.format === 'mp3' && (
                    <Field label="คุณภาพ" hint="สูงขึ้น ไฟล์ใหญ่ขึ้น">
                      <Segmented
                        label="คุณภาพ MP3"
                        value={String(o.kbps)}
                        onChange={(v) => set({ kbps: Number(v) })}
                        options={[128, 192, 256, 320].map((k) => ({ value: String(k), label: `${k} kbps` }))}
                      />
                    </Field>
                  )}
                  {o.format !== 'stems' && (
                    <Field label="Sample Rate">
                      <Segmented
                        label="Sample Rate"
                        value={String(o.sampleRate)}
                        onChange={(v) => set({ sampleRate: Number(v) })}
                        options={(o.format === 'mp3' ? [44100, 48000] : [44100, 48000, 96000]).map((r) => ({
                          value: String(r),
                          label: khz(r),
                        }))}
                      />
                    </Field>
                  )}
                  {o.format !== 'mp3' && (
                    <Field label="Bit Depth" hint={o.format === 'stems' ? 'ความละเอียดเดียวกับที่มิกซ์' : undefined}>
                      <Segmented
                        label="Bit Depth"
                        value={String(o.bitDepth)}
                        onChange={(v) => set({ bitDepth: Number(v) as 16 | 24 | 32 })}
                        options={[
                          { value: '16', label: '16 bit' },
                          { value: '24', label: '24 bit' },
                          ...(o.format === 'flac' ? [] : [{ value: '32', label: '32 bit float' }]),
                        ]}
                      />
                    </Field>
                  )}
                  {o.format !== 'stems' && (
                    <Field label="ความดัง" hint={mastered ? 'วัดและปรับจากเสียงจริง' : 'วัดและปรับจากมิกซ์จริง'}>
                      {mastered ? (
                        <Segmented
                          label="ความดัง"
                          value={o.masterLevel}
                          onChange={(masterLevel) => set({ masterLevel })}
                          options={[
                            { value: 'own', label: 'ตามที่ Master ไว้' },
                            { value: 'target', label: 'ตามแพลตฟอร์ม' },
                          ]}
                        />
                      ) : (
                        <Segmented
                          className="flex-wrap"
                          label="ความดัง"
                          value={o.normalize}
                          onChange={(normalize) => set({ normalize })}
                          options={[
                            { value: 'none', label: 'ตามมิกซ์' },
                            { value: 'peak', label: 'Peak −1 dB' },
                            { value: 'stream', label: 'สตรีมมิง −14 LUFS' },
                            { value: 'loud', label: 'ดังเต็มที่' },
                            { value: 'target', label: 'ตามแพลตฟอร์ม' },
                          ]}
                        />
                      )}
                      {(mastered ? o.masterLevel : o.normalize) === 'target' && (
                        <Target value={o.target} onPick={(target) => set({ target })} />
                      )}
                    </Field>
                  )}
                  <Field label="ตัวเลือก">
                    <div className="flex max-w-sm flex-col gap-3 pt-1.5">
                      {!file && (
                        <Switch
                          label="เก็บหางเสียงหลังจบ"
                          hint="ปล่อยให้ Reverb และเสียงค้างจางเอง ปิดเมื่อทำลูป"
                          checked={o.tail}
                          onChange={(tail) => set({ tail })}
                        />
                      )}
                      {o.format !== 'stems' && <Switch label="รวมเป็น Mono" checked={o.mono} onChange={(mono) => set({ mono })} />}
                    </div>
                  </Field>
                </>
              )}
              <Field label="ชื่อไฟล์">
                <input
                  value={span.title}
                  maxLength={80}
                  aria-label="ชื่อไฟล์"
                  onChange={(e) => cut({ title: e.target.value })}
                  className="field h-9! w-full max-w-sm text-sm!"
                />
              </Field>
              {o.format === 'mp3' && (
                <Field label="ศิลปิน" hint="แสดงในโปรแกรมเล่นเพลง">
                  <input
                    value={artist}
                    maxLength={80}
                    aria-label="ศิลปิน"
                    onChange={(e) => setSettings({ artist: e.target.value })}
                    className="field h-9! w-full max-w-sm text-sm!"
                  />
                </Field>
              )}
            </fieldset>
            <aside className="sticky top-0 rounded-lg bg-panel p-5 max-lg:static max-sm:p-4">
              {status === 'done' && result ? (
                <Result r={result} onAgain={resetExport} onGuard={() => void runExport(p, o, span, true)} />
              ) : (
                <>
                  <div className="relative h-24 overflow-hidden rounded-sm bg-well p-1.5">
                    <Arrangement song={sum} className="size-full" />
                    <i
                      aria-hidden
                      className="absolute inset-y-0 left-0 bg-well/75"
                      style={{ width: `calc(6px + (100% - 12px) * ${file ? 0 : from / wide})` }}
                    />
                    <i
                      aria-hidden
                      className="absolute inset-y-0 right-0 bg-well/75"
                      style={{ width: `calc(6px + (100% - 12px) * ${file ? 0 : Math.max(0, 1 - to / wide)})` }}
                    />
                  </div>
                  {working ? (
                    <div className="mt-4">
                      <div
                        role="progressbar"
                        aria-label="ความคืบหน้า"
                        aria-valuenow={Math.round(progress * 100)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="h-2 overflow-hidden rounded-full bg-well"
                      >
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-200"
                          style={{ width: `${progress * 100}%` }}
                        />
                      </div>
                      <div className="mt-2 flex justify-between gap-3 text-sm">
                        <span role="status" className="truncate">
                          {stage}
                        </span>
                        <span className="text-dim tabular-nums">{Math.round(progress * 100)}%</span>
                      </div>
                      <Button className="mt-4 w-full" icon={<X size={16} />} onClick={resetExport}>
                        ยกเลิก
                      </Button>
                    </div>
                  ) : (
                    <>
                      <dl className="mt-4 grid grid-cols-2 gap-y-1 text-sm">
                        <dt className="text-dim">ความยาว</dt>
                        <dd className="text-right tabular-nums">{formatTime(exportSeconds(p, o, span), 0)}</dd>
                        <dt className="text-dim">ขนาดโดยประมาณ</dt>
                        <dd className="text-right tabular-nums">{formatBytes(estimate(p, o, span))}</dd>
                      </dl>
                      {(problem || error) && (
                        <p role="alert" className="mt-3 text-sm text-warn">
                          {error || problem}
                        </p>
                      )}
                      <Button
                        look="primary"
                        size="lg"
                        className="mt-4 w-full"
                        disabled={!!problem}
                        onClick={() => void runExport(p, o, span)}
                      >
                        สร้างไฟล์ {FORMATS.find((f) => f.id === o.format)?.name}
                      </Button>
                    </>
                  )}
                </>
              )}
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
}

/** which sound goes into the file: the mastered song, the mix alone, or a master that was rendered before */
function Mastering({ p, span, onPick }: { p: Project; span: ExportSpan; onPick: (s: ExportSpan['source']) => void }) {
  const m = activeMaster(p);
  const files = p.mastering?.masters ?? [];
  const open = (
    <Button size="sm" look="quiet" className="h-9!" onClick={() => go({ page: 'master', id: p.id })}>
      {m || files.length ? 'ปรับ Mastering' : 'เปิดหน้า Mastering'}
    </Button>
  );
  if (!m && !files.length)
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm text-dim">ยังไม่ได้ทำ จะส่งออกเสียงจากมิกซ์</span>
        {open}
      </div>
    );
  const source = files.some((f) => f.assetId === span.source) || (span.source === 'master' && m) ? span.source : 'mix';
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Select label="เสียงที่ส่งออก" value={source} onChange={(e) => onPick(e.target.value)} className="h-9! w-64 max-sm:flex-1">
          {m && (
            <option value="master">
              ใช้ Mastering ({MASTER_PRESETS[m.settings.preset].name} {m.settings.intensity}%)
            </option>
          )}
          <option value="mix">เสียงมิกซ์ ไม่ผ่าน Mastering</option>
          {files.map((f) => (
            <option key={f.assetId} value={f.assetId}>
              ไฟล์: {f.name}
            </option>
          ))}
        </Select>
        {open}
      </div>
      {source === 'master' && m && m.mix !== mixKey(p) && (
        <p className="mt-1.5 text-xs text-dim">มิกซ์เปลี่ยนไปหลัง Apply ระบบจะวัดเสียงใหม่แล้วใช้ค่าที่ตั้งไว้เดิม</p>
      )}
    </>
  );
}

function Target({ value, onPick }: { value: LoudnessTargetId; onPick: (t: LoudnessTargetId) => void }) {
  return (
    <div className="mt-2">
      <Select
        label="แพลตฟอร์ม"
        value={value}
        onChange={(e) => onPick(e.target.value as LoudnessTargetId)}
        className="h-9! w-64 max-sm:w-full"
      >
        {LOUDNESS_TARGETS.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} {formatDb(t.lufs, 0)} LUFS
          </option>
        ))}
      </Select>
      <p className="mt-1.5 max-w-md text-xs text-dim">{targetById(value)?.note} เป็นค่าเป้าหมาย ไม่รับประกันว่าทุกแพลตฟอร์มจะใช้เกณฑ์เดียวกัน</p>
    </div>
  );
}

/** the finished file is measured before it is handed over */
function Check({ r, onGuard }: { r: Exported; onGuard: () => void }) {
  if (!r.report) return null;
  const { truePeak, clipped } = r.report;
  const hot = truePeak > 0 || clipped > 0;
  return (
    <div role="status" className="mt-3 text-sm">
      <p className={clsx('flex items-start gap-2', hot && 'text-warn')}>
        {hot ? <TriangleAlert size={17} className="mt-0.5 shrink-0" /> : <CircleCheck size={17} className="mt-0.5 shrink-0 text-accent" />}
        {hot
          ? clipped
            ? `พบเสียงแตก ${clipped.toLocaleString('th-TH')} จุด ลดความดังก่อนเผยแพร่`
            : 'True Peak เกิน 0 dB บางเครื่องอาจเล่นแล้วเสียงแตก'
          : truePeak > -0.99
            ? 'ไม่มีเสียงแตก แต่ True Peak สูงกว่า −1 dB ที่แพลตฟอร์มแนะนำ'
            : 'ตรวจแล้ว ไม่มีเสียงแตก'}
      </p>
      {truePeak > -0.99 && (
        <Button className="mt-2 w-full" onClick={onGuard}>
          คุมเสียงไม่ให้แตก แล้วสร้างใหม่
        </Button>
      )}
    </div>
  );
}

function Result({ r, onAgain, onGuard }: { r: Exported; onAgain: () => void; onGuard: () => void }) {
  const [saving, setSaving] = useState(false);
  const packed = zipFor(r.name);
  const save = async (): Promise<void> => {
    setSaving(true);
    const x = await saveFile(r.blob, r.name);
    setSaving(false);
    const problem = saveProblem(x);
    if (x.ok) toast('success', `บันทึก ${x.name} แล้ว`);
    else if (problem) toast('error', problem);
  };
  return (
    <div>
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <CircleCheck size={20} className="text-accent" />
        ไฟล์พร้อมแล้ว
      </h2>
      <p className="mt-0.5 text-sm break-all text-dim">{r.name}</p>
      {r.buffer && <Player buffer={r.buffer} />}
      <dl className="mt-4 grid grid-cols-2 gap-y-1 text-sm tabular-nums">
        <dt className="text-dim">ขนาดไฟล์</dt>
        <dd className="text-right">{formatBytes(r.blob.size)}</dd>
        <dt className="text-dim">ความยาว</dt>
        <dd className="text-right">{formatTime(r.seconds, 1)}</dd>
        {r.tracks !== undefined && (
          <>
            <dt className="text-dim">จำนวนแทร็ก</dt>
            <dd className="text-right">{r.tracks}</dd>
          </>
        )}
        {r.loudness !== undefined && Number.isFinite(r.loudness) && (
          <>
            <dt className="text-dim">ความดังรวม</dt>
            <dd className="text-right">{formatDb(r.loudness)} LUFS</dd>
          </>
        )}
        {r.peakDb !== undefined && Number.isFinite(r.peakDb) && (
          <>
            <dt className="text-dim">Peak</dt>
            <dd className="text-right">{formatDb(r.peakDb)} dB</dd>
          </>
        )}
        {r.report && Number.isFinite(r.report.truePeak) && (
          <>
            <dt className="text-dim">True Peak</dt>
            <dd className="text-right">{formatDb(r.report.truePeak)} dBTP</dd>
          </>
        )}
      </dl>
      <Check
        r={r}
        onGuard={() => {
          engineNow()?.preview.stop();
          onGuard();
        }}
      />
      <Button look="primary" size="lg" className="mt-4 w-full" busy={saving} icon={<Download size={18} />} onClick={() => void save()}>
        ดาวน์โหลด
      </Button>
      {packed && <p className="mt-2 text-xs wrap-break-word text-dim">ที่นี่ไฟล์จะอยู่ใน “{packed}” แตกไฟล์ก่อนเปิดใช้</p>}
      <Button
        look="quiet"
        className="mt-2 w-full"
        onClick={() => {
          engineNow()?.preview.stop();
          onAgain();
        }}
      >
        ส่งออกแบบอื่น
      </Button>
    </div>
  );
}

/** the finished file, decoded again and drawn from its own samples */
function Player({ buffer }: { buffer: AudioBuffer }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const [peaks, setPeaks] = useState<Peaks | null>(null);
  const dpr = useDpr();
  const playing = useAudition() === 'export';
  useEffect(() => {
    let on = true;
    void computePeaks(
      Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
      buffer.sampleRate,
      () => new Promise((r) => setTimeout(r)),
    ).then((x) => {
      if (on) setPeaks(x);
    });
    return () => {
      on = false;
    };
  }, [buffer]);
  useEffect(() => {
    const c = cv.current;
    if (!c || !w) return;
    const g = fit(c, w, h);
    if (peaks)
      drawWave(g, {
        source: { buffer, peaks },
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        offset: 0,
        secPerPx: buffer.duration / w,
        x0: 0,
        x1: w,
        top: 0,
        height: h,
        color: color('accent'),
      });
  }, [buffer, peaks, w, h, dpr]);
  useFrame(() => {
    const at = engineNow()?.preview.position() ?? 0;
    if (line.current) line.current.style.transform = `translateX(${(at / buffer.duration) * w}px)`;
    if (time.current) time.current.textContent = formatTime(at, 1);
  }, playing);
  const play = (from: number): void =>
    void getEngine()
      .then(async (e) => {
        await e.resume();
        e.preview.buffer(buffer, 'export', from);
      })
      .catch(() => {});
  return (
    <div className="mt-3 flex items-start gap-2.5">
      <button
        type="button"
        aria-label={playing ? 'หยุดฟังไฟล์' : 'ฟังไฟล์ที่ได้'}
        onClick={() => (playing ? engineNow()?.preview.stop() : play(0))}
        className="mt-2.5 flex size-11 shrink-0 items-center justify-center rounded-full bg-control transition-colors hover:bg-hover"
      >
        {playing ? <Pause size={18} fill="currentColor" strokeWidth={0} /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <div
          ref={box}
          role="button"
          tabIndex={0}
          aria-label="ฟังจากจุดที่คลิก"
          onClick={(e) => play(((e.clientX - e.currentTarget.getBoundingClientRect().left) / w) * buffer.duration)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              play(0);
            }
          }}
          className="relative h-16 cursor-pointer overflow-hidden rounded-sm bg-well"
        >
          <canvas ref={cv} aria-hidden className="block size-full" />
          {playing && <div ref={line} aria-hidden className="absolute inset-y-0 left-0 w-px bg-ink" />}
        </div>
        <div className="mt-1 flex justify-between text-2xs text-dim tabular-nums">
          <span ref={time}>{playing ? '' : '00:00.0'}</span>
          <span>{formatTime(buffer.duration, 1)}</span>
        </div>
      </div>
    </div>
  );
}
