'use client';
import { clsx } from 'clsx';
import {
  AudioLines,
  ChevronDown,
  Drum,
  FolderOpen,
  Gem,
  Guitar,
  Library,
  ListOrdered,
  Metronome,
  Music,
  PanelsTopLeft,
  Piano,
  Settings2,
} from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { go, useRoute, type Page } from '@/studio/route';
import { useProject } from '@/store/project';
import { setUi } from '@/store/ui';
import { Button, IconButton } from '@/ui/Button';
import { HostButtons } from '@/ui/Host';
import { BassClef, Logo } from '@/ui/icons';
import { Menu, type MenuEntry } from '@/ui/Menu';

type Plain = Exclude<Page, 'studio' | 'export' | 'setlist' | 'song' | 'stage'>;
interface Link {
  page: Plain;
  label: string;
  icon: (p: { size?: number }) => React.ReactNode;
  inside?: Page[];
}
const SONGS: Link[] = [
  { page: 'projects', label: 'โปรเจกต์', icon: FolderOpen },
  { page: 'setlists', label: 'เซตลิสต์', icon: ListOrdered, inside: ['setlist'] },
  { page: 'songs', label: 'คลังเพลง', icon: Music, inside: ['song'] },
];
const PLAY: Link[] = [
  { page: 'keys', label: 'คีย์บอร์ด', icon: Piano },
  { page: 'glass', label: 'Glass Keys', icon: Gem },
  { page: 'synth', label: 'Synth', icon: AudioLines },
  { page: 'drums', label: 'กลอง', icon: Drum },
  { page: 'bass', label: 'เบส', icon: BassClef },
  { page: 'guitar', label: 'กีตาร์', icon: Guitar },
];
const MORE: Link[] = [
  { page: 'metronome', label: 'Metronome', icon: Metronome },
  { page: 'library', label: 'คลังเครื่องดนตรี', icon: Library },
];
const onResize = (l: () => void): (() => void) => {
  window.addEventListener('resize', l);
  return () => window.removeEventListener('resize', l);
};

const TAB = 'flex h-8 items-center rounded-sm px-2.5 text-sm whitespace-nowrap transition-colors';
const ON = 'bg-control font-semibold text-ink';
const OFF = 'text-dim hover:bg-control/60 hover:text-ink';

/** header of the pages around the studio */
export function AppHeader() {
  const { page } = useRoute();
  const song = useProject((s) => s.project);
  const wide = useSyncExternalStore(
    onResize,
    () => window.innerWidth >= 900,
    () => true,
  );
  const here = [...SONGS, ...PLAY, ...MORE].find((p) => p.page === page || p.inside?.includes(page)) ?? SONGS[0];
  const playing = PLAY.includes(here);
  const items = (list: Link[]): MenuEntry[] =>
    list.map((p) => ({
      label: p.label,
      icon: <p.icon size={15} />,
      checked: p === here || undefined,
      run: () => go({ page: p.page }),
    }));
  const link = (p: Link): React.ReactNode => (
    <a key={p.page} href={`#${p.page}`} aria-current={p === here ? 'page' : undefined} className={clsx(TAB, p === here ? ON : OFF)}>
      {p.label}
    </a>
  );
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-1 bg-panel px-3 max-sm:px-2">
      <a href="#projects" className="mr-4 flex shrink-0 items-center gap-2 rounded-sm max-sm:mr-1">
        <Logo size={26} className="text-accent" />
        <span className="text-sm font-bold tracking-wide max-md:sr-only">SONORA STUDIO</span>
      </a>
      {wide ? (
        <nav aria-label="หน้าหลัก" className="flex min-w-0 gap-1">
          {SONGS.map(link)}
          <Menu items={() => items(PLAY)}>
            <button type="button" aria-label={playing ? `เครื่องดนตรี: ${here.label}` : 'เครื่องดนตรี'} className={clsx(TAB, playing ? ON : OFF)}>
              {playing ? here.label : 'เครื่องดนตรี'}
              <ChevronDown size={14} className="ml-1 text-dim" />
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
            <span className="truncate">{here.label}</span>
            <ChevronDown size={14} className="text-dim" />
          </button>
        </Menu>
      )}
      <span className="flex-1" />
      {song && page !== 'projects' && (
        <Button
          size="sm"
          icon={<PanelsTopLeft size={15} />}
          aria-label={`เปิด ${song.name} ใน Studio`}
          data-tip="เปิดเพลงนี้ใน Studio"
          className="h-8! max-w-60 min-w-0 shrink!"
          onClick={() => go({ page: 'studio', id: song.id })}
        >
          <span className="truncate">{song.name}</span>
        </Button>
      )}
      <IconButton label="ตั้งค่า" size={34} onClick={() => setUi({ dialog: 'settings' })}>
        <Settings2 size={18} />
      </IconButton>
      <HostButtons />
    </header>
  );
}
