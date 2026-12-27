import { Logo } from '@/ui/icons';

export function Splash() {
  return (
    <div role="status" aria-label="กำลังเปิด SONORA STUDIO" className="flex h-dvh items-center justify-center bg-base text-accent">
      <Logo size={44} className="animate-pulse" />
    </div>
  );
}
