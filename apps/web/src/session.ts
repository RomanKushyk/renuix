// Who is signed in, and what a change of that does to the page [Web stack, Auth].
import {
  onlineManager,
  skipToken,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  ApiError,
  SILENT_RETRIES,
  endSession,
  readSession,
  startGoogle,
  type Person,
} from './home/api';
import { SESSION, asPerson, checkPerson, personOf, setPerson } from './home/person';
import {
  forgetHomes,
  homesErrorNow,
  homesNow,
  resumeHomes,
  unsentIn,
  useHomes,
  type UnsentChanges,
} from './home/use-home';
import { type Area, areaOf } from './shell/way';

/** What a tab remembers of the person until they are back: signing in with Google leaves the page. */
interface Kept {
  /** The last one signed in here. */
  readonly userId?: string;
  /** The address they left, or were on their way to. */
  readonly left?: string;
  /** What they had not sent when the page was left. */
  readonly unsent?: UnsentChanges;
  /** What the first home's fields held then. */
  readonly unfinished?: Unfinished;
  /** A passkey is offered to them, and they have not answered. */
  readonly offer?: true;
  /** The app asked them to sign in while their session is alive, as adding a passkey may [Auth]. */
  readonly again?: true;
  /** They signed out here, and nobody has signed in since. */
  readonly isOut?: true;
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
  listeners.forEach((changed) => changed());
}
const listeners = new Set<() => void>();
const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};
const useKept = <Name extends keyof Kept>(name: Name) =>
  useSyncExternalStore(subscribe, () => kept()[name]);

/** The person as they become known: the one before goes on, and of anyone else nothing is left. */
function enter(queryClient: QueryClient, { userId }: Person, signIn?: { offers?: boolean }) {
  const { userId: before, left, unsent, unfinished, offer, again } = kept();
  // Back may bring a page of the one before whole, after another has signed in at this tab.
  const isAnother = (personOf(queryClient) ?? before) !== userId;
  // First, because what is forgotten is read again at once, and in this person's name.
  setPerson(queryClient, userId);
  if (isAnother) forgetHomes(queryClient);
  resumeHomes(queryClient, before === userId ? unsent : undefined);
  const isSame = before === userId;
  if (isAnother) queryClient.setQueryData<Unfinished | null>(UNFINISHED, null);
  // Back from Google the page has none of its own; one that stayed holds the later text.
  else if (isSame && unfinished && !unfinishedNow(queryClient))
    queryClient.setQueryData<Unfinished | null>(UNFINISHED, unfinished);
  // An address opened by someone not signed in yet is theirs, whoever they turn out to be. What was
  // typed waits for its screen, which a page read twice may never draw.
  keep({
    userId,
    left: before === undefined || isSame ? left : undefined,
    unfinished: isSame && !isAnother ? unfinished : undefined,
    // One the app itself asked for brings no offer, and leads back to one that waits.
    offer: (isSame && offer) || (signIn?.offers && !again) || undefined,
    again: isSame && !signIn ? again : undefined,
  });
}

export function signedIn(
  queryClient: QueryClient,
  person: Person,
  /** Whether a passkey may be offered to them, if they have a home. */
  { offers = false } = {},
) {
  enter(queryClient, person, { offers });
  queryClient.setQueryData<Person | null>(SESSION, person);
}

/** A first home whose fields hold what was not sent, and what they hold. */
export interface Unfinished {
  readonly homeId: string;
  readonly name: string;
  readonly currency: string;
}
/** Null when no first home is unfinished. */
const UNFINISHED = ['unfinished-home'];

const unfinishedNow = (queryClient: QueryClient) =>
  queryClient.getQueryData<Unfinished | null>(UNFINISHED) ?? undefined;

/** What a first home held over a sign-in, for the screen that holds it again: the tab lets it go,
 *  as GitHub's session-resume does once a field is restored. */
export function takeUnfinished(queryClient: QueryClient) {
  if (kept().unfinished) keep({ ...kept(), unfinished: undefined });
  return unfinishedNow(queryClient);
}

/** Keeps the person on the first home, though it is stored: the way on is their press. It outlives
 *  the screen, which a sign-in takes away, until the person is in the app. */
