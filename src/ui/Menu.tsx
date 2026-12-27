'use client';
import { clsx } from 'clsx';
import { Check, ChevronRight } from 'lucide-react';
import { ContextMenu, DropdownMenu } from 'radix-ui';
import type { ReactNode } from 'react';
import { byKeyboard } from './focus';
import { usePortal } from './portal';

export interface MenuItem {
  label: string;
  /** what it does, shown quietly after the label */ note?: string;
  icon?: ReactNode;
  keys?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  run?: () => void;
  items?: MenuEntry[];
}
export type MenuEntry =
  | MenuItem
  | 'sep'
  | { heading: string }
  | { swatches: readonly string[]; value: string; pick: (c: string) => void }
  | false
  | null
  | undefined;

const BOX =
  'z-60 max-h-(--radix-popper-available-height) min-w-44 overflow-y-auto rounded-md border border-line bg-raised p-1 shadow-pop animate-pop';
const ROW =
  'flex h-8 cursor-default items-center gap-2 rounded-sm px-2 text-xs outline-none select-none data-disabled:opacity-40 data-highlighted:bg-hover';

/** a menu gives the focus back to its button for people who use Tab, unless what was chosen has just opened a field to type in */
const keepField = (e: Event): void => {
  if (!byKeyboard() || document.activeElement instanceof HTMLInputElement) e.preventDefault();
};

/** dropdown and context menus share their entries and their looks */
type Kit = typeof DropdownMenu | typeof ContextMenu;
function Entries({ items, kit }: { items: MenuEntry[]; kit: Kit }) {
  const K = kit as typeof DropdownMenu;
  const container = usePortal();
  const icons = items.some((i) => i && typeof i === 'object' && 'label' in i && (i.icon || i.checked !== undefined));
  return items.map((it, i) => {
    if (!it) return null;
    if (it === 'sep') return <K.Separator key={i} className="mx-1 my-1 h-px bg-line" />;
    if ('heading' in it)
      return (
        <K.Label key={i} className="px-2 pt-1.5 pb-0.5 text-2xs text-faint">
          {it.heading}
        </K.Label>
      );
    if ('swatches' in it)
      return (
        <K.RadioGroup key={i} aria-label="สี" value={it.value} onValueChange={it.pick} className="grid grid-cols-6 gap-1 px-1.5 py-1">
          {it.swatches.map((c, k) => (
            <K.RadioItem
              key={c}
              value={c}
              aria-label={`สีที่ ${k + 1}`}
              className="flex size-6 items-center justify-center rounded-xs text-well outline-none data-highlighted:outline-2 data-highlighted:outline-offset-1 data-highlighted:outline-ink"
              style={{ background: c }}
            >
              {c === it.value && <Check size={15} strokeWidth={3} />}
            </K.RadioItem>
          ))}
        </K.RadioGroup>
      );
    const body = (
      <>
        {icons && (
          <span className="flex w-4 shrink-0 justify-center text-dim">
            {it.checked ? <Check size={15} className="text-accent" /> : it.icon}
          </span>
        )}
        <span className="flex-1 truncate pr-4">
          {it.label}
          {it.note && <span className="ml-2 text-2xs text-dim">{it.note}</span>}
        </span>
        {it.keys && <span className="text-2xs text-faint">{it.keys}</span>}
      </>
    );
    const tone = it.danger ? 'text-rec-high' : 'text-ink';
    if (it.items)
      return (
        <K.Sub key={i}>
          <K.SubTrigger disabled={it.disabled} className={clsx(ROW, tone, 'data-[state=open]:bg-hover')}>
            {body}
            <ChevronRight size={14} className="text-faint" />
          </K.SubTrigger>
          <K.Portal container={container}>
            <K.SubContent className={BOX} sideOffset={4} collisionPadding={8}>
              <Entries items={it.items} kit={kit} />
            </K.SubContent>
          </K.Portal>
        </K.Sub>
      );
    if (it.checked !== undefined)
      return (
        <K.CheckboxItem key={i} checked={it.checked} disabled={it.disabled} onSelect={it.run} className={clsx(ROW, tone)}>
          {body}
        </K.CheckboxItem>
      );
    return (
      <K.Item key={i} disabled={it.disabled} onSelect={it.run} className={clsx(ROW, tone)}>
        {body}
      </K.Item>
    );
  });
}

export function Menu({
  items,
  children,
  align = 'start',
  side = 'bottom',
  onOpenChange,
}: {
  items: MenuEntry[] | (() => MenuEntry[]);
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom' | 'left' | 'right';
  onOpenChange?: (o: boolean) => void;
}) {
  const container = usePortal();
  return (
    <DropdownMenu.Root modal={false} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal container={container}>
        <DropdownMenu.Content align={align} side={side} sideOffset={5} collisionPadding={8} className={BOX} onCloseAutoFocus={keepField}>
          <Lazy items={items} kit={DropdownMenu} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
/** `items` runs when the menu opens, so it can look at what was clicked */
export function RightClick({ items, children, disabled }: { items: () => MenuEntry[]; children: ReactNode; disabled?: boolean }) {
  const container = usePortal();
  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger asChild disabled={disabled}>
        {children}
      </ContextMenu.Trigger>
      <ContextMenu.Portal container={container}>
        <ContextMenu.Content collisionPadding={8} className={BOX} onCloseAutoFocus={keepField}>
          <Lazy items={items} kit={ContextMenu} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
const Lazy = ({ items, kit }: { items: MenuEntry[] | (() => MenuEntry[]); kit: Kit }) => (
  <Entries items={typeof items === 'function' ? items() : items} kit={kit} />
);
