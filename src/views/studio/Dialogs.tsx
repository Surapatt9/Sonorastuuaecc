'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { assetUrl } from '@/audio/assets/url';
import type { LatencyMode } from '@/audio/engine/engine';
import { SNAPS, type SnapId } from '@/model/time';
import type { Project } from '@/model/types';
import { storage } from '@/storage';
import { getEngine, useEngine } from '@/studio/engine';
import { SHORTCUTS } from '@/studio/keys';
import { formatBytes, removeUnused, unusedFiles } from '@/studio/library';
import { flushSave, useProjects } from '@/studio/session';
import { useMidi } from '@/studio/useInputs';
import { setSettings, useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { setUi, useUi } from '@/store/ui';
import { Button, Segmented, Switch } from '@/ui/Button';
import { NumberInput, Select } from '@/ui/Fields';
import { Modal } from '@/ui/Overlay';
import { KeyPicker } from './bar/KeyPicker';
import { MetronomeSettings, Signature, Tempo } from './bar/Transport';

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-3.5 border-t border-line py-4 first:border-t-0 first:pt-1">
    <h3 className="text-sm font-semibold">{title}</h3>
    {children}
  </section>
);
const Line = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
    <div className="min-w-0 flex-1 basis-52">
      <p className="text-sm">{label}</p>
      {hint && <p className="text-xs text-dim">{hint}</p>}
    </div>
    {children}
  </div>
);

function StorageInfo() {
  const [info, set] = useState<{ used: number; quota: number } | null>(null);
  const [spare, setSpare] = useState<{ n: number; bytes: number }>({ n: 0, bytes: 0 });
  const volatile = useProjects((s) => s.volatile);
  const load = (): void => {
    void storage()
      .then(async (s) => {
        set(await s.usage());
        const u = await unusedFiles();
        setSpare({ n: u.length, bytes: u.reduce((a, x) => a + x.bytes, 0) });
      })
      .catch(() => {});
  };
  useEffect(load, []);
  return (
    <>
      <p className="text-xs text-dim">
        {volatile
          ? 'เบราว์เซอร์นี้ไม่ยอมให้เว็บเก็บข้อมูล งานจะหายเมื่อปิดหน้า ดาวน์โหลดไฟล์โปรเจกต์ไว้ก่อน'
          : 'เพลงและเสียงที่อัดเก็บอยู่ในเบราว์เซอร์ของเครื่องนี้เท่านั้น ล้างข้อมูลเว็บแล้วงานจะหาย ดาวน์โหลดไฟล์โปรเจกต์ไว้สำรองหรือย้ายเครื่อง'}
      </p>
      {info && (
        <div>
          <div className="h-2 overflow-hidden rounded-full bg-well">
            <div
              className="h-full rounded-full bg-accent"
              style={{ width: `${Math.max(0.5, Math.min(100, (info.used / Math.max(1, info.quota)) * 100))}%` }}
            />
          </div>
          <p className="mt-1.5 text-xs text-dim tabular-nums">
            ใช้ไป {formatBytes(info.used)} จากที่เบราว์เซอร์ให้ใช้ได้ราว {formatBytes(info.quota)}
          </p>
        </div>
      )}
      <Line label="ไฟล์เสียงที่ไม่มีเพลงไหนใช้" hint={spare.n ? `${spare.n} ไฟล์ รวม ${formatBytes(spare.bytes)}` : 'ไม่มีไฟล์ค้าง'}>
        <Button
          size="sm"
          disabled={!spare.n}
          onClick={() =>
            void removeUnused().then((n) => {
              toast('success', `ลบไฟล์ที่ไม่ใช้ ${n} ไฟล์แล้ว`);
              load();
            })
          }
        >
          ลบไฟล์ที่ไม่ใช้
        </Button>
      </Line>
    </>
  );
}

