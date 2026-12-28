import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { Sheet } from '../parts/sheet';
import { toFreshSignIn } from '../session';

/** What `auth.signInAgain` says: the session is alive, and too old for what was pressed [Auth]. */
export function SignInAgain({
  open,
  title,
  onClose,
}: {
  open: boolean;
  /** What the sign-in is for. */
  title: string;
  onClose: () => void;
}) {
  const { refusal } = useT();
  const queryClient = useQueryClient();
  const router = useRouter();
  return (
    <Sheet holds="form" open={open} title={title} onClose={onClose}>
      <div className="mt-20 flex flex-col">
        <Button
          label={refusal.step.signIn}
          onClick={() => void toFreshSignIn(queryClient, router)}
        />
      </div>
    </Sheet>
  );
}
