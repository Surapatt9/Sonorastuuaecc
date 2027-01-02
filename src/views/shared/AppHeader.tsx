'use client';
import { clsx } from 'clsx';
import {
  AudioLines,
  ChevronDown,
  Drum,
  FolderOpen,
  Gauge,
  Gem,
  Guitar,
  Library,
  ListOrdered,
  Metronome,
  Music,
  PanelsTopLeft,
  Piano,
  Settings2,
  Square,
} from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { padChordName } from '@/model/chords';
import { usesFlats } from '@/model/theory';
import { flatsNow, stopPad, usePad } from '@/studio/pad';
import { go, useRoute, type Page } from '@/studio/route';
import { useProject } from '@/store/project';
import { setUi } from '@/store/ui';
import { Button, IconButton } from '@/ui/Button';
import { HostButtons } from '@/ui/Host';
import { BassClef, Logo, PadIcon } from '@/ui/icons';
import { Menu, type MenuEntry } from '@/ui/Menu';
import { FinderButton } from './Finder';
import type { Tone } from '@/ui/tone';

type Plain = Exclude<Page, 'studio' | 'master' | 'export' | 'setlist' | 'song' | 'stage'>;
interface Link {
  page: Plain;
  label: string;
  icon: (p: { size?: number; className?: string }) => React.ReactNode;
  tone: Tone;
  inside?: Page[];
}
const SONGS: Link[] = [
  { page: 'projects', label: 'โปรเจกต์', icon: FolderOpen, tone: 'brand' },
  { page: 'setlists', label: 'เซตลิสต์', icon: ListOrdered, tone: 'voice', inside: ['setlist'] },
  { page: 'songs', label: 'คลังเพลง', icon: Music, tone: 'strings', inside: ['song'] },
];
const PLAY: Link[] = [
  { page: 'keys', label: 'คีย์บอร์ด', icon: Piano, tone: 'keys' },
  { page: 'glass', label: 'Glass Keys', icon: Gem, tone: 'glass' },
  { page: 'pad', label: 'Synth Pad', icon: PadIcon, tone: 'pad' },
  { page: 'synth', label: 'Synth', icon: AudioLines, tone: 'pro' },
  { page: 'drums', label: 'กลอง', icon: Drum, tone: 'drums' },
  { page: 'bass', label: 'เบส', icon: BassClef, tone: 'bass' },
  { page: 'guitar', label: 'กีตาร์', icon: Guitar, tone: 'guitar' },
];
const MORE: Link[] = [
  { page: 'metronome', label: 'Metronome', icon: Metronome, tone: 'brand' },
  { page: 'tuner', label: 'Tuner', icon: Gauge, tone: 'brand' },
  { page: 'library', label: 'คลังเครื่องดนตรี', icon: Library, tone: 'more' },
];
const onResize = (l: () => void): (() => void) => {
  window.addEventListener('resize', l);
  return () => window.removeEventListener('resize', l);
};

const TAB = 'relative flex h-full items-center px-3 text-sm whitespace-nowrap transition-colors';
/** the page in view is lit from below, like the lamp of a chosen channel */
const ON = 'font-semibold text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-accent';
const OFF = 'text-dim hover:text-ink';

const Colored = ({ icon: I, tone }: Link) => <I size={15} data-tone={tone} className="text-accent" />;
/** in the row of tabs only the page in view has its colour; a narrow window has no room for icons */
const TabIcon = ({ icon: I, tone, on }: Link & { on: boolean }) => (
  <I size={15} data-tone={on ? tone : undefined} className={clsx('max-[1100px]:hidden', on ? 'text-accent' : 'text-faint')} />
);