/** the full texts, read from the file that is delivered with the app */
function Licences() {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const read = async (): Promise<void> => {
    setBusy(true);
    try {
      const r = await fetch(assetUrl('licenses.txt'));
      if (!r.ok) throw new Error(String(r.status));
      setText(await r.text());
    } catch {
      toast('error', 'เปิดสัญญาอนุญาตไม่สำเร็จ ลองอีกครั้ง');
    } finally {
      setBusy(false);
    }
  };
  return text ? (
    <pre
      tabIndex={0}
      aria-label="สัญญาอนุญาตฉบับเต็ม"
      className="max-h-80 overflow-y-auto rounded-sm bg-well p-3 text-2xs whitespace-pre-wrap text-dim"
    >
      {text}
    </pre>
  ) : (
    <div>
      <Button size="sm" busy={busy} onClick={() => void read()}>
        อ่านสัญญาอนุญาตฉบับเต็ม
      </Button>
    </div>
  );
}

function SettingsBody() {
  const s = useSettings();
  const { engine, mode } = useEngine();
  const midi = useMidi();
  const [now, setNow] = useState(0);
  useEffect(() => {
    const f = (): void => setNow(engine ? Math.round((engine.transport.outputLatency + engine.graph.latency) * 1000) : 0);
    f();
    const t = setInterval(f, 1000);
    return () => clearInterval(t);
  }, [engine]);
  return (
    <>
      <Part title="ระบบเสียง">
        <Line label="ความหน่วงของเสียง" hint="ต่ำสุดเหมาะกับการอัดและเล่นสด ถ้าเสียงกระตุกให้เลือกเสถียร">
          <Segmented<LatencyMode>
            size="sm"
            label="ความหน่วงของเสียง"
            value={s.latencyMode}
            onChange={(latencyMode) => setSettings({ latencyMode })}
            options={[
              { value: 'interactive', label: 'ต่ำสุด' },
              { value: 'balanced', label: 'สมดุล' },
              { value: 'playback', label: 'เสถียร' },
            ]}
          />
        </Line>
        <p className="text-xs text-dim tabular-nums">
          {engine ? `ตอนนี้หน่วงราว ${now} ms ที่ ${engine.ctx.sampleRate / 1000} kHz` : 'ระบบเสียงจะเปิดเมื่อเริ่มเล่น'}{' '}
          {engine && mode !== s.latencyMode && (
            <button
              type="button"
              className="rounded-xs text-accent-high underline underline-offset-4"
              onClick={() => void flushSave().then(() => window.location.reload())}
            >
              โหลดหน้าใหม่เพื่อใช้ค่านี้
            </button>
          )}
        </p>
      </Part>
      <Part title="บันทึกเสียง">
        <Switch
          label="ลดเสียงก้องและเสียงรบกวน"
          hint="ให้เบราว์เซอร์ช่วยกรองเสียงพูด ปิดไว้เมื่ออัดเพลงเพื่อให้ได้เสียงธรรมชาติ"
          checked={s.inputProcessing}
          onChange={(inputProcessing) => setSettings({ inputProcessing })}
        />
        <Line label="ชดเชยเวลาเพิ่ม (ms)" hint="ถ้าเสียงที่อัดช้ากว่าจังหวะให้เพิ่มค่า ถ้าเร็วกว่าให้ลดค่า">
          <NumberInput
            label="ชดเชยเวลาเพิ่ม"
            value={s.latencyOffset}
            min={-300}
            max={300}
            onCommit={(v) => setSettings({ latencyOffset: Math.round(v) })}
            className="field w-20 text-center"
          />
        </Line>
        <Line label="จัดโน้ตที่อัดเข้ากริดทันที" hint="ใช้กับการอัดจากคีย์บอร์ดและ MIDI">
          <Select
            label="จัดโน้ตที่อัดเข้ากริด"
            value={s.recordQuantize}
            onChange={(e) => setSettings({ recordQuantize: e.target.value as SnapId })}
            className="w-28"
          >
            {SNAPS.filter((x) => x.id !== 'bar' && x.id !== '1/2').map((x) => (
              <option key={x.id} value={x.id}>
                {x.id === 'off' ? 'ไม่จัด' : x.label}
              </option>
            ))}
          </Select>
        </Line>
      </Part>
      <Part title="Metronome">
        <MetronomeSettings />
      </Part>
      <Part title="การเล่นและแก้ไข">
        <Switch label="หยุดเองเมื่อจบเพลง" checked={s.autoStop} onChange={(autoStop) => setSettings({ autoStop })} />
        <Switch label="กดหยุดแล้วกลับไปจุดที่เริ่มเล่น" checked={s.returnOnStop} onChange={(returnOnStop) => setSettings({ returnOnStop })} />
        <Switch label="เลื่อนหน้าจอตามตำแหน่งเล่น" checked={s.follow} onChange={(follow) => setSettings({ follow })} />
        <Switch label="ฟังเสียงโน้ตขณะเขียน" checked={s.previewNotes} onChange={(previewNotes) => setSettings({ previewNotes })} />
      </Part>
      <Part title="อุปกรณ์ MIDI">
        {midi.state === 'unsupported' ? (
          <p className="text-xs text-dim">เบราว์เซอร์นี้ไม่รองรับ Web MIDI ใช้ Chrome หรือ Edge บนคอมพิวเตอร์เพื่อต่อคีย์บอร์ด MIDI</p>
        ) : midi.state === 'ready' ? (
          <p className="text-xs text-dim">
            {midi.inputs.length ? `พร้อมใช้: ${midi.inputs.map((i) => i.name).join(', ')}` : 'ยังไม่พบอุปกรณ์ เสียบแล้วจะขึ้นเอง'}
          </p>
        ) : (
          <Line
            label="เชื่อมต่อคีย์บอร์ดหรือแพด MIDI"
            hint={midi.state === 'denied' ? 'เบราว์เซอร์ปิดกั้นอยู่ อนุญาต MIDI ในการตั้งค่าเว็บแล้วลองใหม่' : undefined}
          >
            <Button size="sm" onClick={() => void getEngine().then((e) => e.midi.connect())}>
              เชื่อมต่อ
            </Button>
          </Line>
        )}
      </Part>
      <Part title="พื้นที่เก็บข้อมูล">
        <StorageInfo />
      </Part>
      <Part title="ที่มาของเสียงและซอฟต์แวร์">
        <p className="text-xs text-dim">
          เสียงเครื่องดนตรีจริงมาจาก MuseScore General SoundFont (MIT) โดย S. Christian Collins, Michael Cowgill, Frank Wen และผู้ร่วมพัฒนา
          เสียงดรัมแมชชีน ซินธิไซเซอร์ และเอฟเฟกต์สร้างขึ้นใน SONORA STUDIO แปลง MP3 ด้วย lamejs (LGPL-3.0) ฟอนต์ Anuphan โดย Cadson Demak (OFL)
        </p>
        <Licences />
      </Part>
    </>
  );
}

