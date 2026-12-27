'use client';
import { clsx } from 'clsx';
import { Ellipsis, FileUp, LoaderCircle, Play, Plus, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { assetIdsOf } from '@/model/clips';
import { formatTime } from '@/model/time';
import type { AssetMeta } from '@/model/types';
import { assetManager } from '@/studio/assets';
import { auditionAsset, useAudition } from '@/studio/audition';
import { engineNow, getEngine } from '@/studio/engine';
import { pickFiles } from '@/studio/files';
import { AUDIO_ACCEPT, importAudio } from '@/studio/importer';
import { endDrag, insert, startDrag } from '@/studio/insert';
import { formatBytes, refreshFiles, removeFile, renameFile, useFiles } from '@/studio/library';
import { useAssetVersion } from '@/studio/useAsset';
import { useProject } from '@/store/project';
import { Button, IconButton } from '@/ui/Button';
import { fit, useDpr, useSize } from '@/ui/canvas';
import { EditableText } from '@/ui/Fields';
import { useFrame } from '@/ui/frame';
import { Menu } from '@/ui/Menu';
import { color } from '@/ui/theme';
import { drawWave } from '@/ui/waveform';

/** overview of a whole file; click to listen from that point */
export function FileWave({ id, className }: { id: string; className?: string }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const v = useAssetVersion(id);
  const dpr = useDpr();
  const playing = useAudition() === `asset-${id}`;
  const buffer = assetManager.buffer(id);
  useEffect(() => {
    const c = cv.current;
    const b = assetManager.buffer(id);
    if (!c || !w) return;
    const g = fit(c, w, h);
    if (b)
      drawWave(g, {
        source: { buffer: b, peaks: assetManager.peaks(id) },
        sampleRate: b.sampleRate,
        channels: b.numberOfChannels,
        offset: 0,
        secPerPx: b.duration / w,
        x0: 0,
        x1: w,
        top: 0,
        height: h,
        color: color('dim'),
      });
  }, [id, w, h, v, dpr]);
  useFrame(() => {
    const l = line.current;
    const e = engineNow();
    if (l && e && buffer) l.style.transform = `translateX(${(e.preview.position() / buffer.duration) * w}px)`;
  }, playing);
  return (
    <div
      ref={box}
      role="button"
      tabIndex={0}
      aria-label="ฟังจากจุดที่คลิก"
      className={clsx('relative cursor-pointer overflow-hidden rounded-xs bg-well', className)}
      onClick={(e) => {
        const at = ((e.clientX - e.currentTarget.getBoundingClientRect().left) / w) * (assetManager.buffer(id)?.duration ?? 0);
        engineNow()?.preview.stop();
        void auditionAsset(id, at);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          void auditionAsset(id);
        }
      }}
    >
      <canvas ref={cv} aria-hidden className="block size-full" />
      {playing && <div ref={line} aria-hidden className="absolute inset-y-0 left-0 w-px bg-accent" />}
    </div>
  );
}

