import { HomeSchema } from '@renuix/core';
import { useQueryClient } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { guessCurrency } from '../currencies';
import { homeInTheMaking, homeNow, useHome, useHomes } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { CurrencyField } from '../parts/currency-field';
import { Field } from '../parts/field';
import { Icon } from '../parts/icon';
import { refusalOf } from '../parts/refusals';
import { ErrorLine } from '../parts/states';
import { takeUnfinished, useSignInAgain, useUnfinished } from '../session';
import { Screen } from '../shell/screen';

/** A name and a currency, both guessed [Sign-in and settings]. */
export function FirstHome() {
  const { firstHome: t, signIn, refusal } = useT();
  const queryClient = useQueryClient();
  const signInAgain = useSignInAgain();
  // One id for all the tries, or a second one would make a second home. A sign-in in between draws
  // the screen anew, over a home that is still on its way or was stored by itself meanwhile, and
  // gives back what the fields held.
  const [held] = useState(() => {
    const [unfinished, making] = [takeUnfinished(queryClient), homeInTheMaking(queryClient)];
    // Of another home than the one on its way, it is not this screen's.
    return making && making.id !== unfinished?.homeId ? undefined : unfinished;
  });
  const [before] = useState(
    () => homeInTheMaking(queryClient) ?? (held && homeNow(queryClient, held.homeId)),
  );
  const [id] = useState(() => before?.id ?? held?.homeId ?? crypto.randomUUID());
  const { state, said, change, retry, dismiss } = useHome(id);

  // Until it is typed or sent the name follows the language.
  const [typed, setTyped] = useState(held?.name ?? before?.name);
  const name = typed ?? t.home;
  const [currency, setCurrency] = useState(
    () => held?.currency ?? before?.currency ?? guessCurrency(navigator.language),
  );
  /** What the fields held when they were last sent. */
  const [sent, setSent] = useState<{ name: string; currency: string } | undefined>(before);
  /** A field was changed since the last press, though it may hold what was sent again, as an input's
   *  dirty flag stays. Fields are held over a sign-in only once one was changed. */
  const [isEdited, setEdited] = useState(!!held);
  const isChanged = !!sent && isEdited;
  const isStored = Object.hasOwn(useHomes().data?.records ?? {}, id);
  /** Stored by itself while a field was changed: from then on the app opens on a press alone. */
  const [isLeft, setLeft] = useState(false);
  if (isStored && isChanged && !isLeft) setLeft(true);
  /** That press was made, and the app is about to open. */
  const [isDone, setDone] = useState(false);
  useUnfinished(isChanged || (isLeft && !isDone) ? { homeId: id, name, currency } : null);

  const [isNameless, setNameless] = useState(false);
  /** The rule a press broke, so nothing was sent. */
  const [broken, setBroken] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  const unsaved = said(id);
  // Of a home that is stored, what did not arrive is said on Supplies.
  const unsent = isStored ? null : unsaved;
  const error = broken ?? (unsent && ('error' in unsent ? unsent.error : 'api.unavailable'));
  // Once it is stored the app opens by itself (src/session.ts), unless a field was changed.
  const isBusy = isDone || (state.home !== null && !error && !isChanged && !isLeft);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (isBusy) return;
    const parsed = HomeSchema.shape.name.safeParse(name);
    setNameless(!parsed.success);
    if (!parsed.success) {
      field.current?.focus();
      return;
    }
    const home = { id, name: parsed.data, currency };
    const settle = (answer: ReturnType<typeof change>) => {
      setBroken(answer.ok ? null : answer.error);
      if (!answer.ok) return;
      setTyped(name);
      setSent({ name, currency });
      setEdited(false);
      setDone(isLeft);
    };
    // The first may be stored though its answer was lost, so what is new goes after it. Changes held
    // for a fast clock let nothing in until they are tried again.
    if (sent) retry();
    const now = homeNow(queryClient, id);
    if (!now) return settle(change((base) => ({ ...base, op: 'home.create', home })));
    // A field left as it was sent may have been changed elsewhere since, unless it was refused.
    const isRefused = !!unsaved && 'error' in unsaved;
    const fields = {
      ...((isRefused || name !== sent?.name) && now.name !== home.name && { name: home.name }),
      ...((isRefused || currency !== sent?.currency) && now.currency !== currency && { currency }),
    };
    if (Object.keys(fields).length === 0) {
      dismiss(id);
      return settle({ ok: true });
    }
    settle(change((base) => ({ ...base, op: 'home.update', fields })));
  }

  const { why, step } = refusalOf(error ?? '');
  const isSilent = error === 'api.unavailable';
  return (
    <Screen name={t.title} lead={t.lead}>
      {error && (
        <div className="fade-part mb-24">
          <ErrorLine
            lead={isStored ? refusal.unsaved : t.notCreated}
            rest={isSilent ? `${refusal.why[why]} ${signIn.tryAgain}` : refusal.why[why]}
            step={step === 'signIn' ? refusal.step.signIn : undefined}
            onStep={signInAgain}
          />
        </div>
      )}
      {/* The region is there before its words, or a screen reader may miss them. */}
      <div role="status">
        {isLeft && !isDone && !error && (
          <p className="fade-part mb-24 flex items-start gap-8 text-small">
            <span className="flex h-(--text-small--line-height) items-center">
              <Icon of={Info} size={16} />
            </span>
            <span>
              <span className="font-strong">{t.created}</span> {t.notSaved}
            </span>
          </p>
        )}
      </div>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-24">
        <div className="flex flex-col gap-16">
          <Field
            ref={field}
            on="outside"
            label={t.name}
            autoComplete="off"
            value={name}
            onChange={({ target }) => {
              setTyped(target.value);
              setEdited(true);
            }}
            readOnly={isBusy}
            error={isNameless ? t.noName : undefined}
          />
          <CurrencyField
            on="outside"
            value={currency}
            onChange={(code) => {
              // Closing the list gives back the code it opened with.
              if (code !== currency) setEdited(true);
              setCurrency(code);
            }}
            readOnly={isBusy}
          />
        </div>
        <Button type="submit" label={isLeft ? t.save : t.create} busy={isBusy} />
      </form>
    </Screen>
  );
}
