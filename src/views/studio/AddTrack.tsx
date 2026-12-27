import { AudioLines, FileAudio } from 'lucide-react';
import { CATEGORIES, presetsIn } from '@/audio/instruments/presets';
import { addTrack } from '@/studio/actions/tracks';
import { pickFiles } from '@/studio/files';
import { IMPORT_ACCEPT, importFiles } from '@/studio/importer';
import { openPanel, setUi } from '@/store/ui';
import { AudioIcon, CATEGORY_ICON, MidiIcon } from '@/ui/icons';
import type { MenuEntry } from '@/ui/Menu';

/** the four track types, with the sounds of instrument and drum tracks one level down */
export function addTrackItems(): MenuEntry[] {
  const Drums = CATEGORY_ICON.drums;
  const Keys = CATEGORY_ICON.keys;
  return [
    {
      label: 'Audio Track',
      note: 'อัดเสียงหรือวางไฟล์เสียง',
      icon: <AudioIcon size={16} />,
      run: () => {
        addTrack({ type: 'audio' });
        openPanel('instrument');
      },
    },
    {
      label: 'Instrument Track',
      note: 'เปียโน เบส กีตาร์ ซินธ์ เครื่องสาย',
      icon: <Keys size={16} />,
      items: CATEGORIES.filter((c) => c.id !== 'drums').map((c): MenuEntry => {
        const Icon = CATEGORY_ICON[c.id];
        return {
          label: c.label,
          icon: <Icon size={15} />,
          items: presetsIn(c.id).map((x) => ({
            label: x.name,
            run: () => {
              addTrack({ type: 'instrument', presetId: x.id });
              openPanel('instrument');
            },
          })),
        };
      }),
    },
    {
      label: 'Drum Track',
      note: 'กลองและ Step Sequencer',
      icon: <Drums size={16} />,
      items: presetsIn('drums').map((x) => ({
        label: x.name,
        run: () => {
          addTrack({ type: 'drum', presetId: x.id });
          openPanel('instrument');
        },
      })),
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
