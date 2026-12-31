import { holdTime } from './hold';
import { TABLE, tableLevel, waveTables, WAVES } from './wavetable';

/**
 * SONORA PRO SYNTH, sample by sample: three oscillators with unison, FM, a resonant state-variable filter, two envelopes,
 * two LFOs, poly/mono/legato playing with portamento, pitch bend and modulation wheel. The class knows nothing about the
 * browser: the audio thread, an export and the unit tests all run this same code.
 */
const OSC = ['On', 'Wave', 'Octave', 'Semi', 'Fine', 'Detune', 'Unison', 'Phase', 'Level'] as const;
const LFO = ['Hz', 'Depth', 'Shape', 'To', 'Fade'] as const;
export const SYNTH_KEYS = [
  ...[1, 2, 3].flatMap((i) => OSC.map((k) => `osc${i}${k}`)),
  ...[1, 2].flatMap((i) => LFO.map((k) => `lfo${i}${k}`)),
  ...['width', 'fm', 'fmEnv', 'filterType', 'slope', 'cutoff', 'resonance', 'drive', 'envAmount', 'keytrack'],
  ...['fAttack', 'fDecay', 'fSustain', 'fRelease', 'pitchEnv', 'attack', 'decay', 'sustain', 'release'],
  ...['mode', 'glide', 'voices', 'dynamics', 'wheelTo', 'transpose', 'level', 'hold', 'detune'],
] as readonly string[];
const K = Object.fromEntries(SYNTH_KEYS.map((k, i) => [k, i])) as Record<string, number>;
/** controls that may move while a note sounds glide to their new value, so turning a knob never clicks */
const SMOOTH = [
  ...[1, 2, 3].flatMap((i) => [`osc${i}Fine`, `osc${i}Level`]),
  ...[1, 2].flatMap((i) => [`lfo${i}Hz`, `lfo${i}Depth`]),
  ...[
    'fm',
    'fmEnv',
    'cutoff',
    'resonance',
    'drive',
    'envAmount',
    'keytrack',
    'fSustain',
    'pitchEnv',
    'sustain',
    'transpose',
    'level',
    'detune',
  ],
].map((k) => K[k]);
const SMOOTHED = new Set(SMOOTH);

export const LFO_SHAPES = ['sine', 'triangle', 'sawup', 'sawdown', 'square', 'random'] as const;
export const LFO_TARGETS = ['off', 'filter', 'pitch', 'volume', 'pan', 'fm'] as const;
export const WHEEL_TARGETS = ['vibrato', 'lfo', 'filter', 'fm'] as const;
export const FILTERS = ['lowpass', 'bandpass', 'highpass'] as const;
export const MODES = ['poly', 'mono', 'legato'] as const;

export const lfoValue = (shape: number, phase: number, held = 0): number => {
  switch (shape) {
    case 0:
      return Math.sin(2 * Math.PI * phase);
    case 1:
      return phase < 0.25 ? phase * 4 : phase < 0.75 ? 2 - phase * 4 : phase * 4 - 4;
    case 2:
      return phase * 2 - 1;
    case 3:
      return 1 - phase * 2;
    case 4:
      return phase < 0.5 ? 1 : -1;
    default:
      return held;
  }
};

/** kinds of scheduled events; `time` is in frames */
export const EV = { note: 0, off: 1, kill: 2, param: 3, bend: 4, wheel: 5, stop: 6 } as const;
export type SynthEvent = [time: number, kind: number, a: number, b: number, c: number, d: number];

const STEP = 16;
const MAX_UNISON = 7;
const POLY = 16;
const NOISE = WAVES.indexOf('noise');
const hz = (pitch: number): number => 440 * Math.pow(2, (pitch - 69) / 12);
/** a tanh that costs a handful of multiplications */
const soft = (x: number): number => {
  const v = x < -3 ? -3 : x > 3 ? 3 : x;
  return (v * (27 + v * v)) / (27 + 9 * v * v);
};

