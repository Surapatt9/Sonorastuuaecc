'use client';
import { clsx } from 'clsx';
import { Music } from 'lucide-react';
import { keyShort } from '@/model/theory';
import type { Project } from '@/model/types';
import { go } from '@/studio/route';
import { bringFiles, differs, keepProjectValues, applySongValues, type Difference } from '@/studio/songLink';
import { useSong } from '@/studio/songs';
import { useRecording } from '@/studio/recording';
import { Button } from '@/ui/Button';
import { Pop, PopClose } from '@/ui/Overlay';

const values = (x: Pick<Project, 'bpm' | 'key' | 'timeSignature'>): string =>
  `${x.bpm} BPM · ${keyShort(x.key)} · ${x.timeSignature.beats}/${x.timeSignature.unit}`;

/** what to do when the library and the project no longer say the same */
export function Differences({ project, className }: { project: Project; className?: string }) {
  const song = useSong(project.songId);
  const locked = useRecording((s) => s.status !== 'idle');
  if (!song) return null;
  const d: Difference[] = differs(project, song);
  const files = song.files.filter((f) => !project.songFiles?.includes(f.id));
  if (!d.length) return null;
  const apply = applySongValues;
  return (
    <div className={clsx('flex flex-col gap-3', className)}>
      {d.some((x) => x !== 'files') && (
        <div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-xs tabular-nums">
            <dt className="text-dim">คลังเพลง</dt>
            <dd className="font-semibold">{values(song)}</dd>
            <dt className="text-dim">โปรเจกต์นี้</dt>
            <dd className="font-semibold">{values(project)}</dd>
          </dl>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button size="sm" disabled={locked} onClick={() => apply()}>
              ใช้ค่าจากคลังเพลง
            </Button>
            <Button size="sm" onClick={keepProjectValues}>
              แก้คลังเพลงตามโปรเจกต์
            </Button>
          </div>
        </div>
      )}
      {files.length > 0 && (
        <div>
          <p className="text-xs">
            มีไฟล์ของเพลงที่ยังไม่อยู่ใน Timeline {files.length} ไฟล์ <span className="text-dim">({files.map((f) => f.name).join(', ')})</span>
          </p>
          <Button size="sm" className="mt-2" disabled={locked} onClick={() => void bringFiles(files)}>
            นำเข้า Timeline
          </Button>
        </div>
      )}
    </div>
  );
}

/** in the bar of the studio: the project belongs to a song of the library */
export function LibraryLink({ project }: { project: Project }) {
  const song = useSong(project.songId);
  if (!song) return null;
  const off = differs(project, song).length > 0;
  return (
    <Pop
      align="start"
      className="flex w-80 flex-col gap-3"
      trigger={
        <button
          type="button"
          className={clsx(
            'flex items-center gap-1 rounded-xs text-2xs whitespace-nowrap hover:text-ink',
            off ? 'text-copper' : 'text-faint',
          )}
          aria-label={off ? 'ค่าไม่ตรงกับคลังเพลง' : 'เพลงนี้อยู่ในคลังเพลง'}
        >
          <Music size={13} />
          {off ? 'ไม่ตรงกับคลังเพลง' : 'ในคลังเพลง'}
        </button>
      }
    >
      <Differences project={project} />
      {!off && <p className="text-xs text-dim">BPM คีย์ และ Time Signature ตรงกับ “{song.title}” ในคลังเพลง</p>}
      <PopClose asChild>
        <Button size="sm" look="quiet" className="self-start" icon={<Music size={14} />} onClick={() => go({ page: 'song', id: song.id })}>
          ดูโครงสร้าง คอร์ด และหมายเหตุ
        </Button>
      </PopClose>
    </Pop>
  );
}
