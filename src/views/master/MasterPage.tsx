'use client';
import { clsx } from 'clsx';
import {
  AudioLines,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Ellipsis,
  FileAudio,
  FileUp,
  Files,
  History,
  PanelsTopLeft,
  Plus,
  RotateCcw,
  Share,
  Volume2,
  Waypoints,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Project } from '@/model/types';
import { engineNow, getEngine } from '@/studio/engine';
import { pickFiles } from '@/studio/files';
import { AUDIO_ACCEPT } from '@/studio/importer';
import { setPageKeys } from '@/studio/keys';
import {
  backToApplied,
  exportMaster,
  hear,
  masterFile,
  openMastering,
  pending,
  resetMastering,
  retryMix,
  seekPlayer,
  stopPlayer,
  togglePlayer,
  useMastering,
  useSongMastering,
} from '@/studio/mastering';
import { go } from '@/studio/route';
import { useProject } from '@/store/project';
import { Button, IconButton, Segmented } from '@/ui/Button';
import { Menu, type MenuEntry } from '@/ui/Menu';
import { Modal, Pop } from '@/ui/Overlay';
import { useNight } from '@/ui/tone';
import { Splash } from '../Splash';
import { SaveState } from '../studio/bar/TopBar';
import { NotFound, useOpenProject } from '../studio/Studio';
import { ApplySheet } from './ApplySheet';
import { Card, lufs, useWide } from './bits';
import { ChainPanel } from './ChainPanel';
import { EqPanel } from './EqPanel';
import { MastersPanel } from './MastersPanel';
import { Clock, CompareButtons, LevelSwitch, PlayButton, SeekWave, StopButton, VolumeSlider } from './Player';
import { IntensityCard, PresetCard } from './Presets';
import { chooseReference, ReferencePanel, TaskBar } from './ReferencePanel';

type PanelId = 'eq' | 'chain' | 'reference' | 'masters';
const PANELS: { id: PanelId; name: string }[] = [
  { id: 'eq', name: 'EQ' },
  { id: 'chain', name: 'Processing' },
  { id: 'reference', name: 'Reference' },
  { id: 'masters', name: 'ไฟล์ Master' },
];

export function MasterPage({ id }: { id: string }) {
  const state = useOpenProject(id);
  const project = useProject((s) => s.project);
  useNight();
  if (state === 'missing' || state === 'error') return <NotFound failed={state === 'error'} />;
  if (state !== 'ok' || !project) return <Splash />;
  return <Room key={project.id} project={project} />;
}

/** a song that is mastered from a file opens in this page */
const openFile = async (): Promise<void> => {
  const [file] = await pickFiles(AUDIO_ACCEPT, false);
  const id = file && (await masterFile(file));
  if (id) go({ page: 'master', id });
};

