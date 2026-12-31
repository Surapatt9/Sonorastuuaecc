/**
 * FLAC writer (RFC 9639): lossless, about half the size of a WAV file. Frames of 4096 samples, fixed and linear
 * prediction, stereo decorrelation and partitioned Rice codes; the checksum of the audio is written into the header, so
 * every player can tell whether the file arrived intact.
 */
const BLOCK = 4096;
const MAX_ORDER = 8;
/** bits of a prediction coefficient */
const PRECISION = 14;

class Bits {
  private buf = new Uint8Array(1 << 16);
  private view = new DataView(this.buf.buffer);
  private pos = 0;
  private acc = 0;
  private free = 32;

  private room(n: number): void {
    if (this.pos + n <= this.buf.length) return;
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.pos + n));
    b.set(this.buf);
    this.buf = b;
    this.view = new DataView(b.buffer);
  }
  /** the lowest `n` bits of `v`, 1 to 32 */
  put(v: number, n: number): void {
    if (n < 32) v &= (1 << n) - 1;
    if (n < this.free) {
      this.free -= n;
      this.acc |= v << this.free;
      return;
    }
    const over = n - this.free;
    this.acc |= over ? v >>> over : v;
    this.room(4);
    this.view.setUint32(this.pos, this.acc >>> 0);
    this.pos += 4;
    this.free = 32 - over;
    this.acc = over ? v << this.free : 0;
  }
  zeros(n: number): void {
    for (; n >= 24; n -= 24) this.put(0, 24);
    if (n) this.put(0, n);
  }
  /** to the next whole byte */
  align(): void {
    const used = (32 - this.free) & 7;
    if (used) this.put(0, 8 - used);
  }
  /** only between whole bytes */
  bytes(): Uint8Array {
    const n = (32 - this.free) >> 3;
    this.room(4);
    this.view.setUint32(this.pos, this.acc >>> 0);
    return this.buf.subarray(0, this.pos + n);
  }
  reset(): void {
    this.pos = 0;
    this.acc = 0;
    this.free = 32;
  }
}

const table = (bits: number, poly: number): Uint16Array =>
  Uint16Array.from({ length: 256 }, (_, i) => {
    const top = 1 << (bits - 1);
    let c = i << (bits - 8);
    for (let k = 0; k < 8; k++) c = c & top ? (c << 1) ^ poly : c << 1;
    return c & (2 * top - 1);
  });
const CRC8 = table(8, 0x07);
const CRC16 = table(16, 0x8005);
const crc8 = (b: Uint8Array): number => b.reduce((c, x) => CRC8[c ^ x], 0);
function crc16(b: Uint8Array): number {
  let c = 0;
  for (let i = 0; i < b.length; i++) c = ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ b[i]];
  return c;
}

/** MD5 of a stream */
class Md5 {
  private readonly s = Uint32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476);
  private readonly tail = new Uint8Array(64);
  private readonly w = new Uint32Array(16);
  private filled = 0;
  private total = 0;
  private static readonly K = Uint32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296));
  private static readonly R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

  push(b: Uint8Array): void {
    this.total += b.length;
    let i = 0;
    if (this.filled) {
      i = Math.min(b.length, 64 - this.filled);
      this.tail.set(b.subarray(0, i), this.filled);
      this.filled += i;
      if (this.filled < 64) return;
      this.block(this.tail, 0);
      this.filled = 0;
    }
    for (; i + 64 <= b.length; i += 64) this.block(b, i);
    this.tail.set(b.subarray(i));
    this.filled = b.length - i;
  }
  private block(b: Uint8Array, o: number): void {
    const { s, w } = this;
    const { K, R } = Md5;
    for (let i = 0; i < 16; i++, o += 4) w[i] = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
    let a = s[0] | 0;
    let x = s[1] | 0;
    let c = s[2] | 0;
    let d = s[3] | 0;
    for (let i = 0; i < 64; i++) {
      const q = i >> 4;
      const f = q === 0 ? (x & c) | (~x & d) : q === 1 ? (d & x) | (~d & c) : q === 2 ? x ^ c ^ d : c ^ (x | ~d);
      const g = q === 0 ? i : q === 1 ? (5 * i + 1) & 15 : q === 2 ? (3 * i + 5) & 15 : (7 * i) & 15;
      const t = (a + f + K[i] + w[g]) | 0;
      const r = R[q * 4 + (i & 3)];
      a = d;
      d = c;
      c = x;
      x = (x + ((t << r) | (t >>> (32 - r)))) | 0;
    }
    s[0] += a;
    s[1] += x;
    s[2] += c;
    s[3] += d;
  }
  end(): Uint8Array {
    const bits = this.total * 8;
    const pad = new Uint8Array((this.filled < 56 ? 56 : 120) - this.filled + 8);
    pad[0] = 0x80;
    const v = new DataView(pad.buffer);
    v.setUint32(pad.length - 8, bits >>> 0, true);
    v.setUint32(pad.length - 4, Math.floor(bits / 4294967296), true);
    this.push(pad);
    const out = new Uint8Array(16);
    this.s.forEach((x, i) => new DataView(out.buffer).setUint32(i * 4, x, true));
    return out;
  }
}

