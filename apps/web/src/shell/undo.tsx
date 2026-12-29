import { type ReplacementLog, history } from '@renuix/core';
import { type ReactNode, createContext, useCallback, useContext, useState } from 'react';
import { useMyHome } from '../home/use-home';
import { type Undoable, UndoMessage } from '../parts/undo-message';

const Show = createContext<(log: ReplacementLog, message: Undoable) => void>(() => {});
export const useShowUndo = () => useContext(Show);

/** Holds the one undo message for every screen, so it outlives the card it was made on [Web stack]. */
export function WithUndo({ children }: { children: ReactNode }) {
  const { state } = useMyHome();
  const [last, setLast] = useState<{ log: ReplacementLog; message: Undoable }>();
  const show = useCallback(
    (log: ReplacementLog, message: Undoable) => setLast({ log, message }),
    [],
  );
  // Refused, or deleted elsewhere, there is nothing left to undo.
  const made = last?.log.replacement;
  const isThere = made && history(state, made.consumableId).some(({ id }) => id === made.id);
  return (
    <Show value={show}>
      {children}
      <UndoMessage
        message={isThere ? last?.message : undefined}
        onClose={() => setLast(undefined)}
      />
    </Show>
  );
}
