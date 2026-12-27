'use client';
import dynamic from 'next/dynamic';
import { Splash } from '@/views/Splash';

// Everything here needs the browser (audio, storage, canvas), so nothing is rendered ahead of time.
const App = dynamic(() => import('@/views/App'), { ssr: false, loading: Splash });

export default function Page() {
  return (
    <>
      <noscript>
        <p style={{ padding: 24 }}>SONORA STUDIO ต้องใช้ JavaScript เปิด JavaScript ในการตั้งค่าเบราว์เซอร์แล้วโหลดหน้านี้ใหม่</p>
      </noscript>
      <App />
    </>
  );
}