export function useUnfinished(unfinished: Unfinished | null) {
  const queryClient = useQueryClient();
  const { homeId, name, currency } = unfinished ?? {};
  useEffect(() => {
    queryClient.setQueryData<Unfinished | null>(
      UNFINISHED,
      homeId && name !== undefined && currency ? { homeId, name, currency } : null,
    );
  }, [queryClient, homeId, name, currency]);
}

/** The area someone at an address has to be in; undefined until it is known. */
function areaFor(
  person: Person | null | undefined,
  homes: object | undefined,
  unfinished: Unfinished | null | undefined,
  { offer, again }: Pick<Kept, 'offer' | 'again'>,
  pathname: string,
): Area | undefined {
  if (person === undefined) return undefined;
  // Asked to sign in again they may, and going anywhere else gives it up.
  if (person === null || (again && areaOf(pathname) === 'sign-in')) return 'sign-in';
  if (homes && unfinished && Object.hasOwn(homes, unfinished.homeId)) return 'first-home';
  if (homes && Object.keys(homes).length === 0) return 'first-home';
  if (homes) return offer ? 'passkey' : 'app';
  // No home yet is only ever the server's answer. In the app the screens say what did not arrive.
  return areaOf(pathname) === 'app' && !offer ? 'app' : undefined;
}

/** Where someone at an address has to be instead, once it is known. */
export function placeFor(
  queryClient: QueryClient,
  { pathname, href }: { pathname: string; href: string },
): string | null {
  const here = areaOf(pathname);
  const person = queryClient.getQueryData<Person | null>(SESSION);
  const unfinished = unfinishedNow(queryClient);
  const area = areaFor(person, homesNow(queryClient), unfinished, kept(), pathname);
  if (area === undefined || area === here) return null;
  if (area === 'app') return kept().left ?? '/supplies';
  // A new home has nothing yet at the address that brought them, so it opens on Supplies, and no
  // passkey is offered to someone who had none.
  if (area === 'first-home') keep({ ...kept(), left: undefined, offer: undefined });
  else if (here === 'app') keep({ ...kept(), left: href });
  return `/${area}`;
}
/** They are there. */
export const arrived = () => {
  if (kept().left !== undefined) keep({ ...kept(), left: undefined });
};

/** They are not at the way in, so nobody is signing in again. */
export const leftWayIn = () => {
  if (kept().again) keep({ ...kept(), again: undefined });
};
/** The offer of a passkey is answered, either way. */
export const answerOffer = () => keep({ ...kept(), offer: undefined });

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

/** For the root of the page alone: it reads the session again when the person comes back to it. */
export function useArea(pathname: string): {
  /** Undefined until it is known. */
  area: Area | undefined;
  /** The key of why it could not be learned. */
  error: string | null;
  again: () => void;
} {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQuery(queryClient));
  const asks = { offer: useKept('offer'), again: useKept('again') };
  // The check of a sign-in would give the read up, and it would wait to be tried again.
  const homes = useHomes(!!session.data && !asks.again);
  // Set by the screen and never asked for.
  const unfinished = useQuery<Unfinished | null>({ queryKey: UNFINISHED, queryFn: skipToken });
  const area = areaFor(session.data, homes.data?.records, unfinished.data, asks, pathname);
  // In the app no first home is left to finish, whether it was saved or another home came first.
  // A first home on its way out may still say it is unfinished.
  const isLeftOver = area === 'app' && (!!unfinished.data || !!kept().unfinished);
  useEffect(() => {
    if (!isLeftOver) return;
    queryClient.setQueryData<Unfinished | null>(UNFINISHED, null);
    keep({ ...kept(), unfinished: undefined });
  }, [queryClient, isLeftOver, unfinished.data]);

  const asked = session.data === undefined ? session : homes;
  const key =
    asked.error && (asked.error instanceof ApiError ? asked.error.key : 'api.unavailable');
  // With no connection the homes would be waited for in silence.
  const fault = key ?? (asked.isPaused ? 'api.unavailable' : null);
  // Asked again, a query forgets its error; the words stay until there is an answer.
  const [said, setSaid] = useState<string | null>(null);
  const error = area === undefined ? (fault ?? said) : null;
  if (error !== said) setSaid(error);
  return { area, error, again: () => void asked.refetch() };
}

