import { useQueryClient } from '@tanstack/react-query';
import { UserKey } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, addPasskey, readSession, startNewPasskey } from '../home/api';
import { asPerson } from '../home/person';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { ErrorLine } from '../parts/states';
import { passkeyOffered } from '../preferences';
import { answerOffer, useSignInAgain } from '../session';
import { Screen } from '../shell/screen';
import { makePasskey } from './passkeys';
import { Refused } from './refused';
import { SignInAgain } from './sign-in-again';
import { keyOf } from './ways-in';

/** A passkey, offered once in a browser after a code [Sign-in and settings]. */
export function OfferPasskey() {
  const { signIn, refusal } = useT();
  const { offer: t, failed, again } = signIn;
  const queryClient = useQueryClient();
  const signInAgain = useSignInAgain();
  const [isBusy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [isTooLate, setTooLate] = useState(false);

  // Seen is offered, answered or not. This tab alone still holds it, for a reload.
  useEffect(() => passkeyOffered.choose('yes'), []);

  async function add() {
    setBusy(true);
    setRefused(null);
    try {
      // The relay adds a key to whoever the cookie names, and that is every tab's.
      const options = await asPerson(queryClient, async (userId) => {
        if ((await readSession()).userId !== userId) throw new ApiError('auth.otherPerson');
        return startNewPasskey();
      });
      const credential = await makePasskey(options);
      if (credential) await addPasskey(credential);
      // Still busy: the screen stands until the app is known.
      answerOffer();
    } catch (reason) {
      const key = keyOf(reason);
      if (key === 'auth.signInAgain') setTooLate(true);
      else setRefused(key);
      setBusy(false);
    }
  }

  return (
    <Screen name={t.title} lead={t.lead}>
      {refused === 'auth.sessionExpired' ? (
        <div className="fade-part mb-24">
          <ErrorLine
            lead={failed.passkeyNotAdded}
            rest={refusal.why.sessionEnded}
            step={refusal.step.signIn}
            onStep={signInAgain}
          />
        </div>
      ) : (
        refused && <Refused error={refused} lead={failed.passkeyNotAdded} />
      )}
      <div className="flex flex-col gap-8">
        <Button icon={UserKey} label={t.add} busy={isBusy} onClick={() => void add()} />
        <Button
          variant="plain"
          label={t.notNow}
          onClick={() => {
            if (!isBusy) answerOffer();
          }}
        />
      </div>
      <p className="mt-24 text-small text-muted">{t.later}</p>
      <SignInAgain open={isTooLate} title={again.toAdd} onClose={() => setTooLate(false)} />
    </Screen>
  );
}