/** a pad goes on under other instruments; it can be stopped from everywhere */
export function PadPlaying({ away }: { /** its own page is not in view */ away: boolean }) {
  const on = usePad((s) => s.playing !== null);
  const now = usePad((s) => s.now);
  const flats = useProject((s) => (s.project ? usesFlats(s.project.key) : flatsNow()));
  if (!on || !away) return null;
  return (
    <button
      type="button"
      data-tone="pad"
      aria-label="หยุด Synth Pad"
      data-tip="Synth Pad กำลังเล่นคลออยู่ กดเพื่อหยุด"
      onClick={stopPad}
      className="flex h-8 shrink-0 items-center gap-1.5 rounded-sm bg-accent-low px-2.5 text-xs font-semibold text-accent-high transition-colors hover:brightness-125 pointer-coarse:h-10"
    >
      <Square size={10} fill="currentColor" />
      Pad <span className="min-w-6 text-left">{now && padChordName(now, flats)}</span>
    </button>
  );
}
/** header of the pages around the studio */
export function AppHeader() {
  const { page } = useRoute();
  const song = useProject((s) => s.project);
  const wide = useSyncExternalStore(
    onResize,
    () => window.innerWidth >= 980,
    () => true,
  );
  const roomy = useSyncExternalStore(
    onResize,
    () => window.innerWidth >= 1280,
    () => true,
  );
  const here = [...SONGS, ...PLAY, ...MORE].find((p) => p.page === page || p.inside?.includes(page)) ?? SONGS[0];
  const playing = PLAY.includes(here);
  const items = (list: Link[]): MenuEntry[] =>
    list.map((p) => ({
      label: p.label,
      icon: <Colored {...p} />,
      checked: p === here || undefined,
      run: () => go({ page: p.page }),
    }));
  const link = (p: Link): React.ReactNode => (
    <a
      key={p.page}
      href={`#${p.page}`}
      aria-current={p === here ? 'page' : undefined}
      className={clsx(TAB, 'gap-1.5', p === here ? ON : OFF)}
    >
      <TabIcon {...p} on={p === here} />
      {p.label}
    </a>
  );
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-1 border-b border-well bg-panel px-3 max-sm:px-2">
      <a href="#projects" className="mr-3 flex shrink-0 items-center gap-2 rounded-sm max-sm:mr-1">
        <Logo size={26} className="text-brand" />
        <span className="text-sm font-semibold tracking-[0.12em] max-md:sr-only">SONORA STUDIO</span>
      </a>
      {wide ? (
        <nav aria-label="หน้าหลัก" className="flex h-full shrink-0">
          {SONGS.map(link)}
          <Menu items={() => items(PLAY)}>
            <button
              type="button"
              aria-label={playing ? `เครื่องดนตรี: ${here.label}` : 'เครื่องดนตรี'}
              className={clsx(TAB, 'gap-1.5', playing ? ON : OFF)}
            >
              <TabIcon {...(playing ? here : PLAY[0])} on={playing} />
              {playing ? here.label : 'เครื่องดนตรี'}
              <ChevronDown size={14} className="opacity-70" />
            </button>
          </Menu>
          {MORE.map(link)}
        </nav>
      ) : (
        <Menu items={() => [...items(SONGS), { heading: 'เครื่องดนตรี' }, ...items(PLAY), 'sep', ...items(MORE)]}>
          <button
            type="button"
            aria-label={`หน้าหลัก: ${here.label}`}
            className="flex h-9 min-w-0 items-center gap-1.5 rounded-sm px-2 text-md font-semibold transition-colors hover:bg-control"
          >
            <Colored {...here} />
            <span className="truncate">{here.label}</span>
            <ChevronDown size={14} className="text-dim" />
          </button>
        </Menu>
      )}
      <span className="flex-1" />
      <PadPlaying away={page !== 'pad'} />
      {song && page !== 'projects' && (
        <Button
          size="sm"
          icon={<PanelsTopLeft size={15} className="shrink-0" />}
          aria-label={`เปิด ${song.name} ใน Studio`}
          data-tip="เปิดเพลงนี้ใน Studio"
          className="h-8! max-w-60 min-w-0 shrink!"
          onClick={() => go({ page: 'studio', id: song.id })}
        >
          <span className="truncate">{song.name}</span>
        </Button>
      )}
      <FinderButton words={roomy} />
      <IconButton label="ตั้งค่า" size={34} onClick={() => setUi({ dialog: 'settings' })}>
        <Settings2 size={18} />
      </IconButton>
      <HostButtons />
    </header>
  );
}