/** envelope that can be restarted from wherever it is, which is what keeps stolen and repeated notes free of clicks */
class Env {
  v = 0;
  /** 0 off, 1 attack, 2 decay and sustain, 3 release, 4 fast fade */
  stage = 0;
  /** what is left of a held note that was told to fade by itself */
  private left = 1;
  /** `fade` is the time after which a held note is down to a third by itself */
  step(dt: number, a: number, d: number, s: number, r: number, fade = Infinity): void {
    switch (this.stage) {
      case 1:
        this.left = 1;
        this.v += dt / Math.max(0.0008, a);
        if (this.v >= 1) {
          this.v = 1;
          this.stage = 2;
        }
        break;
      case 2: {
        const g = fade === Infinity ? 1 : Math.exp(-dt / fade);
        this.left *= g;
        const to = s * this.left;
        this.v = to + (this.v * g - to) * Math.exp((-dt * 3.5) / Math.max(0.002, d));
        break;
      }
      case 3:
        this.v *= Math.exp((-dt * 5) / Math.max(0.004, r));
        if (this.v < 5e-5) this.end();
        break;
      case 4:
        this.v -= dt / 0.006;
        if (this.v <= 0) this.end();
        break;
    }
  }
  private end(): void {
    this.v = 0;
    this.stage = 0;
  }
}

class Voice {
  id = -1;
  pitch = 60;
  from = 60;
  at = 60;
  gate = false;
  born = 0;
  offAt = -1e9;
  vel = 0;
  gain = 0;
  velTo = 0;
  seed = 1;
  readonly amp = new Env();
  readonly mod = new Env();
  readonly phase = new Float64Array(3 * MAX_UNISON);
  readonly color = new Float64Array(6);
  readonly lfo = new Float64Array(2);
  readonly held = new Float64Array(2);
  age = 0;
  vib = 0;
  readonly f = new Float64Array(8);
  get on(): boolean {
    return this.amp.stage !== 0;
  }
  random(): number {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x;
    return ((x >>> 0) / 4294967296) * 2 - 1;
  }
}

export class PolySynth {
  private readonly target = new Float64Array(SYNTH_KEYS.length);
  private readonly knobs = new Float64Array(this.target.length).fill(NaN);
  private readonly p = new Float64Array(SYNTH_KEYS.length);
  private readonly voices = Array.from({ length: POLY }, () => new Voice());
  private queue: SynthEvent[] = [];
  /** events before this one are done */
  private head = 0;
  private frame = 0;
  private count = 0;
  private stack: { id: number; pitch: number; vel: number }[] = [];
  private last = -1;
  private bend = 0;
  private readonly bends = [0, 0];
  private wheel = 0;
  private readonly wheels = [0, 0];
  private started = false;
  private readonly L = new Float64Array(STEP);
  private readonly R = new Float64Array(STEP);
  private readonly M = new Float64Array(STEP);
  private readonly ratio = new Float64Array(3 * MAX_UNISON);
  private readonly gl = new Float64Array(3 * MAX_UNISON);
  private readonly gr = new Float64Array(3 * MAX_UNISON);
  private spread = '';

  constructor(private readonly sr: number) {}

  /** all settings at once, in the order of SYNTH_KEYS */
  /** a knob that did not move leaves its value to the curve that may be holding it */
  set(values: ArrayLike<number>): void {
    for (let i = 0; i < this.target.length; i++) {
      if (values[i] !== this.knobs[i]) this.target[i] = values[i];
      this.knobs[i] = values[i];
    }
    if (!this.started) {
      this.p.set(this.target);
      this.started = true;
    }
    this.settle();
  }
  static index(key: string): number {
    return K[key] ?? -1;
  }
  get active(): number {
    return this.voices.reduce((n, v) => n + (v.on ? 1 : 0), 0);
  }

  push(e: SynthEvent): void {
    const q = this.queue;
    let i = q.length;
    while (i > this.head && q[i - 1][0] > e[0]) i--;
    q.splice(i, 0, e);
  }
  /** many events at once, in any order */
  load(list: SynthEvent[]): void {
    this.queue = [...this.queue.slice(this.head), ...list].sort((a, b) => a[0] - b[0]);
    this.head = 0;
  }
  /** forget notes that have not begun at `time` */
  cancelNotes(time: number): void {
    const left = this.queue.slice(this.head);
    const gone = new Set(left.filter((e) => e[1] === EV.note && e[0] >= time).map((e) => e[2]));
    this.head = 0;
    this.queue = left.filter((e) => !(e[1] === EV.note && e[0] >= time) && !((e[1] === EV.off || e[1] === EV.kill) && gone.has(e[2])));
  }
  /** forget automation that lies ahead */
  cancelControl(time: number): void {
    this.queue = this.queue.slice(this.head).filter((e) => e[0] < time || (e[1] !== EV.param && e[1] !== EV.bend && e[1] !== EV.wheel));
    this.head = 0;
  }

