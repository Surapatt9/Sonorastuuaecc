'use client';
import { Search, X } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { CATEGORIES, type InstrumentCategory } from '@/audio/instruments/presets';
import { insert } from '@/studio/insert';
import { openPanel, setUi, useUi, type BrowserTab } from '@/store/ui';
import { IconButton, Segmented } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { FileList } from '../shared/FileList';
import { GrooveList, HarmonyList, PresetList, SampleList } from '../shared/SoundLists';

const HINT: Record<BrowserTab, string> = { instruments: 'ค้นหาเครื่องดนตรี', patterns: 'ค้นหาแพตเทิร์น', samples: 'ค้นหาเสียง', files: 'ค้นหาไฟล์' };
/** everything that can be put into the song, one click or one drag away */
export function Browser({ tab, sheet }: { tab: BrowserTab; sheet?: boolean }) {
  const [text, setText] = useState('');
  const query = useDeferredValue(text);
  const [cat, setCat] = useState<InstrumentCategory | 'all'>('all');
  const [kind, setKind] = useState<'beats' | 'chords'>('beats');
  return (
    <aside
      aria-label="คลังเสียง"
      className={sheet ? 'flex min-h-0 flex-1 flex-col bg-panel' : 'flex w-[17.5rem] shrink-0 flex-col border-r border-line bg-panel'}
    >
      <div className="flex shrink-0 flex-col gap-2 p-2">
        <div className="flex items-center gap-1">
          <Segmented
            size="sm"
            className="flex min-w-0 flex-1"
            label="ชนิดของเสียง"
            value={tab}
            onChange={(browser) => setUi({ browser })}
            options={[
              { value: 'instruments', label: 'เครื่องดนตรี' },
              { value: 'patterns', label: 'แพตเทิร์น' },
              { value: 'samples', label: 'เสียง' },
              { value: 'files', label: 'ไฟล์' },
            ]}
          />
          {!sheet && (
            <IconButton label="ปิดคลังเสียง" keys="5" size={26} onClick={() => setUi({ browser: null })}>
              <X size={15} />
            </IconButton>
          )}
        </div>
        <label className="relative block">
          <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') {
                setText('');
                e.currentTarget.blur();
              }
            }}
            placeholder={HINT[tab]}
            aria-label={HINT[tab]}
            className="field w-full pl-8! [&::-webkit-search-cancel-button]:hidden"
          />
        </label>
        {tab === 'instruments' && (
          <Select
            label="หมวดเครื่องดนตรี"
            value={cat}
            onChange={(e) => setCat(e.target.value as InstrumentCategory | 'all')}
            className="w-full"
          >
            <option value="all">ทุกหมวด</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        )}
        {tab === 'patterns' && (
          <Segmented
            size="sm"
            className="flex"
            label="ชนิดแพตเทิร์น"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'beats', label: 'จังหวะกลอง' },
              { value: 'chords', label: 'คอร์ดและเบส' },
            ]}
          />
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {tab === 'instruments' && (
          <PresetList
            query={query}
            category={cat}
            onAdd={(p) => {
              void insert({ kind: 'preset', id: p.id }).then(() => {
                if (!useUi.getState().panel) openPanel('instrument');
              });
            }}
          />
        )}
        {tab === 'patterns' && (kind === 'beats' ? <GrooveList query={query} canAdd /> : <HarmonyList query={query} canAdd />)}
        {tab === 'samples' && <SampleList query={query} canAdd />}
        {tab === 'files' && <FileList query={query} canAdd />}
      </div>
    </aside>
  );
}
