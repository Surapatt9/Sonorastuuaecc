import '@fontsource-variable/anuphan/index.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'SONORA STUDIO',
  description: 'สตูดิโอทำเพลงบนเว็บ สร้างบีต อัดเสียงร้อง เล่นเครื่องดนตรี มิกซ์ ทำ Mastering และส่งออกเป็น WAV, MP3 หรือ FLAC โดยไม่ต้องติดตั้งโปรแกรม',
  icons: { icon: 'icon.svg' },
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#18191b',
  interactiveWidget: 'resizes-content',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
