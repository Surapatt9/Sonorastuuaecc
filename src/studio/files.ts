import { zipSync } from 'fflate';

interface ArtifactDownloads {
  save(o: { filename: string; data: Blob | string }): Promise<unknown>;
}
interface ArtifactHost {
  use(name: string): Promise<unknown>;
}
const host = (): ArtifactHost | null => {
  const c = (globalThis as unknown as { claude?: ArtifactHost }).claude;
  return typeof c?.use === 'function' ? c : null;
};

type SaveFailure = 'declined' | 'busy' | 'large' | 'blocked' | 'failed';
export type SaveResult = { ok: true; name: string } | { ok: false; reason: SaveFailure };

/** the codes of the download service; everything it does not name is worth another try */
const FAILURES: Record<string, SaveFailure> = {
  declined: 'declined',
  rate_limited: 'busy',
  too_large: 'large',
  host_unavailable: 'blocked',
  extension_not_enabled: 'blocked',
  unavailable: 'blocked',
  not_granted: 'blocked',
  capability_disabled: 'blocked',
  capability_removed: 'blocked',
};
const PROBLEMS: Record<SaveFailure, string | null> = {
  declined: null,
  busy: 'ดาวน์โหลดถี่เกินไป รอสักครู่แล้วลองใหม่',
  large: 'ไฟล์ใหญ่เกินกว่าที่บันทึกได้ที่นี่ ลองส่งออกเป็น MP3 หรือเลือกช่วงให้สั้นลง',
  blocked: 'ที่นี่บันทึกไฟล์ลงเครื่องไม่ได้ เปิดหน้านี้ในเบราว์เซอร์บนคอมพิวเตอร์โดยลงชื่อเข้าใช้ Claude แล้วลองอีกครั้ง',
  failed: 'บันทึกไฟล์ไม่สำเร็จ ลองอีกครั้ง',
};
/** what to tell somebody whose file was not saved; nothing when they said no themselves */
export const saveProblem = (r: SaveResult): string | null => (r.ok ? null : PROBLEMS[r.reason]);

/** characters that some file system refuses are replaced */
export const safeName = (s: string): string =>
  s
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'sonora';

/**
 * Inside a claude.ai artifact files go through its download service, which takes MP3 as it is and WAV, FLAC, MIDI and projects in a zip.
 * The name of that zip, or null where the file is saved as it is. The WAV, the notes and the project of one song keep different names.
 */
export const zipFor = (name: string): string | null =>
  host() && /\.(wav|flac|mid|sonora)$/i.test(name)
    ? name.replace(/\.([^.]+)$/, (_, kind: string) => ` ${kind === 'mid' ? 'MIDI' : kind.toUpperCase()}.zip`)
    : null;

let downloads: Promise<ArtifactDownloads | null> | null = null;
const service = (): Promise<ArtifactDownloads | null> => {
  downloads ??= (host()?.use('downloads') ?? Promise.resolve(null)).then(
    (d) => d as ArtifactDownloads | null,
    () => null,
  );
  return downloads;
};

/** hand a finished file to the user */
export async function saveFile(blob: Blob, name: string): Promise<SaveResult> {
  if (host()) {
    const d = await service();
    // the frame around an artifact ignores ordinary downloads without a word
    if (!d) return { ok: false, reason: 'blocked' };
    const packed = zipFor(name);
    const data = packed
      ? new Blob([zipSync({ [name]: [new Uint8Array(await blob.arrayBuffer()), { level: 0 }] }) as Uint8Array<ArrayBuffer>], {
          type: 'application/zip',
        })
      : blob;
    const filename = packed ?? name;
    try {
      await d.save({ filename, data });
      return { ok: true, name: filename };
    } catch (e) {
      return { ok: false, reason: FAILURES[(e as { code?: string }).code ?? ''] ?? 'failed' };
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { ok: true, name };
}

export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((ok) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.multiple = multiple;
    i.onchange = () => ok([...(i.files ?? [])]);
    i.oncancel = () => ok([]);
    i.click();
  });
}
