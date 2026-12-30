import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker, useRouter } from '@tanstack/react-router';
import { LogOut, Trash2, UserKey } from 'lucide-react';
import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react';
import { date, dayOf } from '../format';
import { type ApiError, type Passkey, SILENT_RETRIES } from '../home/api';
import { useReadAgain } from '../home/not-read';
import { unsentCount, useUnsentCount } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { Button, IconButton } from '../parts/button';
import { Sheet, type SheetProps } from '../parts/sheet';
import { ErrorLine, NotLoaded, useLate } from '../parts/states';
import { signOut, usePerson, usePersonId } from '../session';
import { areaOf } from '../shell/way';
import {
  PASSKEYS_HERE,
  addNewPasskey,
  deleteOwnPasskey,
  forgetPasskey,
  readOwnPasskeys,
} from '../sign-in/passkeys';
import { RefusedLine } from '../sign-in/refused';
import { SignInAgain } from '../sign-in/sign-in-again';
import { keyOf } from '../sign-in/ways-in';

/** The most Cognito keeps for a person; it has no refusal of its own for one more. */
const MOST = 20;

/** The person's address, the way out, and their passkeys [Sign-in and settings, The account]. */
export function Account() {
  return (
    // Nothing asked of one person or said to them is left for the next.
    <div key={usePersonId()} className="flex flex-col gap-20">
      <Email />
      <Passkeys />
    </div>
  );
}

