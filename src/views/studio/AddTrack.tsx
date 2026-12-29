import { AudioLines, FileAudio } from 'lucide-react';
import { CATEGORIES, presetsIn, type InstrumentCategory } from '@/audio/instruments/presets';
import { addTrack } from '@/studio/actions/tracks';
import { pickFiles } from '@/studio/files';
import { IMPORT_ACCEPT, importFiles } from '@/studio/importer';
import { focusSource, type SourceKind } from '@/studio/sources';
import { addToolTrack } from '@/studio/toolRecord';
import { openPanel, setUi } from '@/store/ui';
import { AudioIcon, CATEGORY_ICON, MidiIcon } from '@/ui/icons';
import type { MenuEntry } from '@/ui/Menu';
import { setFace } from '../play/Stage';
import { toolInfo } from '../tools/registry';

const sounds = (c: InstrumentCategory): MenuEntry[] =>
  presetsIn(c).map((x) => ({
    label: x.name,
    run: () => {
      addTrack({ type: c === 'drums' ? 'drum' : 'instrument', presetId: x.id });
      openPanel('instrument');
    },
  }));
/** one kind of instrument; more than one group of sounds goes another level down */
function kind(label: string, note: string, groups: InstrumentCategory[]): MenuEntry {
  const Icon = CATEGORY_ICON[groups[0]];
  return {
    label,
    note,
    icon: <Icon size={16} data-tone={groups[0]} className="text-accent" />,
    items: groups.length > 1 ? groups.map(group) : sounds(groups[0]),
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
  return [
    {
      label: 'Audio Track',
      note: 'อัดเสียงหรือวางไฟล์เสียง',
      icon: <AudioIcon size={16} data-tone="voice" className="text-accent" />,
      run: () => {
        addTrack({ type: 'audio' });
        openPanel('instrument');
      },
    },
    kind('Drum Track', 'ชุดกลอง ฉาบ และ Step Sequencer', ['drums']),
    kind('Keyboard Track', 'เปียโน ออร์แกน Glass & Crystal Keys', ['keys', 'glass']),
    kind('Bass Track', 'เบสไฟฟ้า อะคูสติก Fretless ซินธ์เบส', ['bass']),
    kind('Guitar Track', 'กีตาร์โปร่ง ไฟฟ้า คลีน แตก ไนลอน', ['guitar']),
    kind('Synth Track', 'Lead, Pad, Pluck, Ambient และ Pro Synth', ['synth', 'pro']),
    {
      label: 'Instrument Track',
      note: 'ทุกหมวด รวมเครื่องสายและเครื่องเป่า',
      icon: <All size={16} data-tone="more" className="text-accent" />,
      items: [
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
