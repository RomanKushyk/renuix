import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { UserKey } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as z from 'zod';
import { ApiError, checkGoogle, checkPasskey, sendCode, startPasskey } from '../home/api';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { Field } from '../parts/field';
import { goToGoogle, sessionAfterAll, signedIn } from '../session';
import { Screen } from '../shell/screen';
import { GoogleButton } from './google-button';
import { PASSKEYS_HERE, askForPasskey } from './passkeys';
import { Refused } from './refused';

export const keyOf = (error: unknown) =>
  error instanceof ApiError ? error.key : 'api.unavailable';

/** As the relay reads one (infra/src/auth.ts). */
const Email = z.email().max(128);

/** Google, or an address for a code or a passkey [Sign-in and settings]. */
export function WaysIn({ google }: { google?: { isBusy: boolean; error: string | null } }) {
  const t = useT().signIn;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const typed = useLocation({ select: ({ state }) => state.email });
  const [email, setEmail] = useState(typed ?? '');
  const [fault, setFault] = useState<'noEmail' | 'notEmail'>();
  const [step, setStep] = useState<'google' | 'code' | 'passkey'>();
  const [refused, setRefused] = useState<string | null>();
  const field = useRef<HTMLInputElement>(null);
  const { data: hasPasskeys } = useQuery(PASSKEYS_HERE);

  const busy = google?.isBusy ? 'google' : step;
  // What Google's return was refused with stands until the person tries something else, and does not
  // come back with them from the code.
  const error = refused === undefined && typed === undefined ? google?.error : refused;

  // Signing in again can be given up for the app, and what was begun here must not follow there.
  const begun = useRef<AbortController>(null);
  useEffect(() => () => begun.current?.abort(), []);

  // Back from Google brings the page as it was left, its button still busy.
  useEffect(() => {
    const free = ({ persisted }: PageTransitionEvent) => {
      if (persisted) setStep(undefined);
    };
    window.addEventListener('pageshow', free);
    return () => window.removeEventListener('pageshow', free);
  }, []);

  async function take(
    way: 'google' | 'code' | 'passkey',
    go: (signal: AbortSignal) => Promise<void>,
  ) {
    begun.current = new AbortController();
    setStep(way);
    setRefused(null);
    setFault(undefined);
    try {
      await go(begun.current.signal);
    } catch (reason) {
      setRefused(keyOf(reason));
      setStep(undefined);
    }
  }

  /** A code and a passkey both start from the address in the field. */
  function takeWithAddress(
    way: 'code' | 'passkey',
    go: (address: string, signal: AbortSignal) => Promise<void>,
  ) {
    if (busy) return;
    const address = email.trim();
    if (!Email.safeParse(address).success) {
      setFault(address ? 'notEmail' : 'noEmail');
      field.current?.focus();
      return;
    }
    void take(way, (signal) => go(address, signal));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    takeWithAddress('code', async (address, signal) => {
      const challenge = await sendCode(address);
      signal.throwIfAborted();
      // Kept with this place in the history, so the way back here has the address in the field.
      await navigate({ to: '.', search: true, state: { email: address }, replace: true });
      await navigate({
        to: '/sign-in/code',
        state: { code: { email: address, challenge, sentAt: Date.now() } },
      });
    });
  }

  const withPasskey = () =>
    takeWithAddress('passkey', async (address, signal) => {
      const { challenge, options } = await startPasskey(address);
      const credential = await askForPasskey(options, signal);
      signedIn(queryClient, await checkPasskey({ email: address, challenge, credential }));
    });

  return (
    <Screen name={t.title} lead={t.lead}>
      {error && <Refused error={error} more={t.tryAgain} />}
      <GoogleButton
        busy={busy === 'google'}
        onClick={() => {
          if (!busy) void take('google', (signal) => goToGoogle(queryClient, signal));
        }}
      />
      <p className="my-20 flex items-center gap-12 text-small text-muted before:grow before:border-t before:border-hairline after:grow after:border-t after:border-hairline">
        {t.or}
      </p>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-16">
        <Field
          ref={field}
          on="outside"
          label={t.email}
          type="email"
          autoComplete="email"
          value={email}
          onChange={({ target }) => setEmail(target.value)}
          readOnly={busy === 'code' || busy === 'passkey'}
          error={fault && t[fault]}
        />
        <Button type="submit" label={t.getCode} busy={busy === 'code'} />
      </form>
      {hasPasskeys && (
        <div className="mt-12 flex flex-col">
          <Button
            variant="plain"
            icon={UserKey}
            label={t.passkey}
            busy={busy === 'passkey'}
            onClick={withPasskey}
          />
        </div>
      )}
    </Screen>
  );
}

/** The page Google returns to: the same screen, its button busy until the relay has answered. */
export function FromGoogle({ carried }: { carried: string }) {
  const queryClient = useQueryClient();
  // A query and not an effect: the code works once, and an effect may run twice.
  const { error } = useQuery({
    queryKey: ['google', carried],
    queryFn: async () => {
      try {
        signedIn(queryClient, await checkGoogle(Object.fromEntries(new URLSearchParams(carried))));
      } catch (reason) {
        // Spent by the same page read twice, or the answer was lost: they may be signed in.
        const person = await sessionAfterAll();
        if (!person) throw reason;
        signedIn(queryClient, person);
      }
      return true;
    },
    retry: false,
    retryOnMount: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: 'always',
  });
  // Still busy once they are in: the screen stands until the next one is known.
  return <WaysIn google={{ isBusy: !error, error: error && keyOf(error) }} />;
}
