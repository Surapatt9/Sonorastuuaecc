'use client';
import { Circle, LoaderCircle, Pencil, Plus, Square } from 'lucide-react';
import { useRecording } from '@/studio/recording';
import { addToolTrack, lastClip, openInStudio, toggleToolRecord } from '@/studio/toolRecord';
import { tracksOf, type Source, type SourceKind } from '@/studio/sources';
import { useProject } from '@/store/project';
import { setUi, useUi } from '@/store/ui';
import { Button, IconButton } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { RecordMode, RecordOptions } from '../shared/RecordOptions';

/** which track of the song the instrument plays, and what to do with what was played */
export function SourceBar({ kind, src, page, children }: { kind: SourceKind; src: Source; page?: boolean; children?: React.ReactNode }) {
  const song = useProject((s) => s.project);
  const status = useRecording((s) => s.status);
  useUi((s) => s.editing);
  const tracks = tracksOf(kind, song);
  const { track } = src;
  const clip = lastClip(track);
  const recording = status === 'recording';
  const pick = (id: string): void => setUi({ track: id, effectsOf: id });
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-panel px-3 py-1.5 text-xs not-has-[button,select,svg]:hidden max-sm:px-2">
      {children}
      <span className="flex-1" />
      {song &&
        (track ? (
          <>
            <Select label="แทร็กที่เล่น" value={track.id} onChange={(e) => pick(e.target.value)} className="h-[30px]! w-40">
              {tracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
            <IconButton label="เพิ่มแทร็กใหม่ด้วยเสียงนี้" size={30} onClick={() => addToolTrack(kind, src.state)}>
              <Plus size={16} />
            </IconButton>
          </>
        ) : (
          <Button size="sm" className="h-[30px]!" icon={<Plus size={15} />} onClick={() => addToolTrack(kind, src.state)}>
            เพิ่มลงเพลง
          </Button>
        ))}
      {clip && (
        <Button
          size="sm"
          className="h-[30px]!"
          icon={<Pencil size={13} />}
          disabled={status !== 'idle'}
          onClick={() => openInStudio(track, 'piano')}
        >
          แก้ไขใน Piano Roll
        </Button>
      )}
      <RecordMode />
      <RecordOptions />
      {!page && (
        <Button
          size="sm"
          look={recording ? 'record' : 'danger'}
          className="h-[30px]!"
          disabled={status === 'preparing' || status === 'saving'}
          icon={
            status === 'preparing' || status === 'saving' ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : recording ? (
              <Square size={11} fill="currentColor" className="animate-rec" />
            ) : (
              <Circle size={12} fill="currentColor" strokeWidth={0} />
            )
          }
          onClick={() => void toggleToolRecord(kind)}
        >
          {recording ? 'หยุดบันทึก' : 'บันทึก'}
        </Button>
      )}
    </div>
  );
}
