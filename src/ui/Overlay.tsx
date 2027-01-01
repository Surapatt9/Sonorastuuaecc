'use client';
import { clsx } from 'clsx';
import { X } from 'lucide-react';
import { Dialog, Popover } from 'radix-ui';
import type { ReactNode } from 'react';
import { IconButton } from './Button';
import { isSmall, usePortal } from './portal';

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
  top,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
  /** at the top of a phone, where the keyboard on the screen leaves it in view */ top?: boolean;
  footer?: ReactNode;
}) {
  const container = usePortal();
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-well/70" />
        <Dialog.Content
          aria-describedby={undefined}
          onInteractOutside={(e) => {
            // a message lies on top of everything: its button is no press beside the dialog
            if ((e.target as HTMLElement | null)?.closest('[data-toast]')) e.preventDefault();
          }}
          className={clsx(
            'fixed z-50 flex flex-col border-line bg-panel shadow-pop max-sm:inset-x-0 max-sm:max-h-[92dvh] sm:top-1/2 sm:left-1/2 sm:max-h-[86dvh] sm:w-[calc(100vw-2rem)] sm:-translate-1/2 sm:rounded-lg sm:border',
            top
              ? 'max-sm:top-0 max-sm:rounded-b-lg max-sm:border-b'
              : 'max-sm:bottom-0 max-sm:animate-sheet max-sm:rounded-t-lg max-sm:border-t',
            wide ? 'sm:max-w-3xl' : 'sm:max-w-md',
          )}
        >
          <header className="flex shrink-0 items-center justify-between gap-3 py-2.5 pr-2.5 pl-5">
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label="ปิด">
                <X size={18} />
              </IconButton>
            </Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
          {footer && (
            <footer className="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {footer}
            </footer>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Pop({
  trigger,
  children,
  align = 'center',
  side = 'bottom',
  className,
  open,
  onOpenChange,
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
  open?: boolean;
  onOpenChange?: (o: boolean) => void;
}) {
  const container = usePortal();
  const beside = side === 'left' || side === 'right';
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal container={container}>
        <Popover.Content
          align={align}
          side={beside && isSmall(container) ? 'bottom' : side}
          sideOffset={6}
          collisionPadding={8}
          className={clsx(
            'z-60 max-h-(--radix-popper-available-height) max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border border-line bg-raised p-3 shadow-pop outline-none animate-pop',
            className,
          )}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
export const PopClose = Popover.Close;
