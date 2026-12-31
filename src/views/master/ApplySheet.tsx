'use client';
import { clsx } from 'clsx';
import { CircleCheck, FileAudio, Layers } from 'lucide-react';
import { useState } from 'react';
import type { Project } from '@/model/types';
import {
  applyMastering,
  cancelTask,
  clearOutcome,
  exportMaster,
  masteringOf,
  masterName,
  renderMaster,
  useMastering,
  type Outcome,
} from '@/studio/mastering';
import { getProject } from '@/store/project';
import { Button } from '@/ui/Button';
import { Modal } from '@/ui/Overlay';
import { download } from './MastersPanel';
import { Numbers } from './numbers';
import { TaskBar } from './ReferencePanel';

type Way = 'song' | 'file';
const WAYS: { id: Way; icon: React.ReactNode; name: string; about: string }[] = [
  {
    id: 'song',
    icon: <Layers size={20} />,
    name: 'ใช้กับเพลงนี้',
    about: 'ใส่ไว้ที่ Master Bus ได้ยินใน Studio และในไฟล์ที่ส่งออก แก้หรือ Reset ได้ทุกเมื่อ',
  },
  {
    id: 'file',
    icon: <FileAudio size={20} />,
    name: 'สร้างไฟล์ Master',
    about: 'ได้ไฟล์ WAV 24 bit แยกออกมา ฟังและส่งออกได้ ต้นฉบับไม่ถูกเขียนทับ',
  },
];

function Done({ outcome: o, onClose }: { outcome: Outcome; onClose: () => void }) {
  const file = o.assetId ? masteringOf(getProject()).masters.find((m) => m.assetId === o.assetId) : undefined;
  const safe = o.after.truePeak <= 0 && !o.after.clipped;
  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="flex items-start gap-2 text-sm">
        <CircleCheck size={19} className="mt-px shrink-0 text-accent" />
        <span>
          {o.kind === 'apply' ? 'ใส่ Mastering ในเพลงแล้ว เสียงต้นฉบับยังอยู่ครบ' : `สร้าง “${file?.name ?? 'Master'}” แล้ว ต้นฉบับยังอยู่ครบ`}{' '}
          <span className="text-dim">{safe ? 'ไม่มีจุดที่เสียงแตก' : 'บางจุดเกิน 0 dBTP เปิด Limiter และ True Peak Protection แล้ว Apply ใหม่'}</span>
        </span>
      </p>
      <Numbers a={o.before} b={o.after} names={['Original', 'Mastered']} only={['lufs', 'truePeak', 'lra', 'dr', 'width']} />
      <div className="flex flex-wrap gap-2">
        <Button look="primary" className="h-11! flex-1" onClick={() => exportMaster(o.assetId ?? null)}>
          ส่งออก
        </Button>
        {file && (
          <Button className="h-11! flex-1" onClick={() => void download(file)}>
            ดาวน์โหลด WAV
          </Button>
        )}
        <Button className="h-11! flex-1" onClick={onClose}>
          ปรับต่อ
        </Button>
      </div>
    </div>
  );
}

/** Two ways to keep the sound: on the master bus of the song, or as a file of its own. */
export function ApplySheet({ project, open, start, onClose }: { project: Project; open: boolean; start: Way; onClose: () => void }) {
  const { task, outcome, mix } = useMastering();
  const [way, setWay] = useState<Way>(start);
  const [name, setName] = useState(() => masterName(project));
  const busy = task?.kind === 'apply' || task?.kind === 'render' ? task.kind : null;
  const close = (): void => {
    if (busy) cancelTask();
    clearOutcome();
    onClose();
  };
  return (
    <Modal open={open} onClose={close} title={outcome ? 'เสร็จแล้ว' : 'Apply Mastering'}>
      {outcome ? (
        <Done outcome={outcome} onClose={close} />
      ) : busy ? (
        <div className="pt-1 pb-2">
          <TaskBar kind={busy} bare />
          <Button className="mt-4 h-11! w-full" onClick={cancelTask}>
            ยกเลิก
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div role="radiogroup" aria-label="วิธีใช้ Mastering" className="flex flex-col gap-2">
            {WAYS.map((w) => (
              <button
                key={w.id}
                type="button"
                role="radio"
                aria-checked={way === w.id}
                onClick={() => setWay(w.id)}
                className={clsx(
                  'flex items-start gap-3.5 rounded-md px-4 py-3.5 text-left transition-colors',
                  way === w.id ? 'bg-accent-low' : 'bg-raised hover:bg-control',
                )}
              >
                <span className={clsx('mt-0.5', way === w.id ? 'text-accent-high' : 'text-dim')}>{w.icon}</span>
                <span className="min-w-0">
                  <span className="block text-md font-semibold">{w.name}</span>
                  <span className={clsx('block text-xs', way === w.id ? 'text-ink/85' : 'text-dim')}>{w.about}</span>
                </span>
              </button>
            ))}
          </div>
          {way === 'file' && (
            <label className="flex flex-col gap-1 text-sm text-dim">
              ชื่อไฟล์ Master
              <input
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
                className="field h-11! w-full text-sm! text-ink"
              />
            </label>
          )}
          <Button
            look="primary"
            size="lg"
            disabled={!mix}
            className="mt-1 w-full"
            onClick={() => void (way === 'song' ? applyMastering() : renderMaster(name.trim() || masterName(project)))}
          >
            {way === 'song' ? 'Apply กับเพลงนี้' : 'สร้างไฟล์'}
          </Button>
        </div>
      )}
    </Modal>
  );
}
