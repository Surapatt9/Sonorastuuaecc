'use client';
import { FolderOpen, Metronome, PanelsTopLeft } from 'lucide-react';
import { useEffect } from 'react';
import { MAX_BPM, MIN_BPM } from '@/model/types';
import { keyShort } from '@/model/theory';
import { TIME_SIGNATURES } from '@/model/time';
import { changeBpm, changeTimeSignature, toggleClick, useClicking, useTempo } from '@/studio/metronome';
import { go } from '@/studio/route';
import { openProject, refreshProjects, useProjects } from '@/studio/session';
import type { SourceKind } from '@/studio/sources';
import { toggleToolRecord } from '@/studio/toolRecord';
import { endGesture, useProject } from '@/store/project';
import { Button, IconButton } from '@/ui/Button';
import { NumberInput, Select } from '@/ui/Fields';
import { Menu } from '@/ui/Menu';
import { Clock, SongButton, TransportButtons } from '../studio/bar/Transport';
import { SaveState } from '../studio/bar/TopBar';

export function ClickButton({ size = 36 }: { size?: number }) {
  const on = useClicking();
  return (
    <IconButton
      label={on ? 'หยุด Metronome' : 'เริ่ม Metronome'}
      size={size}
      active={on}
      className="bg-control/70"
      onClick={() => void toggleClick()}
    >
      <Metronome size={17} />
    </IconButton>
  );
}
function FreeTempo() {
  const { bpm, ts } = useTempo();
  return (
    <span className="flex h-9 shrink-0 items-center gap-1 rounded-sm bg-control/70 pr-1 pl-2">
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
        className="w-11 rounded-xs bg-transparent text-right text-md font-semibold outline-accent"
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
  useEffect(() => {
    if (!useProjects.getState().list) void refreshProjects();
  }, []);
  const others = (list ?? []).filter((p) => p.id !== song?.id).slice(0, 12);
  return (
    <div
      role="group"
      aria-label="เพลงที่เปิดอยู่"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5 max-sm:px-2"
    >
      <TransportButtons
        size={34}
        onRecord={record ? () => void toggleToolRecord(record) : undefined}
        recordLabel={record ? (song ? undefined : 'บันทึก: สร้างเพลงใหม่ให้และเริ่มอัด') : undefined}
      />
      {song ? <Clock project={song} small /> : <FreeTempo />}
      {song && <SongButton project={song} />}
      <ClickButton size={34} />
      <div className="flex min-w-0 flex-1 basis-56 items-center justify-end gap-2">
        {song ? (
          <span className="flex min-w-0 items-center gap-2">
            <SaveState short />
            <span className="truncate text-xs text-dim">
              <span className="font-semibold text-ink">{song.name}</span> · {keyShort(song.key)} · {song.tracks.length} แทร็ก
            </span>
          </span>
        ) : (
          <span className="truncate text-xs text-dim">{record ? 'เล่นได้เลย กดบันทึกเมื่อไร เพลงใหม่จะถูกสร้างให้' : 'ยังไม่ได้เปิดเพลง'}</span>
        )}
        {others.length > 0 && (
          <Menu
            align="end"
            items={() => [
              { heading: 'เปิดเพลงแล้วเล่นต่อที่หน้านี้' },
              ...others.map((p) => ({ label: p.name, note: `${p.bpm} BPM · ${keyShort(p.key)}`, run: () => void openProject(p.id) })),
            ]}
          >
            <IconButton label="เปิดเพลงอื่น" size={32}>
              <FolderOpen size={16} />
            </IconButton>
          </Menu>
        )}
        {song && (
          <Button size="sm" className="h-8!" icon={<PanelsTopLeft size={15} />} onClick={() => go({ page: 'studio', id: song.id })}>
            เปิดใน Studio
          </Button>
        )}
      </div>
    </div>
  );
}
