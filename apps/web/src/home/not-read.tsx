import type { ReactNode } from 'react';
import { refusalOf } from '../parts/refusals';
import { Loading, MessageCard, NotLoaded, Offline } from '../parts/states';
import { useSignInAgain } from '../session';
import { useChangeNotes } from './change-notes';
import type { useMyHome } from './use-home';

type MyHome = ReturnType<typeof useMyHome>;

/** Whether the person may not see the home any more. */
export const isRefused = (reads: MyHome['reads']) =>
  Object.values(reads).some(({ error }) => error === 'api.notAMember');

/** Whether there is a list to show. Without the history or the coefficients every wear would be a
 *  guess, so nothing is made of it [Supplies and rooms, States]. */
export const isReadable = (reads: MyHome['reads']) =>
  reads.nodes.known && reads.replacements.known && reads.coefficients.known && !isRefused(reads);

/** The same for the coefficients, which need no history. */
export const isLibraryRead = (reads: MyHome['reads']) =>
  reads.nodes.known && reads.coefficients.known && !isRefused(reads);

/** The step of a read that brought nothing. */
export function useReadAgain({ retry }: Pick<MyHome, 'retry'>) {
  const signInAgain = useSignInAgain();
  return (error: string) => (refusalOf(error).step === 'signIn' ? signInAgain : retry);
}

/** The first read that brought nothing, by its key. */
export const errorOf = (reads: Partial<MyHome['reads']>) =>
  Object.values(reads).find((read) => read?.error)?.error;

/** What was not added, or went into a place that is gone, or whose delete or undo did not go through, on
 *  whichever screen is open: it has no row to say it on [Forms and organising, After Save]. */
export function Astray({ home }: { home: MyHome }) {
  const noteOn = useChangeNotes(home);
  return home.astray.map(({ about, name }) => (
    <div key={about} className="mb-12">
      <MessageCard name={name}>{noteOn(about)}</MessageCard>
    </div>
  ));
}

/** What a screen says of its reads: over it when it has arrived, and in its place until then. */
export function WhenRead({
  home,
  needs = 'history',
  shapes,
  children,
}: {
  home: MyHome;
  /** What has to arrive for there to be something to show: Rooms does without the history, and the
   *  library lacks nothing without it. */
  needs?: 'history' | 'rooms' | 'library';
  /** What stands there while it loads, when that is not the rows of a list. */
  shapes?: ReactNode;
  children: ReactNode;
}) {
  const { reads, offline, retry } = home;
  const againAfter = useReadAgain({ retry });
  if (isRefused(reads)) return <NotLoaded error="api.notAMember" older={false} onStep={retry} />;
  const isLibrary = needs === 'library';
  const error = errorOf(isLibrary ? { ...reads, replacements: undefined } : reads);
  const isWhole = isLibrary ? isLibraryRead(reads) : isReadable(reads);
  const isKnown = needs === 'rooms' ? reads.nodes.known : isWhole;
  // Without a connection there is no answer to expect, and that is said already.
  const isSaid = offline && error === 'api.unavailable';
  return (
    <>
      <div className="has-[p]:mb-12">
        <Offline offline={offline} />
      </div>
      {error && !isSaid && (
        <div className={isKnown ? 'mb-12' : ''}>
          <NotLoaded error={error} older={isWhole} onStep={againAfter(error)} />
        </div>
      )}
      {reads.nodes.known && <Astray home={home} />}
      {isKnown ? children : !error && !offline && <Loading>{shapes}</Loading>}
    </>
  );
}
