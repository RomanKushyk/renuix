import { GripVertical } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { type ComponentProps, useRef, useState } from 'react';
import { useT } from '../i18n/use-t';
import { CONTROL, type Native, native } from './button';
import { Icon } from './icon';
import { MENU, MENU_ROW } from './menu';

/** Where the menu can send a thing among those it stands with. */
export type To = 'top' | 'up' | 'down' | 'bottom';

/** Radix opens its menu when the pointer goes down, and then no drag could begin. */
const Handle = (props: Native) => (
  <button
    {...native(props)}
    onPointerDown={undefined}
    className={`${CONTROL} min-h-[44px] min-w-[44px] cursor-grab rounded-[11px] text-ink hover:bg-ink/8`}
  >
    <Icon of={GripVertical} size={18} />
  </button>
);

/** Drags the thing it is on, and pressed opens the same moves as a menu
 *  [Forms and organising, Reordering]. */
export function Grip({
  name,
  moves,
  onMove,
  ref,
  'data-show': show,
}: {
  name: string;
  /** What can happen to it. */
  moves: readonly To[];
  onMove: (to: To) => void;
  ref?: ComponentProps<'button'>['ref'];
  'data-show'?: 'hover' | 'active' | 'focus-visible';
}) {
  const t = useT();
  const [isOpen, setOpen] = useState(false);
  const opener = useRef<HTMLSpanElement>(null);
  return (
    <DropdownMenu.Root open={isOpen} onOpenChange={setOpen}>
      <span ref={opener} className="inline-flex">
        <DropdownMenu.Trigger asChild>
          <Handle
            ref={ref}
            aria-label={t.order.grip(name)}
            data-show={show}
            onClick={() => setOpen(true)}
          />
        </DropdownMenu.Trigger>
      </span>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={16}
          className={`${MENU} max-h-(--radix-dropdown-menu-content-available-height) max-w-(--radix-dropdown-menu-content-available-width) min-w-[min(13rem,var(--radix-dropdown-menu-content-available-width))]`}
          // The order brings what moved into sight, and while it slides the grip is not where it will be.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.querySelector('button')?.focus({ preventScroll: true });
          }}
        >
          {moves.map((to) => (
            <DropdownMenu.Item key={to} className={MENU_ROW} onSelect={() => onMove(to)}>
              {t.order[to]}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
