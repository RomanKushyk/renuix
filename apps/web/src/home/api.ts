import type { Op } from '@renuix/core';

/** Why a request brought nothing: the API's own key, or `api.unavailable` when it did not answer. */
export class ApiError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}

/** A server that does not answer is tried this often before anything is said, as TanStack Query does. */
export const SILENT_RETRIES = 3;

// API Gateway gives an integration 30 seconds and no more, so a later answer cannot come. Without
// this a request on a dead connection holds up every one behind it.
const LONGEST_SILENCE = 30_000;

/** Only the API's own words count: a proxy's page or the gateway's bare 429 is no answer from it. */
async function request(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
  let status = 0;
  let body: unknown;
  const connection = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hear = () => {
    clearTimeout(timer);
    timer = setTimeout(() => connection.abort(), LONGEST_SILENCE);
  };
  try {
    hear();
    const response = await fetch(path, { ...init, signal: connection.signal });
    status = response.status;
    // Counted from the last piece: a large home on a slow line takes longer, a dead one says nothing.
    const pieces = new TransformStream<Uint8Array, Uint8Array>({
      transform(piece, out) {
        hear();
        out.enqueue(piece);
      },
    });
    body = await new Response(response.body?.pipeThrough(pieces)).json();
  } catch {
    // The gateway refuses a body past its size before the API sees it, in words of its own.
    if (status !== 413) throw new ApiError('api.unavailable');
  } finally {
    clearTimeout(timer);
  }
  const answer = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (status === 200) return answer;
  if (typeof answer.error === 'string') throw new ApiError(answer.error);
  throw new ApiError(status === 413 ? 'api.batchTooLarge' : 'api.unavailable');
}

/** The records of one read, by id. */
export async function read<T>(path: string, name: string) {
  const { [name]: records } = await request(path);
  if (typeof records !== 'object' || records === null) throw new ApiError('api.unavailable');
  return records as Readonly<Record<string, T>>;
}

/** The error of each op, in their order; null for one that is stored. */
export async function mutate(homeId: string, ops: readonly Op[]): Promise<(string | null)[]> {
  const { results } = await request('/mutations', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf': '1' },
    body: JSON.stringify({ homeId, ops }),
  });
  if (!Array.isArray(results) || results.length !== ops.length)
    throw new ApiError('api.unavailable');
  return results.map((result: { error?: string }) => result.error ?? null);
}
