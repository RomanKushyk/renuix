import { refusalOf } from '../parts/refusals';
import { useSignInAgain } from '../session';
import type { Unsaved } from './outbox';
import type { useMyHome } from './use-home';

/** What the link under a change that failed does [Shared parts]. `toForm` opens the form the change
 *  was made in, where there is one. */
export function useNextStep({ change, retry, dismiss }: ReturnType<typeof useMyHome>) {
  const signInAgain = useSignInAgain();
  return ({ op, about, error }: Unsaved, toForm?: () => void) => {
    const { step, unsaved } = refusalOf(error);
    if (step === 'signIn') return signInAgain();
    if (unsaved || error === 'op.stampAhead') return retry();
    // Taken in, it clears the refusal itself; refused at once, it leaves the words where they are.
    if (step === 'tryAgain') return void change((base) => ({ ...op, ...base }));
    dismiss(about);
    if (step === 'refresh') retry();
    else toForm?.();
  };
}
