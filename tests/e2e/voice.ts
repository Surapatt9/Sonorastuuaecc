import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** what the fake microphone "sings": four notes with overtones and vibrato, a short breath after each */
export const SUNG = [220, 261.63, 329.63, 293.66];
export const NOTE_SECONDS = 0.8;
export const BREATH_SECONDS = 0.2;

export function voiceFile(): string {
  const file = join(tmpdir(), 'sonora-e2e-voice-1.wav');
  if (!existsSync(file)) writeFileSync(file, wav());
  return file;
}
function wav(rate = 48000): Buffer {
  const n = Math.round(SUNG.length * (NOTE_SECONDS + BREATH_SECONDS) * rate);
  const out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + n * 2, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(n * 2, 40);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const k = Math.floor(t / (NOTE_SECONDS + BREATH_SECONDS));
    const x = t - k * (NOTE_SECONDS + BREATH_SECONDS);
    phase += (SUNG[k] * (1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * t)) * 2 * Math.PI) / rate;
    const env = x > NOTE_SECONDS ? 0 : Math.min(1, x / 0.03, (NOTE_SECONDS - x) / 0.08);
    out.writeInt16LE(
      Math.round(
        (32767 * 0.32 * env * (Math.sin(phase) + 0.45 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase) + 0.12 * Math.sin(4 * phase))) /
          1.4,
      ),
      44 + i * 2,
    );
  }
  return out;
}
