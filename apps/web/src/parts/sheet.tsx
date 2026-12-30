import { layout } from '@renuix/theme';
import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import {
  type CSSProperties,
  type FocusEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useT } from '../i18n/use-t';
import { IconButton } from './button';
import { addModal, useOpenModals } from './open-modals';
import { useWindowFrom } from './window';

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
  form: 'wide:inset-0 wide:m-auto wide:h-fit wide:max-h-[calc(100%-32px)] wide:low:max-h-full wide:w-[30rem] wide:rounded-sheet wide:rise',
};

/** A line that is pinned is parted from the content only while something is behind it. */
const EDGE =
  'shrink-0 border-transparent transition-colors duration-part-in ease-fade data-parted:border-hairline';
/** What is scrolled behind them, and whether the name is. */
const NOTHING = { head: false, foot: false, name: false };

export interface SheetProps {
  holds: 'item' | 'form';
  open: boolean;
  title: string;
  /** Drawn in the title's place while there is no name yet; a screen reader still has the title. */
  shape?: ReactNode;
  /** What stands on the first line over the title, such as an item's path. What it opens goes into
   *  `under`, which scrolls. */
  above?: (under: HTMLElement | null) => ReactNode;
  /** What is pinned to the bottom, such as Replaced. */
  foot?: ReactNode;
  onClose: () => void;
  /** What takes focus once it is open, when that is not its first field or its name. */
  startOn?: () => HTMLElement | null;
  /** What takes focus once it is closed, when that is not what opened it. It is given what did, while
   *  that is still there. */
  returnTo?: (opener: HTMLElement | null) => HTMLElement | null;
  children: ReactNode;
}

/**
 * An item or a form over the page: a bottom sheet below 768, from there the panel at the side or a
 * dialog in the centre, and from 1200 an item is docked where its host draws it [Shared parts]. A
 * closed one is still rendered, with what it held, or it has no way to leave; another item is
 * another `key`.
 */