const KIND = { recording: 'บันทึกเสียง', import: 'นำเข้า', render: 'แปลงเสียง', library: 'จากคลัง' } as const;
function FileRow({ a, canAdd, showWave }: { a: AssetMeta; canAdd: boolean; showWave: boolean }) {
  useAssetVersion(a.id);
  const playing = useAudition() === `asset-${a.id}`;
  const [busy, setBusy] = useState(false);
  const [renaming, rename] = useState(false);
  const loaded = !!assetManager.buffer(a.id);
  return (
    <li
      draggable
      onDragStart={(e) => startDrag(e, { kind: 'asset', meta: { id: a.id, name: a.name, duration: a.duration } }, a.name)}
      onDragEnd={endDrag}
      className={clsx('row-hover group cursor-grab rounded-sm p-1.5 active:cursor-grabbing', playing && 'bg-raised')}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={playing ? `หยุด ${a.name}` : `ฟัง ${a.name}`}
          onClick={async () => {
            setBusy(true);
            try {
              await auditionAsset(a.id);
            } finally {
              setBusy(false);
            }
          }}
          className={clsx(
            'flex size-7 shrink-0 items-center justify-center rounded-sm transition-colors',
            playing ? 'bg-accent text-on-accent' : 'bg-control text-dim hover:bg-hover hover:text-ink',
          )}
        >
          {busy ? (
            <LoaderCircle size={14} className="animate-spin" />
          ) : playing ? (
            <Square size={11} fill="currentColor" />
          ) : (
            <Play size={12} fill="currentColor" strokeLinejoin="round" />
          )}
        </button>
        <div className="min-w-0 flex-1">
          <EditableText
            value={a.name}
            onCommit={(n) => void renameFile(a.id, n)}
            label="ชื่อไฟล์"
            editing={renaming}
            onEditing={rename}
            className="block text-xs font-medium"
          />
          <span className="block truncate text-2xs text-dim tabular-nums">
            {formatTime(a.duration, 0)} · {formatBytes(a.bytes)} · {KIND[a.kind]}
          </span>
        </div>
        {canAdd && (
          <IconButton
            label={`เพิ่ม ${a.name} ลงเพลง`}
            size={28}
            onClick={() =>
              void getEngine()
                .catch(() => null)
                .then(() => assetManager.load(a.id))
                .then(() => insert({ kind: 'asset', meta: a }))
            }
          >
            <Plus size={16} />
          </IconButton>
        )}
        <Menu
          align="end"
          items={[
            { label: 'เปลี่ยนชื่อไฟล์', run: () => rename(true) },
            { label: 'ลบไฟล์', danger: true, run: () => void removeFile(a) },
          ]}
        >
          <IconButton label={`เมนูของ ${a.name}`} size={24}>
            <Ellipsis size={15} />
          </IconButton>
        </Menu>
      </div>
      {loaded && showWave && <FileWave id={a.id} className="mt-1.5 h-8" />}
    </li>
  );
}

export function FileList({ query, canAdd }: { query: string; canAdd: boolean }) {
  const list = useFiles((s) => s.list);
  const p = useProject((s) => s.project);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void refreshFiles();
  }, []);
  const add = async (f: File[]): Promise<void> => {
    if (!f.length) return;
    setBusy(true);
    try {
      await importAudio(f);
    } finally {
      setBusy(false);
    }
  };
  const q = query.trim().toLowerCase();
  const shown = (list ?? []).filter((a) => !q || a.name.toLowerCase().includes(q));
  const mine = p ? assetIdsOf(p) : new Set<string>();
  const here = shown.filter((a) => a.projectId === p?.id || mine.has(a.id));
  const rest = shown.filter((a) => !here.includes(a));
  const group = (title: string, items: AssetMeta[]) =>
    items.length > 0 && (
      <section className="pb-3">
        {p && <h3 className="px-1.5 pb-1 text-xs font-semibold text-dim">{title}</h3>}
        <ul>
          {items.map((a) => (
            <FileRow key={a.id} a={a} canAdd={canAdd} showWave />
          ))}
        </ul>
      </section>
    );
  return (
    <div
      className={clsx(
        'min-h-full rounded-sm outline-dashed transition-colors',
        over ? 'bg-accent/10 outline-1 outline-accent' : 'outline-0',
      )}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        void add([...e.dataTransfer.files]);
      }}
    >
      <Button
        className="mb-2 w-full"
        size="sm"
        busy={busy}
        icon={<FileUp size={15} />}
        onClick={() => void pickFiles(AUDIO_ACCEPT).then(add)}
      >
        นำเข้าไฟล์เสียง
      </Button>
      {list === null ? (
        <p className="py-6 text-center text-xs text-dim">กำลังอ่านรายการไฟล์…</p>
      ) : !shown.length ? (
        <p className="px-2 py-5 text-center text-xs text-dim">
          {q ? `ไม่พบไฟล์ “${query}”` : 'เสียงที่นำเข้าและที่อัดไว้จะอยู่ที่นี่ ลากไฟล์ WAV, MP3, OGG หรือ M4A มาวางได้เลย'}
        </p>
      ) : (
        <>
          {group('ในเพลงนี้', here)}
          {group(p ? 'จากเพลงอื่น' : 'ทั้งหมด', rest)}
        </>
      )}
    </div>
  );
}
