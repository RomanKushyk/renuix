import type { ReactNode } from 'react';
import { refusalOf } from '../parts/refusals';
import { Loading, NotLoaded, Offline } from '../parts/states';
import { useSignInAgain } from '../session';
import type { useMyHome } from './use-home';

type MyHome = ReturnType<typeof useMyHome>;

const isRefused = (reads: MyHome['reads']) =>
  Object.values(reads).some(({ error }) => error === 'api.notAMember');

/** Whether there is a list to show. Without the history or the coefficients every wear would be a
 *  guess, so nothing is made of it [Supplies and rooms, States]. */
export const isReadable = (reads: MyHome['reads']) =>
  reads.nodes.known && reads.replacements.known && reads.coefficients.known && !isRefused(reads);

/** What a list of items says of its reads: over it when it has arrived, and in its place until then. */
export function WhenRead({
  home: { reads, offline, retry },
  children,
}: {
  home: MyHome;
  children: ReactNode;
}) {
  const signInAgain = useSignInAgain();
  if (isRefused(reads)) return <NotLoaded error="api.notAMember" older={false} onStep={retry} />;
  const error = Object.values(reads).find((read) => read.error)?.error;
  const isKnown = isReadable(reads);
  // Without a connection there is no answer to expect, and that is said already.
  const isSaid = offline && error === 'api.unavailable';
  return (
    <>
      <div className="has-[p]:mb-12">
        <Offline offline={offline} />
      </div>
      {error && !isSaid && (
        <div className={isKnown ? 'mb-12' : ''}>
          <NotLoaded
            error={error}
            older={isKnown}
            onStep={refusalOf(error).step === 'signIn' ? signInAgain : retry}
          />
        </div>
      )}
      {isKnown ? children : !error && !offline && <Loading />}
    </>
  );
}
