'use client';
import { clsx } from 'clsx';
import { Circle, Headphones, Mic, MicOff, Square } from 'lucide-react';
import { num } from '@/model/params';
import type { InputChannel, Track } from '@/model/types';
import { INPUT_MESSAGES } from '@/audio/recording/inputs';
import { setTrack } from '@/studio/actions/tracks';
import { startRecording, stopRecording, stripOf, toggleArm, toggleMonitor, useRecording } from '@/studio/recording';
import { useAdvice, useInputs, type Advice } from '@/studio/useInputs';
import { endGesture } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { Button, Segmented, Switch } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { Knob } from '@/ui/Knob';
import { METER_FLOOR } from '@/ui/level';
import { Meter, PeakReadout } from '@/ui/Meter';

const GAIN = num('gain', 'Gain', -20, 30, 0, { unit: 'dB', step: 0.5, origin: 0, hint: 'ปรับก่อนบันทึก ใช้เมื่อไมค์เบาหรือดังไป' });
const ADVICE: Record<Advice, { text: string; tone: string }> = {
  none: { text: 'ยังไม่มีสัญญาณ ลองพูดหรือเล่นเครื่องดนตรี', tone: 'text-dim' },
  low: { text: 'เบาไป เพิ่ม Gain ที่อุปกรณ์หรือเข้าใกล้ไมค์', tone: 'text-warn' },
  good: { text: 'ระดับกำลังดี พร้อมบันทึก', tone: 'text-accent-high' },
  hot: { text: 'เกือบล้น ลด Gain ลงอีกนิด', tone: 'text-warn' },
  clip: { text: 'เสียงแตก ลด Gain ที่อุปกรณ์หรือถอยจากไมค์', tone: 'text-rec-high' },
};
const MARKS = [-48, -36, -24, -12, -6, 0];

