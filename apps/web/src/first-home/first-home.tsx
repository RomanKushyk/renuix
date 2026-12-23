import { HomeSchema } from '@renuix/core';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { guessCurrency } from '../currencies';
import { homeInTheMaking, useHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { CurrencyField } from '../parts/currency-field';
import { Field } from '../parts/field';
import { refusalOf } from '../parts/refusals';
import { ErrorLine } from '../parts/states';
import { useSignInAgain } from '../session';
import { Screen } from '../shell/screen';

/** A name and a currency, both guessed [Sign-in and settings]. */
export function FirstHome() {
  const { firstHome: t, signIn, refusal } = useT();
  const queryClient = useQueryClient();
  const signInAgain = useSignInAgain();
  // One id for all the tries, or a second one would make a second home. A sign-in in between draws
  // the screen anew, over a home that is still on its way.
  const [before] = useState(() => homeInTheMaking(queryClient));
  const [id] = useState(() => before?.id ?? crypto.randomUUID());
  const { state, said, change, retry } = useHome(id);

  // Until it is typed the name follows the language.
  const [typed, setTyped] = useState(before?.name);
  const name = typed ?? t.home;
  const [currency, setCurrency] = useState(
    () => before?.currency ?? guessCurrency(navigator.language),
  );
  const [isNameless, setNameless] = useState(false);
  /** The rule a press broke, so nothing was sent. */
  const [broken, setBroken] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  const unsaved = said(id);
  const error = broken ?? (unsaved && ('error' in unsaved ? unsaved.error : 'api.unavailable'));
  // Once it is stored the app opens by itself (src/session.ts).
  const isBusy = state.home !== null && !error;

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
    const sent = homeInTheMaking(queryClient);
    if (!sent) {
      const answer = change((base) => ({ ...base, op: 'home.create', home }));
      setBroken(answer.ok ? null : answer.error);
      return;
    }
    // The first may be stored though its answer was lost, so what is new goes after it. Changes held
    // for a fast clock let nothing in until they are tried again.
    retry();
    const fields = {
      ...(sent.name !== home.name && { name: home.name }),
      ...(sent.currency !== currency && { currency }),
    };
    if (Object.keys(fields).length === 0) return setBroken(null);
    const answer = change((base) => ({ ...base, op: 'home.update', fields }));
    setBroken(answer.ok ? null : answer.error);
  }

  const { why, step } = refusalOf(error ?? '');
  const isSilent = error === 'api.unavailable';
  return (
    <Screen name={t.title} lead={t.lead}>
      {error && (
        <div className="fade-part mb-24">
          <ErrorLine
            lead={t.notCreated}
            rest={isSilent ? `${refusal.why[why]} ${signIn.tryAgain}` : refusal.why[why]}
            step={step === 'signIn' ? refusal.step.signIn : undefined}
            onStep={signInAgain}
          />
        </div>
      )}
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-24">
        <div className="flex flex-col gap-16">
          <Field
            ref={field}
            on="outside"
            label={t.name}
            autoComplete="off"
            value={name}
            onChange={({ target }) => setTyped(target.value)}
            readOnly={isBusy}
            error={isNameless ? t.noName : undefined}
          />
          <CurrencyField on="outside" value={currency} onChange={setCurrency} readOnly={isBusy} />
        </div>
        <Button type="submit" label={t.create} busy={isBusy} />
      </form>
    </Screen>
  );
}
