import type { Dict } from '../i18n/messages';
import { useT } from '../i18n/use-t';
import { ErrorLine } from '../parts/states';

type Words = keyof Dict['signIn']['refused'];

const WORDS: Readonly<Record<string, Words>> = {
  'auth.codeWrong': 'codeWrong',
  'auth.codeExpired': 'codeExpired',
  'auth.passkeyRefused': 'passkey',
  'auth.googleRefused': 'google',
  'auth.emailUnverified': 'emailUnverified',
  'auth.tooManyAttempts': 'tooManyAttempts',
  'auth.codesUsedUp': 'codesUsedUp',
  'auth.unavailable': 'unavailable',
  'api.unavailable': 'unavailable',
};
/** A key with no words of its own is a fault of the app's, or of a version it does not know. */
export const wordsOf = (key: string): Words => WORDS[key] ?? 'app';

/** What stopped a step of signing in, over what the person can do about it. */
export function Refused({
  error,
  lead,
  more,
  onAgain,
}: {
  /** The key the relay answered with. */
  error: string;
  /** What did not happen, when it was not signing in. */
  lead?: string;
  /** One sentence more after a server that did not answer. */
  more?: string;
  onAgain?: () => void;
}) {
  const { signIn, refusal } = useT();
  const words = wordsOf(error);
  const [what, next] = signIn.refused[words] as [string, string];
  const isSilent = words === 'unavailable';
  // A key that was not added is refused as a sign-in with one is, and has other words.
  const isNotAdded = words === 'passkey' && lead;
  return (
    <div className="fade-part mb-24">
      <ErrorLine
        lead={(isSilent || isNotAdded) && lead ? lead : what}
        rest={isNotAdded ? signIn.tryAgain : isSilent && more ? `${next} ${more}` : next}
        step={onAgain && refusal.step.tryAgain}
        onStep={onAgain}
      />
    </div>
  );
}
