import { type ReplacementLog, history, replaced, undoReplaced } from '@renuix/core';
import { useState } from 'react';
import { today } from '../format';
import type { useMyHome } from '../home/use-home';
import { usePersonId } from '../session';
import { useShowUndo } from '../shell/undo';

/** What was refused at once: while a fast clock holds the changes, none is taken in [Web stack]. */
interface Failed {
  readonly itemId: string;
  readonly change: 'replaced' | 'undone';
  readonly error: string;
  readonly again: () => void;
}

/** Replaced, and the message that undoes it (R-REPL-1, R-REPL-2). */
export function useReplaced(home: ReturnType<typeof useMyHome>) {
  const doneBy = usePersonId()!;
  const showUndo = useShowUndo();
  const [failed, setFailed] = useState<Failed>();

  const attempt = (
    itemId: string,
    change: Failed['change'],
    act: () => ReturnType<typeof home.change>,
  ) => {
    const done = act();
    const again = () => {
      home.retry();
      attempt(itemId, change, act);
    };
    setFailed(done.ok ? undefined : { itemId, change, error: done.error, again });
  };

  const undo = (log: ReplacementLog, onUndone: () => void) =>
    attempt(log.replacement.consumableId, 'undone', () => {
      const done = home.change((base) => undoReplaced(log, base));
      if (done.ok) onUndone();
      return done;
    });

  const replace = (itemId: string, name: string, onUndone: () => void) =>
    attempt(itemId, 'replaced', () => {
      let log: ReplacementLog;
      const done = home.change((base, state) => {
        const replacementId = crypto.randomUUID();
        log = replaced(state, {
          ...base,
          replacementId,
          consumableId: itemId,
          doneBy,
          // Tried again, it may be another day, or the clock was put right.
          date: today(),
        });
        return log;
      });
      if (done.ok)
        showUndo({ kind: 'replaced', name, undo: () => undo(log, onUndone) }, (state) =>
          history(state, itemId).some(({ id }) => id === log.replacement.id),
        );
      return done;
    });
  // Logged on another device meanwhile, it would be logged twice.
  const isDone =
    failed?.change === 'replaced' && (history(home.state, failed.itemId)[0]?.date ?? '') >= today();
  return { replace, failed: isDone ? undefined : failed };
}
