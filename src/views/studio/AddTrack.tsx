import { AudioLines, FileAudio, Search } from 'lucide-react';
import { familyOf, KEYBOARD_LIBRARY } from '@/audio/instruments/keyboardLibrary';
import { PAD_LIBRARY, PAD_SOUNDS } from '@/audio/instruments/padPresets';
import {
  CATEGORIES,
  getPreset,
  KEYBOARD_SOUNDS,
  presetsIn,
  type InstrumentCategory,
  type InstrumentPreset,
} from '@/audio/instruments/presets';
import { liveInfo } from '@/model/live';
import type { LiveKind } from '@/model/types';
import { addTrack } from '@/studio/actions/tracks';
import { pickFiles } from '@/studio/files';
import { IMPORT_ACCEPT, importFiles } from '@/studio/importer';
import { MOD } from '@/studio/keys';
import { focusSource, type SourceKind } from '@/studio/sources';
import { addToolTrack } from '@/studio/toolRecord';
import { openPanel, setUi } from '@/store/ui';
import { AudioIcon, CATEGORY_ICON, LiveIcon, MidiIcon } from '@/ui/icons';
import type { MenuEntry } from '@/ui/Menu';
import { openFinder } from '../shared/Finder';
import { setFace } from '../play/Stage';
import { toolInfo } from '../tools/registry';

const sound = (x: InstrumentPreset): MenuEntry => ({
  label: x.name,
  run: () => {
    addTrack({ type: x.engine === 'drum' ? 'drum' : 'instrument', presetId: x.id });
    openPanel('instrument');
  },
});
const sounds = (c: InstrumentCategory): MenuEntry[] =>
  c === 'keys'
    ? // the longest list gets a heading for every family
      KEYBOARD_LIBRARY.flatMap((f) => {
        const mine = presetsIn(c).filter((p) => familyOf(p.id) === f);
        return mine.length ? [{ heading: f.label }, ...mine.map(sound)] : [];
      })
    : c === 'pad'
      ? PAD_LIBRARY.flatMap((f) => [{ heading: f.label }, ...f.sounds.map((s) => sound(getPreset(s.id)))])
      : presetsIn(c).map(sound);
/** the real instrument through a microphone or an interface, before the sounds that are played on the screen */
const outside = (...kinds: LiveKind[]): MenuEntry[] => [
  { heading: 'อัดเองจากข้างนอก' },
  ...kinds.map((live) => ({
    label: `อัด${liveInfo(live)!.label}เอง`,
    icon: <LiveIcon live={live} size={15} />,
    run: () => {
      addTrack({ type: 'audio', live });
      openPanel('instrument');
    },
  })),
  { heading: 'เล่นแบบ Virtual' },
];
/** one kind of instrument; more than one group of sounds goes another level down */
function kind(label: string, note: string, groups: InstrumentCategory[], live: LiveKind[]): MenuEntry {
  const Icon = CATEGORY_ICON[groups[0]];
  return {
    label,
    note,
    icon: <Icon size={16} data-tone={groups[0]} className="text-accent" />,
    items: [...outside(...live), ...(groups.length > 1 ? groups.map(group) : sounds(groups[0]))],
  };
}
const group = (c: InstrumentCategory): MenuEntry => {
  const Icon = CATEGORY_ICON[c];
  return {
    label: CATEGORIES.find((x) => x.id === c)!.label,
    icon: <Icon size={15} data-tone={c} className="text-accent" />,
    items: sounds(c),
  };
};

/** an instrument on the screen, ready to be played and recorded */
const virtual = (kind: SourceKind, face?: () => void): MenuEntry => {
  const { icon: Icon, label, tone } = toolInfo(kind);
  return {
    label,
    icon: <Icon size={15} data-tone={tone} className="text-accent" />,
    run: () => {
      face?.();
      addToolTrack(kind);
      focusSource(kind);
      openPanel('instrument');
    },
  };
};

/** the types of track, with their sounds one level down */
export function addTrackItems(): MenuEntry[] {
  const All = CATEGORY_ICON.more;
  const Keys = CATEGORY_ICON.keys;
  const Pads = CATEGORY_ICON.pad;
  return [
    // once the menu is gone: it gives the focus back first
    { label: 'ค้นหาเครื่องดนตรี', keys: `${MOD} K`, icon: <Search size={16} />, run: () => void setTimeout(openFinder) },
    'sep',
    {
      label: 'Audio Track',
      note: 'อัดเสียงหรือวางไฟล์เสียง',
      icon: <AudioIcon size={16} data-tone="voice" className="text-accent" />,
      run: () => {
        addTrack({ type: 'audio' });
        openPanel('instrument');
      },
    },
    kind('Drum Track', 'ชุดกลอง ฉาบ และ Step Sequencer', ['drums'], ['drums']),
    {
      label: 'Keyboard Track',
      note: `${KEYBOARD_SOUNDS.length} เสียง ตั้งแต่เปียโนถึงคีย์แก้วและซินธ์`,
      icon: <Keys size={16} data-tone="keys" className="text-accent" />,
      items: [
        ...outside('keys'),
        ...KEYBOARD_LIBRARY.map((f) => ({ label: f.label, items: [...f.sounds, ...f.more].map((id) => sound(getPreset(id))) })),
      ],
    },
    kind('Bass Track', 'เบสไฟฟ้า อะคูสติก Fretless ซินธ์เบส', ['bass'], ['bass']),
    kind('Guitar Track', 'กีตาร์โปร่ง ไฟฟ้า คลีน แตก ไนลอน', ['guitar'], ['guitar', 'ukulele']),
    {
      label: 'Pad Track',
      note: `Synth Pad ${PAD_SOUNDS.length} เสียง สำหรับคอร์ดลากยาว`,
      icon: <Pads size={16} data-tone="pad" className="text-accent" />,
      items: PAD_LIBRARY.map((f) => ({ label: f.label, items: f.sounds.map((s) => sound(getPreset(s.id))) })),
    },
    kind('Synth Track', 'Lead, Pad, Pluck, Ambient และ Pro Synth', ['synth', 'pro'], ['synth']),
    {
      label: 'Instrument Track',
      note: 'ทุกหมวด รวมเครื่องสายและเครื่องเป่า',
      icon: <All size={16} data-tone="more" className="text-accent" />,
      items: [
        ...outside('violin', 'strings'),
        virtual('drums', () => setFace('drums', 'kit')),
        virtual('bass', () => setFace('bass', 'neck')),
        virtual('guitar', () => setFace('guitar', 'neck')),
        virtual('keys'),
        'sep',
        ...CATEGORIES.filter((c) => c.id !== 'drums').map((c) => group(c.id)),
      ],
    },
    {
      label: 'MIDI Track',
      note: 'ส่งโน้ตไปแทร็กหรืออุปกรณ์อื่น',
      icon: <MidiIcon size={16} />,
      run: () => {
        addTrack({ type: 'midi' });
        openPanel('instrument');
      },
    },
    'sep',
    { label: 'นำเข้าไฟล์เสียงหรือ MIDI', icon: <FileAudio size={16} />, run: () => void pickFiles(IMPORT_ACCEPT).then((f) => importFiles(f)) },
    { label: 'เลือกจากคลังเสียง', icon: <AudioLines size={16} />, keys: '5', run: () => setUi({ browser: 'instruments' }) },
  ];
}
