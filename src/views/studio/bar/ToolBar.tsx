'use client';
import {
  ClipboardPaste,
  Combine,
  Copy,
  CopyPlus,
  Ellipsis,
  Eraser,
  Keyboard,
  LayoutGrid,
  Library,
  Magnet,
  Maximize2,
  MousePointer2,
  Piano,
  Redo2,
  Repeat,
  Scissors,
  Settings2,
  SquareSplitHorizontal,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { SNAPS, type SnapId } from '@/model/time';
import { copyClips, deleteClips, duplicateClips, mergeClips, pasteClips, toggleLoop } from '@/studio/actions/clips';
import { cutClips, doRedo, doUndo, MOD, splitHere, timeline } from '@/studio/keys';
import { go } from '@/studio/route';
import { toggleTool } from '@/studio/tools';
import { position } from '@/studio/transport';
import { useProject } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { setUi, useUi, type Tool } from '@/store/ui';
import { IconButton } from '@/ui/Button';
import { useWindows } from '@/store/windows';
import { Select } from '@/ui/Fields';
import { Menu } from '@/ui/Menu';
import { TOOLS as WINDOWS } from '../../tools/registry';
import { FinderButton } from '../../shared/Finder';
import { soundItems } from './soundItems';

const S = 30;
const I = 16;
const Line = () => <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />;
const HEIGHTS = [
  ['compact', 'เตี้ย'],
  ['normal', 'ปกติ'],
  ['large', 'สูง'],
] as const;
const TOOLS: { id: Tool; label: string; icon: React.ReactNode }[] = [
  { id: 'select', label: 'เลือกและย้ายคลิป', icon: <MousePointer2 size={I} /> },
  { id: 'split', label: 'มีดตัดคลิป คลิกจุดที่จะตัด', icon: <Scissors size={I} /> },
  { id: 'erase', label: 'ยางลบ คลิกหรือลากผ่านคลิป', icon: <Eraser size={I} /> },
];

export function ToolBar() {
  const { browser, tool, clips, clipboard } = useUi();
  const canUndo = useProject((s) => s.past.at(-1)?.label);
  const canRedo = useProject((s) => s.future.at(-1)?.label);
  const { snap, follow, trackSize } = useSettings();
  const none = !clips.length;
  const loops = useProject(
    (s) => clips.length > 0 && clips.every((id) => s.project?.tracks.some((t) => t.clips.some((c) => c.id === id && c.loop))),
  );
  const mergeable = useProject(
    (s) =>
      clips.length > 1 && !!s.project?.tracks.some((t) => t.type !== 'audio' && t.clips.filter((c) => clips.includes(c.id)).length > 1),
  );
  return (
    <div
      role="toolbar"
      aria-label="เครื่องมือตัดต่อ"
      className="flex h-10 shrink-0 items-center gap-0.5 overflow-x-auto bg-panel px-2 [scrollbar-width:none]"
    >
      <button
        type="button"
        aria-pressed={!!browser}
        data-tip="เปิดปิดคลังเสียงด้านข้าง"
        data-keys="5"
        onClick={() => setUi({ browser: browser ? null : 'instruments' })}
        className={`flex h-[30px] shrink-0 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors ${browser ? 'bg-accent-low text-accent-high' : 'text-dim hover:bg-control hover:text-ink'}`}
      >
        <Library size={I} />
        คลังเสียง
      </button>
      <Menu
        items={() => {
          const { open } = useWindows.getState();
          const list = WINDOWS.map((t) => ({
            label: t.label,
            note: t.about,
            icon: <t.icon size={15} />,
            checked: !!open[t.id] || undefined,
            run: () => toggleTool(t.id),
          }));
          return [...list, 'sep', ...soundItems()];
        }}
      >
        <button
          type="button"
          data-tip="เปิดคีย์บอร์ด ซินธ์ กลอง Metronome และ Setlist เป็นหน้าต่างข้างเพลง"
          className="flex h-[30px] shrink-0 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium text-dim transition-colors hover:bg-control hover:text-ink"
        >
          <LayoutGrid size={I} />
          เครื่องมือ
        </button>
      </Menu>
      <FinderButton size={S} />
      <Line />
      <IconButton size={S} label={canUndo ? `เลิกทำ: ${canUndo}` : 'เลิกทำ'} keys={`${MOD} Z`} disabled={!canUndo} onClick={doUndo}>
        <Undo2 size={I} />
      </IconButton>
      <IconButton size={S} label={canRedo ? `ทำซ้ำ: ${canRedo}` : 'ทำซ้ำ'} keys={`${MOD} Shift Z`} disabled={!canRedo} onClick={doRedo}>
        <Redo2 size={I} />
      </IconButton>
      <Line />
      {TOOLS.map((t) => (
        <IconButton key={t.id} size={S} label={t.label} active={tool === t.id} onClick={() => setUi({ tool: t.id })}>
          {t.icon}
        </IconButton>
      ))}
      <label data-tip="Snap to Grid" className="ml-1.5 flex shrink-0 items-center gap-1 text-dim">
        <Magnet size={15} className={snap === 'off' ? '' : 'text-accent'} />
        <Select
          label="Snap to Grid"
          value={snap}
          onChange={(e) => setSettings({ snap: e.target.value as SnapId })}
          className="h-[30px]! w-[5.75rem] border-transparent! bg-transparent! hover:bg-control!"
        >
          {SNAPS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>
      </label>
      <IconButton size={S} label="แบ่งคลิปที่ตำแหน่งเล่น" keys="S" onClick={splitHere}>
        <SquareSplitHorizontal size={I} />
      </IconButton>
      {(!none || clipboard.length > 0) && (
        // what can be done with the chosen clips comes and goes with them
        <div role="group" aria-label="คลิปที่เลือก" className="flex shrink-0 animate-pop items-center gap-0.5">
          <Line />
          {!none && (
            <>
              <IconButton size={S} label="ตัด" keys={`${MOD} X`} onClick={cutClips}>
                <Scissors size={I} className="-rotate-90" />
              </IconButton>
              <IconButton size={S} label="คัดลอก" keys={`${MOD} C`} onClick={() => copyClips(clips)}>
                <Copy size={I} />
              </IconButton>
            </>
          )}
          {clipboard.length > 0 && (
            <IconButton size={S} label="วางที่ตำแหน่งเล่น" keys={`${MOD} V`} onClick={() => pasteClips(position())}>
              <ClipboardPaste size={I} />
            </IconButton>
          )}
          {!none && (
            <>
              <IconButton size={S} label="ทำซ้ำต่อท้าย" keys={`${MOD} D`} onClick={() => duplicateClips(clips)}>
                <CopyPlus size={I} />
              </IconButton>
              <IconButton size={S} label="วนซ้ำคลิป" keys="G" active={loops} tone="copper" onClick={() => toggleLoop(clips)}>
                <Repeat size={I} />
              </IconButton>
              {mergeable && (
                <IconButton size={S} label="รวมคลิป MIDI" onClick={() => mergeClips(clips)}>
                  <Combine size={I} />
                </IconButton>
              )}
              <IconButton size={S} label="ลบคลิป" keys="Del" onClick={() => deleteClips(clips)}>
                <Trash2 size={I} />
              </IconButton>
            </>
          )}
        </div>
      )}
      <span className="min-w-3 flex-1" />
      <IconButton size={S} label="ซูมออก" keys="−" onClick={() => timeline.zoom(1 / 1.4)}>
        <ZoomOut size={I} />
      </IconButton>
      <IconButton size={S} label="ซูมเข้า" keys="+" onClick={() => timeline.zoom(1.4)}>
        <ZoomIn size={I} />
      </IconButton>
      <IconButton size={S} label="เห็นทั้งเพลง" keys="F" onClick={() => timeline.fit()}>
        <Maximize2 size={15} />
      </IconButton>
      <Menu
        align="end"
        items={() => [
          { heading: 'ความสูงแทร็ก' },
          ...HEIGHTS.map(([id, label]) => ({ label, checked: trackSize === id, run: () => setSettings({ trackSize: id }) })),
          'sep',
          { label: 'เลื่อนตามตำแหน่งเล่น', checked: follow, run: () => setSettings({ follow: !follow }) },
          'sep',
          { label: 'หน้าคลังเครื่องดนตรี', icon: <Piano size={15} />, run: () => go({ page: 'library' }) },
          { label: 'คีย์ลัด', keys: '?', icon: <Keyboard size={15} />, run: () => setUi({ dialog: 'shortcuts' }) },
          { label: 'ตั้งค่า', icon: <Settings2 size={15} />, run: () => setUi({ dialog: 'settings' }) },
        ]}
      >
        <IconButton size={S} label="มุมมองและตั้งค่า">
          <Ellipsis size={18} />
        </IconButton>
      </Menu>
    </div>
  );
}