/** how the samples of one channel in one frame are written */
interface Plan {
  kind: 'constant' | 'verbatim' | 'fixed' | 'lpc';
  order: number;
  coefs: number[];
  shift: number;
  /** sizes of the Rice parameters, one for each partition */
  rice: number[];
  parts: number;
  bits: number;
  residual: Int32Array;
}

/** the best Rice parameters, and the bits they need */
function rice(res: Int32Array, n: number, order: number): { parts: number; rice: number[]; bits: number } {
  let most = 0;
  while (most < 6 && (n >> (most + 1)) << (most + 1) === n && n >> (most + 1) > order) most++;
  // sums of the finest partitions; coarser ones are added up from them
  let count = 1 << most;
  let sums = new Array<number>(count).fill(0);
  const size = n >> most;
  for (let p = 0, i = order; p < count; p++) {
    const end = (p + 1) * size;
    let sum = 0;
    for (; i < end; i++) {
      const v = res[i];
      sum += v < 0 ? -2 * v - 1 : 2 * v;
    }
    sums[p] = sum;
  }
  let best: { parts: number; rice: number[]; bits: number } | null = null;
  for (let parts = most; ; parts--) {
    const each = n >> parts;
    let bits = 6;
    const params = sums.map((sum, p) => {
      const len = p ? each : each - order;
      let k = 0;
      if (len > 0) while (k < 30 && len * 2 ** (k + 1) < sum) k++;
      bits += 5 + len * (k + 1) + Math.floor(sum / 2 ** k);
      return k;
    });
    if (!best || bits < best.bits) best = { parts, rice: params, bits };
    if (!parts) break;
    count >>= 1;
    sums = Array.from({ length: count }, (_, p) => sums[2 * p] + sums[2 * p + 1]);
  }
  return best!;
}

const WINDOW = new Map<number, Float64Array>();
function windowOf(n: number): Float64Array {
  let w = WINDOW.get(n);
  if (!w) WINDOW.set(n, (w = Float64Array.from({ length: n }, (_, i) => 1 - ((2 * i + 1) / n - 1) ** 2)));
  return w;
}

/** coefficients that predict a sample from those before it (Levinson and Durbin) */
function predictor(x: Int32Array, n: number): { order: number; coefs: number[]; shift: number } | null {
  if (n < 64) return null;
  const w = windowOf(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) y[i] = x[i] * w[i];
  const r = new Float64Array(MAX_ORDER + 1);
  for (let k = 0; k <= MAX_ORDER; k++) {
    let sum = 0;
    for (let i = k; i < n; i++) sum += y[i] * y[i - k];
    r[k] = sum;
  }
  if (!(r[0] > 0)) return null;
  let err = r[0];
  let a: number[] = [];
  let best = { order: 0, a, cost: Infinity };
  for (let i = 0; i < MAX_ORDER; i++) {
    let k = r[i + 1];
    for (let j = 0; j < i; j++) k -= a[j] * r[i - j];
    k /= err;
    a = [...a.map((v, j) => v - k * a[i - 1 - j]), k];
    err *= 1 - k * k;
    if (!(err > 0)) break;
    const cost = 0.5 * Math.log2(err / n) * n + (i + 1) * (PRECISION + 24);
    if (cost < best.cost) best = { order: i + 1, a, cost };
  }
  if (!best.order) return null;
  const top = Math.max(...best.a.map(Math.abs));
  const shift = Math.max(0, Math.min(15, PRECISION - 2 - Math.floor(Math.log2(top))));
  const limit = 2 ** (PRECISION - 1);
  let carry = 0;
  const coefs = best.a.map((v) => {
    const exact = v * 2 ** shift + carry;
    const q = Math.max(-limit, Math.min(limit - 1, Math.round(exact)));
    carry = exact - q;
    return q;
  });
  return { order: best.order, coefs, shift };
}

