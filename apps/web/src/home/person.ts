// Whose home the page holds, and the requests made in their name [Auth]. The session is a cookie of
// every tab, so another person may have signed in since.
import type { QueryClient } from '@tanstack/react-query';
import { ApiError, readSession } from './api';

export const SESSION = ['session'];

const shownTo = new WeakMap<QueryClient, string>();
export const personOf = (queryClient: QueryClient) => shownTo.get(queryClient);
export const setPerson = (queryClient: QueryClient, userId: string) =>
  void shownTo.set(queryClient, userId);

/** Asks the home's API as that person. Refused for someone else's session, the page asks who is
 *  signed in, and until it knows this is a request with no answer, to be tried again. */
export async function asPerson<T>(
  queryClient: QueryClient,
  request: (userId: string) => Promise<T>,
): Promise<T> {
  try {
    return await request(personOf(queryClient) ?? '');
  } catch (error) {
    if (!(error instanceof ApiError) || error.key !== 'auth.otherPerson') throw error;
    // One already on its way is left to answer: given up, it would still say who it found.
    void queryClient.invalidateQueries({ queryKey: SESSION }, { cancelRefetch: false });
    throw new ApiError('api.unavailable');
  }
}

/** For what the relay does to whoever the cookie names: refused, as above, when that is not they. */
export async function checkPerson(userId: string) {
  if ((await readSession()).userId !== userId) throw new ApiError('auth.otherPerson');
}
