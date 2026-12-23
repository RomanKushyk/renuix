// Who is signed in, and what a change of that does to the page [Web stack, Auth].
import { onlineManager, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, SILENT_RETRIES, readSession, startGoogle, type Person } from './home/api';
import { forgetHomes, resumeHomes, unsentIn, type UnsentChanges } from './home/use-home';
import { isOutside } from './shell/way';

/** What a tab remembers of the person until they are back: signing in with Google leaves the page. */
interface Kept {
  /** The last one signed in here. */
  readonly userId?: string;
  /** The address they left, or were on their way to. */
  readonly left?: string;
  /** What they had not sent when the page was left. */
  readonly unsent?: UnsentChanges;
}
const KEY = 'renuix.session';
/** What the browser would not keep: it lasts as long as the page. */
let unkept: Kept | undefined;

function kept(): Kept {
  if (unkept) return unkept;
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Kept;
  } catch {
    // A browser told to keep nothing throws here.
    return {};
  }
}
function keep(next: Kept) {
  unkept = undefined;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    unkept = next;
  }
}

/** Whose home the page itself has in memory. */
const shownTo = new WeakMap<QueryClient, string>();

/** The person as they become known: the one before goes on, and of anyone else nothing is left. */
function enter(queryClient: QueryClient, { userId }: Person) {
  const { userId: before, left, unsent } = kept();
  // Back may bring a page of the one before whole, after another has signed in at this tab.
  if ((shownTo.get(queryClient) ?? before) !== userId) forgetHomes(queryClient);
  shownTo.set(queryClient, userId);
  resumeHomes(queryClient, before === userId ? unsent : undefined);
  // An address opened by someone not signed in yet is theirs, whoever they turn out to be.
  keep({ userId, left: before === undefined || before === userId ? left : undefined });
}

const SESSION = ['session'];

export function signedIn(queryClient: QueryClient, person: Person) {
  enter(queryClient, person);
  queryClient.setQueryData<Person | null>(SESSION, person);
}

/** Where someone at an address has to be instead, once it is known whether they are signed in. */
export function placeFor(
  queryClient: QueryClient,
  { pathname, href }: { pathname: string; href: string },
): string | null {
  const person = queryClient.getQueryData<Person | null>(SESSION);
  if (person === undefined || isOutside(pathname) !== !!person) return null;
  if (person) return kept().left ?? '/supplies';
  keep({ ...kept(), left: href });
  return '/sign-in';
}
/** They are there. */
export const arrived = () => {
  if (kept().left !== undefined) keep({ ...kept(), left: undefined });
};

const isExpired = (error: unknown) =>
  error instanceof ApiError && error.key === 'auth.sessionExpired';

const sessionQuery = (queryClient: QueryClient) => ({
  queryKey: SESSION,
  /** Null when nobody is signed in. */
  queryFn: async (): Promise<Person | null> => {
    try {
      const person = await readSession();
      enter(queryClient, person);
      return person;
    } catch (error) {
      // One that ends while the page is open is said where it is met, and the screen stays.
      if (isExpired(error) && !queryClient.getQueryData(SESSION)) return null;
      throw error;
    }
  },
  retry: (failures: number, error: Error) =>
    !isExpired(error) && failures < SILENT_RETRIES && onlineManager.isOnline(),
  // With no connection it would wait for one in silence, over an empty page.
  networkMode: 'always' as const,
  refetchOnReconnect: true,
});

export type SessionState = 'unknown' | 'silent' | 'in' | 'out';

/** For the root of the page alone: it reads the session again when the person comes back to it. */
export function useSession(): { state: SessionState; again: () => void } {
  const { data, error, refetch } = useQuery(sessionQuery(useQueryClient()));
  // Asked again, a query forgets its error; the words stay until there is an answer.
  const [isSilent, setSilent] = useState(false);
  if (data === undefined && error && !isSilent) setSilent(true);
  const state = data ? 'in' : data === null ? 'out' : isSilent ? 'silent' : 'unknown';
  return { state, again: () => void refetch() };
}

/** The step "Sign in" on a screen whose session has ended. */
export function useSignInAgain() {
  const queryClient = useQueryClient();
  return () => queryClient.setQueryData<Person | null>(SESSION, null);
}

/** Off to Google. The page goes, and what it had not sent is kept for the way back. */
export async function goToGoogle(queryClient: QueryClient) {
  const url = await startGoogle();
  // Back from a trip that was given up, the page has none of its own and the earlier ones wait.
  keep({ ...kept(), unsent: { ...kept().unsent, ...unsentIn(queryClient) } });
  window.location.assign(url);
}

/** Whether the browser has a session after all, as when the page was read twice. */
export const sessionAfterAll = () => readSession().catch(() => null);
