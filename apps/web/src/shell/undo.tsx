import { type ReplacementLog, history } from '@renuix/core';
import { type ReactNode, createContext, useCallback, useContext, useState } from 'react';
import { useMyHome } from '../home/use-home';
import { type Message, UndoMessage, follows } from '../parts/undo-message';
import { WithForms } from './forms';

/** `log` is the replacement it is about, when it is about one. */
const Show = createContext<(message: Message, log?: ReplacementLog) => void>(() => {});
export const useShowUndo = () => useContext(Show);

/** Holds the one undo message for every screen, so it outlives the card or the form it was made on
 *  [Web stack]. */
export function WithUndo({ children }: { children: ReactNode }) {
  const { state } = useMyHome();
  const [last, setLast] = useState<{ message: Message; log?: ReplacementLog }>();
  const show = useCallback(
    (message: Message, log?: ReplacementLog) =>
      setLast((was) => (follows(was?.message, message) === message ? { message, log } : was)),
    [],
  );
  // Refused, or deleted elsewhere, there is nothing left to undo.
  const made = last?.log?.replacement;
  const isThere = !made || history(state, made.consumableId).some(({ id }) => id === made.id);
  return (
    <Show value={show}>
      <WithForms say={show}>{children}</WithForms>
      <UndoMessage
        message={isThere ? last?.message : undefined}
        onClose={() => setLast(undefined)}
      />
    </Show>
  );
}
