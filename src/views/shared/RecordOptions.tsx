'use client';
import { SlidersHorizontal } from 'lucide-react';
import { SNAPS, type SnapId } from '@/model/time';
import { useRecording } from '@/studio/recording';
import { setSettings, useSettings } from '@/store/settings';
import { IconButton, Segmented, Switch } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { Pop } from '@/ui/Overlay';
import { BufferSize } from './BufferSize';

/** notes that can be edited, or the finished sound */
export function RecordMode() {
  const mode = useSettings((s) => s.instrumentRecord);
  const busy = useRecording((s) => s.status !== 'idle');
  return (
    <span inert={busy} className={busy ? 'opacity-50' : undefined} data-tip="MIDI เก็บโน้ตไว้แก้และเปลี่ยนเสียงได้ Audio เก็บเสียงจริงหลังเอฟเฟกต์">
      <Segmented
        size="sm"
        label="บันทึกเครื่องดนตรีเป็น"
        value={mode}
        onChange={(instrumentRecord) => setSettings({ instrumentRecord })}
        options={[
          { value: 'midi', label: 'MIDI' },
          { value: 'audio', label: 'Audio' },
        ]}
      />
    </span>
  );
}
const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-3 text-sm">
    <span>{label}</span>
    {children}
  </div>
);
/** everything about the next take, next to the record button */
export function RecordOptions({ size = 30 }: { size?: number }) {
  const s = useSettings();
  return (
    <Pop
      align="end"
      className="flex w-[21rem] flex-col gap-3"
      trigger={
        <IconButton label="ตัวเลือกการบันทึก" size={size}>
          <SlidersHorizontal size={15} />
        </IconButton>
      }
    >
      <Row label="บันทึกเครื่องดนตรีเป็น">
        <RecordMode />
      </Row>
      <p className="-mt-1.5 text-xs text-dim">
        {s.instrumentRecord === 'midi'
          ? 'ได้ MIDI Clip แก้โน้ตใน Piano Roll และเปลี่ยนเสียงทีหลังได้ เล่นทับเพื่อเติมโน้ตได้'
          : 'ได้ Audio Clip ของเสียงหลังเครื่องดนตรีและเอฟเฟกต์ บน Audio Track ใหม่ใต้แทร็กนี้ อัดทับช่วงเดิมจะได้แทร็กเพิ่ม'}
      </p>
      <Row label="นับเข้า (Count-in)">
        <Segmented
          size="sm"
          label="นับเข้าก่อนบันทึก"
          value={String(s.countInBars)}
          onChange={(v) => setSettings({ countInBars: Number(v) })}
          options={['0', '1', '2', '4'].map((v) => ({ value: v, label: v === '0' ? 'ไม่นับ' : `${v} ห้อง` }))}
        />
      </Row>
      <Switch label="เปิด Metronome" checked={s.metronome} onChange={(metronome) => setSettings({ metronome })} />
      <Row label="MIDI Quantize">
        <Select
          label="จัดโน้ตที่อัดเข้ากริด"
          value={s.recordQuantize}
          onChange={(e) => setSettings({ recordQuantize: e.target.value as SnapId })}
          className="w-28"
        >
          {SNAPS.filter((x) => x.id !== 'bar' && x.id !== '1/2').map((x) => (
            <option key={x.id} value={x.id}>
              {x.id === 'off' ? 'ไม่จัด' : x.label}
            </option>
          ))}
        </Select>
      </Row>
      <Switch
        label="Monitor เครื่องดนตรีขณะอัด Audio"
        hint="ปิดเมื่อฟังจากอุปกรณ์อื่นอยู่แล้ว เสียงที่อัดเหมือนเดิม"
        checked={s.monitorInstruments}
        onChange={(monitorInstruments) => setSettings({ monitorInstruments })}
      />
      <BufferSize />
    </Pop>
  );
}
