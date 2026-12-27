export type BitDepth = 16 | 24 | 32;

/** RIFF/WAVE writer. 32 means IEEE float; 16 and 24 are integer PCM, 16 with triangular dither by default. */
export function encodeWav(channels: Float32Array[], sampleRate: number, bits: BitDepth, dither = bits === 16): ArrayBuffer {
  const ch = channels.length;
  const frames = channels[0]?.length ?? 0;
  const bytes = bits / 8;
  const float = bits === 32;
  const fmt = float ? 18 : 16;
  const fact = float ? 12 : 0;
  const data = frames * ch * bytes;
  const pad = data & 1;
  const header = 12 + 8 + fmt + fact + 8;
  const buf = new ArrayBuffer(header + data + pad);
  const v = new DataView(buf);
  let o = 0;
  const str = (s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o++, s.charCodeAt(i));
  };
  const u32 = (x: number) => {
    v.setUint32(o, x, true);
    o += 4;
  };
  const u16 = (x: number) => {
    v.setUint16(o, x, true);
    o += 2;
  };
  str('RIFF');
  u32(header - 8 + data + pad);
  str('WAVE');
  str('fmt ');
  u32(fmt);
  u16(float ? 3 : 1);
  u16(ch);
  u32(sampleRate);
  u32(sampleRate * ch * bytes);
  u16(ch * bytes);
  u16(bits);
  if (float) {
    u16(0);
    str('fact');
    u32(4);
    u32(frames);
  }
  str('data');
  u32(data);

  if (bits === 16) {
    const out = new Int16Array(buf, o, frames * ch);
    let seed = 0x2545f491;
    const rnd = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };
    for (let c = 0; c < ch; c++) {
      const src = channels[c];
      for (let i = 0, k = c; i < frames; i++, k += ch) {
        const x = src[i] * 32767 + (dither && src[i] !== 0 ? rnd() - rnd() : 0);
        out[k] = x > 32767 ? 32767 : x < -32768 ? -32768 : Math.round(x);
      }
    }
  } else if (bits === 24) {
    const out = new Uint8Array(buf, o, frames * ch * 3);
    for (let c = 0; c < ch; c++) {
      const src = channels[c];
      for (let i = 0, k = c * 3; i < frames; i++, k += ch * 3) {
        const x = src[i];
        const s = Math.round((x > 1 ? 1 : x < -1 ? -1 : x) * 8388607);
        out[k] = s & 255;
        out[k + 1] = (s >> 8) & 255;
        out[k + 2] = (s >> 16) & 255;
      }
    }
  } else {
    for (let c = 0; c < ch; c++) {
      const src = channels[c];
      for (let i = 0; i < frames; i++) v.setFloat32(o + (i * ch + c) * 4, src[i], true);
    }
  }
  return buf;
}

export interface WavInfo {
  format: number;
  channels: number;
  sampleRate: number;
  bits: number;
  frames: number;
}

export function readWavInfo(buf: ArrayBuffer): WavInfo | null {
  const v = new DataView(buf);
  const tag = (p: number) => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
  if (buf.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let p = 12;
  let info: WavInfo | null = null;
  while (p + 8 <= buf.byteLength) {
    const id = tag(p);
    const size = v.getUint32(p + 4, true);
    if (id === 'fmt ')
      info = {
        format: v.getUint16(p + 8, true),
        channels: v.getUint16(p + 10, true),
        sampleRate: v.getUint32(p + 12, true),
        bits: v.getUint16(p + 22, true),
        frames: 0,
      };
    if (id === 'data' && info) {
      info.frames = size / (info.channels * (info.bits / 8));
      return info;
    }
    p += 8 + size + (size & 1);
  }
  return info;
}