function plan(x: Int32Array, n: number, bps: number): Plan {
  const none = { coefs: [], shift: 0, rice: [], parts: 0, residual: x };
  let same = true;
  for (let i = 1; i < n && same; i++) same = x[i] === x[0];
  if (same) return { kind: 'constant', order: 0, bits: 8 + bps, ...none };
  let best: Plan = { kind: 'verbatim', order: 0, bits: 8 + n * bps, ...none };
  // fixed predictors: each order is the difference of the one before
  const top = Math.min(4, n - 1);
  let e = x;
  let low = { order: 0, sum: Infinity, res: x };
  for (let order = 0; order <= top; order++) {
    if (order) {
      const next = new Int32Array(n);
      for (let i = order; i < n; i++) next[i] = e[i] - e[i - 1];
      e = next;
    }
    let sum = 0;
    for (let i = top; i < n; i++) sum += Math.abs(e[i]);
    if (sum < low.sum) low = { order, sum, res: e };
  }
  const f = rice(low.res, n, low.order);
  const fixed = 8 + low.order * bps + f.bits;
  if (fixed < best.bits)
    best = { kind: 'fixed', order: low.order, coefs: [], shift: 0, rice: f.rice, parts: f.parts, bits: fixed, residual: low.res };
  const p = predictor(x, n);
  if (p) {
    const res = new Int32Array(n);
    const { order, coefs } = p;
    const unit = 2 ** p.shift;
    let fits = true;
    for (let i = order; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < order; j++) sum += coefs[j] * x[i - 1 - j];
      const v = x[i] - Math.floor(sum / unit);
      if (v > 1073741823 || v < -1073741823) {
        fits = false;
        break;
      }
      res[i] = v;
    }
    if (fits) {
      const q = rice(res, n, order);
      const bits = 8 + order * bps + 9 + order * PRECISION + q.bits;
      if (bits < best.bits) best = { kind: 'lpc', order, coefs, shift: p.shift, rice: q.rice, parts: q.parts, bits, residual: res };
    }
  }
  return best;
}

function write(o: Bits, x: Int32Array, n: number, bps: number, p: Plan): void {
  const type = p.kind === 'constant' ? 0 : p.kind === 'verbatim' ? 1 : p.kind === 'fixed' ? 8 + p.order : 31 + p.order;
  o.put(type << 1, 8);
  if (p.kind === 'constant') {
    o.put(x[0], bps);
    return;
  }
  if (p.kind === 'verbatim') {
    for (let i = 0; i < n; i++) o.put(x[i], bps);
    return;
  }
  for (let i = 0; i < p.order; i++) o.put(x[i], bps);
  if (p.kind === 'lpc') {
    o.put(PRECISION - 1, 4);
    o.put(p.shift, 5);
    for (const c of p.coefs) o.put(c, PRECISION);
  }
  // parameters of five bits, which is enough for 24-bit audio
  o.put(1, 2);
  o.put(p.parts, 4);
  const each = n >> p.parts;
  let i = p.order;
  p.rice.forEach((k, q) => {
    o.put(k, 5);
    const end = (q + 1) * each;
    for (; i < end; i++) {
      const v = p.residual[i];
      const u = v < 0 ? -2 * v - 1 : 2 * v;
      const high = Math.floor(u / 2 ** k);
      if (high + 1 + k <= 31) o.put(2 ** k + (k ? u % 2 ** k : 0), high + 1 + k);
      else {
        o.zeros(high);
        o.put(1, 1);
        if (k) o.put(u % 2 ** k, k);
      }
    }
  });
}

/** number of a frame, written like a character in UTF-8 */
function coded(n: number): number[] {
  if (n < 0x80) return [n];
  const out: number[] = [];
  let lead = 0x3f;
  let v = n;
  do {
    out.unshift(0x80 | (v & 0x3f));
    v = Math.floor(v / 64);
    lead >>= 1;
  } while (v > lead);
  return [((0xfe << Math.floor(Math.log2(lead + 1))) & 0xff) | v, ...out];
}

export interface FlacTags {
  [name: string]: string | undefined;
}

