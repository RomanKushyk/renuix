import { layout } from '@renuix/theme';
import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useT } from '../i18n/use-t';
import { IconButton } from './button';
import { addModal, useOpenModals } from './open-modals';

const DOCKED = `(width >= ${layout.dockedFrom / 16}rem)`;
const subscribe = (changed: () => void) => {
  const query = window.matchMedia(DOCKED);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};
const useDocked = () => useSyncExternalStore(subscribe, () => window.matchMedia(DOCKED).matches);

// Safari does not focus a link or a button that is pressed, so the last press is kept until focus moves.
// Heard here and not in an effect: a sheet with a new `key` mounts during the press that opens it.
let pressed: Element | null = null;
document.addEventListener(
  'click',
  ({ target }) => {
    pressed = target instanceof Element ? target.closest('a, button') : null;
  },
  { capture: true },
);
document.addEventListener('focusin', () => {
  pressed = null;
});

const TITLE =
  'rounded-[5px] text-head wrap-anywhere outline-offset-2 outline-accent focus-visible:outline-2';

/** Where each stands from 768; below, both are a sheet at the bottom. */
const SHAPES = {
  item: 'wide:inset-y-16 wide:right-16 wide:left-auto wide:max-h-none wide:w-[22.5rem] wide:rounded-card wide:[--away:calc(100%+16px)_0]',
  form: 'wide:inset-0 wide:m-auto wide:h-fit wide:max-h-[calc(100dvh-32px)] wide:w-[30rem] wide:rounded-sheet wide:rise',
};

interface SheetProps {
  holds: 'item' | 'form';
  open: boolean;
  title: string;
  /** What stands on the first line over the title, such as an item's path. */
  above?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

/**
 * An item or a form over the page: a bottom sheet below 768, from there the panel at the side or a
 * dialog in the centre, and from 1200 an item is docked where its host draws it [Shared parts]. A
 * closed one is still rendered, with what it held, or it has no way to leave; another item is
 * another `key`.
 */
export function Sheet({ holds, open, title, above, onClose, children }: SheetProps) {
  const t = useT();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);

  // The top one alone has a scrim and holds the undo message, which focus could not reach outside it.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const modals = useOpenModals();
  const covered = modals.slice(0, -1).some((modal) => modal.slot === slot);
  useEffect(() => {
    if (open && slot) return addModal({ holds, slot });
  }, [holds, open, slot]);

  // A change of shape draws all inside anew, and a dialog drawn later lies over the form on it. So an
  // item keeps its shape until that form is closed.
  const wide = useDocked();
  const [wasWide, setWasWide] = useState(wide);
  if (wide !== wasWide && !modals.some((modal) => modal.holds === 'form')) setWasWide(wide);
  const docks = wasWide && holds === 'item';
  const docked = docks && open;

  // Radix gives focus back to a trigger of its own, and these are opened by a row or a button.
  const opener = useRef<Element | null>(null);
  const remember = () => {
    opener.current ??= pressed ?? document.activeElement;
  };
  const giveBack = () => {
    // What has taken focus meanwhile keeps it.
    if (document.activeElement === document.body && opener.current instanceof HTMLElement)
      opener.current.focus({ preventScroll: true });
    opener.current = null;
  };

  useEffect(() => {
    if (!docked) return;
    remember();
    heading.current?.focus({ preventScroll: true });
  }, [docked]);
  useEffect(() => {
    if (docks && !open) giveBack();
  }, [docks, open]);

  const close = (
    <span className="-mr-12 flex shrink-0">
      <IconButton icon={X} label={t.close} onClick={onClose} />
    </span>
  );
  const inside = (name: ReactNode) => (
    <>
      <div className="flex items-start justify-between gap-12">
        <div className="flex min-h-[44px] min-w-0 grow flex-col justify-center">
          {above ?? name}
        </div>
        {close}
      </div>
      {above && name}
      {children}
    </>
  );

  if (docks)
    return (
      open && (
        <section
          aria-labelledby={id}
          className="fade-part rounded-card border border-hairline bg-card px-20 pt-8 pb-20"
          onKeyDown={(event) => {
            // A form opened from here is its child to React, though not in the page: its keys are its own.
            if (event.key === 'Escape' && event.currentTarget.contains(event.target as Node))
              onClose();
          }}
        >
          {inside(
            <h2 id={id} ref={heading} tabIndex={-1} className={TITLE}>
              {title}
            </h2>,
          )}
        </section>
      )
    );

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay
          ref={scrim}
          data-scrim
          data-covered={covered || undefined}
          className="scrim-part fixed inset-0 z-20 bg-scrim transition-opacity duration-sheet-in ease-fade data-covered:opacity-0"
        />
        {/* The dialog is the whole window and draws nothing. The surface in it moves, the undo message
            beside it stays put, and a press between them goes through to the scrim. */}
        <Dialog.Content
          ref={content}
          aria-modal
          aria-describedby={undefined}
          className="fixed inset-0 z-20 outline-none data-[state=closed]:stay"
          style={{ pointerEvents: 'none' }}
          onPointerDownOutside={(event) => {
            // The scrim of a form that is leaving is not this one's.
            if (event.target !== scrim.current) event.preventDefault();
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            remember();
            const field =
              holds === 'form' &&
              content.current?.querySelector<HTMLElement>('input, select, textarea');
            (field || heading.current)?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Still open, it has only become docked.
            if (!open) giveBack();
          }}
        >
          {/* Inert while it leaves, or a second press would save or delete once more. */}
          <div
            inert={!open}
            data-state={open ? 'open' : 'closed'}
            className={`pointer-events-auto absolute inset-x-0 bottom-0 max-h-[calc(100dvh-48px)] overflow-y-auto overscroll-contain max-wide:scroll-pb-(--undo-room) rounded-t-sheet border border-hairline bg-floating px-20 pt-8 pb-[max(20px,env(safe-area-inset-bottom))] text-ink shadow-floating travel [--away:0_100%] [--in:var(--transition-duration-sheet-in)] [--out:var(--transition-duration-sheet-out)] ${SHAPES[holds]}`}
          >
            <div className="relative">
              {inside(
                <Dialog.Title ref={heading} tabIndex={-1} className={TITLE}>
                  {title}
                </Dialog.Title>,
              )}
              {/* Room to scroll the last button out from under the undo message. It adds no height, or
                  the sheet would move under the finger. */}
              <div className="absolute top-full h-(--undo-room) w-px wide:hidden" />
            </div>
          </div>
          <div ref={setSlot} role="status" aria-live="polite" />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
