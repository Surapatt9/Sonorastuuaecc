'use client';
import { clsx } from 'clsx';
import { ChevronDown, Circle, Headphones, Mic, MicOff, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { num } from '@/model/params';
import { LIVE, liveInfo, type LiveInfo } from '@/model/live';
import type { Id, InputChannel, LiveKind, Track } from '@/model/types';
import { INPUT_MESSAGES } from '@/audio/recording/inputs';
import { setTrack } from '@/studio/actions/tracks';
import { closeLive, LIVE_OF, setLive, setLiveMic, useDraft } from '@/studio/live';
import type { SourceKind } from '@/studio/sources';
import { useEngine } from '@/studio/engine';
import { startRecording, stopRecording, stripOf, useRecording } from '@/studio/recording';
import { useAdvice, useInputs, type Advice } from '@/studio/useInputs';
import { endGesture } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { Button, Segmented, Switch } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { Select } from '@/ui/Fields';
import { LIVE_ICON, LiveIcon } from '@/ui/icons';
import { Knob } from '@/ui/Knob';
import { METER_FLOOR } from '@/ui/level';
import { Menu } from '@/ui/Menu';
import { Meter, PeakReadout } from '@/ui/Meter';
import { StringTuner } from '../../shared/StringTuner';

const GAIN = num('gain', 'Gain', -20, 30, 0, { unit: 'dB', step: 0.5, origin: 0, hint: 'ปรับก่อนบันทึก ใช้เมื่อไมค์เบาหรือดังไป' });
const HEARD = num('hear', 'ความดังที่ได้ยิน', -40, 12, 0, { unit: 'dB', step: 0.5, origin: 0, hint: 'ดังแค่ในหูฟัง ไม่เปลี่ยนเสียงที่อัด' });
const ADVICE: Record<Advice, { text: string; tone: string }> = {
  none: { text: 'ยังไม่มีสัญญาณ ลองพูดหรือเล่นเครื่องดนตรี', tone: 'text-dim' },
  low: { text: 'เบาไป เพิ่ม Gain ที่อุปกรณ์หรือเข้าใกล้ไมค์', tone: 'text-warn' },
  good: { text: 'ระดับกำลังดี พร้อมบันทึก', tone: 'text-accent-high' },
  hot: { text: 'เกือบล้น ลด Gain ลงอีกนิด', tone: 'text-warn' },
  clip: { text: 'เสียงแตก ลด Gain ที่อุปกรณ์หรือถอยจากไมค์', tone: 'text-rec-high' },
};
const MARKS = [-48, -36, -24, -12, -6, 0];

/**
 * Choosing the microphone or interface of an audio track, and checking its level before recording. On the page of an
 * instrument (`kind`) the track is made when the microphone is opened for the first time.
 */
export function InputPanel({
  track,
  kind,
  way,
}: {
  track: Track | null;
  kind?: SourceKind;
  /** another way to play the same */ way?: React.ReactNode;
}) {
  const { permission, devices, canRecord, ready } = useInputs();
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const draft = useDraft();
  const armed = useUi((s) => !!track && s.armed.includes(track.id));
  const monitoring = useUi((s) => !!track && s.monitoring.includes(track.id));
  const status = useRecording((s) => s.status);
  useRecording((s) => s.strips);
  const open = !!track && stripOf.has(track.id);
  const meter = `input:${track?.id ?? ''}`;
  const advice = ADVICE[useAdvice(meter, open)];
  const processing = useSettings((s) => s.inputProcessing);
  const input = track ? (track.input ?? { deviceId: '', channel: 'mono-1' as InputChannel }) : draft.input;
  const recording = status === 'recording';
  const busy = status !== 'idle';
  // a microphone that was opened here is closed when the instrument or its track is left
  const mine = useRef<Id | null>(null);
  const id = track?.id;
  useEffect(() => {
    if (mine.current && mine.current !== id) closeLive(mine.current);
    return () => {
      if (mine.current && mine.current === id) closeLive(mine.current);
    };
  }, [id]);
  const set = (patch: Partial<typeof input>): void => {
    const next = { ...input, ...patch };
    if (track) setTrack(track.id, { input: next });
    if (kind) useDraft.setState({ input: next });
  };
  const mic = (open: boolean, hear: boolean): void => {
    // closing the microphone does not change whether one wants to hear oneself the next time
    if (open) useDraft.setState({ hear });
    void setLiveMic({ track, kind }, open, hear).then((id) => {
      if (kind) mine.current = id;
    });
  };
  const live = track ? track.live : kind && (draft.live[kind] ?? LIVE_OF[kind][0]);
  const kinds = kind ? LIVE.filter((x) => LIVE_OF[kind].includes(x.id)) : LIVE;
  const range = liveInfo(live)?.tuner;
  const lost = !!input.deviceId && devices.length > 0 && !devices.some((d) => d.id === input.deviceId);
  if (ready && !canRecord) return <Message text={INPUT_MESSAGES.unsupported} />;
  const narrow = w < 700;
  const tuner = range && <StringTuner track={track?.id} range={range} big={h >= 520 && !narrow} className="w-full" />;
  // a third column for the tuner where there is room, else it stands under the level
  const framed = !!kind && !narrow;
  const third = w >= (framed ? 1100 : 1000);
  const unit = framed && 'module p-4';
  return (
    <div ref={box} className="flex min-h-0 flex-1 overflow-y-auto bg-base">
      <div
        className={clsx(
          'flex min-w-0 flex-1 self-start p-4',
          narrow ? 'flex-col gap-6 max-sm:p-3' : framed ? 'mx-auto max-w-6xl items-start gap-3 py-6' : 'gap-6 max-lg:gap-5',
        )}
      >
        <div
          className={clsx(
            'flex shrink-0 flex-col gap-3',
            unit,
            narrow ? 'order-last w-full' : framed ? 'w-[22rem] max-lg:w-80' : 'w-72 max-lg:w-60',
          )}
        >
          {!narrow && way}
          {!narrow && <What {...{ track, kind, live, kinds, busy }} />}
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
              ชื่ออุปกรณ์ทั้งหมดจะขึ้นหลังอนุญาตให้ใช้ไมโครโฟน กดเปิดไมค์เพื่อเริ่ม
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
        <div className={clsx('flex min-w-0 flex-1 flex-col gap-4', unit)}>
          {narrow && way}
          {narrow && <What {...{ track, kind, live, kinds, busy }} />}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              look={armed ? 'normal' : 'primary'}
              disabled={busy}
              icon={armed ? <MicOff size={16} /> : <Mic size={16} />}
              onClick={() => {
                mic(!armed, draft.hear);
              }}
            >
              {armed ? 'ปิดไมค์' : range ? 'เปิดไมค์เพื่อจูนและเช็กระดับ' : 'เปิดไมค์เพื่อเช็กระดับ'}
            </Button>
            {!kind && (
              <Button
                look="record"
                busy={status === 'preparing' || status === 'saving'}
                icon={recording ? <Square size={13} fill="currentColor" /> : <Circle size={14} fill="currentColor" strokeWidth={0} />}
                onClick={() => void (recording ? stopRecording() : startRecording())}
              >
                {recording ? 'หยุดบันทึก' : 'บันทึกลงแทร็กนี้'}
              </Button>
            )}
          </div>
          <Hear
            {...{ track, on: monitoring, loud: open && (advice === ADVICE.hot || advice === ADVICE.clip) }}
            onChange={(hear) => mic(armed || hear, hear)}
          />
          {narrow && tuner}
          <div className="flex items-start gap-4">
            <Knob def={GAIN} value={input.gain ?? 0} onChange={(gain) => set({ gain })} onEnd={endGesture} />
            <div className="min-w-0 flex-1 pt-4">
              <div className="flex items-center gap-2">
                <Meter source={meter} label="ระดับสัญญาณเข้า" className="h-5 min-w-0 flex-1 overflow-hidden rounded-xs" />
                <PeakReadout source={meter} className="readout h-6 w-12 rounded-xs text-center text-2xs tabular-nums" />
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
          {!narrow && !third && tuner}
          <p className="max-w-prose text-xs text-dim">
            {kind
              ? 'กดบันทึกด้านบนเมื่อพร้อม เสียงจะลงเป็นคลิปบนแทร็กเสียงของเพลง อัดซ้ำที่เดิมได้เรื่อย ๆ ทุกรอบเก็บเป็นเทคแยกกัน'
              : 'อัดซ้ำที่เดิมได้เรื่อย ๆ ทุกรอบเก็บเป็นเทคแยกกัน เลือกเทคที่ชอบได้ในหน้า Editor และเปิดบันทึกหลายแทร็กพร้อมกันด้วยปุ่มวงกลมแดงที่หัวแทร็ก'}
          </p>
        </div>
        {third && tuner && <div className={clsx('shrink-0', framed ? 'w-96' : 'w-[22rem]', unit)}>{tuner}</div>}
      </div>
    </div>
  );
}
/** hearing oneself while playing, through the same effects and mixer as the track */
function Hear({ track, on, loud, onChange }: { track: Track | null; on: boolean; loud: boolean; onChange: (on: boolean) => void }) {
  const level = useSettings((s) => s.monitorLevel);
  const engine = useEngine((s) => s.engine);
  const [late, setLate] = useState(0);
  const id = track?.id;
  useEffect(() => {
    if (!on || !id || !engine) return;
    const read = (): void => {
      // unlike the clips, what is played live does not wait for slower tracks
      const way = (engine.graph.channel(id)?.latency ?? 0) + engine.graph.latency - engine.graph.trackLatency;
      const s = stripOf.get(id);
      setLate(s ? Math.round((s.latency + way + engine.transport.outputLatency) * 1000) : 0);
    };
    read();
    const t = setInterval(read, 1000);
    return () => clearInterval(t);
  }, [on, id, engine]);
  const unheard = !!track && (track.mute || track.volume <= -60);
  return (
    <div className="flex items-center gap-4">
      <Headphones size={20} className={clsx('shrink-0', on ? 'text-accent' : 'text-dim')} />
      <div className="min-w-0 flex-1">
        <Switch label="ฟังเสียงตัวเอง (Monitor)" hint="ได้ยินเสียงที่เล่นสด ๆ ใส่หูฟังก่อนเปิดเพื่อไม่ให้เสียงหอน" checked={on} onChange={onChange} />
        {on && (
          <p role="status" className={clsx('mt-1 text-xs tabular-nums', unheard || loud || late > 30 ? 'text-warn' : 'text-dim')}>
            {unheard
              ? 'แทร็กนี้ปิดเสียงอยู่ จึงยังไม่ได้ยิน'
              : loud
                ? 'ถ้าเสียงหอน ให้ใส่หูฟังหรือลดความดังที่ได้ยิน'
                : late > 30
                  ? `ได้ยินช้ากว่าที่เล่นราว ${late} ms ตั้งความหน่วงเป็นต่ำสุดในการตั้งค่า และเลี่ยงหูฟังบลูทูธ`
                  : late > 0 && `ได้ยินช้ากว่าที่เล่นราว ${late} ms`}
          </p>
        )}
      </div>
      {on && <Knob def={HEARD} value={level} onChange={(monitorLevel) => setSettings({ monitorLevel })} />}
    </div>
  );
}
/** what is in front of the microphone, by its picture; instruments with strings get a tuner */
function What({
  track,
  kind,
  live,
  kinds,
  busy,
}: {
  track: Track | null;
  kind?: SourceKind;
  live?: LiveKind;
  kinds: LiveInfo[];
  busy: boolean;
}) {
  const pick = (next: LiveKind | undefined): void => {
    if (next === live) return;
    if (track) setLive(track, next);
    if (kind && next) useDraft.setState((s) => ({ live: { ...s.live, [kind]: next } }));
  };
  const now = liveInfo(live);
  const Icon = live && LIVE_ICON[live].icon;
  if (kind)
    return (
      <div className="flex flex-col gap-3">
        <div data-tone={live && LIVE_ICON[live].tone} className="flex items-center gap-3">
          <span className="readout flex size-12 shrink-0 items-center justify-center rounded-sm text-accent">
            {Icon && <Icon size={26} />}
          </span>
          <h2 className="text-lg font-semibold">อัด{now?.label}เอง</h2>
        </div>
        {kinds.length > 1 && (
          <div role="radiogroup" aria-label="เครื่องที่อัด" className="grid grid-cols-4 gap-1.5">
            {kinds.map((x) => (
              <button
                key={x.id}
                type="button"
                role="radio"
                aria-checked={x.id === live}
                disabled={busy}
                onClick={() => pick(x.id)}
                className={clsx(
                  'flex h-16 min-w-0 flex-col items-center justify-center gap-1.5 rounded-sm text-2xs transition-colors disabled:opacity-50',
                  x.id === live ? 'lamp bg-control font-semibold text-ink' : 'bg-raised text-dim hover:bg-control hover:text-ink',
                )}
              >
                <LiveIcon live={x.id} size={22} />
                <span className="max-w-full truncate">{x.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  return (
    <div className="text-xs text-dim">
      เครื่องที่อัด
      <Menu
        items={() => [
          { label: 'ไม่ระบุ', icon: <LiveIcon size={16} />, checked: !live || undefined, run: () => pick(undefined) },
          ...kinds.map((x) => ({
            label: x.label,
            icon: <LiveIcon live={x.id} size={16} />,
            checked: x.id === live || undefined,
            run: () => pick(x.id),
          })),
        ]}
      >
        <button
          type="button"
          disabled={busy}
          aria-label={`เครื่องที่อัด: ${now?.label ?? 'ไม่ระบุ'}`}
          className="field mt-1 flex h-9! w-full items-center gap-2 text-left text-ink disabled:opacity-50"
        >
          <LiveIcon live={live} size={17} />
          <span className="min-w-0 flex-1 truncate">{now?.label ?? 'ไม่ระบุ'}</span>
          <ChevronDown size={14} className="shrink-0 text-dim" />
        </button>
      </Menu>
    </div>
  );
}
const Message = ({ text }: { text: string }) => (
  <div className="flex flex-1 items-center justify-center bg-base p-6 text-center text-sm text-dim">{text}</div>
);
