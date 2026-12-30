// The changes a page has made to one home and not yet read back, in their order, and their sending
// (Op model and merge). In memory: a closed tab takes them with it [Shared parts], and a sign-in with
// Google, which leaves the page, carries them over (src/session.ts).
import {
  apply,
  isLive,
  parseOp,
  receive,
  restamp,
  send,
  startClock,
  type Entry,
  type HomeState,
  type Op,
  type Stamp,
} from '@renuix/core';
import { onlineManager } from '@tanstack/react-query';
import { ApiError, SILENT_RETRIES } from './api';

/** The API's four reads, and `labels`, which it has none for yet. */
export type Part = 'homes' | 'nodes' | 'replacements' | 'coefficients' | 'labels';
/** The read an op shows in: `node.move` in `nodes`. */
export const partOf = (op: Op) => `${op.op.split('.')[0]}s` as Part;

let ticks = 0;
/** What came before what, on this page: a read shows an op only when it began after its answer. */
export const tick = () => ++ticks;

/** The coefficients an item had before a change of them, whose op has the whole list: with these it is
 *  known which were ticked and which unticked. */
type Had = readonly string[] | undefined;

export interface Change {
  readonly op: Op;
  /** The id of the thing it is about: the item for a replacement, the home for its own fields. */
  readonly about: string;
  /** When the server answered that it is stored. */
  readonly storedAt?: number;
  readonly had?: Had;
}

export interface Unsaved {
  readonly op: Op;
  readonly about: string;
  readonly error: string;
  readonly had?: Had;
}

/** What keeps the unsent from going: no answer, though it is still tried, or the person is needed. */
type Trouble = 'api.unavailable' | 'auth.sessionExpired' | 'op.stampAhead';

export interface Box {
  /** The stored ones first, then the unsent. */
  readonly changes: readonly Change[];
  readonly refused: readonly Unsaved[];
  readonly trouble: Trouble | null;
}

export interface Unsent {
  readonly changes: readonly Change[];
  /** Taken back from view until the person tries again: their stamps are of a fast clock. */
  readonly isHeld: boolean;
}

/** What a change needs to know of the home: as it is shown, and what the server is known to hold. */
export interface Views {
  readonly shown: HomeState;
  readonly stored: HomeState;
  /** False once a read shows the op, so it need not be kept. */
  readonly isNeeded: (change: Change) => boolean;
}

// The API's own limit; past DSQL's it asks for less with `api.batchTooLarge`.
const MOST = 500;
// A third of the longest silence, so a batch twice as large still arrives (Mux UpChunk's own bound).
const QUICK = 10_000;
// As TanStack Query retries the reads: a second later, then twice as long each time.
const FIRST_DELAY = 1000;
const LONGEST_DELAY = 30_000;

/** This page alone: two tabs with one node would write the same stamp for different changes. */
const newNode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  )
    .join('')
    .toUpperCase();

