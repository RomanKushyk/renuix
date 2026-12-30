import { type HomeState, type Op, OpSchema, lastReplacedOn, replaced } from '@renuix/core';
import { type ComponentProps, useState } from 'react';
import { date } from '../format';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { usePersonId } from '../session';
import { useChanged, useShowUndo } from '../shell/undo';
import { type Answer, type Changed, FirstDateForm, ReplacementForm } from './replacement-form';

type Home = ReturnType<typeof useMyHome>;
export type Over = ComponentProps<typeof ReplacementForm>['item'];

/** A text the server could never store is refused at once, and the op says in which field it is. */
export function write(home: Home, make: Parameters<Home['change']>[0]): Answer {
  let op: Op | undefined;
  const done = home.change((base, state) => (op = make(base, state)));
  if (done.ok || !op) return done;
  return { ...done, field: OpSchema.safeParse(op).error?.issues[0]?.path.at(-1) };
}

/** Its row in the card that is open or in the History tab, which is a button. */
export const rowOf = (id: string | undefined) =>
  document.querySelector<HTMLElement>(`[data-replacement="${id}"]`);

/** The row that takes the focus of one that was opened from `rows`: its own first, since a change may
 *  have drawn it anew at another place, or the next one once it is gone, or the one before the last. */
export function rowLeft(rows: readonly string[], id: string, find = rowOf) {
  const at = rows.indexOf(id);
  return find(id) ?? find(rows[at + 1]) ?? find(rows[at - 1]);
}

/** The name in the card that is open. */
export const nameOnCard = () =>
  document.querySelector<HTMLElement>('[data-head] + [data-scrolls] h2');
/** What takes focus when what opened a form is gone: the name in the card under it, or the screen's. */
export const nameBehind = () => nameOnCard() ?? document.querySelector<HTMLElement>('main h1');
/** What opened a form, while it is there. */
export const orName = (opener: HTMLElement | null) => opener ?? nameBehind();

/** The form of a replacement, over the home it is in. */
export function ChangeReplacement({
  replacement,
  returnTo = orName,
  ...form
}: Pick<ComponentProps<typeof ReplacementForm>, 'replacement' | 'typed' | 'item' | 'returnTo'>) {
  const t = useT();
  const home = useMyHome();
  const showUndo = useShowUndo();
  const changed = useChanged();
  const { id } = replacement;
  // Closed, the form is still held, and the home may be out of reach by then.
  const [currency] = useState(() => home.state.home!.value.currency);

  /** `error` is why the undo was refused when it was pressed before. */
  const offerUndo = (error?: string) =>
    showUndo(
      {
        kind: 'deleted',
        name: t.replacement.of(date(replacement.date)),
        error,
        undo: () => {
          if (error) home.retry();
          // Back with the spare it took (R-REPL-2).
          const done = home.change((base) => ({
            ...base,
            op: 'replacement.restore',
            replacementId: id,
          }));
          if (!done.ok) return offerUndo(done.error);
          // The message goes, and what had the focus before it may be gone too.
          requestAnimationFrame(() => rowOf(id)?.focus({ preventScroll: true }));
        },
      },
      (state) => state.replacements[id]?.deleted === true,
    );

  function erase() {
    const done = write(home, (base) => ({ ...base, op: 'replacement.delete', replacementId: id }));
    if (done.ok) offerUndo();
    return done;
  }

  function save(fields: Changed) {
    // Deleted elsewhere meanwhile, it would take the change and show it nowhere.
    if (home.state.replacements[id]?.deleted)
      return { ok: false as const, error: 'op.targetNotFound' };
    const done = write(home, (base) => ({
      ...base,
      op: 'replacement.edit',
      replacementId: id,
      fields: { ...fields },
    }));
    if (done.ok) changed();
    return done;
  }

  return (
    <ReplacementForm
      {...form}
      returnTo={returnTo}
      replacement={replacement}
      currency={currency}
      onSave={save}
      onDelete={erase}
      onAgain={home.retry}
    />
  );
}

/** The first replacement of an item, which takes no spare (R-REPL-5). */
export const firstOn =
  (consumableId: string, date: string, doneBy: string): Parameters<Home['change']>[0] =>
  (base, state) =>
    replaced(state, {
      ...base,
      replacementId: crypto.randomUUID(),
      consumableId,
      doneBy,
      date,
      takeSpare: false,
    });

/** The form of the date an item was last replaced on, before there was any (R-REPL-5). */
export function SetFirstDate({ itemId, typed }: { itemId: string; typed?: string }) {
  const home = useMyHome();
  const doneBy = usePersonId()!;
  const changed = useChanged();
  return (
    <FirstDateForm
      typed={typed}
      returnTo={orName}
      onSave={(on) => {
        const done = write(home, firstOn(itemId, on, doneBy));
        if (done.ok) changed();
        return done;
      }}
      onAgain={home.retry}
    />
  );
}

/** The form a refused change was made in, with what was typed; undefined where it was made in none.
 *  `item` is named over it where no card is under it. */
export function formFor(op: Op, state: HomeState, item?: Over) {
  if (op.op === 'replacement.edit') {
    const kept = state.replacements[op.replacementId];
    return kept && !kept.deleted ? (
      <ChangeReplacement replacement={kept.value} typed={op.fields} item={item} />
    ) : undefined;
  }
  if (op.op !== 'replacement.log') return undefined;
  const { consumableId, date: typed, tookSpare } = op.replacement;
  // The rest were logged by Replaced, whose button is back.
  if (tookSpare !== false || lastReplacedOn(state, consumableId) !== undefined) return undefined;
  return <SetFirstDate itemId={consumableId} typed={typed} />;
}
