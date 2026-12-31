'use client';
import { Download, Ellipsis, FileAudio, Pause, Pencil, Play, Share, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { MASTER_PRESETS } from '@/audio/master/presets';
import { formatTime } from '@/model/time';
import type { RenderedMaster } from '@/model/mastering';
import { storage } from '@/storage';
import { auditionAsset, useAudition } from '@/studio/audition';
import { saveFile, saveProblem, safeName } from '@/studio/files';
import { exportMaster, pending, removeMaster, renameMaster, takeSettingsOf, useMastering, useSongMastering } from '@/studio/mastering';
import { useProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { ago } from '@/ui/ago';
import { Button, IconButton } from '@/ui/Button';
import { EditableText } from '@/ui/Fields';
import { Menu } from '@/ui/Menu';
import { lufs } from './bits';
import { Numbers } from './numbers';

export async function download(m: RenderedMaster): Promise<void> {
  const blob = await (await storage()).assets.data(m.assetId);
  if (!blob) {
    toast('error', `ไม่พบไฟล์ของ “${m.name}” ในเครื่องนี้ สร้างไฟล์ Master ใหม่อีกครั้ง`);
    return;
  }
  const r = await saveFile(blob, `${safeName(m.name)}.wav`);
  const problem = saveProblem(r);
  if (r.ok) toast('success', `บันทึก ${r.name} แล้ว`);
  else if (problem) toast('error', problem);
}

function Row({ m }: { m: RenderedMaster }) {
  const playing = useAudition() === `asset-${m.assetId}`;
  const [renaming, rename] = useState(false);
  return (
    <li className="flex items-center gap-2.5 py-1.5">
      <button
        type="button"
        aria-label={playing ? `หยุด ${m.name}` : `ฟัง ${m.name}`}
        onClick={() => void auditionAsset(m.assetId)}
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-control hover:bg-hover"
      >
        {playing ? (
          <Pause size={16} fill="currentColor" strokeWidth={0} />
        ) : (
          <Play size={16} fill="currentColor" strokeWidth={0} className="ml-0.5" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <EditableText
          value={m.name}
          onCommit={(name) => renameMaster(m.assetId, name)}
          label="ชื่อไฟล์ Master"
          editing={renaming}
          onEditing={rename}
          className="block text-sm font-semibold"
        />
        <p className="truncate text-xs text-dim tabular-nums">
          {MASTER_PRESETS[m.settings.preset].name} {m.settings.intensity}% · {lufs(m.after.lufs)} LUFS · {formatTime(m.after.seconds, 0)} ·{' '}
          {ago(m.at)}
        </p>
      </div>
      <IconButton label={`ส่งออก ${m.name}`} size={40} onClick={() => exportMaster(m.assetId)}>
        <Share size={17} />
      </IconButton>
      <Menu
        align="end"
        items={[
          { label: 'ดาวน์โหลด WAV 24 bit', icon: <Download size={15} />, run: () => void download(m) },
          { label: 'เปลี่ยนชื่อ', icon: <Pencil size={15} />, run: () => rename(true) },
          { label: 'ใช้ค่าของไฟล์นี้', icon: <SlidersHorizontal size={15} />, run: () => takeSettingsOf(m.assetId) },
          'sep',
          { label: 'เอาออกจากเพลงนี้', icon: <Trash2 size={15} />, danger: true, run: () => removeMaster(m.assetId) },
        ]}
      >
        <IconButton label={`เมนูของ ${m.name}`} size={40}>
          <Ellipsis size={18} />
        </IconButton>
      </Menu>
    </li>
  );
}

/** what mastering did to the song, and the files that were made of it */
export function MastersPanel({ onApply }: { onApply: () => void }) {
  const { applied, masters } = useSongMastering();
  const mix = useMastering((s) => s.mix);
  const stale = useProject((s) => (s.project ? pending(s.project) : null));
  return (
    <div className="@container min-h-0 flex-1 sm:overflow-y-auto">
      <div className="grid gap-x-8 gap-y-5 @2xl:grid-cols-2">
        {mix && (
          <div>
            <Numbers
              a={mix.report}
              b={applied && !stale ? applied.after : null}
              names={['Original', 'Mastered']}
              only={['lufs', 'truePeak', 'lra', 'dr', 'width']}
            />
            <p className="mt-2 text-xs text-dim">
              {applied && !stale ? 'วัดจากทั้งเพลงตอนกด Apply ครั้งล่าสุด' : 'ค่าหลัง Mastering จะขึ้นเมื่อกด Apply ระบบต้องประมวลผลทั้งเพลงก่อนจึงวัดได้จริง'}
            </p>
          </div>
        )}
        <div>
          <h3 className="text-sm font-semibold">ไฟล์ Master ของเพลงนี้</h3>
          {masters.length ? (
            <ul className="mt-1">
              {masters.map((m) => (
                <Row key={m.assetId} m={m} />
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-dim">ยังไม่มีไฟล์ สร้างได้จากปุ่ม Apply แล้วเลือกสร้างไฟล์ Master ต้นฉบับจะไม่ถูกเขียนทับ</p>
          )}
          {!masters.length && (
            <Button className="mt-3 h-10!" icon={<FileAudio size={16} />} disabled={!mix} onClick={onApply}>
              สร้างไฟล์ Master
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