/** The person's own day, as an ISO date. */
const dayOf = (now: number) =>
  new Date(now - new Date(now).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** The latest stamp in a home: what is written next has to sort after it. */
function latestStamp(state: HomeState): Stamp | null {
  const { home, nodes, replacements, labels, coefficients } = state;
  const records: Readonly<Record<string, Entry<unknown>>>[] = [
    nodes,
    replacements,
    labels,
    coefficients,
  ];
  const entries = [...(home ? [home] : []), ...records.flatMap((all) => Object.values(all))];
  return entries
    .flatMap(({ stamps }) => Object.values(stamps))
    .reduce<Stamp | null>((a, b) => (a === null || b > a ? b : a), null);
}

function aboutOf(op: Op, state: HomeState): string {
  switch (op.op) {
    case 'home.create':
    case 'home.update':
      return state.homeId;
    case 'node.create':
      return op.node.id;
    case 'replacement.log':
      return op.replacement.consumableId;
    case 'replacement.edit':
    case 'replacement.delete':
    case 'replacement.restore':
      return state.replacements[op.replacementId]!.value.consumableId;
    case 'coefficient.create':
      return op.coefficient.id;
    case 'coefficient.update':
    case 'coefficient.delete':
    case 'coefficient.restore':
      return op.coefficientId;
    case 'label.create':
      return op.label.nodeId;
    default:
      return op.nodeId;
  }
}

export const isUnsent = ({ storedAt }: Change) => storedAt === undefined;

/** What was ticked and unticked between two lists, done to `now`. */
export const ticksOver = (
  now: readonly string[],
  was: readonly string[],
  is: readonly string[],
) => [
  ...now.filter((id) => is.includes(id) || !was.includes(id)),
  ...is.filter((id) => !was.includes(id) && !now.includes(id)),
];

const ticksOf = (state: HomeState, op: Op): readonly string[] | undefined => {
  if (op.op !== 'node.update' || !('coefficientIds' in op.fields)) return undefined;
  const item = state.nodes[op.nodeId]?.value;
  return item?.kind === 'consumable' ? (item.coefficientIds ?? []) : undefined;
};

/** The ops of changes as they would be made now: what another device did since to the
 *  coefficients of an item stays, and so does what it answered about the prices of what it deleted. */
export function madeNow(state: HomeState, changes: readonly Pick<Change, 'op' | 'had'>[]): Op[] {
  const made = new Map<string, string[]>();
  const restored = new Set<string>();
  return changes.map(({ op, had }) => {
    if (op.op === 'node.restore') restored.add(op.nodeId);
    if (op.op === 'node.delete' && !restored.has(op.nodeId)) {
      const there = state.nodes[op.nodeId];
      if (there?.deleted)
        return { ...op, removedFromSpending: there.value.removedFromSpending ?? undefined };
    }
    if (!had || op.op !== 'node.update') return op;
    const now = made.get(op.nodeId) ?? ticksOf(state, op);
    if (!now) return op;
    const next = ticksOver(now, had, (op.fields.coefficientIds as string[] | null) ?? []);
    made.set(op.nodeId, next);
    return { ...op, fields: { ...op.fields, coefficientIds: next } };
  });
}

/** Whether a refused change is one that was stored and lost. What it is about may be alive again, with
 *  what it stands in, or deleted by somebody, and then there is nothing to say. */
export const isOver = (state: HomeState, { about, error }: Unsaved) =>
  error.startsWith('lost.') && (isLive(state, about) || state.nodes[about]?.deleted === true);

/** Core takes what is put into a deleted place, and it is dead with it (Op model and merge): nobody
 *  would see where it went. What was itself deleted is not lost. */
function lostIn(state: HomeState, { op, about }: Change): Unsaved[] {
  if (op.op !== 'node.create' && op.op !== 'node.move') return [];
  if (state.nodes[about]?.deleted !== false || isLive(state, about)) return [];
  return [{ op, about, error: op.op === 'node.create' ? 'lost.added' : 'lost.moved' }];
}

/** `sendAll` answers with the error of each op. `onAnswer` hears the parts that were written, or null when
 *  an op was refused: the page is out of date. */
export function createOutbox(
  sendAll: (ops: readonly Op[]) => Promise<(string | null)[]>,
  onAnswer: (written: ReadonlySet<Part> | null) => void,
) {
  let box: Box = { changes: [], refused: [], trouble: null };
  let clock = startClock(newNode());
  let isSending = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // How many changes the server takes at once, and how many the line carries before it is given up.
  let fits = MOST;
  let carries = MOST;

  const listeners = new Set<() => void>();
  const set = (next: Partial<Box>) => {
    box = { ...box, ...next };
    listeners.forEach((changed) => changed());
  };

  /** Settles a batch by its errors; one op refused for its stamp holds all that is unsent. */
  function settle(batch: readonly Change[], errors: readonly (string | null)[]) {
    const storedAt = tick();
    const errorOf = new Map(batch.map(({ op }, i) => [op.id, errors[i]!]));
    const refused = batch.flatMap(({ op, about, had }) => {
      const error = errorOf.get(op.id);
      return error && error !== 'op.stampAhead' ? [{ op, about, error, had }] : [];
    });
    failures = 0;
    set({
      changes: box.changes.flatMap((change) => {
        const error = errorOf.get(change.op.id);
        if (error === undefined || error === 'op.stampAhead') return [change];
        return error === null ? [{ ...change, storedAt }] : [];
      }),
      refused: [...box.refused, ...refused],
      trouble: errors.includes('op.stampAhead') ? 'op.stampAhead' : null,
    });
    onAnswer(refused.length > 0 ? null : new Set(batch.map(({ op }) => partOf(op))));
  }

  function fail(batch: readonly Change[], { key, isSilent }: ApiError) {
    if (key === 'api.batchTooLarge' && batch.length > 1) {
      fits = Math.floor(batch.length / 2);
    } else if (key === 'auth.sessionExpired') {
      set({ trouble: key });
    } else if (key === 'api.unavailable') {
      // Without a connection nothing is counted: it is sent the moment there is one.
      if (!onlineManager.isOnline()) return;
      // The upload counts as silence, so on a slow line the same batch would be cut again.
      if (isSilent) carries = Math.max(1, Math.floor(batch.length / 2));
      const delay = Math.min(FIRST_DELAY * 2 ** failures, LONGEST_DELAY);
      failures += 1;
      if (failures > SILENT_RETRIES) set({ trouble: key });
      timer = setTimeout(() => {
        timer = undefined;
        void flush();
      }, delay);
    } else {
      settle(
        batch,
        batch.map(() => key),
      );
    }
  }

  /** Sends what is unsent, one batch at a time, so nothing overtakes a change with no answer. */
  async function flush() {
    const needsPerson = box.trouble === 'auth.sessionExpired' || box.trouble === 'op.stampAhead';
    if (isSending || timer || needsPerson || !onlineManager.isOnline()) return;
    const batch = box.changes.filter(isUnsent).slice(0, Math.min(fits, carries));
    if (batch.length === 0) {
      fits = MOST;
      carries = MOST;
      return;
    }
    isSending = true;
    const begun = performance.now();
    try {
      const errors = await sendAll(batch.map(({ op }) => op));
      if (performance.now() - begun < QUICK) carries = Math.max(carries, batch.length * 2);
      settle(batch, errors);
    } catch (error) {
      fail(batch, error instanceof ApiError ? error : new ApiError('api.unavailable'));
    } finally {
      isSending = false;
    }
    void flush();
  }

  /** At once, whatever was being waited for. */
  function wake() {
    clearTimeout(timer);
    timer = undefined;
    failures = 0;
    if (box.trouble === 'api.unavailable') set({ trouble: null });
    void flush();
  }
  const stopListening = onlineManager.subscribe((isOnline) => {
    if (isOnline) wake();
  });

  return {
    get: () => box,
    /** Whether this page wrote it, and not another one or another device. */
    isOwn: (stamp: Stamp | undefined) => stamp?.endsWith(clock.node) ?? false,
    subscribe: (changed: () => void) => {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },

    /** Stamps a change and queues it, or answers with the rule it breaks: then nothing is sent. */
    change(
      { shown, isNeeded }: Views,
      write: (base: { id: string; stamp: Stamp }, state: HomeState) => Op,
    ): { ok: true } | { ok: false; error: string } {
      // Its stamp would be refused as well. The held ones were said to be undone, so a person does
      // them again: taken in, they would be done twice.
      if (box.trouble === 'op.stampAhead') return { ok: false, error: box.trouble };
      const now = Date.now();
      const seen = latestStamp(shown);
      const sent = send(seen === null ? clock : receive(clock, seen, now), now);
      const parsed = parseOp(write({ id: crypto.randomUUID(), stamp: sent.stamp }, shown));
      if (!parsed.ok) return parsed;
      const { op } = parsed;
      const result = apply(shown, op);
      if (!result.ok) return result;
      clock = sent.clock;
      const about = aboutOf(op, result.state);
      set({
        // Those of the nodes are left to `seen`, or one that was lost would go without a word.
        changes: [
          ...box.changes.filter((other) => isNeeded(other) || partOf(other.op) === 'nodes'),
          { op, about, had: ticksOf(shown, op) },
        ],
        refused: box.refused.filter((other) => other.about !== about),
      });
      void flush();
      return { ok: true };
    },

    /** The nodes were read. The first read that shows a change says whether it was lost: a place that
     *  is deleted later takes what is in it, as any delete does. */
    seen({ shown, isNeeded }: Views) {
      const read = box.changes.filter(
        (change) => partOf(change.op) === 'nodes' && !isNeeded(change),
      );
      if (read.length === 0) return;
      // The last of those about one thing says where it is.
      const lost = new Map(
        read.flatMap((change) => lostIn(shown, change)).map((each) => [each.about, each]),
      );
      set({
        changes: box.changes.filter((change) => !read.includes(change)),
        refused: [...box.refused.filter(({ about }) => !lost.has(about)), ...lost.values()],
      });
    },

    /** Refused again at once: what cleared the others does not clear these. */
    refuse(kept: readonly Unsaved[]) {
      set({ refused: [...box.refused.filter((other) => !kept.includes(other)), ...kept] });
    },

    /** What was refused about a thing has been dealt with. */
    dismiss(about: string) {
      set({ refused: box.refused.filter((other) => other.about !== about) });
    },

    unsent: (): Unsent => ({
      changes: box.changes.filter(isUnsent),
      isHeld: box.trouble === 'op.stampAhead',
    }),

    /** What another page of this person left unsent, each once; the held still wait for their word. */
    restore({ changes, isHeld }: Unsent) {
      const own = new Set(box.changes.map(({ op }) => op.id));
      set({
        changes: [...box.changes, ...changes.filter(({ op }) => !own.has(op.id))],
        trouble: isHeld ? 'op.stampAhead' : box.trouble,
      });
      void flush();
    },

    /** The person is signed in again. What a fast clock holds still waits for their word. */
    resume() {
      if (box.trouble !== 'auth.sessionExpired') return;
      set({ trouble: null });
      wake();
    },

    /** Another person is signed in, so nothing more is sent, whatever a request still answers. */
    drop() {
      stopListening();
      clearTimeout(timer);
      set({ changes: [], refused: [], trouble: null });
    },

    /** The person has signed in again, corrected the clock, or will not wait. `pressed` is the thing
     *  whose own change they are making again: a held delete of it was said to be undone, so the change
     *  stands in its place, or one delete would be made twice. */
    retry({ stored }: Views, pressed?: string) {
      if (box.trouble === 'op.stampAhead') {
        const now = Date.now();
        const unsent = box.changes.filter(
          (change) =>
            isUnsent(change) && !(change.op.op === 'node.delete' && change.op.nodeId === pressed),
        );
        const again = restamp(clock, latestStamp(stored), madeNow(stored, unsent), now, dayOf(now));
        clock = again.clock;
        set({
          changes: [
            ...box.changes.filter((change) => !isUnsent(change)),
            ...unsent.map((change, i) => ({ ...change, op: again.ops[i]! })),
          ],
        });
      }
      set({ trouble: null });
      wake();
    },
  };
}
export type Outbox = ReturnType<typeof createOutbox>;