  /** add the sound of [frame, frame + n) to the buffers */
  render(l: Float32Array, r: Float32Array, start: number, n: number): void {
    this.frame = start;
    const q = this.queue;
    let done = 0;
    while (done < n) {
      while (this.head < q.length && q[this.head][0] <= start + done) this.apply(q[this.head++]);
      if (this.head > 512) {
        q.splice(0, this.head);
        this.head = 0;
      }
      let len = Math.min(STEP, n - done);
      if (this.head < q.length) len = Math.max(1, Math.min(len, Math.ceil(q[this.head][0] - start - done)));
      this.frame = start + done;
      this.block(l, r, done, len);
      done += len;
    }
  }

  private apply(e: SynthEvent): void {
    const [time, kind, a, b, c, d] = e;
    switch (kind) {
      case EV.note:
        this.noteOn(a, b, c);
        if (d >= 0) this.push([time + d, EV.off, a, 0, 0, 0]);
        break;
      case EV.off:
        this.noteOff(a);
        break;
      case EV.kill:
        this.stack = this.stack.filter((x) => x.id !== a);
        for (const v of this.voices) if (v.id === a && v.on) v.amp.stage = 4;
        break;
      case EV.param:
        if (a >= 0 && a < this.target.length) this.target[a] = b;
        this.settle();
        break;
      case EV.bend:
        this.bends[b > 0 ? 1 : 0] = a;
        break;
      case EV.wheel:
        this.wheels[b > 0 ? 1 : 0] = a;
        break;
      case EV.stop:
        this.stack = [];
        this.last = -1;
        for (const v of this.voices) if (v.on) v.amp.stage = 4;
        break;
    }
  }
  private settle(): void {
    const sounding = this.active > 0;
    for (let i = 0; i < this.p.length; i++) if (!sounding || !SMOOTHED.has(i)) this.p[i] = this.target[i];
    this.layout();
  }

  private noteOn(id: number, pitch: number, velocity: number): void {
    const { p } = this;
    const mode = p[K.mode];
    const glides = p[K.glide] > 0.002;
    this.count++;
    if (mode > 0) {
      const v = this.voices[0];
      for (const x of this.voices) if (x !== v && x.on && x.amp.stage < 3) this.release(x);
      this.stack = this.stack.filter((x) => x.id !== id);
      this.stack.push({ id, pitch, vel: velocity });
      // notes that follow each other without a gap count as tied, as they do on a keyboard
      const tied = v.on && v.amp.stage < 4 && (v.gate || this.frame - v.offAt < this.sr * 0.025);
      const slide = glides && this.last >= 0 && (mode === 1 || tied);
      const fresh = !v.on;
      this.begin(v, id, pitch, velocity, slide ? (v.on ? v.at : this.last) : pitch, fresh);
      if (!(mode === 2 && tied)) this.attack(v, fresh);
      else {
        v.amp.stage = v.amp.stage === 3 ? 1 : v.amp.stage;
        v.mod.stage = v.mod.stage === 3 ? 1 : v.mod.stage;
      }
    } else {
      const v = this.pick();
      const fresh = !v.on;
      this.begin(v, id, pitch, velocity, glides && this.last >= 0 ? this.last : pitch, fresh);
      this.attack(v, fresh);
    }
    this.last = pitch;
  }
  private begin(v: Voice, id: number, pitch: number, velocity: number, from: number, fresh: boolean): void {
    v.id = id;
    v.pitch = pitch;
    v.from = from;
    v.at = from;
    v.age = fresh ? 0 : v.age;
    v.gate = true;
    v.born = this.count;
    v.velTo = Math.max(1, velocity) / 127;
    if (fresh) {
      v.vel = v.velTo;
      v.gain = 0;
      v.seed = (Math.imul(this.count + 1, 0x9e3779b1) ^ (pitch * 7919)) | 1;
      v.vib = 0;
      v.f.fill(0);
      v.color.fill(0);
      for (let o = 0; o < 3; o++) {
        const at = this.p[K[`osc${o + 1}Phase`]] / 360;
        // several detuned copies that start together would begin with a bang: spread them evenly but always the same way
        for (let u = 0; u < MAX_UNISON; u++) v.phase[o * MAX_UNISON + u] = (at + u * 0.381966) % 1;
      }
    }
  }
  private attack(v: Voice, fresh: boolean): void {
    v.amp.stage = 1;
    v.mod.stage = 1;
    if (fresh) {
      v.amp.v = 0;
      v.mod.v = 0;
    }
    v.age = 0;
    v.lfo.fill(0);
    v.held[0] = v.random();
    v.held[1] = v.random();
  }
  private release(v: Voice): void {
    v.gate = false;
    v.offAt = this.frame;
    if (v.amp.stage && v.amp.stage < 3) v.amp.stage = 3;
    if (v.mod.stage && v.mod.stage < 3) v.mod.stage = 3;
  }
  private noteOff(id: number): void {
    const held = this.stack.length;
    if (held) this.stack = this.stack.filter((x) => x.id !== id);
    for (const v of this.voices) {
      if (v.id !== id || !v.gate) continue;
      const back = this.p[K.mode] > 0 ? this.stack[this.stack.length - 1] : undefined;
      if (back) {
        // letting go of a trill returns to the key that is still down
        v.from = v.at;
        v.id = back.id;
        v.pitch = back.pitch;
        this.last = back.pitch;
        if (this.p[K.glide] <= 0.002) v.from = v.at = back.pitch;
      } else this.release(v);
    }
  }
  /** a free voice, else the quietest one that was let go, else the oldest */
  private pick(): Voice {
    const limit = Math.max(1, Math.min(POLY, Math.round(this.p[K.voices])));
    let sounding = 0;
    let free: Voice | null = null;
    let quiet: Voice | null = null;
    let old: Voice | null = null;
    for (const v of this.voices) {
      if (!v.on) {
        free ??= v;
        continue;
      }
      if (v.amp.stage === 4) continue;
      sounding++;
      if (!v.gate && (!quiet || v.amp.v < quiet.amp.v)) quiet = v;
      if (!old || v.born < old.born) old = v;
    }
    if (free && sounding < limit) return free;
    return quiet ?? old ?? this.voices[0];
  }

