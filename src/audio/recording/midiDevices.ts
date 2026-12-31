export type MidiState = 'idle' | 'ready' | 'denied' | 'unsupported';
export interface MidiPort {
  id: string;
  name: string;
}
export interface MidiHandlers {
  noteOn(pitch: number, velocity: number, at: number): void;
  noteOff(pitch: number, at: number): void;
  sustain(on: boolean): void;
  /** −1 … 1 for pitch, 0 … 1 for modulation and expression */
  wheel(w: 'pitch' | 'mod' | 'expression', value: number, at: number): void;
  /** any other knob or fader, 0 … 1; returns true if something follows it */
  control: ((cc: number, value: number, at: number) => boolean) | null;
}

/** MIDI keyboards, pads and external synths through the Web MIDI API. */
export class MidiDevices {
  state: MidiState = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator ? 'idle' : 'unsupported';
  inputs: MidiPort[] = [];
  outputs: MidiPort[] = [];
  /** performance time of the last message, so the interface can show that a device is alive */
  lastMessage = 0;
  /** every note that arrives, before anything plays it; for assigning pads */
  onNote: ((pitch: number) => boolean) | null = null;
  private access: MIDIAccess | null = null;
  private listeners = new Set<() => void>();
  private ringing = new Map<string, { id: string; channel: number; pitch: number; until: number }>();

  constructor(readonly handlers: MidiHandlers) {
    if (this.state !== 'idle') return;
    // reconnect silently when the user allowed it before
    void navigator.permissions
      ?.query({ name: 'midi' as PermissionName })
      .then((s) => {
        if (s.state === 'granted') void this.connect();
      })
      .catch(() => {});
  }
  on(l: () => void): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }
  private emit(): void {
    this.listeners.forEach((l) => l());
  }

  async connect(): Promise<boolean> {
    if (this.state === 'unsupported') return false;
    if (this.access) return true;
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch {
      this.state = 'denied';
      this.emit();
      return false;
    }
    this.access.onstatechange = () => this.scan();
    this.state = 'ready';
    this.scan();
    return true;
  }
  private scan(): void {
    if (!this.access) return;
    this.inputs = [...this.access.inputs.values()]
      .filter((p) => p.state === 'connected')
      .map((p) => ({ id: p.id, name: p.name ?? 'MIDI' }));
    this.outputs = [...this.access.outputs.values()]
      .filter((p) => p.state === 'connected')
      .map((p) => ({ id: p.id, name: p.name ?? 'MIDI' }));
    for (const p of this.access.inputs.values()) p.onmidimessage = (e) => this.message(e);
    this.emit();
  }
  private message(e: MIDIMessageEvent): void {
    const d = e.data;
    if (!d || d.length < 2) return;
    const kind = d[0] & 0xf0;
    const at = e.timeStamp || performance.now();
    if (kind === 0x90 && d[2] > 0 && this.onNote?.(d[1])) return;
    if (kind === 0x90 && d[2] > 0) this.handlers.noteOn(d[1], d[2], at);
    else if (kind === 0x80 || kind === 0x90) this.handlers.noteOff(d[1], at);
    else if (kind === 0xe0) {
      const v = ((d[2] << 7) | d[1]) - 8192;
      this.handlers.wheel('pitch', v < 0 ? v / 8192 : v / 8191, at);
    } else if (kind === 0xb0 && d[1] === 64) this.handlers.sustain(d[2] >= 64);
    else if (kind === 0xb0 && d[1] === 1) this.handlers.wheel('mod', d[2] / 127, at);
    else if (kind === 0xb0 && d[1] === 11) this.handlers.wheel('expression', d[2] / 127, at);
    // all sound off, all notes off
    else if (kind === 0xb0 && (d[1] === 120 || d[1] === 123)) this.handlers.sustain(false);
    else if (kind === 0xb0 && d[1] < 120) this.handlers.control?.(d[1], d[2] / 127, at);
    else return;
    this.lastMessage = performance.now();
  }

  /** times are on the performance clock */
  note(deviceId: string, channel: number, pitch: number, velocity: number, start: number, end: number): void {
    const out = this.access?.outputs.get(deviceId);
    if (!out) return;
    const c = Math.max(0, Math.min(15, channel - 1));
    out.send([0x90 | c, pitch, velocity], start);
    out.send([0x80 | c, pitch, 0], end);
    this.ringing.set(`${deviceId}|${c}|${pitch}`, { id: deviceId, channel: c, pitch, until: end });
  }
  /** a key that is played right now; velocity 0 lets go of it */
  live(deviceId: string, channel: number, pitch: number, velocity: number): void {
    const out = this.access?.outputs.get(deviceId);
    if (!out) return;
    const c = Math.max(0, Math.min(15, channel - 1));
    out.send(velocity > 0 ? [0x90 | c, pitch, velocity] : [0x80 | c, pitch, 0]);
    const key = `${deviceId}|${c}|${pitch}`;
    if (velocity > 0) this.ringing.set(key, { id: deviceId, channel: c, pitch, until: Infinity });
    else this.ringing.delete(key);
  }
  silence(): void {
    const now = performance.now();
    for (const n of this.ringing.values())
      if (n.until > now) this.access?.outputs.get(n.id)?.send([0x80 | n.channel, n.pitch, 0], now + 180);
    this.ringing.clear();
  }
}
