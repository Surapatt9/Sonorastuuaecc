'use client';
import { clsx } from 'clsx';
import { FolderOpen, Metronome } from 'lucide-react';
import { useEffect } from 'react';
import { MAX_BPM, MIN_BPM } from '@/model/types';
import { keyShort } from '@/model/theory';
import { TIME_SIGNATURES } from '@/model/time';
import { changeBpm, changeTimeSignature, toggleClick, useClicking, useTempo } from '@/studio/metronome';
import { useOwn } from '@/studio/live';
import { openProject, refreshProjects, useProjects } from '@/studio/session';
import type { SourceKind } from '@/studio/sources';
import { endGesture, useProject } from '@/store/project';
import { IconButton } from '@/ui/Button';
import { NumberInput, Select } from '@/ui/Fields';
import { Menu } from '@/ui/Menu';
import { Clock, SongButton, TransportButtons } from '../studio/bar/Transport';
import { WaySwitch } from '../shared/WaySwitch';
import { RecordOptions } from '../shared/RecordOptions';
import { SaveState } from '../studio/bar/TopBar';
import { PageTrack, RecordButton } from './SourceBar';

export function ClickButton({ size = 36 }: { size?: number }) {
  const on = useClicking();
  return (
    <IconButton label={on ? 'หยุด Metronome' : 'เริ่ม Metronome'} size={size} active={on} onClick={() => void toggleClick()}>
      <Metronome size={17} />
    </IconButton>
  );
}
function FreeTempo() {
  const { bpm, ts } = useTempo();
  return (
    <span className="flex h-9 shrink-0 items-center gap-1 rounded-sm pr-1 pl-1">
      <NumberInput
        label="BPM"
        value={bpm}
        min={MIN_BPM}
        max={MAX_BPM}
        digits={2}
        onCommit={(v) => {
          changeBpm(v);
          endGesture();
        }}
        className="w-11 rounded-xs bg-transparent text-right text-md hover:bg-control font-semibold outline-accent"
      />
      <span className="text-2xs text-dim">BPM</span>
      <Select
        label="Time Signature"
        value={`${ts.beats}/${ts.unit}`}
        onChange={(e) => {
          const [beats, unit] = e.target.value.split('/').map(Number);
          changeTimeSignature({ beats, unit });
        }}
        className="h-7! w-[3.9rem] border-transparent! bg-transparent! font-semibold"
      >
        {TIME_SIGNATURES.map((t) => (
          <option key={`${t.beats}/${t.unit}`}>{`${t.beats}/${t.unit}`}</option>
        ))}
      </Select>
    </span>
  );
}

/** The song under the tools: what is played here is recorded into it. */
export function SongStrip({ record }: { record: SourceKind | null }) {
  const song = useProject((s) => s.project);
  const list = useProjects((s) => s.list);
  const own = useOwn(record);
  useEffect(() => {
    if (!useProjects.getState().list) void refreshProjects();
  }, []);
  const others = (list ?? []).filter((p) => p.id !== song?.id).slice(0, 12);
  // the metronome has a page full of its own controls
  if (!record && !song && !others.length) return null;
  return (
    <div
      role="group"
      aria-label="เพลงที่เปิดอยู่"
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 bg-panel px-3 py-2 max-sm:gap-x-2 max-sm:px-2"
    >
      {(record || song) && (
        <div className="flex items-center gap-x-4 max-sm:gap-x-2">
          {record && (
            <span className="flex items-center gap-1">
              <RecordButton kind={record} className="h-9! pr-3.5! pl-3! text-sm! max-sm:pr-3!" />
              <RecordOptions named={!own} size={34} />
              <WaySwitch kind={record} className="ml-2 max-[1199px]:hidden" />
            </span>
          )}
          {song && <TransportButtons size={34} record={false} />}
        </div>
      )}
      <div className={clsx('flex min-w-0 flex-1 items-center gap-x-4 max-sm:gap-x-2', song && 'max-sm:basis-full')}>
        {song && <Clock project={song} small className="max-sm:[&>span:last-child]:hidden" />}
        {record && (
          <span className="flex items-center gap-1">
            {song ? <SongButton project={song} className="max-sm:gap-1.5! max-sm:px-1!" /> : <FreeTempo />}
            <ClickButton size={34} />
          </span>
        )}
        {song && record && <PageTrack key={record} kind={record} />}
        <span className="flex-1" />
        {song ? (
          <SaveState short />
        ) : (
          <span className="truncate text-xs text-faint max-md:hidden">
            {record ? (own ? 'กดบันทึกเมื่อไร เพลงใหม่จะถูกสร้างให้' : 'เล่นได้เลย กดบันทึกเมื่อไร เพลงใหม่จะถูกสร้างให้') : 'ยังไม่ได้เปิดเพลง'}
          </span>
        )}
        {others.length > 0 && (
          <Menu
            align="end"
            items={() => [
              { heading: 'เปิดเพลงแล้วเล่นต่อที่หน้านี้' },
              ...others.map((p) => ({ label: p.name, note: `${p.bpm} BPM · ${keyShort(p.key)}`, run: () => void openProject(p.id) })),
            ]}
          >
            <IconButton label="เปิดเพลงอื่น" size={34}>
              <FolderOpen size={16} />
            </IconButton>
          </Menu>
        )}
      </div>
    </div>
  );
}