  /** detune and position of every unison copy; only worked out again when one of the settings moved */
  private layout(): void {
    const { target: t } = this;
    const width = t[K.width];
    const by = t[K.detune];
    const key = [1, 2, 3].map((i) => `${t[K[`osc${i}Unison`]]},${t[K[`osc${i}Detune`]]}`).join() + `,${width},${by}`;
    if (key === this.spread) return;
    this.spread = key;
    for (let o = 0; o < 3; o++) {
      const u = Math.max(1, Math.min(MAX_UNISON, Math.round(t[K[`osc${o + 1}Unison`]])));
      const cents = t[K[`osc${o + 1}Detune`]] * by;
      for (let i = 0; i < u; i++) {
        const x = u === 1 ? 0 : (i / (u - 1)) * 2 - 1;
        const k = o * MAX_UNISON + i;
        this.ratio[k] = Math.pow(2, (x * cents) / 1200);
        // neighbouring copies stand on opposite sides
        const pan = u === 1 ? 0 : (o === 1 ? -x : x) * width;
        const a = ((pan + 1) * Math.PI) / 4;
        this.gl[k] = (Math.cos(a) * Math.SQRT2) / Math.sqrt(u);
        this.gr[k] = (Math.sin(a) * Math.SQRT2) / Math.sqrt(u);
      }
    }
  }

  private block(l: Float32Array, r: Float32Array, at: number, n: number): void {
    const { p, target } = this;
    const dt = n / this.sr;
    const c = 1 - Math.exp(-dt / 0.006);
    const bend = this.bends[0] + this.bends[1];
    const wheel = Math.min(1, this.wheels[0] + this.wheels[1]);
    if (!this.voices.some((v) => v.on)) {
      p.set(target);
      this.bend = bend;
      this.wheel = wheel;
      return;
    }
    for (const i of SMOOTH) p[i] += (target[i] - p[i]) * c;
    this.bend += (bend - this.bend) * c;
    this.wheel += (wheel - this.wheel) * c;
    for (const v of this.voices) if (v.on) this.voice(v, l, r, at, n, dt, c);
  }

