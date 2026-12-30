import {
  apply,
  isLive,
  isWithin,
  type Coefficient,
  type Entry,
  type Home,
  type HomeState,
  type Op,
  type Replacement,
  type Stamp,
  type TreeNode,
} from '@renuix/core';
import {
  onlineManager,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { ApiError, SILENT_RETRIES, mutate, read } from './api';
import {
  createOutbox,
  isOver,
  isUnsent,
  madeNow,
  partOf,
  tick,
  type Box,
  type Change,
  type Outbox,
  type Part,
  type Unsaved,
  type Unsent,
  type Views,
} from './outbox';
import { asPerson } from './person';

/** One read's records, and when it began. */
interface Read<T> {
  readonly begun: number;
  readonly records: Readonly<Record<string, Entry<T>>>;
}
interface Reads {
  readonly homes?: Read<Home>;
  readonly nodes?: Read<TreeNode>;
  readonly replacements?: Read<Replacement>;
  readonly coefficients?: Read<Coefficient>;
}

const HOMES = ['homes'];

/** A read of the API. Only a server that does not answer is asked again: a refusal would repeat. */
const reading = <T>(path: string, name: Part, queryKey: string[]) => ({
  queryKey,
  queryFn: async ({ client }: { client: QueryClient }): Promise<Read<T>> => {
    const begun = tick();
    const records = await asPerson(client, (userId) => read<Entry<T>>(userId, path, name));
    return { begun, records };
  },
  retry: (failures: number, error: ApiError) =>
    error.key === 'api.unavailable' && failures < SILENT_RETRIES,
});

const outboxes = new WeakMap<QueryClient, Map<string, Outbox>>();
/** The page's one outbox for a home, whichever screens are open. */
function outboxOf(queryClient: QueryClient, homeId: string): Outbox {
  const own = outboxes.get(queryClient) ?? new Map<string, Outbox>();
  outboxes.set(queryClient, own);
  const sendAll = (ops: readonly Op[]) =>
    asPerson(queryClient, (userId) => mutate(userId, homeId, ops));
  const outbox =
    own.get(homeId) ??
    createOutbox(sendAll, (written) => {
      listMade(queryClient, homeId);
      if (written === null) return void queryClient.invalidateQueries({ queryKey: HOMES });
      for (const part of written)
        void queryClient.invalidateQueries({
          queryKey: part === 'homes' ? HOMES : [...HOMES, homeId, part],
          exact: true,
        });
    });
  own.set(homeId, outbox);
  return outbox;
}

/** The last reads with the changes they do not show yet applied to them. */
function viewsOf(homeId: string, reads: Reads, { changes, trouble }: Box): Views {
  const isNeeded = ({ op, storedAt }: Change) => {
    const part = partOf(op);
    const begun = part === 'labels' ? undefined : reads[part]?.begun;
    return storedAt === undefined || begun === undefined || begun < storedAt;
  };
  // An op that no longer fits what was read is left to the server, which decides.
  const withOps = (state: HomeState, ops: readonly Change[]) =>
    ops.reduce((before, { op }) => {
      const result = apply(before, op);
      return result.ok ? result.state : before;
    }, state);

  const needed = changes.filter(isNeeded);
  const stored = withOps(
    {
      homeId,
      home: reads.homes?.records[homeId] ?? null,
      nodes: reads.nodes?.records ?? {},
      replacements: reads.replacements?.records ?? {},
      labels: {},
      coefficients: reads.coefficients?.records ?? {},
    },
    needed.filter(({ storedAt }) => storedAt !== undefined),
  );
  // Refused for a fast clock, they are taken back until the person tries again [Shared parts].
  const isHeld = trouble === 'op.stampAhead';
  const unsent = needed.filter(({ storedAt }) => storedAt === undefined);
  return { stored, shown: isHeld ? stored : withOps(stored, unsent), isNeeded };
}

const statusOf = ({ data, error }: UseQueryResult<unknown, ApiError>, otherwise?: string) => ({
  /** Something was read, now or before. */
  known: data !== undefined,
  /** The key of why the last try brought nothing. */
  error: error?.key ?? otherwise ?? null,
});

/** A home as it is now, not at the last render: two changes may come from one press. */
function viewsNow(queryClient: QueryClient, homeId: string): Views {
  const last = <T>(...key: string[]) => queryClient.getQueryData<Read<T>>([...HOMES, ...key]);
  const reads = {
    homes: last<Home>(),
    nodes: last<TreeNode>(homeId, 'nodes'),
    replacements: last<Replacement>(homeId, 'replacements'),
    coefficients: last<Coefficient>(homeId, 'coefficients'),
  };
  return viewsOf(homeId, reads, outboxOf(queryClient, homeId).get());
}

// A person has one home for now. The empty id, while theirs is not known, is of a home with nothing.
const idIn = (homes?: Read<Home>) => Object.keys(homes?.records ?? {})[0] ?? '';

/** The person's home outside a component, as `useMyHome` shows it. */
export const myHomeNow = (queryClient: QueryClient): HomeState =>
  viewsNow(queryClient, idIn(queryClient.getQueryData(HOMES))).shown;

/** The same for one home by its id, as this page made it: it may not be in the list yet. */
export const homeNow = (queryClient: QueryClient, homeId: string): Home | undefined =>
  viewsNow(queryClient, homeId).shown.home?.value;

/** The person's home with every part read afresh, for a file made of it: one that does not arrive
 *  refuses them all. What a part names is in the ones read after it. */
export async function readMyHome(queryClient: QueryClient): Promise<HomeState> {
  const readPart = async <T>(path: string, name: Part, queryKey: string[]) => {
    // One on its way began too early, and would be taken for this one.
    await queryClient.cancelQueries({ queryKey, exact: true });
    // Else what was read before a clock was set back still counts as fresh, and nothing is asked.
    await queryClient.invalidateQueries({ queryKey, exact: true, refetchType: 'none' });
    const read = await queryClient.query<Read<T>, ApiError>(reading<T>(path, name, queryKey));
    const isLast = () => queryClient.getQueryData<Read<T>>(queryKey)?.begun === read.begun;
    return { read, isLast };
  };
  const readAll = async (): Promise<HomeState> => {
    const homes = await readPart<Home>('/homes', 'homes', HOMES);
    const homeId = idIn(homes.read);
    const parts = [homes];
    for (const part of ['replacements', 'nodes', 'coefficients'] as const)
      parts.push(await readPart(`/homes/${homeId}/${part}`, part, [...HOMES, homeId, part]));
    // One the page read again meanwhile may name what those before it lack.
    return parts.every(({ isLast }) => isLast()) ? viewsNow(queryClient, homeId).shown : readAll();
  };
  // A read would wait for the connection in silence.
  if (!onlineManager.isOnline()) throw new ApiError('api.unavailable');
  let stop = () => {};
  const lost = new Promise<never>((_, reject) => {
    stop = onlineManager.subscribe((online) => !online && reject(new ApiError('api.unavailable')));
  });
  try {
    return await Promise.race([readAll(), lost]);
  } finally {
    stop();
  }
}

/** A home stored just now is in the list before the list is read again, so it can be opened. With no
 *  list yet it makes one, or a first read begun before would arrive later and say there is no home. */
function listMade(queryClient: QueryClient, homeId: string) {
  const list = queryClient.getQueryData<Read<Home>>(HOMES) ?? { begun: 0, records: {} };
  if (Object.hasOwn(list.records, homeId)) return;
  const { home } = viewsNow(queryClient, homeId).stored;
  if (home)
    queryClient.setQueryData<Read<Home>>(HOMES, {
      ...list,
      records: { ...list.records, [homeId]: home },
    });
}

/** The key of why the last read of the person's homes brought nothing. */
export const homesErrorNow = (queryClient: QueryClient) =>
  queryClient.getQueryState<Read<Home>, ApiError>(HOMES)?.error?.key;

/** The person's homes as last read; undefined until the server has said. */
export const homesNow = (queryClient: QueryClient) =>
  queryClient.getQueryData<Read<Home>>(HOMES)?.records;

export type UnsentChanges = Readonly<Record<string, Unsent>>;
/** What the page has not sent yet, by home; a home with nothing is not there. */
export const unsentIn = (queryClient: QueryClient): UnsentChanges =>
  Object.fromEntries(
    [...(outboxes.get(queryClient) ?? [])]
      .map(([homeId, outbox]) => [homeId, outbox.unsent()] as const)
      .filter(([, { changes }]) => changes.length > 0),
  );

/** How many changes that is. */
export const unsentCount = (queryClient: QueryClient) =>
  Object.values(unsentIn(queryClient)).flatMap(({ changes }) => changes).length;
/** The same, followed while they are sent. */
export function useUnsentCount() {
  const queryClient = useQueryClient();
  return useSyncExternalStore(
    (changed) => {
      const own = [...(outboxes.get(queryClient)?.values() ?? [])];
      const stops = own.map((outbox) => outbox.subscribe(changed));
      return () => stops.forEach((stop) => stop());
    },
    () => unsentCount(queryClient),
  );
}

/** The home that was made on this page and is not stored yet, as it was last sent. */
export function homeInTheMaking(queryClient: QueryClient): Home | undefined {
  for (const { changes } of Object.values(unsentIn(queryClient))) {
    const [first, ...rest] = changes.map(({ op }) => op);
    if (first?.op === 'home.create')
      return rest.reduce<Home>(
        (home, op) => (op.op === 'home.update' ? { ...home, ...op.fields } : home),
        first.home,
      );
  }
  return undefined;
}

/** The same person is signed in again: what the ended session held up goes on. */
export function resumeHomes(queryClient: QueryClient, unsent: UnsentChanges = {}) {
  for (const [homeId, left] of Object.entries(unsent)) outboxOf(queryClient, homeId).restore(left);
  outboxes.get(queryClient)?.forEach((outbox) => outbox.resume());
  const ended = queryClient.getQueryCache().findAll({
    queryKey: HOMES,
    predicate: ({ state }) => (state.error as ApiError | null)?.key === 'auth.sessionExpired',
  });
  for (const { queryKey, state } of ended) {
    // A query with data keeps its error until the next answer: the session would still read as ended.
    if (state.data !== undefined) queryClient.setQueryData(queryKey, state.data);
    void queryClient.invalidateQueries({ queryKey, exact: true });
  }
}

/** Another person is signed in: nothing of the one before is shown or sent. */
export function forgetHomes(queryClient: QueryClient) {
  outboxes.get(queryClient)?.forEach((outbox) => outbox.drop());
  outboxes.delete(queryClient);
  void queryClient.resetQueries({ queryKey: HOMES });
}

/** The person's homes, asked for once there is a person. */
export const useHomes = (enabled = true) =>
  useQuery<Read<Home>, ApiError>({ ...reading<Home>('/homes', 'homes', HOMES), enabled });

/** The home of the person who is signed in. */
export function useMyHome() {
  const { data } = useHomes();
  return useHome(idIn(data));
}

/** The changes of a thing that may leave it with no row to say how they went. */
const NO_ROW: readonly Op['op'][] = ['node.create', 'node.move', 'node.delete', 'node.restore'];

/** One home as the page shows it, and the way to change it. */
export function useHome(homeId: string) {
  const queryClient = useQueryClient();
  const outbox = outboxOf(queryClient, homeId);
  const box = useSyncExternalStore(outbox.subscribe, outbox.get);
  const offline = !useSyncExternalStore(
    (changed) => onlineManager.subscribe(changed),
    () => onlineManager.isOnline(),
  );

  const homes = useHomes();
  // A home the server does not have yet, or not for this person, is answered with a refusal.
  const enabled = homes.data !== undefined && Object.hasOwn(homes.data.records, homeId);
  const part = <T>(name: Part) => ({
    ...reading<T>(`/homes/${homeId}/${name}`, name, [...HOMES, homeId, name]),
    enabled,
  });
  const nodes = useQuery<Read<TreeNode>, ApiError>(part<TreeNode>('nodes'));
  const replacements = useQuery<Read<Replacement>, ApiError>(part<Replacement>('replacements'));
  const coefficients = useQuery<Read<Coefficient>, ApiError>(part<Coefficient>('coefficients'));

  const views = useMemo(
    () =>
      viewsOf(
        homeId,
        {
          homes: homes.data,
          nodes: nodes.data,
          replacements: replacements.data,
          coefficients: coefficients.data,
        },
        box,
      ),
    [homeId, homes.data, nodes.data, replacements.data, coefficients.data, box],
  );
  const { shown, isNeeded } = views;
  // Before it is drawn, so what is lost does not go first and say so after.
  useLayoutEffect(() => outbox.seen(views), [outbox, views]);

  const refusals = box.refused.filter((one) => !isOver(shown, one));

  // Not asked for, so not refused: the API would answer with this key, for a home of nobody too.
  const isMadeHere = box.changes.some(
    (change) => change.op.op === 'home.create' && isNeeded(change),
  );
  const isNotTheirs = homes.data !== undefined && !enabled && !isMadeHere;
  const partStatusOf = (result: UseQueryResult<unknown, ApiError>) =>
    statusOf(result, isNotTheirs ? 'api.notAMember' : undefined);

  return {
    state: shown,
    reads: {
      homes: statusOf(homes),
      nodes: partStatusOf(nodes),
      replacements: partStatusOf(replacements),
      coefficients: partStatusOf(coefficients),
    },
    offline,

    /** Shown at once and sent in its turn; a rule it breaks is answered, and nothing is sent. */
    change: (write: (base: { id: string; stamp: Stamp }, state: HomeState) => Op) =>
      outbox.change(viewsNow(queryClient, homeId), write),

    /** Sends again every change of a thing that was refused, for one save may be several. */
    again(about: string) {
      const refused = refusals.filter((one) => one.about === about);
      // Taken in, one clears the refusals itself; those refused at once keep their words.
      outbox.refuse(
        refused.filter(
          (one) =>
            !outbox.change(viewsNow(queryClient, homeId), (base, state) => ({
              ...madeNow(state, [one])[0]!,
              ...base,
            })).ok,
        ),
      );
    },

    /** What there is to say of a thing's changes, the first of them: the rest may follow from it.
     *  `kinds` are the only ones a screen has to say, or one it leaves out would hide them. */
    said(about: string, kinds?: readonly Op['op'][]): Unsaved | { op: Op; waiting: true } | null {
      const isSaid = (op: Op) => !kinds || kinds.includes(op.op);
      const refused = refusals.find((other) => other.about === about && isSaid(other.op));
      if (refused) return refused;
      // A home in the list is stored, though the answer that said so was lost.
      const unsent = box.changes.find(
        ({ op, storedAt, about: thing }) =>
          storedAt === undefined &&
          thing === about &&
          isSaid(op) &&
          !(op.op === 'home.create' && enabled),
      );
      if (!unsent) return null;
      const { op } = unsent;
      if (box.trouble && !(offline && box.trouble === 'api.unavailable'))
        return { op, about, error: box.trouble };
      return offline ? { op, waiting: true } : null;
    },

    /** Every change of a thing that was refused or is not sent yet, in their order: what was typed in
     *  one form may be in several. */
    undone: (about: string): Op[] =>
      madeNow(
        shown,
        [...refusals, ...box.changes.filter(isUnsent)].filter((one) => one.about === about),
      ),

    /** The things whose add or move failed, or an undo, or whose delete is not sent, and that stand
     *  nowhere, so no row can say it. */
    get astray(): { about: string; name: string }[] {
      const isStuck = offline || box.trouble !== null;
      const failed = [
        // Refused, a delete is taken back, and its row says so.
        ...refusals.filter(({ op }) => op.op !== 'node.delete'),
        // Held for a fast clock, an add is taken back from view too.
        ...box.changes.filter(
          (change) =>
            isUnsent(change) &&
            (box.trouble === 'op.stampAhead' || (isStuck && change.op.op === 'node.delete')),
        ),
      ];
      const found = failed.flatMap(({ op, about }) => {
        if (op.op === 'coefficient.create' || op.op === 'coefficient.restore') {
          const kept = shown.coefficients[about];
          const name = op.op === 'coefficient.create' ? op.coefficient.name : kept?.value.name;
          return name === undefined || kept?.deleted === false ? [] : [{ about, name }];
        }
        if (isLive(shown, about)) return [];
        if (!NO_ROW.includes(op.op)) return [];
        const typed = op.op === 'node.create' ? op.node.name : undefined;
        const name = shown.nodes[about]?.value.name ?? typed;
        return name === undefined ? [] : [{ about, name }];
      });
      return found.filter(({ about }, i) => found.findIndex((one) => one.about === about) === i);
    },

    /** What was deleted on this page and took `id` with it. What another device deletes is told, and does
     *  not give way by itself [Forms and organising, Deleting]. */
    deletedHere: (state: HomeState, id: string | undefined) =>
      id === undefined || isLive(state, id)
        ? undefined
        : Object.values(state.nodes).find(
            ({ value, deleted, stamps }) =>
              deleted && outbox.isOwn(stamps.deleted) && isWithin(state, id, value.id),
          )?.value,

    /** A refusal's step has been taken, so its words go. */
    dismiss: outbox.dismiss,

    /** "Try again", and after signing in again: the changes are sent and everything is read. In the form
     *  of a thing, `pressed` is that thing. */
    retry(pressed?: string) {
      outbox.retry(viewsNow(queryClient, homeId), pressed);
      void queryClient.invalidateQueries({ queryKey: HOMES });
    },
  };
}