/** Who is signed in. Heard and not asked for: the root of the page does that. */
export const usePerson = () =>
  useQuery({ ...sessionQuery(useQueryClient()), enabled: false }).data ?? undefined;

/** Whose the page is, also while they sign in again: what is typed is nobody else's. */
export function usePersonId() {
  usePerson();
  return personOf(useQueryClient());
}

/** The step "Sign in" on a screen whose session has ended. */
export function useSignInAgain() {
  const queryClient = useQueryClient();
  return () => queryClient.setQueryData<Person | null>(SESSION, null);
}

/** The same where the homes never arrived: first off the page Google or a code led to, whose address
 *  is spent. Meanwhile the session may be there again, from another tab. */
export function useSignInAnew() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const signInAgain = useSignInAgain();
  return async () => {
    await router.navigate({ to: '/sign-in', replace: true });
    if (homesErrorNow(queryClient) === 'auth.sessionExpired') signInAgain();
  };
}

/** To the way in with a session still alive, because Cognito wants a sign-in of the last hour. It
 *  leads back to where they are [Auth]. */
export async function toFreshSignIn(queryClient: QueryClient, router: Router) {
  const { pathname, href } = router.state.location;
  const { email } = queryClient.getQueryData<Person | null>(SESSION) ?? {};
  keep({ ...kept(), again: true, left: areaOf(pathname) === 'app' ? href : kept().left });
  await router.navigate({ to: '/sign-in', state: { email } });
}

type Router = ReturnType<typeof useRouter>;

/** Off the home's screens, and then the home itself: one still drawn would read it again. */
async function leaveHome(queryClient: QueryClient, router: Router) {
  queryClient.setQueryData<Person | null>(SESSION, null);
  await router.navigate({ to: '/sign-in', replace: true });
  forgetHomes(queryClient);
}

/** Here only once the server has done it, so when it could not nothing is lost. The tab still knows who
 *  it was: an address Back leads to is not for the next person. */
export async function signOut(queryClient: QueryClient, router: Router) {
  await asPerson(queryClient, async (userId) => {
    try {
      await checkPerson(userId);
    } catch (error) {
      // One that has ended is theirs to leave.
      if (!isExpired(error)) throw error;
    }
    await endSession();
  });
  keep({ userId: kept().userId, isOut: true });
  await leaveHome(queryClient, router);
}

/** For the root of the page alone: Back may bring a page whole, its home in it, after its person has
 *  signed out on a later one (web.dev, *Back/forward cache*). */
export function useLeftWhenBack() {
  const queryClient = useQueryClient();
  const router = useRouter();
  useEffect(() => {
    const check = ({ persisted }: PageTransitionEvent) => {
      const shown = personOf(queryClient);
      const { userId, isOut } = kept();
      if (!persisted || !shown || (userId === shown && !isOut)) return;
      // At the way in already, the page keeps its step.
      if (queryClient.getQueryData(SESSION)) void leaveHome(queryClient, router);
      else forgetHomes(queryClient);
      // Someone else may be signed in by now.
      void queryClient.invalidateQueries({ queryKey: SESSION });
    };
    window.addEventListener('pageshow', check);
    return () => window.removeEventListener('pageshow', check);
  }, [queryClient, router]);
}

/** Off to Google. The page goes, and what it had not sent is kept for the way back. */
export async function goToGoogle(queryClient: QueryClient, signal: AbortSignal) {
  const url = await startGoogle();
  signal.throwIfAborted();
  // Back from a trip that was given up, the page has none of its own and the earlier ones wait.
  keep({
    ...kept(),
    unsent: { ...kept().unsent, ...unsentIn(queryClient) },
    unfinished: unfinishedNow(queryClient) ?? kept().unfinished,
  });
  window.location.assign(url);
}

/** Whether the browser has a session after all, as when the page was read twice. One that was alive
 *  before the sign-in says nothing of it. */
export const sessionAfterAll = async () => (kept().again ? null : readSession().catch(() => null));
