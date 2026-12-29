import { useBlocker, useLocation, useRouter } from '@tanstack/react-router';
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { FormPlace } from '../parts/form';
import type { Message } from '../parts/undo-message';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The first page of the visit once more, for Back to take while a form is open. */
    underForm?: true;
  }
}

const Open = createContext<(form: ReactNode) => void>(() => {});
/** Opens a form over whatever is on the screen. */
export const useOpenForm = () => useContext(Open);

interface Held {
  readonly forms: readonly { readonly id: number; readonly form: ReactNode }[];
  readonly open?: number;
  /** The last one that was closed with something typed in it. */
  readonly offered?: number;
}

/** Holds the open form for every screen, and the one that can be given back: closed, it stays as it
 *  was, so nothing of it is copied [Web stack]. */
export function WithForms({
  say,
  children,
}: {
  say: (message: Message) => void;
  children: ReactNode;
}) {
  const [{ forms, open }, setHeld] = useState<Held>({ forms: [] });
  const last = useRef(0);
  const close = useRef<() => void>(null);

  const openForm = useCallback((form: ReactNode) => {
    close.current?.();
    const id = ++last.current;
    setHeld(({ forms, offered }) => ({
      forms: [...forms.filter((held) => held.id === offered), { id, form }],
      open: id,
      offered,
    }));
  }, []);

  function leave(id: number, typed?: { name: string }) {
    setHeld((was) => ({
      forms: was.forms,
      open: was.open === id ? undefined : was.open,
      offered: typed ? id : was.offered === id ? undefined : was.offered,
    }));
    if (!typed) return;
    const undo = () => {
      // Another one may be open, and it is left as any other.
      close.current?.();
      setHeld((was) => ({ ...was, open: id }));
    };
    say({ kind: 'unsaved', name: typed.name, undo });
  }

  // Back takes away what lies over the page, and the page stays. Any other way on is taken.
  useBlocker({
    disabled: open === undefined,
    enableBeforeUnload: false,
    shouldBlockFn: ({ action }) => {
      if (action !== 'BACK') return false;
      close.current?.();
      return true;
    },
  });
  // From the first page of a visit Back leaves the app, and nothing can hold it there.
  const router = useRouter();
  useEffect(() => {
    if (open === undefined || router.history.canGoBack()) return;
    void router.navigate({
      to: '.',
      search: true,
      hash: true,
      state: { underForm: true },
      resetScroll: false,
    });
  }, [open, router]);
  const href = useLocation({ select: (location) => location.href });
  const was = useRef(href);
  useEffect(() => {
    if (was.current === href) return;
    was.current = href;
    close.current?.();
  }, [href]);

  return (
    <Open value={openForm}>
      {children}
      {forms.map(({ id, form }) => (
        <FormPlace
          key={id}
          value={{
            open: id === open,
            onLeave: (typed) => leave(id, typed),
            close: id === open ? close : undefined,
          }}
        >
          {form}
        </FormPlace>
      ))}
    </Open>
  );
}