  private voice(v: Voice, l: Float32Array, r: Float32Array, at: number, n: number, dt: number, c: number): void {
    const { p, sr, L, R, M, wheel } = this;
    /* what moves the sound */
    v.age += dt;
    v.amp.step(dt, p[K.attack], p[K.decay], p[K.sustain], p[K.release], holdTime(p[K.hold]));
    v.mod.step(dt, p[K.fAttack], p[K.fDecay], p[K.fSustain], p[K.fRelease]);
    const glide = p[K.glide];
    if (v.at !== v.pitch) {
      const step = glide > 0.002 ? (Math.max(0.5, Math.abs(v.pitch - v.from)) * dt) / glide : Infinity;
      v.at = Math.abs(v.pitch - v.at) <= step ? v.pitch : v.at + Math.sign(v.pitch - v.at) * step;
    }
    let mCut = 0;
    let mPitch = 0;
    let mVol = 1;
    let mPan = 0;
    let mFm = 0;
    const wheelTo = p[K.wheelTo];
    for (let i = 0; i < 2; i++) {
      const base = K.lfo1Hz + i * LFO.length;
      const to = p[base + 3];
      if (to <= 0) continue;
      v.lfo[i] += p[base] * dt;
      if (v.lfo[i] >= 1) {
        v.lfo[i] -= Math.floor(v.lfo[i]);
        v.held[i] = v.random();
      }
      const fade = p[base + 4];
      let depth = p[base + 1];
      if (i === 0 && wheelTo === 1) depth = Math.min(1, depth + wheel);
      if (fade > 0.001 && v.age < fade) depth *= v.age / fade;
      const x = lfoValue(p[base + 2], v.lfo[i], v.held[i]);
      if (to === 1) mCut += x * depth * 4;
      else if (to === 2) mPitch += x * depth * depth * 12;
      else if (to === 3) mVol *= 1 - depth * (0.5 - 0.5 * x);
      else if (to === 4) mPan += x * depth;
      else mFm += x * depth;
    }
    if (wheel > 0.001 && wheelTo === 0) {
      v.vib = (v.vib + 5.4 * dt) % 1;
      mPitch += Math.sin(2 * Math.PI * v.vib) * wheel * 0.55;
    } else if (wheelTo === 2) mCut += wheel * 3;
    else if (wheelTo === 3) mFm += wheel * 0.8;
    v.vel += (v.velTo - v.vel) * c;

    const note = v.at + p[K.transpose] + this.bend + mPitch + p[K.pitchEnv] * v.mod.v;

    /* oscillators */
    let stereo = Math.abs(mPan) > 0.001;
    for (let i = 0; i < n; i++) {
      L[i] = 0;
      R[i] = 0;
      M[i] = 0;
    }
    const fmBase = p[K.fm] * (1 - p[K.fmEnv] + p[K.fmEnv] * v.mod.v) * (0.45 + 0.55 * v.vel);
    const fm = p[K.osc2On] ? Math.max(0, fmBase + mFm * 0.6) : 0;
    // oscillator 2 comes first: it can bend the phase of oscillator 1
    for (const o of [1, 0, 2]) {
      const k = K.osc1On + o * OSC.length;
      const level = p[k + 8];
      const modulates = o === 1 && fm > 0.0005;
      if (!p[k] || (level < 0.0005 && !modulates)) continue;
      const wave = p[k + 1];
      const u = Math.max(1, Math.min(MAX_UNISON, Math.round(p[k + 6])));
      const g = level * 0.3;
      if (wave === NOISE) {
        // the octave of a noise is its colour: every octave down halves the bandwidth
        const oct = p[k + 2] + p[k + 3] / 12;
        const a = oct >= 0 ? 1 : 1 - Math.exp((-2 * Math.PI * 12000 * Math.pow(2, oct)) / sr);
        // two copies are two noises, left and right; below 60% width they come closer, down to one in the middle
        const wide = u > 1 ? Math.min(1, p[K.width] / 0.6) : 0;
        const own = Math.sin((wide * Math.PI) / 2);
        const both = Math.sqrt(1 - own * own);
        const lift = (a < 1 ? 1 / Math.sqrt(a / (2 - a)) : 1) * 0.55;
        for (let i = 0; i < n; i++) {
          const x = v.random();
          const y = u > 1 ? x * both + v.random() * own : x;
          v.color[o * 2] += (x - v.color[o * 2]) * a;
          v.color[o * 2 + 1] += (y - v.color[o * 2 + 1]) * a;
          const s = v.color[o * 2] * lift;
          L[i] += s * g;
          R[i] += v.color[o * 2 + 1] * lift * g;
          if (modulates) M[i] = s;
        }
        if (wide > 0.001) stereo = true;
        continue;
      }
      const f = hz(note + p[k + 2] * 12 + p[k + 3] + (p[k + 4] / 100) * p[K.detune]) / sr;
      const tables = waveTables(WAVES[wave] ?? 'sine');
      const bent = o === 0 && fm > 0.0005;
      // a bent phase makes new overtones above the ones in the table, so start from a duller one
      const table = tables[tableLevel(Math.min(0.5, f * (bent ? 1 + fm * 2 : 1.02)))];
      if (u > 1 && p[K.width] > 0.001) stereo = true;
      for (let j = 0; j < u; j++) {
        const at = o * MAX_UNISON + j;
        const inc = Math.min(0.49, f * this.ratio[at]);
        let ph = v.phase[at];
        const a = this.gl[at] * g;
        const b = this.gr[at] * g;
        if (bent) {
          for (let i = 0; i < n; i++) {
            let q = ph + M[i] * fm;
            q -= Math.floor(q);
            const x = q * TABLE;
            const x0 = x | 0;
            const s = table[x0] + (table[x0 + 1] - table[x0]) * (x - x0);
            L[i] += s * a;
            R[i] += s * b;
            ph += inc;
            if (ph >= 1) ph -= 1;
          }
        } else {
          const first = modulates && j === 0;
          for (let i = 0; i < n; i++) {
            const x = ph * TABLE;
            const x0 = x | 0;
            const s = table[x0] + (table[x0 + 1] - table[x0]) * (x - x0);
            L[i] += s * a;
            R[i] += s * b;
            if (first) M[i] = s;
            ph += inc;
            if (ph >= 1) ph -= 1;
          }
        }
        v.phase[at] = ph;
      }
    }

    /* filter: a zero-delay state-variable design that stays stable however fast the cutoff moves */
    const oct = p[K.cutoff] + (p[K.keytrack] * (note - 60)) / 12 + p[K.envAmount] * 7 * v.mod.v * (0.55 + 0.45 * v.vel) + mCut;
    const fc = Math.min(sr * 0.46, Math.max(16, Math.pow(2, oct)));
    const res = Math.min(1, p[K.resonance]);
    const steep = p[K.slope] > 0;
    const g = Math.tan((Math.PI * fc) / sr);
    const k = 1.42 - 1.34 * Math.pow(res, 0.75);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const k0 = steep ? 1.3 : 0;
    const b1 = 1 / (1 + g * (g + k0));
    const b2 = g * b1;
    const b3 = g * b2;
    const type = p[K.filterType];
    const pre = 1 / (1 + res * 0.7);
    const drive = p[K.drive];
    const push = 1 + drive * 9;
    const pull = drive > 0.001 ? 1 / Math.pow(push, 0.62) : 1;
    const f = v.f;

    /* level, from where the last step ended to where this one ends */
    const vol = v.amp.v * Math.pow(v.vel, 1.7 * p[K.dynamics]) * mVol * p[K.level];
    const from = v.gain;
    v.gain = vol;
    const pan = Math.max(-1, Math.min(1, mPan));
    const pl = stereo ? Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2 : 1;
    const pr = stereo ? Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2 : 1;
    for (let ch = 0; ch < (stereo ? 2 : 1); ch++) {
      const x = ch ? R : L;
      const s = ch * 4;
      let s1 = f[s];
      let s2 = f[s + 1];
      let s3 = f[s + 2];
      let s4 = f[s + 3];
      for (let i = 0; i < n; i++) {
        let y = x[i] * pre;
        if (drive > 0.001) y = soft(y * push) * pull;
        if (steep) {
          const v3 = y - s4;
          const v1 = b1 * s3 + b2 * v3;
          const v2 = s4 + b2 * s3 + b3 * v3;
          s3 = 2 * v1 - s3;
          s4 = 2 * v2 - s4;
          y = type === 0 ? v2 : type === 1 ? k0 * v1 : y - k0 * v1 - v2;
        }
        const v3 = y - s2;
        const v1 = a1 * s1 + a2 * v3;
        const v2 = s2 + a2 * s1 + a3 * v3;
        s1 = 2 * v1 - s1;
        s2 = 2 * v2 - s2;
        x[i] = type === 0 ? v2 : type === 1 ? (0.4 + 0.6 * k) * v1 * 1.4 : y - k * v1 - v2;
      }
      f[s] = Math.abs(s1) < 1e-15 ? 0 : s1;
      f[s + 1] = Math.abs(s2) < 1e-15 ? 0 : s2;
      f[s + 2] = Math.abs(s3) < 1e-15 ? 0 : s3;
      f[s + 3] = Math.abs(s4) < 1e-15 ? 0 : s4;
      if (!stereo) for (let i = 0; i < 4; i++) f[4 + i] = f[i];
    }
    const slope = (vol - from) / n;
    const right = stereo ? R : L;
    for (let i = 0; i < n; i++) {
      const a = from + slope * (i + 1);
      l[at + i] += L[i] * a * pl;
      r[at + i] += right[i] * a * pr;
    }
  }
}