const Keys = ({ keys }: { keys: string }) => (
  <kbd className="shrink-0 rounded-xs bg-control px-1.5 py-0.5 font-sans text-2xs text-ink">{keys}</kbd>
);
const close = (): void => setUi({ dialog: null });
/** dialogs that every page can open */
export function Dialogs() {
  const dialog = useUi((s) => s.dialog);
  return (
    <>
      <Modal open={dialog === 'settings'} onClose={close} title="ตั้งค่า">
        <SettingsBody />
      </Modal>
      <Modal open={dialog === 'shortcuts'} onClose={close} title="คีย์ลัด" wide>
        <div className="gap-x-8 sm:columns-2">
          {SHORTCUTS.map((g) => (
            <section key={g.title} className="mb-5 break-inside-avoid">
              <h3 className="mb-1.5 text-sm font-semibold">{g.title}</h3>
              <dl>
                {g.keys.map(([k, what]) => (
                  <div key={k} className="flex items-center justify-between gap-3 border-t border-line py-1.5 text-xs">
                    <dt className="text-dim">{what}</dt>
                    <dd>
                      <Keys keys={k} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </Modal>
    </>
  );
}
export function SongDialog({ project }: { project: Project }) {
  const open = useUi((s) => s.dialog === 'song');
  return (
    <Modal open={open} onClose={close} title="จังหวะและคีย์เพลง">
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap gap-2">
          <Tempo project={project} />
          <Signature project={project} />
        </div>
        <KeyPicker project={project} />
        <div className="flex flex-col gap-3.5 border-t border-line pt-4">
          <MetronomeSettings />
        </div>
      </div>
    </Modal>
  );
}