export function Sheet({
  holds,
  open,
  title,
  shape,
  above,
  foot,
  onClose,
  startOn,
  returnTo,
  children,
}: SheetProps) {
  const t = useT();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // The keyboard of a phone lies over the window and does not make it smaller, only what is seen of it.
  const followSeen = useCallback((node: HTMLDivElement) => {
    content.current = node;
    const seen = window.visualViewport;
    let height = 0;
    const fit = () => {
      // Zoomed in by hand, how much is seen does not tell of a keyboard.
      if (!seen || seen.scale > 1) return;
      node.style.top = `${seen.offsetTop}px`;
      height = seen.height;
      node.style.height = `${height}px`;
    };
    const refit = () => {
      const before = height;
      fit();
      // Only as the keyboard comes, or what the person has scrolled to would be lost.
      const field = document.activeElement;
      if (height < before && field?.matches('input, textarea') && node.contains(field))
        (field.closest('[data-search]') ?? field).scrollIntoView({ block: 'nearest' });
    };
    fit();
    seen?.addEventListener('scroll', fit);
    seen?.addEventListener('resize', refit);
    return () => {
      seen?.removeEventListener('scroll', fit);
      seen?.removeEventListener('resize', refit);
      content.current = null;
    };
  }, []);
  const scrim = useRef<HTMLDivElement>(null);
  const isTabbing = useRef(false);

  // The top one alone has a scrim and holds the undo message, which focus could not reach outside it.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const modals = useOpenModals();
  const covered = modals.slice(0, -1).some((modal) => modal.slot === slot);
  useEffect(() => {
    if (open && slot) return addModal({ holds, slot });
  }, [holds, open, slot]);

  // A change of shape draws all inside anew, and a dialog drawn later lies over the form on it. So an
  // item keeps its shape until that form is closed.
  const wide = useWindowFrom(layout.dockedFrom);
  const [wasWide, setWasWide] = useState(wide);
  if (wide !== wasWide && !modals.some((modal) => modal.holds === 'form')) setWasWide(wide);
  const docks = wasWide && holds === 'item';
  const docked = docks && open;

  // Radix gives focus back to a trigger of its own, and these are opened by a row or a button.
  const opener = useRef<Element | null>(null);
  const remember = () => {
    opener.current ??= pressed ?? document.activeElement;
  };
  // A form that is given back is opened by its message, which is gone by the time it is closed again.
  const lastOpener = useRef<Element | null>(null);
  const giveBack = () => {
    if (opener.current?.isConnected && opener.current !== document.body)
      lastOpener.current = opener.current;
    // What has taken focus meanwhile keeps it.
    const last = lastOpener.current;
    const isThere = last instanceof HTMLElement && last.isConnected;
    const target = opener.current && (returnTo ? returnTo(isThere ? last : null) : last);
    if (document.activeElement === document.body && target instanceof HTMLElement)
      target.focus({ preventScroll: true });
    opener.current = null;
  };

  useEffect(() => {
    if (!docked) return;
    remember();
    heading.current?.focus({ preventScroll: true });
  }, [docked]);
  const onUndocked = useEffectEvent(giveBack);
  useEffect(() => {
    if (docks && !open) onUndocked();
  }, [docks, open]);

  // The first line of an item is pinned, and so is what is at its foot: outside of what scrolls, so
  // they never cover what has focus [Item card]. A form has its buttons pinned alone.
  const pins = holds === 'item';
  const [under, setUnder] = useState<HTMLElement | null>(null);
  const [behind, setBehind] = useState(NOTHING);
  const watchScroll = useCallback((node: HTMLDivElement) => {
    const inner = node.firstElementChild!;
    const look = () => {
      const box = node.getBoundingClientRect();
      const name = heading.current;
      const isScrolled = node.scrollTop > 0;
      const next = {
        head: isScrolled,
        foot: inner.getBoundingClientRect().bottom > box.bottom + 1,
        name: isScrolled && node.contains(name) && name!.getBoundingClientRect().bottom <= box.top,
      };
      setBehind((was) =>
        was.head === next.head && was.foot === next.foot && was.name === next.name ? was : next,
      );
    };
    // It looks once by itself, when the page is laid out anyway.
    const sizes = new ResizeObserver(look);
    sizes.observe(node);
    sizes.observe(inner);
    node.addEventListener('scroll', look, { passive: true });
    return () => {
      sizes.disconnect();
      node.removeEventListener('scroll', look);
    };
  }, []);
  const [footHeight, setFootHeight] = useState(0);
  const watchFoot = useCallback((node: HTMLDivElement) => {
    const size = new ResizeObserver(() => setFootHeight(node.offsetHeight));
    size.observe(node);
    return () => {
      size.disconnect();
      setFootHeight(0);
    };
  }, []);

  // What had the focus may be gone, such as "Try again", or the name, which is drawn anew when a path
  // comes over it. The name takes it, or the next Tab would start from the top of the page.
  const isHeld = useRef(false);
  useLayoutEffect(() => {
    if (pins && open && isHeld.current && document.activeElement === document.body)
      heading.current?.focus({ preventScroll: true });
  });
  const holding = {
    onFocus: (event: FocusEvent) => {
      // A form opened from here is its child to React, though not in the page.
      isHeld.current = event.currentTarget.contains(event.target);
    },
    onBlur: () => {
      isHeld.current = false;
    },
  };

  const close = (
    <span className="-mr-12 flex shrink-0">
      <IconButton icon={X} label={t.close} onClick={onClose} />
    </span>
  );
  const words = shape ? (
    <>
      <span className="sr-only">{title}</span>
      {shape}
    </>
  ) : (
    title
  );
  const inside = (name: ReactNode) => {
    const line = (
      <div className="flex items-start justify-between gap-12">
        <div className="relative flex min-h-[44px] min-w-0 grow flex-col justify-center">
          {above ? (
            // One over the other. The path keeps its height under the name, or the line would get lower,
            // the content would fit, and what was scrolled would come back.
            <div className="grid *:[grid-area:1/1]">
              {/* Out of sight it is still there for the keys, and comes back while they are on it. */}
              <div
                className={`transition-opacity duration-part-in ease-fade ${behind.name ? 'peer pointer-events-none opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100' : ''}`}
              >
                {above(under)}
              </div>
              <p
                aria-hidden
                className={`pointer-events-none flex min-h-[44px] items-center self-start text-row wrap-anywhere transition-opacity duration-part-in ease-fade ${behind.name ? 'peer-has-[:focus-visible]:opacity-0' : 'absolute inset-x-0 top-0 opacity-0'}`}
              >
                {!shape && title}
              </p>
            </div>
          ) : (
            name
          )}
        </div>
        {close}
      </div>
    );
    return (
      <>
        {pins && (
          <div
            data-head
            data-parted={behind.head || undefined}
            data-named={behind.name || undefined}
            className={`${EDGE} border-b px-20 pt-8`}
          >
            {line}
          </div>
        )}
        {/* The outline of the name is over its top edge, so there is room for it until it is scrolled. */}
        <div
          ref={pins || foot ? watchScroll : undefined}
          data-scrolls
          className={`min-h-0 overflow-y-auto low:shrink-0 low:overflow-visible [scrollbar-color:var(--color-muted)_transparent] [scrollbar-width:thin] scroll-py-[5px] max-wide:scroll-pb-[max(5px,var(--undo-room,0px))] ${docks ? '' : 'grow overscroll-contain'} ${pins && !behind.head ? '-mt-4 pt-4' : ''}`}
        >
          <div
            className={`relative px-20 ${pins ? '' : 'pt-8'} ${foot ? 'pb-12' : 'pb-[max(20px,env(safe-area-inset-bottom))]'}`}
          >
            {!pins && line}
            {above && (
              <>
                <div ref={setUnder} />
                {name}
              </>
            )}
            {children}
            {/* Room to scroll the last button out from under the undo message. It adds no height, or
                the sheet would move under the finger. */}
            <div className="absolute top-full h-(--undo-room) w-px wide:hidden" />
          </div>
        </div>
        {foot && (
          <div
            ref={watchFoot}
            data-foot
            data-parted={behind.foot || undefined}
            className={`${EDGE} border-t px-20 pt-12 pb-[max(20px,env(safe-area-inset-bottom))]`}
          >
            {foot}
          </div>
        )}
      </>
    );
  };

  if (docks)
    return (
      open && (
        <section
          {...holding}
          aria-labelledby={id}
          className="fade-part flex max-h-[calc(100dvh-32px)] flex-col overflow-hidden rounded-card border border-hairline bg-card"
          onKeyDown={(event) => {
            // A form opened from here is its child to React, though not in the page: its keys are its own.
            if (event.key === 'Escape' && event.currentTarget.contains(event.target as Node))
              onClose();
          }}
        >
          {inside(
            <h2 id={id} ref={heading} tabIndex={-1} className={TITLE}>
              {words}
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
        {/* The dialog is all that is seen of the window and draws nothing. The surface in it moves, the undo message
            beside it stays put, and a press between them goes through to the scrim. */}
        <Dialog.Content
          ref={followSeen}
          aria-modal
          aria-describedby={undefined}
          className="fixed inset-0 z-20 contain-layout outline-none [container-type:size] data-[state=closed]:stay"
          style={{ pointerEvents: 'none', '--foot': `${footHeight}px` } as CSSProperties}
          onPointerDownOutside={(event) => {
            // The scrim of a form that is leaving is not this one's.
            if (event.target !== scrim.current) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            // Radix hears the key before the list that is searched does, and it closes the list alone.
            if (document.activeElement?.closest('[data-search]')) event.preventDefault();
          }}
          onKeyDown={({ key, ctrlKey, altKey, metaKey }) => {
            isTabbing.current = key === 'Tab' && !ctrlKey && !altKey && !metaKey;
          }}
          onFocus={({ target }) => {
            // Radix goes round from the last control to the first with no scroll, so it may be out of
            // sight. After a press nothing may move from under the pointer.
            if (isTabbing.current) target.scrollIntoView({ block: 'nearest' });
            isTabbing.current = false;
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            remember();
            const field =
              holds === 'form' &&
              // Radix gives each choice of a switch an input of its own, hidden.
              content.current?.querySelector<HTMLElement>(
                ':is(input, select, textarea, [role="combobox"]):not([aria-hidden="true"])',
              );
            (startOn?.() ?? (field || heading.current))?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Still open, it has only become docked.
            if (!open) giveBack();
          }}
        >
          {/* Inert while it leaves, or a second press would save or delete once more. */}
          <div
            {...holding}
            inert={!open}
            data-state={open ? 'open' : 'closed'}
            className={`pointer-events-auto absolute inset-x-0 bottom-0 flex max-h-[calc(100%-48px)] flex-col overflow-hidden low:max-h-full low:scroll-pt-[5px] low:scroll-pb-[max(5px,var(--undo-room,0px))] low:overflow-y-auto rounded-t-sheet border border-hairline bg-floating text-ink shadow-floating travel [--away:0_100%] [--in:var(--transition-duration-sheet-in)] [--out:var(--transition-duration-sheet-out)] ${SHAPES[holds]}`}
          >
            {inside(
              <Dialog.Title ref={heading} tabIndex={-1} className={TITLE}>
                {words}
              </Dialog.Title>,
            )}
          </div>
          <div ref={setSlot} role="status" aria-live="polite" />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