function Room({ project }: { project: Project }) {
  const phone = !useWide(640);
  const [panel, setPanel] = useState<PanelId>('eq');
  const [sheet, setSheet] = useState(false);
  const [applying, setApplying] = useState<'song' | 'file' | null>(null);
  const phase = useMastering((s) => s.phase);
  useEffect(() => {
    document.title = `Mastering ${project.name} · SONORA STUDIO`;
    void getEngine().catch(() => {});
    const close = openMastering();
    return () => {
      close();
      document.title = 'SONORA STUDIO';
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () =>
      setPageKeys((e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return false;
        const p = engineNow()?.player;
        switch (e.code) {
          case 'Space':
            if (!e.repeat) void togglePlayer();
            return true;
          case 'ArrowLeft':
          case 'ArrowRight':
            if (p) seekPlayer(p.position + (e.code === 'ArrowLeft' ? -5 : 5));
            return true;
          case 'Enter':
          case 'Home':
            stopPlayer();
            return true;
          case 'KeyB':
            hear(!useMastering.getState().mastered);
            return true;
          default:
            return false;
        }
      }),
    [],
  );
  const show = (id: PanelId): void => {
    setPanel(id);
    if (phone) setSheet(true);
    else document.querySelector('[data-focus]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const body = {
    eq: <EqPanel />,
    chain: <ChainPanel />,
    reference: <ReferencePanel />,
    masters: <MastersPanel onApply={() => setApplying('file')} />,
  }[panel];
  const ready = phase !== 'empty' && phase !== 'error';
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-base">
      <Header project={project} onShow={show} />
      {!ready ? (
        <Nothing project={project} />
      ) : (
        <>
          <main className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden">
            <div className="mx-auto flex min-h-full max-w-[84rem] flex-col gap-2 px-3 sm:gap-3 sm:px-5 lg:h-full lg:flex-row">
              <div className="flex min-h-0 flex-col gap-2 max-sm:flex-1 sm:gap-3 lg:w-[25rem] lg:shrink-0">
                <ReferenceCard onOpen={() => show('reference')} />
                <PresetCard
                  eqOpen={panel === 'eq' && (!phone || sheet)}
                  onEq={() => show('eq')}
                  className="max-sm:min-h-60 max-sm:flex-[1_1_0] lg:flex-[1_1_0]"
                >
                  {phone && <PhoneRows onShow={show} />}
                </PresetCard>
                <IntensityCard />
              </div>
              {!phone && (
                <Card data-focus className="flex min-w-0 flex-col gap-3 p-4 max-lg:min-h-[34rem] lg:min-h-0 lg:flex-1">
                  <Segmented
                    label="ส่วนที่ปรับละเอียด"
                    className="shrink-0 self-start"
                    value={panel}
                    onChange={setPanel}
                    options={PANELS.map((p) => ({ value: p.id, label: p.name }))}
                  />
                  {body}
                </Card>
              )}
            </div>
          </main>
          {phone ? <PhonePlayer onApply={() => setApplying('song')} /> : <DeskPlayer onApply={() => setApplying('song')} />}
        </>
      )}
      {phone && (
        <Modal
          open={sheet && !applying}
          onClose={() => setSheet(false)}
          title={PANELS.find((p) => p.id === panel)!.name}
          footer={
            <div className="flex w-full items-center gap-3">
              <PlayButton size={44} />
              <div className="min-w-0 flex-1">
                <SeekWave height={30} />
              </div>
              <CompareButtons />
            </div>
          }
        >
          {body}
        </Modal>
      )}
      {applying && <ApplySheet key={applying} open project={project} start={applying} onClose={() => setApplying(null)} />}
    </div>
  );
}

function Header({ project, onShow }: { project: Project; onShow: (p: PanelId) => void }) {
  const { applied } = useSongMastering();
  const wait = useProject((s) => (s.project ? pending(s.project) : null));
  const say = !applied ? null : wait === 'settings' ? 'แก้ไขแล้ว ยังไม่ได้ Apply' : wait === 'mix' ? 'มิกซ์เปลี่ยน Apply อีกครั้ง' : 'Apply แล้ว';
  const items = (): MenuEntry[] => [
    { label: 'Processing Chain', icon: <Waypoints size={15} />, run: () => onShow('chain') },
    { label: 'Reference Matching', icon: <AudioLines size={15} />, run: () => onShow('reference') },
    { label: 'ไฟล์ Master และผลวัด', icon: <Files size={15} />, run: () => onShow('masters') },
    'sep',
    wait === 'settings' && { label: 'กลับไปใช้ค่าที่ Apply ไว้', icon: <History size={15} />, run: backToApplied },
    { label: 'Reset Mastering', icon: <RotateCcw size={15} />, run: resetMastering },
    'sep',
    { label: 'Master ไฟล์เพลงอื่น', icon: <FileUp size={15} />, run: () => void openFile() },
    { label: 'ส่งออกเพลง', icon: <Share size={15} />, run: () => exportMaster(null) },
    { label: 'กลับไปที่ Studio', icon: <PanelsTopLeft size={15} />, run: () => go({ page: 'studio', id: project.id }) },
  ];
  return (
    <header className="mx-auto flex w-full max-w-[84rem] shrink-0 items-center gap-1 px-1.5 py-1.5 sm:px-3.5 sm:py-2.5">
      <IconButton label="กลับไปที่ Studio" size={44} onClick={() => go({ page: 'studio', id: project.id })}>
        <ChevronLeft size={26} className="text-ink" />
      </IconButton>
      <div className="min-w-0 flex-1 pl-1">
        <h1 className="text-xl leading-tight font-semibold">Mastering</h1>
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-dim">
          <span className="truncate">{project.name}</span>
          {say && (
            <span role="status" className={clsx('shrink-0 whitespace-nowrap', wait ? 'text-warn' : 'text-accent-high')}>
              · {say}
            </span>
          )}
        </p>
      </div>
      <SaveState short />
      <Pop
        align="end"
        className="w-72"
        trigger={
          <IconButton label="การฟัง" size={44}>
            <Volume2 size={22} className="text-ink" />
          </IconButton>
        }
      >
        <div className="flex flex-col gap-4 p-1">
          <label className="flex flex-col gap-1.5 text-sm">
            ระดับเสียงที่ฟัง
            <VolumeSlider className="h-6 w-full" />
          </label>
          <LevelSwitch />
        </div>
      </Pop>
      <Menu align="end" items={items}>
        <IconButton label="เมนู Mastering" size={44}>
          <Ellipsis size={24} className="text-ink" />
        </IconButton>
      </Menu>
    </header>
  );
}

function ReferenceCard({ onOpen }: { onOpen: () => void }) {
  const { reference: ref, settings } = useSongMastering();
  const { task, trying } = useMastering();
  if (task?.kind === 'reference')
    return (
      <Card aria-label="Reference Matching" className="shrink-0 px-4 py-3">
        <h2 className="mb-2 text-md font-semibold">Reference Matching</h2>
        <TaskBar kind="reference" />
      </Card>
    );
  return (
    <Card aria-label="Reference Matching" className="flex shrink-0 items-center gap-3 py-3 pr-3 pl-4">
      <div className="min-w-0 flex-1">
        <h2 className="flex flex-wrap items-center gap-x-2 text-md font-semibold">
          Reference Matching
          <span className="rounded-xs bg-accent-low px-1.5 py-px text-2xs font-medium text-accent-high">วิเคราะห์ในเครื่อง</span>
        </h2>
        <p className="truncate text-xs text-dim tabular-nums">
          {ref
            ? `${settings.match.on ? `ใช้อยู่ ${settings.match.amount}%` : trying ? 'กำลังลองฟัง' : 'วิเคราะห์แล้ว'} · ${ref.name} · ${lufs(ref.report.lufs)} LUFS`
            : 'นำเข้าเพลงที่ชอบ แล้วพาเสียงเข้าไปใกล้'}
        </p>
      </div>
      <button
        type="button"
        aria-label={ref ? 'เปิด Reference Matching' : 'เพิ่มเพลงอ้างอิง'}
        data-tip={ref ? 'ดูผลวิเคราะห์และปรับ' : 'เพิ่มเพลงอ้างอิง'}
        onClick={() => {
          if (ref) onOpen();
          else void chooseReference().then((chosen) => chosen && onOpen());
        }}
        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-control transition-colors hover:bg-hover"
      >
        {ref ? <ChevronRight size={21} /> : <Plus size={22} />}
      </button>
    </Card>
  );
}

/** what has a place of its own on a wider screen */
function PhoneRows({ onShow }: { onShow: (p: PanelId) => void }) {
  const { settings, masters } = useSongMastering();
  const hands = Object.keys(settings.stages).length;
  const row = (id: PanelId, icon: React.ReactNode, name: string, note: string): React.ReactNode => (
    <button type="button" onClick={() => onShow(id)} className="flex h-13 w-full items-center gap-3 text-left">
      <span className="text-dim">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
      <span className="text-xs text-dim">{note}</span>
      <ChevronRight size={18} className="text-dim" />
    </button>
  );
  return (
    <div className="mt-2">
      {row('chain', <Waypoints size={19} />, 'Processing Chain', hands ? `ปรับเอง ${hands} ขั้น` : '11 ขั้น')}
      {row('masters', <FileAudio size={19} />, 'ไฟล์ Master', masters.length ? `${masters.length} ไฟล์` : 'ยังไม่มี')}
    </div>
  );
}

function PhonePlayer({ onApply }: { onApply: () => void }) {
  const ready = useMastering((s) => s.phase === 'ready');
  return (
    <footer className="shrink-0 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-2">
        <PlayButton size={54} />
        <StopButton />
        <div className="min-w-0 flex-1 pl-1">
          <SeekWave height={34} thumb />
          <div className="mt-1 flex items-center justify-between text-xs text-dim tabular-nums">
            <Clock />
            <CompareButtons />
            <Clock total />
          </div>
        </div>
      </div>
      <Button look="primary" size="lg" disabled={!ready} onClick={onApply} className="mt-2.5 h-12! w-full rounded-full! text-md">
        Apply
      </Button>
    </footer>
  );
}
function DeskPlayer({ onApply }: { onApply: () => void }) {
  const ready = useMastering((s) => s.phase === 'ready');
  const wide = useWide(1024);
  return (
    <footer className="mx-auto w-full max-w-[84rem] shrink-0 px-5 pt-3 pb-4">
      <div className="flex items-center gap-3">
        <PlayButton size={56} />
        <StopButton />
        <Clock className="w-11 text-right text-sm text-dim tabular-nums" />
        <div className="min-w-0 flex-1">
          <SeekWave height={48} />
        </div>
        <Clock total className="w-11 text-sm text-dim tabular-nums" />
        <CompareButtons size={wide ? 'md' : 'sm'} />
        <Button look="primary" size="lg" disabled={!ready} onClick={onApply} className="h-12! w-36 rounded-full! max-lg:w-28">
          Apply
        </Button>
      </div>
    </footer>
  );
}

/** nothing to master yet, or it could not be read */
function Nothing({ project }: { project: Project }) {
  const { phase, error } = useMastering();
  const empty = phase === 'empty';
  return (
    <main className="flex flex-1 items-center justify-center p-6 text-center">
      <div className="max-w-sm">
        {empty ? <FileUp size={30} className="mx-auto text-accent" /> : <CircleAlert size={30} className="mx-auto text-warn" />}
        <h2 className="mt-3 text-lg font-semibold">{empty ? 'เพลงนี้ยังไม่มีเสียง' : 'ยังเปิด Mastering ไม่ได้'}</h2>
        <p role={empty ? undefined : 'alert'} className="mt-1 text-sm text-dim">
          {empty ? 'นำเข้าไฟล์เพลงที่มิกซ์เสร็จแล้ว หรือกลับไปทำเพลงใน Studio ก่อน' : error}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {empty ? (
            <Button look="primary" size="lg" icon={<FileUp size={18} />} onClick={() => void openFile()}>
              นำเข้าไฟล์เพลง
            </Button>
          ) : (
            <Button look="primary" size="lg" onClick={retryMix}>
              ลองใหม่
            </Button>
          )}
          <Button size="lg" onClick={() => go({ page: 'studio', id: project.id })}>
            กลับไปที่ Studio
          </Button>
        </div>
        {empty && <p className="mt-4 text-xs text-dim">รองรับ WAV, MP3, FLAC, M4A, OGG และไฟล์ที่เบราว์เซอร์นี้เปิดได้</p>}
      </div>
    </main>
  );
}
