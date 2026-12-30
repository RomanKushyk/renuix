import type { HomeState } from '@renuix/core';
import { type ReactNode, createContext, useContext, useState } from 'react';
import { useMyHome } from '../home/use-home';
import { type Message, UndoMessage, follows } from '../parts/undo-message';
import { WithForms } from './forms';
import { WithLanding } from './landing';

/** Whether what a message says was done is so in the home. */
type Holds = (state: HomeState) => boolean;

const Place = createContext<{
  show: (message: Message, holds?: Holds) => void;
  /** A change with no message of its own was made: a delete's way back goes with it (R-REPL-2). */
  changed: () => void;
}>({ show: () => {}, changed: () => {} });
export const useShowUndo = () => useContext(Place).show;
export const useChanged = () => useContext(Place).changed;

/** Holds the one undo message for every screen, so it outlives the card or the form it was made on
 *  [Web stack]. */
export function WithUndo({ children }: { children: ReactNode }) {
  const { state } = useMyHome();
  const [last, setLast] = useState<{ message: Message; holds?: Holds }>();
  const [place] = useState(() => ({
    show: (message: Message, holds?: Holds) =>
      setLast((was) => (follows(was?.message, message) === message ? { message, holds } : was)),
    changed: () => setLast((was) => (was?.message.kind === 'deleted' ? undefined : was)),
  }));
  // Refused, or undone elsewhere, there is nothing left to undo.
  const isSo = last?.holds?.(state) ?? true;
  const message = isSo ? last?.message : undefined;
  return (
    <Place value={place}>
      <WithLanding show={place.show} changed={place.changed}>
        <WithForms say={place.show}>{children}</WithForms>
      </WithLanding>
      <UndoMessage message={message} onClose={() => setLast(undefined)} />
    </Place>
  );
}