function Section({
  name,
  heading,
  children,
}: {
  name: string;
  /** For what takes focus when a row that had it is gone. */
  heading?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  return (
    <section>
      <h2
        ref={heading}
        tabIndex={-1}
        className="mx-16 mb-8 w-fit rounded-[5px] text-row outline-offset-2 outline-accent focus-visible:outline-2"
      >
        {name}
      </h2>
      {children}
    </section>
  );
}

const Card = ({ children }: { children: ReactNode }) => (
  <div className="divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-card">
    {children}
  </div>
);

/** One question before what nothing brings back [Interaction rules]. */
function Question({
  open,
  title,
  text,
  yes,
  no,
  onYes,
  onNo,
  returnTo,
}: {
  open: boolean;
  title: string;
  text?: string;
  yes: string;
  no: string;
  onYes: () => void;
  onNo: () => void;
  returnTo?: SheetProps['returnTo'];
}) {
  const id = useId();
  return (
    <Sheet
      holds="form"
      open={open}
      title={title}
      onClose={onNo}
      returnTo={returnTo}
      foot={
        <div className="flex flex-col gap-8">
          {/* The focus begins on the title, and the text under it would not be read out. */}
          <Button label={yes} aria-describedby={text && id} onClick={onYes} />
          <Button variant="secondary" label={no} onClick={onNo} />
        </div>
      }
    >
      {text && (
        <p id={id} className="mt-8 mb-8 text-body text-muted">
          {text}
        </p>
      )}
    </Sheet>
  );
}

function Email() {
  const { signIn, account: t } = useT();
  const queryClient = useQueryClient();
  const router = useRouter();
  const unsent = useUnsentCount();
  const [isAsked, setAsked] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const email = usePerson()?.email;
  // The page still stands for a moment when the person is out already.
  const [shown, setShown] = useState(email);
  if (email && email !== shown) setShown(email);

  // A change made while the server is asked would be lost with no question, and a failure not seen.
  useBlocker({
    disabled: !isBusy,
    enableBeforeUnload: false,
    shouldBlockFn: ({ next }) => areaOf(next.pathname) === 'app',
  });

  async function leave() {
    setAsked(false);
    setBusy(true);
    setRefused(null);
    try {
      await signOut(queryClient, router);
    } catch (reason) {
      setRefused(keyOf(reason));
      setBusy(false);
    }
  }

  return (
    <Section name={signIn.email}>
      <Card>
        <div className="flex flex-col items-start gap-12 p-16">
          <p className="text-body wrap-anywhere">{shown}</p>
          <Button
            variant="secondary"
            icon={LogOut}
            label={t.signOut}
            busy={isBusy}
            onClick={() => (unsentCount(queryClient) > 0 ? setAsked(true) : void leave())}
          />
          {refused && (
            <div className="fade-part">
              <RefusedLine error={refused} lead={signIn.failed.notSignedOut} />
            </div>
          )}
        </div>
      </Card>
      <Question
        open={isAsked}
        title={t.signingOut.title}
        // They may all be sent while it asks.
        text={unsent > 0 ? t.signingOut.unsent(unsent) : undefined}
        yes={t.signOut}
        no={t.signingOut.stay}
        onYes={() => void leave()}
        onNo={() => setAsked(false)}
      />
    </Section>
  );
}

/** What the last press came to, over the button. */
type Note = { of: 'full' | 'already' } | { of: 'notAdded' | 'notDeleted'; error: string };

function Passkeys() {
  const { signIn, account: t, ...rest } = useT();
  const queryClient = useQueryClient();
  const queryKey = ['passkeys', usePersonId()];
  const list = useQuery<readonly Passkey[], ApiError>({
    queryKey,
    queryFn: () => readOwnPasskeys(queryClient),
    retry: (failures, { key }) =>
      key === 'api.unavailable' && failures < SILENT_RETRIES && onlineManager.isOnline(),
    // With no connection it would wait for one in silence.
    networkMode: 'always',
    refetchOnReconnect: true,
    // Nothing of it is left for whoever signs in next.
    gcTime: 0,
  });
  const { data: keys, error } = list;
  const againAfter = useReadAgain({ retry: () => void list.refetch() });
  const { data: canAdd } = useQuery(PASSKEYS_HERE);

  const heading = useRef<HTMLHeadingElement>(null);
  const [note, setNote] = useState<Note>();
  const [isAdding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<string>();
  // Both keep their words while the sheet leaves.
  const [asked, setAsked] = useState<{ key: Passkey; isLast: boolean; from: HTMLElement }>();
  const [isAsked, setIsAsked] = useState(false);
  const [tooLate, setTooLate] = useState<keyof typeof signIn.again>('toAdd');
  const [isTooLate, setIsTooLate] = useState(false);

  function refuse(of: 'notAdded' | 'notDeleted', reason: unknown) {
    const key = keyOf(reason);
    if (key !== 'auth.signInAgain') return setNote({ of, error: key });
    setTooLate(of === 'notAdded' ? 'toAdd' : 'toDelete');
    setIsTooLate(true);
  }

  // The browser's window must not open over the page they went to.
  const begun = useRef<AbortController>(null);
  useEffect(() => () => begun.current?.abort(), []);

  async function add() {
    const { signal } = (begun.current = new AbortController());
    setNote(undefined);
    setAdding(true);
    // Before the list is there it is waited for: it tells whether one more may be added, and a read
    // that began before the key was would not have it. When it does not arrive the card says so.
    const listed = keys ?? (await list.refetch()).data;
    if (signal.aborted) return;
    if (!listed || listed.length >= MOST) {
      if (listed) setNote({ of: 'full' });
      return setAdding(false);
    }
    try {
      if (await addNewPasskey(queryClient, signal)) await list.refetch();
      else setNote({ of: 'already' });
    } catch (reason) {
      refuse('notAdded', reason);
    }
    setAdding(false);
  }

  async function erase({ key: { id }, from }: NonNullable<typeof asked>) {
    setIsAsked(false);
    setNote(undefined);
    setDeleting(id);
    try {
      await deleteOwnPasskey(queryClient, id).then(
        () => void forgetPasskey(id),
        (reason: unknown) => {
          // Gone already, which is what was asked for.
          if (keyOf(reason) !== 'auth.passkeyUnknown') throw reason;
        },
      );
      if (document.activeElement === from) heading.current?.focus({ preventScroll: true });
      queryClient.setQueryData<readonly Passkey[]>(queryKey, (listed) =>
        listed?.filter((key) => key.id !== id),
      );
      void list.refetch();
    } catch (reason) {
      refuse('notDeleted', reason);
    }
    setDeleting(undefined);
  }

  const nameOf = ({ name }: Passkey) => name ?? t.passkey;
  const isEmpty = keys?.length === 0;
  const addButton = canAdd && (
    <Button
      variant="secondary"
      icon={UserKey}
      label={signIn.offer.add}
      busy={isAdding}
      onClick={() => void add()}
    />
  );
  return (
    <Section name={t.passkeys} heading={heading}>
      {!keys && !error && <Reading>{addButton}</Reading>}
      {(keys || error) && (
        <Card>
          {error && (
            <div className="p-16">
              <NotLoaded error={error.key} older={!!keys} bare onStep={againAfter(error.key)} />
            </div>
          )}
          {keys && !isEmpty && (
            <ul className="divide-y divide-hairline">
              {keys.map((key) => (
                <li
                  key={key.id}
                  className="flex items-center justify-between gap-12 py-12 pr-4 pl-16"
                >
                  <div className="min-w-0">
                    <p className="text-row wrap-anywhere">{nameOf(key)}</p>
                    <p className="text-small text-muted">
                      {t.added}{' '}
                      <span className="font-data">{date(dayOf(new Date(key.addedAt)))}</span>
                    </p>
                  </div>
                  <IconButton
                    icon={Trash2}
                    label={t.delete(nameOf(key))}
                    busy={deleting === key.id}
                    onClick={({ currentTarget }) => {
                      // One at a time, or the answer to the first would be taken for the second's.
                      if (deleting) return;
                      setAsked({ key, isLast: keys.length === 1, from: currentTarget });
                      setIsAsked(true);
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
          {keys && (isEmpty || note || canAdd) && (
            <div className="flex flex-col items-start gap-12 p-16">
              {isEmpty && <p className="text-body text-muted">{t.none}</p>}
              {note && (
                <div className="fade-part">
                  <Said note={note} />
                </div>
              )}
              {addButton}
            </div>
          )}
        </Card>
      )}
      <Question
        open={isAsked}
        title={asked ? t.deleting.title(nameOf(asked.key)) : ''}
        text={asked?.isLast ? `${t.deleting.text} ${t.deleting.last}` : t.deleting.text}
        yes={rest.delete}
        no={rest.deleting.keep}
        onYes={() => asked && void erase(asked)}
        onNo={() => setIsAsked(false)}
        returnTo={(opener) => opener ?? heading.current}
      />
      <SignInAgain
        open={isTooLate}
        title={signIn.again[tooLate]}
        onClose={() => setIsTooLate(false)}
      />
    </Section>
  );
}

function Said({ note }: { note: Note }) {
  const { signIn, account: t } = useT();
  switch (note.of) {
    case 'full':
      return <ErrorLine {...t.full} />;
    case 'already':
      return (
        <p role="status" className="text-small text-muted">
          {t.already}
        </p>
      );
    case 'notAdded':
      return <RefusedLine error={note.error} lead={signIn.failed.passkeyNotAdded} />;
    case 'notDeleted':
      return <RefusedLine error={note.error} lead={signIn.failed.passkeyNotDeleted} />;
  }
}

/** Two rows as shapes with the button under them, once it has taken a second. */
function Reading({ children }: { children: ReactNode }) {
  const t = useT();
  const isLate = useLate();
  return (
    <>
      <p role="status" className="sr-only">
        {isLate && t.loading}
      </p>
      {isLate && (
        <div className="fade-part">
          <Card>
            {['w-[58%]', 'w-[44%]'].map((width) => (
              <div key={width} aria-hidden className="breathe px-16 py-12">
                <div className="flex h-(--text-row--line-height) items-center">
                  <div className={`h-12 rounded-[4px] bg-hairline ${width}`} />
                </div>
                <div className="flex h-(--text-small--line-height) items-center">
                  <div className="h-12 w-[28%] rounded-[4px] bg-hairline" />
                </div>
              </div>
            ))}
            {children && <div className="p-16">{children}</div>}
          </Card>
        </div>
      )}
    </>
  );
}