/** choosing the microphone or interface of an audio track, and checking its level before recording */
export function InputPanel({ track }: { track: Track }) {
  const { permission, devices, canRecord, ready } = useInputs();
  const armed = useUi((s) => s.armed.includes(track.id));
  const monitoring = useUi((s) => s.monitoring.includes(track.id));
  const status = useRecording((s) => s.status);
  useRecording((s) => s.strips);
  const open = stripOf.has(track.id);
  const advice = ADVICE[useAdvice(`input:${track.id}`, open)];
  const processing = useSettings((s) => s.inputProcessing);
  const input = track.input ?? { deviceId: '', channel: 'mono-1' as InputChannel };
  const recording = status === 'recording';
  const busy = status !== 'idle';
  const set = (patch: Partial<typeof input>): void => setTrack(track.id, { input: { ...input, ...patch } });
  const lost = !!input.deviceId && devices.length > 0 && !devices.some((d) => d.id === input.deviceId);
  if (ready && !canRecord) return <Message text={INPUT_MESSAGES.unsupported} />;
  return (
    <div className="flex min-h-0 flex-1 gap-6 overflow-y-auto bg-base p-4 max-lg:gap-4 max-md:flex-col">
      <div className="flex w-72 shrink-0 flex-col gap-3 max-md:w-full">
        <label className="block text-xs text-dim">
          อุปกรณ์รับเสียง
          <Select
            label="อุปกรณ์รับเสียง"
            value={input.deviceId}
            disabled={busy}
            onChange={(e) => set({ deviceId: e.target.value, deviceLabel: devices.find((d) => d.id === e.target.value)?.label })}
            className="mt-1 h-9! w-full text-ink"
          >
            {!devices.some((d) => d.id === '') && <option value="">ไมค์เริ่มต้นของเครื่อง</option>}
            {devices.map((d) => (
              <option key={d.id || 'default'} value={d.id}>
                {d.label}
              </option>
            ))}
            {lost && <option value={input.deviceId}>{input.deviceLabel ?? 'อุปกรณ์ที่เคยเลือก'} (ไม่ได้เสียบอยู่)</option>}
          </Select>
        </label>
        {permission === 'granted' ? (
          lost && <p className="text-xs text-warn">อุปกรณ์ที่เลือกไว้ไม่ได้เสียบอยู่ เสียบกลับหรือเลือกอุปกรณ์อื่น</p>
        ) : permission === 'denied' ? (
          <p className="flex gap-2 text-xs text-rec-high">
            <MicOff size={15} className="mt-0.5 shrink-0" />
            {INPUT_MESSAGES.denied}
          </p>
        ) : (
          <p className="flex gap-2 text-xs text-dim">
            <Mic size={15} className="mt-0.5 shrink-0" />
            ชื่ออุปกรณ์ทั้งหมดจะขึ้นหลังอนุญาตให้ใช้ไมโครโฟน กดเปิดไมค์ทางขวาเพื่อเริ่ม
          </p>
        )}
        <div className="text-xs text-dim">
          ช่องสัญญาณ
          <Segmented
            size="sm"
            className="mt-1 flex"
            label="ช่องสัญญาณ"
            value={input.channel}
            onChange={(channel) => {
              if (!busy) set({ channel });
            }}
            options={[
              { value: 'mono-1', label: 'Mono 1' },
              { value: 'mono-2', label: 'Mono 2' },
              { value: 'stereo', label: 'Stereo' },
            ]}
          />
        </div>
        <Switch
          label="ลดเสียงก้องและเสียงรบกวน"
          hint="ให้เบราว์เซอร์ช่วยกรอง ปิดไว้เมื่ออัดเครื่องดนตรี"
          checked={processing}
          disabled={busy}
          onChange={(inputProcessing) => setSettings({ inputProcessing })}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            look={armed ? 'normal' : 'primary'}
            disabled={busy}
            icon={armed ? <MicOff size={16} /> : <Mic size={16} />}
            onClick={() => toggleArm(track.id)}
          >
            {armed ? 'ปิดไมค์' : 'เปิดไมค์เพื่อเช็กระดับ'}
          </Button>
          <Button
            look="record"
            busy={status === 'preparing' || status === 'saving'}
            icon={recording ? <Square size={13} fill="currentColor" /> : <Circle size={14} fill="currentColor" strokeWidth={0} />}
            onClick={() => void (recording ? stopRecording() : startRecording())}
          >
            {recording ? 'หยุดบันทึก' : 'บันทึกลงแทร็กนี้'}
          </Button>
          <Button
            icon={<Headphones size={16} className={monitoring ? 'text-copper' : ''} />}
            aria-pressed={monitoring}
            onClick={() => toggleMonitor(track.id)}
          >
            {monitoring ? 'หยุดฟังเสียงไมค์' : 'ฟังเสียงไมค์ (ใส่หูฟัง)'}
          </Button>
        </div>
        <div className="flex items-start gap-4">
          <Knob def={GAIN} value={input.gain ?? 0} onChange={(gain) => set({ gain })} onEnd={endGesture} />
          <div className="min-w-0 flex-1 pt-4">
            <div className="flex items-center gap-2">
              <Meter source={`input:${track.id}`} label="ระดับสัญญาณเข้า" className="h-5 min-w-0 flex-1 overflow-hidden rounded-xs" />
              <PeakReadout source={`input:${track.id}`} className="h-6 w-12 rounded-xs bg-well text-center text-2xs tabular-nums" />
            </div>
            <div aria-hidden className="relative mt-1 mr-14 h-4 text-2xs text-faint tabular-nums">
              {MARKS.map((m) => (
                <span key={m} className="absolute -translate-x-1/2" style={{ left: `${((m - METER_FLOOR) / -METER_FLOOR) * 100}%` }}>
                  {m === 0 ? '0' : `−${-m}`}
                </span>
              ))}
            </div>
            <p role="status" className={clsx('mt-2 text-sm font-medium', open ? advice.tone : 'text-dim')}>
              {open ? advice.text : 'เปิดไมค์แล้วดูว่าแถบขยับตามเสียงก่อนเริ่มอัด'}
            </p>
          </div>
        </div>
        <p className="max-w-prose text-xs text-dim">
          อัดซ้ำที่เดิมได้เรื่อย ๆ ทุกรอบเก็บเป็นเทคแยกกัน เลือกเทคที่ชอบได้ในหน้า Editor และเปิดบันทึกหลายแทร็กพร้อมกันด้วยปุ่มวงกลมแดงที่หัวแทร็ก
        </p>
      </div>
    </div>
  );
}
const Message = ({ text }: { text: string }) => (
  <div className="flex flex-1 items-center justify-center bg-base p-6 text-center text-sm text-dim">{text}</div>
);