export function encodeFlac(
  channels: Float32Array[],
  sampleRate: number,
  bits: 16 | 24,
  tags: FlacTags = {},
  progress: (f: number) => void = () => {},
): ArrayBuffer {
  const total = channels[0]?.length ?? 0;
  const ch = Math.min(2, channels.length);
  const scale = bits === 16 ? 32767 : 8388607;
  const low = bits === 16 ? -32768 : -8388608;
  let seed = 0x2545f491;
  const rnd = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const text = new TextEncoder();
  const comments = Object.entries(tags).flatMap(([k, v]) => (v ? [text.encode(`${k}=${v}`)] : []));
  const vendor = text.encode('SONORA STUDIO');
  const size = 8 + vendor.length + comments.reduce((n, c) => n + 4 + c.length, 0);
  const head = new Uint8Array(4 + 4 + 34 + 4 + size);
  head.set([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 34]);

  const md5 = new Md5();
  const raw = new Uint8Array(BLOCK * ch * (bits / 8));
  const parts: Uint8Array[] = [];
  const x = Array.from({ length: ch }, () => new Int32Array(BLOCK));
  const mid = new Int32Array(BLOCK);
  const side = new Int32Array(BLOCK);
  const o = new Bits();
  let smallest = Infinity;
  let largest = 0;
  for (let at = 0, frame = 0; at < total; at += BLOCK, frame++) {
    const n = Math.min(BLOCK, total - at);
    for (let c = 0; c < ch; c++) {
      const src = channels[c];
      const dst = x[c];
      for (let i = 0; i < n; i++) {
        const s = src[at + i];
        const v = Math.round(s * scale + (bits === 16 && s !== 0 ? rnd() - rnd() : 0));
        dst[i] = v > scale ? scale : v < low ? low : v;
      }
    }
    for (let i = 0, k = 0; i < n; i++)
      for (let c = 0; c < ch; c++) {
        const v = x[c][i];
        raw[k++] = v;
        raw[k++] = v >> 8;
        if (bits === 24) raw[k++] = v >> 16;
      }
    md5.push(raw.subarray(0, n * ch * (bits / 8)));

    // left and right, or the difference of both together with one of them or with their mean
    let mode = ch - 1;
    let list: [Int32Array, number, Plan][];
    if (ch === 2) {
      for (let i = 0; i < n; i++) {
        const a = x[0][i];
        const b = x[1][i];
        mid[i] = (a + b) >> 1;
        side[i] = a - b;
      }
      const L: [Int32Array, number, Plan] = [x[0], bits, plan(x[0], n, bits)];
      const R: [Int32Array, number, Plan] = [x[1], bits, plan(x[1], n, bits)];
      const M: [Int32Array, number, Plan] = [mid, bits, plan(mid, n, bits)];
      const S: [Int32Array, number, Plan] = [side, bits + 1, plan(side, n, bits + 1)];
      const ways: [number, [Int32Array, number, Plan][]][] = [
        [1, [L, R]],
        [8, [L, S]],
        [9, [S, R]],
        [10, [M, S]],
      ];
      ways.sort((a, b) => a[1][0][2].bits + a[1][1][2].bits - b[1][0][2].bits - b[1][1][2].bits);
      [mode, list] = ways[0];
    } else list = [[x[0], bits, plan(x[0], n, bits)]];

    o.reset();
    o.put(0xfff8, 16);
    o.put(n === BLOCK ? 12 : 7, 4);
    o.put(0, 4);
    o.put(mode, 4);
    o.put(bits === 16 ? 4 : 6, 3);
    o.put(0, 1);
    for (const b of coded(frame)) o.put(b, 8);
    if (n !== BLOCK) o.put(n - 1, 16);
    o.put(crc8(o.bytes()), 8);
    for (const [d, bps, p] of list) write(o, d, n, bps, p);
    o.align();
    o.put(crc16(o.bytes()), 16);
    const f = o.bytes().slice();
    parts.push(f);
    smallest = Math.min(smallest, f.length);
    largest = Math.max(largest, f.length);
    if (frame % 64 === 0) progress(at / total);
  }

  const v = new DataView(head.buffer);
  v.setUint16(8, BLOCK);
  v.setUint16(10, BLOCK);
  v.setUint32(12, (Number.isFinite(smallest) ? smallest : 0) << 8);
  v.setUint8(15, largest >> 16);
  v.setUint16(16, largest & 0xffff);
  // 20 bits of sample rate, 3 of channels, 5 of bits per sample, 36 of length
  v.setUint32(18, ((sampleRate << 12) | ((ch - 1) << 9) | ((bits - 1) << 4) | Math.floor(total / 4294967296)) >>> 0);
  v.setUint32(22, total >>> 0);
  head.set(md5.end(), 26);
  let p = 42;
  v.setUint32(p, 0x84000000 | size);
  p += 4;
  const string = (b: Uint8Array): void => {
    v.setUint32(p, b.length, true);
    head.set(b, p + 4);
    p += 4 + b.length;
  };
  string(vendor);
  v.setUint32(p, comments.length, true);
  p += 4;
  comments.forEach(string);

  const out = new Uint8Array(parts.reduce((n, f) => n + f.length, head.length));
  out.set(head);
  let q = head.length;
  for (const f of parts) {
    out.set(f, q);
    q += f.length;
  }
  progress(1);
  return out.buffer;
}
