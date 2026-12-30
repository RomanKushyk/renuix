import {
  type HomeState,
  type Price,
  currencyDigits,
  homeHistory,
  isLive,
  isWithin,
  spent,
} from '@renuix/core';
import { useId, useState } from 'react';
import { sums } from '../format';
import type { Language } from '../i18n/messages';
import { useLanguage, useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { CheckRow } from '../parts/check-row';
import type { Refused } from '../parts/form';
import { Sheet, type SheetProps } from '../parts/sheet';
import { ChangeError } from '../parts/states';

/** What goes with a thing: the items in it, and what the tick takes out of the spending, for which
 *  those deleted before count too [Forms and organising, Deleting]. */
export function insideOf(state: HomeState, id: string) {
  const rows = homeHistory(state).filter(({ replacement }) =>
    isWithin(state, replacement.consumableId, id),
  );
  const items = Object.values(state.nodes).filter(
    ({ value }) =>
      value.kind === 'consumable' &&
      value.id !== id &&
      isLive(state, value.id) &&
      isWithin(state, value.id, id),
  );
  return {
    items: items.length,
    paid: spent(state, rows).filter(({ amountMinor }) => amountMinor > 0),
  };
}

/** Whether two sums are the same, currency by currency. */
export const isSameSum = (a: readonly Price[], b: readonly Price[]) =>
  a.length === b.length &&
  a.every(
    ({ amountMinor, currency }, i) =>
      amountMinor === b[i]!.amountMinor && currency === b[i]!.currency,
  );

/** Exact, for it is what leaves History, and with decimals only where there are any. */
function sumOf(language: Language, paid: readonly Price[]) {
  const [short, full] = [sums(language, paid), sums(language, paid, true)];
  return paid
    .map(({ amountMinor, currency }, i) =>
      amountMinor % 10 ** currencyDigits(currency) === 0 ? short[i] : full[i],
    )
    .join(' + ');
}

/** Asked before what has prices in it is deleted: whether they leave the spending [Item card]. */
export function DeleteQuestion({
  open,
  name,
  inside: { items, paid },
  onDelete,
  onAgain,
  onKeep,
  returnTo,
}: {
  open: boolean;
  name: string;
  inside: ReturnType<typeof insideOf>;
  /** Told whether the box was ticked. False when the sum is another by now, and is to be read again. */
  onDelete: (isTicked: boolean) => boolean | Refused;
  /** What comes before a refused press is made again. */
  onAgain: () => void;
  onKeep: () => void;
  returnTo: SheetProps['returnTo'];
}) {
  const t = useT();
  const words = t.deleting;
  const language = useLanguage();
  const id = useId();
  // Given to one sum: another in its place has to be ticked again.
  const sum = sumOf(language, paid);
  const [ticked, setTicked] = useState<string>();
  const isTicked = sum !== '' && ticked === sum;
  const [refused, setRefused] = useState<Refused>();
  const erase = () => {
    const done = onDelete(isTicked);
    setRefused(typeof done === 'object' ? done : undefined);
  };
  return (
    <Sheet
      holds="form"
      open={open}
      title={words.title(name)}
      onClose={onKeep}
      returnTo={returnTo}
      foot={
        <div className="flex flex-col gap-8">
          <Button label={t.delete} onClick={erase} />
          <Button variant="secondary" label={words.keep} onClick={onKeep} />
        </div>
      }
    >
      <p id={id} className="mt-8 mb-8 text-body text-muted">
        {words.text(items)}
      </p>
      {sum !== '' && (
        <CheckRow
          label={
            <>
              {words.take.before} <span className="font-data">{sum}</span> {words.take.after}
            </>
          }
          checked={isTicked}
          onChange={(event) => setTicked(event.target.checked ? sum : undefined)}
          // The focus begins here, and the line over it would not be read out.
          aria-describedby={id}
        />
      )}
      {refused && (
        <div className="fade-part mt-4">
          <ChangeError
            {...refused}
            onStep={() => {
              onAgain();
              erase();
            }}
          />
        </div>
      )}
    </Sheet>
  );
}
