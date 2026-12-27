'use client';
import { useEffect, useId, useState } from 'react';
import { SONG_TEMPLATES } from '@/library/songTemplates';
import { OCCASIONS, setlistFromTemplate, songFromTemplate, type Setlist, type Song } from '@/model/songs';
import { loadPresets, useUserPresets } from '@/studio/presets';
import { addSetlist, addSong } from '@/studio/songs';
import { Button } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { Modal } from '@/ui/Overlay';
import { Labelled } from './bits';

/** a new song, empty or with the form of a template */
export function NewSongForm({ title = '', onDone }: { title?: string; onDone: (s: Song) => void }) {
  const [name, setName] = useState(title);
  const [artist, setArtist] = useState('');
  const [from, setFrom] = useState('');
  const mine = useUserPresets('song');
  useEffect(() => {
    void loadPresets();
  }, []);
  const about = SONG_TEMPLATES.find((t) => t.id === from)?.about;
  return (
    <form
      aria-label="เพิ่มเพลง"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const t = SONG_TEMPLATES.find((x) => x.id === from)?.data ?? mine.find((x) => x.id === from)?.data;
        const base = t ? songFromTemplate(structuredClone(t), name) : {};
        void addSong({ ...base, title: name, artist: artist.trim() }).then(onDone);
      }}
    >
      <Labelled label="ชื่อเพลง">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          autoFocus
          autoComplete="off"
          className="field mt-1 h-10! w-full text-sm!"
        />
      </Labelled>
      <Labelled label="ศิลปิน">
        <input
          value={artist}
          onChange={(e) => setArtist(e.target.value)}
          maxLength={120}
          autoComplete="off"
          className="field mt-1 h-10! w-full text-sm!"
        />
      </Labelled>
      <div>
        <Labelled label="โครงสร้างเพลง">
          <Select label="โครงสร้างเพลง" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 h-10! w-full text-sm!">
            <option value="">เริ่มจากว่างเปล่า</option>
            {mine.length > 0 && (
              <optgroup label="Template ของฉัน">
                {mine.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Template สำเร็จรูป">
              {SONG_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          </Select>
        </Labelled>
        {about && <p className="mt-1 text-xs text-dim">{about} มีคอร์ดตัวอย่างให้แก้ต่อ</p>}
      </div>
      <Button type="submit" look="primary" size="lg" disabled={!name.trim()}>
        เพิ่มเพลง
      </Button>
    </form>
  );
}
export const NewSongDialog = ({
  open,
  title,
  onClose,
  onDone,
}: {
  open: boolean;
  title?: string;
  onClose: () => void;
  onDone: (s: Song) => void;
}) => (
  <Modal open={open} onClose={onClose} title="เพิ่มเพลงในคลัง">
    <NewSongForm title={title} onDone={onDone} />
  </Modal>
);

export function OccasionField({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const id = useId();
  return (
    <>
      <input
        aria-label="งานหรือโอกาส"
        value={value}
        list={id}
        maxLength={60}
        autoComplete="off"
        placeholder="เช่น Rehearsal"
        onChange={(e) => onChange(e.target.value)}
        className={className ?? 'field mt-1 h-10! w-full text-sm!'}
      />
      <datalist id={id}>
        {OCCASIONS.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  );
}

export function NewSetlistForm({ titled, onDone }: { titled?: boolean; onDone: (l: Setlist) => void }) {
  const [name, setName] = useState('');
  const [occasion, setOccasion] = useState<string>('Rehearsal');
  const [date, setDate] = useState('');
  const [from, setFrom] = useState('');
  const mine = useUserPresets('setlist');
  useEffect(() => {
    void loadPresets();
  }, []);
  return (
    <form
      aria-label="สร้างเซตลิสต์"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const t = mine.find((x) => x.id === from)?.data;
        const base = t ? setlistFromTemplate(structuredClone(t), name) : {};
        void addSetlist({ ...base, name, occasion: occasion.trim(), date }).then(onDone);
      }}
    >
      {titled && <h2 className="text-lg font-semibold">สร้างเซตลิสต์ใหม่</h2>}
      <Labelled label="ชื่อเซตลิสต์">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          placeholder="เซตลิสต์ใหม่"
          autoComplete="off"
          className="field mt-1 h-10! w-full text-sm!"
        />
      </Labelled>
      <div>
        <p className="text-xs text-dim">งานหรือโอกาส</p>
        <div role="radiogroup" aria-label="งานหรือโอกาส" className="mt-1.5 flex flex-wrap gap-1">
          {OCCASIONS.map((o) => (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={o === occasion}
              onClick={() => setOccasion(o)}
              className={`h-7 rounded-sm px-2 text-xs transition-colors ${o === occasion ? 'bg-accent-low font-semibold text-accent-high' : 'bg-control hover:bg-hover'}`}
            >
              {o}
            </button>
          ))}
        </div>
        <OccasionField value={occasion} onChange={setOccasion} className="field mt-1.5 h-9! w-full text-sm!" />
      </div>
      <Labelled label="วันที่ (ไม่บังคับ)">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="field mt-1 h-10! w-full text-sm! scheme-dark"
        />
      </Labelled>
      {mine.length > 0 && (
        <Labelled label="เริ่มจาก Template">
          <Select
            label="เริ่มจาก Template"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              const t = mine.find((x) => x.id === e.target.value);
              if (t?.data.occasion) setOccasion(t.data.occasion);
            }}
            className="mt-1 h-10! w-full text-sm!"
          >
            <option value="">ไม่ใช้ เริ่มจากว่างเปล่า</option>
            {mine.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.data.items.length} เพลง)
              </option>
            ))}
          </Select>
        </Labelled>
      )}
      <Button type="submit" look="primary" size="lg">
        สร้างเซตลิสต์
      </Button>
    </form>
  );
}
