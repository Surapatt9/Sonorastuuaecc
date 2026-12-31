'use client';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { dismiss, useToasts, type Toast } from '@/store/toasts';
import { IconButton } from './Button';

const ICON: Record<Toast['kind'], React.ReactNode> = {
  info: <Info size={18} className="text-dim" />,
  success: <CircleCheck size={18} className="text-accent" />,
  warning: <TriangleAlert size={18} className="text-warn" />,
  error: <CircleAlert size={18} className="text-rec-high" />,
};
export function Toasts() {
  const items = useToasts((s) => s.items);
  return (
    <div
      role="region"
      aria-label="การแจ้งเตือน"
      // each message speaks for itself; the attribute keeps them all within reach while a dialog is open
      aria-live="off"
      className="pointer-events-none fixed inset-x-3 top-14 z-90 flex flex-col items-end gap-2 sm:left-auto sm:w-96"
    >
      {items.map((t) => (
        <div
          key={t.id}
          role={t.kind === 'error' ? 'alert' : 'status'}
          data-toast
          className="pointer-events-auto flex w-full animate-pop items-start gap-2.5 rounded-md border border-line bg-raised py-2.5 pr-1.5 pl-3 text-xs shadow-pop"
        >
          <span className="mt-px shrink-0">{ICON[t.kind]}</span>
          <div className="min-w-0 flex-1 pt-px">
            <p className="text-pretty wrap-break-word">{t.text}</p>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.run();
                  dismiss(t.id);
                }}
                className="mt-1 font-semibold text-accent hover:text-accent-high"
              >
                {t.action.label}
              </button>
            )}
          </div>
          <IconButton label="ปิดข้อความ" size={26} onClick={() => dismiss(t.id)}>
            <X size={15} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
