import { Check, X } from 'lucide-react';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../i18n/use-t';
import { IconButton } from './button';
import { Icon } from './icon';
import { LinkButton } from './link';
import { useOpenModals } from './open-modals';
import { ChangeError } from './states';

/** How long Replaced can be undone here; its row in history undoes it later (R-REPL-2). What was added
 *  or moved out of sight is shown for as long. */
const STAYS = 5000;

export interface Undoable {
  /** `unsaved` is the text of a form that was closed. */
  readonly kind: 'replaced' | 'deleted' | 'unsaved';
  /** As the person typed it. */
  readonly name: string;
  /** Said after the words, in brackets: what went with it. */
  readonly more?: string;
  readonly undo: () => void;
  /** Why the undo was refused at once: said here, since what it is about may be on no screen. */
  readonly error?: string;
}

/** Something that landed out of sight [Forms and organising, After Save]. */
export interface Showable {
  readonly kind: 'added' | 'moved';
  readonly name: string;
  readonly show: () => void;
}

export type Message = Undoable | Showable;

/** Closing a form is no change, so its text never takes the place of a delete's way back. */
export const follows = (was: Message | undefined, next: Message): Message =>
  was?.kind === 'deleted' && next.kind === 'unsaved' ? was : next;

/**
 * The last change and its way back. `message` is one object for as long as it is one change: a new
 * object takes the old one's place. Radix's toast is not used: beside an open dialog it takes Escape
 * from it, and its button cannot be focused [Web stack].
 */
export function UndoMessage({ message, onClose }: { message?: Message; onClose: () => void }) {
  const [page, setPage] = useState<HTMLElement | null>(null);
  // Kept while it leaves; `turn` tells two changes apart, so the next one enters anew.
  const [shown, setShown] = useState({ message, turn: 0 });
  if (message && message !== shown.message) setShown({ message, turn: shown.turn + 1 });

  const modals = useOpenModals();
  const host = modals.at(-1)?.slot ?? page;
  return (
    <>
      {/* Radix hides the page while a sheet is open, all but what has aria-live: the message of a
          delete comes before its sheet has left. */}
      <div ref={setPage} role="status" aria-live="polite" />
      {shown.message && host && (
        <Bar
          key={shown.turn}
          message={shown.message}
          open={message !== undefined}
          beside={modals.some(({ holds }) => holds === 'item')}
          host={host}
          onClose={onClose}
          onGone={() => setShown({ message: undefined, turn: shown.turn })}
        />
      )}
    </>
  );
}

/** Its timer lives here, above the portal, so it runs on when the bar moves to another host. */
function Bar({
  message,
  open,
  beside,
  host,
  onClose,
  onGone,
}: {
  message: Message;
  open: boolean;
  /** Whether an item's panel lies over the page, which the bar never covers. */
  beside: boolean;
  host: HTMLElement;
  onClose: () => void;
  onGone: () => void;
}) {
  const t = useT();
  const { kind, name } = message;
  const { error, more } = 'undo' in message ? message : {};
  const act = () => {
    if (!open) return;
    // Closed first: what the press does may have a message of its own.
    onClose();
    if ('undo' in message) message.undo();
    else message.show();
  };
  const waits = kind === 'deleted' || kind === 'unsaved';
  const bar = useRef<HTMLDivElement | null>(null);
  const before = useRef<HTMLElement | null>(null);
  const left = useRef(STAYS);
  const [entered, setEntered] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);

  const close = useEffectEvent(onClose);
  const counting = open && !waits && !hovered && !focused && !hidden;
  useEffect(() => {
    if (!counting) return;
    const since = performance.now();
    const timer = setTimeout(() => close(), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= performance.now() - since;
    };
  }, [counting]);

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    // By the key's place: with Option held, a Mac types another sign.
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.code !== 'KeyT') return;
      event.preventDefault();
      bar.current?.focus();
    };
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // A bar that goes, or moves to another host, gets no leave or blur of its own.
  const attach = useCallback((node: HTMLDivElement) => {
    bar.current = node;
    const { style } = document.documentElement;
    const size = new ResizeObserver(() =>
      style.setProperty('--undo-room', `${node.offsetHeight + 24}px`),
    );
    size.observe(node);
    return () => {
      size.disconnect();
      style.removeProperty('--undo-room');
      if (node.contains(document.activeElement)) before.current?.focus({ preventScroll: true });
      bar.current = null;
      setHovered(false);
      setFocused(false);
    };
  }, []);

  return createPortal(
    <div
      ref={attach}
      tabIndex={-1}
      aria-keyshortcuts="Alt+T"
      data-state={open ? 'open' : 'closed'}
      onAnimationEnd={(event) => {
        if (event.target !== event.currentTarget) return;
        if (open) setEntered(true);
        else onGone();
      }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={(event) => {
        setFocused(true);
        const from = event.relatedTarget;
        if (from instanceof HTMLElement && !event.currentTarget.contains(from))
          before.current = from;
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      className={`undo-part pointer-events-auto fixed inset-x-16 bottom-[calc(16px+var(--foot))] z-30 flex min-h-48 flex-wrap items-center gap-x-12 rounded-[12px] border border-hairline bg-floating px-16 text-body text-ink shadow-floating outline-offset-2 outline-accent focus-visible:outline-2 wide:right-auto wide:bottom-16 low:bottom-16 ${beside ? 'wide:w-[22.5rem]' : 'wide:w-[25rem]'} ${entered && open ? '' : 'rise [--in:var(--transition-duration-part-in)] [--out:var(--transition-duration-part-out)]'}`}
    >
      <span className="flex flex-[1_1_10rem] items-center gap-12 py-12">
        {kind === 'replaced' && <Icon of={Check} size={18} className="text-success" />}
        {error ? (
          <ChangeError change="undone" error={error} onStep={act} />
        ) : (
          <span className="wrap-anywhere">
            {t.undo[kind](name)}
            {more && ` ${more}`}
          </span>
        )}
        {/* Said in one breath, the last word and the button's would be one. */}
        {!error && <span className="sr-only">.{'\u00a0'}</span>}
      </span>
      <span className="ml-auto flex min-h-[44px] items-center gap-12">
        {!error && (
          <LinkButton onClick={act}>{'undo' in message ? t.undo.action : t.undo.show}</LinkButton>
        )}
        {waits && (
          <span className="-mr-12 flex">
            <IconButton icon={X} label={t.close} onClick={onClose} />
          </span>
        )}
      </span>
    </div>,
    host,
  );
}
