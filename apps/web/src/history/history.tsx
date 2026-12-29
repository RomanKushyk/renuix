import {
  type HistoryEntry,
  type HistoryFilter,
  type HomeState,
  type Op,
  type Replacement,
  children,
  homeHistory,
  isLive,
  roomOf,
  spent,
} from '@renuix/core';
import { createLink, useNavigate } from '@tanstack/react-router';
import { useMemo } from 'react';
import { month, sums } from '../format';
import { useChangeNotes } from '../home/change-notes';
import { WhenRead, isReadable } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import type { Dict } from '../i18n/messages';
import { useLanguage, useT } from '../i18n/use-t';
import { ChangeReplacement, nameBehind, rowLeft } from '../item/change-replacement';
import { Button, ButtonLink } from '../parts/button';
import { Filters } from '../parts/filters';
import { GroupHeading } from '../parts/group-heading';
import { Grouping } from '../parts/grouping';
import { HistoryRow } from '../parts/history-row';
import { Rows } from '../parts/rows';
import { Select } from '../parts/select';
import { Empty, HistoryShapes, MessageCard } from '../parts/states';
import { useOpenForm } from '../shell/forms';
import { Screen } from '../shell/screen';
import { title } from '../supplies/open-item';

/** What the address says; what is not written is the default [Web stack]. */
export interface HistorySearch {
  readonly year?: number;
  readonly room?: string;
  /** The item the replacements are of: in a list's address `item` is the one that is open. */
  readonly about?: string;
  readonly by?: 'month';
}

const ALL = 'all';
const BYS = ['year', 'month'] as const;
/** What can be done to a replacement here. A deleted item has no card to say it on, so it is said over
 *  the list wherever it was done. */
const DONE_HERE: readonly Op['op'][] = [
  'replacement.edit',
  'replacement.delete',
  'replacement.restore',
];

const RouteButton = createLink(ButtonLink);

const unique = <T,>(values: readonly (T | undefined)[]) => [
  ...new Set(values.filter((value) => value !== undefined)),
];
const nodeOf = (state: HomeState, id: string | undefined) =>
  id !== undefined && Object.hasOwn(state.nodes, id) ? state.nodes[id]!.value : undefined;

/** The two reads arrive apart: a replacement may come before its item, and then waits for it. */
const rowsOf = (state: HomeState, filter?: HistoryFilter) =>
  homeHistory(state, filter).filter(({ replacement }) => nodeOf(state, replacement.consumableId));

/** Every replacement of the home (R-REPL-4) [Item card, The History tab]. */
export function HistoryScreen({ search }: { search: HistorySearch }) {
  const t = useT();
  const language = useLanguage();
  const words = t.history;
  const home = useMyHome();
  const { state, reads } = home;
  const navigate = useNavigate();
  const openForm = useOpenForm();
  const isRead = isReadable(reads);

  const { year, by = 'year' } = search;
  // One that never was narrows nothing. One with no replacements left does, and its tag says why the
  // list is empty.
  const room = nodeOf(state, search.room)?.kind === 'room' ? search.room : undefined;
  const about = nodeOf(state, search.about)?.kind === 'consumable' ? search.about : undefined;
  const all = useMemo(() => (isRead ? rowsOf(state) : []), [isRead, state]);
  const rows = useMemo(
    () => (isRead ? rowsOf(state, { year, roomId: room, consumableId: about }) : []),
    [isRead, state, year, room, about],
  );
  const { years, rooms, items } = useMemo(
    () => choicesOf(state, all, { year, roomId: room, consumableId: about }, t, language),
    [state, all, year, room, about, t, language],
  );

  // The controls are at the top of what they change, and the page is not to jump under them.
  const narrow = (next: HistorySearch) =>
    void navigate({
      to: '/history',
      search: { ...search, room, about, ...next },
      resetScroll: false,
    });
  const clear = () => narrow({ year: undefined, room: undefined, about: undefined });
  const setYear = (next: string) => narrow({ year: next === ALL ? undefined : Number(next) });
  const setAbout = (next: string) => narrow({ about: next === ALL ? undefined : next });
  function setRoom(next: string) {
    if (next === ALL) return narrow({ room: undefined });
    // The item of another room is no longer one to choose.
    const isInIt = about !== undefined && roomOf(state, about) === next;
    narrow({ room: next, about: isInIt ? about : undefined });
  }

  const filters = [
    { key: 'year', of: words.year, value: year?.toString(), options: years, onChange: setYear },
    { key: 'room', of: t.supplies.room, value: room, options: rooms, onChange: setRoom },
    { key: 'item', of: words.item, value: about, options: items, onChange: setAbout },
  ];
  const tags = filters.flatMap(({ key, value, options, onChange }) => {
    const chosen = options.find((option) => option.value === value);
    return chosen ? [{ key, label: chosen.label, onRemove: () => onChange(ALL) }] : [];
  });

  const itemOf = (id: string) => ({
    id,
    name: nodeOf(state, id)!.name,
    gone: !isLive(state, id),
  });
  function change(replacement: Replacement) {
    const inSight = rows.map((row) => row.replacement.id);
    openForm(
      <ChangeReplacement
        replacement={replacement}
        item={itemOf(replacement.consumableId)}
        returnTo={(opener) => opener ?? rowLeft(inSight, replacement.id) ?? nameBehind()}
      />,
    );
  }

  return (
    <Screen name={t.nav.history}>
      <WhenRead home={home} shapes={<HistoryShapes />}>
        <Unsaved home={home} itemOf={itemOf} />
        {all.length === 0 ? (
          <Empty title={t.empty.noReplacements.title} text={t.empty.noReplacements.text}>
            <RouteButton to="/supplies" label={t.unknown.toSupplies} />
          </Empty>
        ) : (
          <div className="flex flex-col gap-12">
            <Filters
              tags={tags}
              onClear={clear}
              grouping={
                <Grouping
                  value={by}
                  options={BYS.map((value) => ({ value, label: words.by[value] }))}
                  onChange={(next) => narrow({ by: next === 'year' ? undefined : next })}
                />
              }
            >
              {filters.map(({ key, of, value = ALL, options, onChange }) => (
                <Select
                  key={key}
                  label={of.name}
                  value={value}
                  options={[{ value: ALL, label: of.all }, ...options]}
                  onChange={onChange}
                />
              ))}
            </Filters>
            {rows.length === 0 && (
              <Empty title={t.empty.noSuchReplacements} text={t.empty.noMatch.text}>
                <Button
                  variant="secondary"
                  label={t.empty.noMatch.action}
                  onClick={() => {
                    // The button goes with the card.
                    title()?.focus({ preventScroll: true });
                    clear();
                  }}
                />
              </Empty>
            )}
            <div className="flex flex-col gap-20 empty:hidden">
              {groupsOf(rows, by).map(([period, group]) => (
                <section key={period}>
                  <GroupHeading name={by === 'year' ? period : month(language, period)}>
                    <Sum paid={sums(language, spent(state, group), true)} />
                  </GroupHeading>
                  <div className="mt-8">
                    <Rows>
                      {group.map(({ replacement, gone, counts }) => (
                        <HistoryRow
                          key={replacement.id}
                          replacement={replacement}
                          item={nodeOf(state, replacement.consumableId)!.name}
                          gone={gone}
                          counts={counts}
                          onOpen={() => change(replacement)}
                        />
                      ))}
                    </Rows>
                  </div>
                </section>
              ))}
            </div>
          </div>
        )}
      </WhenRead>
    </Screen>
  );
}

/** The rows by "2026" or "2026-08", in the order they came in. */
function groupsOf(rows: readonly HistoryEntry[], by: 'year' | 'month') {
  const groups = new Map<string, HistoryEntry[]>();
  for (const row of rows) {
    const period = row.replacement.date.slice(0, by === 'year' ? 4 : 7);
    const group = groups.get(period);
    if (group) group.push(row);
    else groups.set(period, [row]);
  }
  return [...groups];
}

/** What each filter can be set to: what has replacements, and what it is set to now. */
function choicesOf(
  state: HomeState,
  all: readonly HistoryEntry[],
  { year, roomId, consumableId }: HistoryFilter,
  { history: words }: Dict,
  language: string,
) {
  const { compare } = new Intl.Collator(language, { numeric: true });
  const byLabel = (a: { label: string }, b: { label: string }) => compare(a.label, b.label);
  const nameOf = (id: string) => nodeOf(state, id)!.name;
  /** A name alone, or with what tells it from the others that have the same one. */
  const labelled = (ids: readonly string[], more: (id: string) => (string | false | undefined)[]) =>
    ids.map((id) => {
      const isShared = ids.some((other) => other !== id && nameOf(other) === nameOf(id));
      const parts = isShared ? [nameOf(id), ...more(id)] : [nameOf(id)];
      return { value: id, label: parts.filter(Boolean).join(' · ') };
    });

  const years = unique([
    ...all.map(({ replacement }) => Number(replacement.date.slice(0, 4))),
    year,
  ])
    .sort((a, b) => b - a)
    .map((value) => ({ value: `${value}`, label: `${value}` }));

  const rooms = labelled(unique([...all.map((row) => row.roomId), roomId]), (id) => [
    !isLive(state, id) && words.roomDeleted,
  ]);
  // In the person's own order, and the deleted ones, which have no place in it, after them.
  const order = children(state, state.homeId).map(({ id }) => id);
  const placeOf = ({ value }: { value: string }) =>
    order.includes(value) ? order.indexOf(value) : order.length;

  const items = labelled(
    unique([...all.map(({ replacement }) => replacement.consumableId), consumableId]),
    (id) => [nodeOf(state, roomOf(state, id))?.name, !isLive(state, id) && words.itemDeleted],
  );
  return {
    years,
    rooms: rooms.sort((a, b) => placeOf(a) - placeOf(b) || byLabel(a, b)),
    items: items
      .filter(
        ({ value }) =>
          roomId === undefined || value === consumableId || roomOf(state, value) === roomId,
      )
      .sort(byLabel),
  };
}

/** What was paid in a group, a line for each currency; nothing when nothing in it has a price. */
const Sum = ({ paid }: { paid: readonly string[] }) => (
  <span className="flex flex-col items-end text-right font-data">
    {paid.map((sum, i) => (
      <span key={sum}>{i > 0 ? `+ ${sum}` : sum}</span>
    ))}
  </span>
);

/** The changes of replacements that wait or were refused, each under the name of its item. */
function Unsaved({
  home,
  itemOf,
}: {
  home: ReturnType<typeof useMyHome>;
  itemOf: (id: string) => { id: string; name: string; gone: boolean };
}) {
  const noteOn = useChangeNotes(home, DONE_HERE);
  const { state, said } = home;
  // Of every replacement: a delete that waits has taken the row away.
  const items = unique(Object.values(state.replacements).map(({ value }) => value.consumableId));
  const unsaved = items.filter((id) => nodeOf(state, id) && said(id, DONE_HERE));
  return (
    <div className="flex flex-col gap-12 not-empty:mb-12">
      {unsaved.map((id) => (
        <MessageCard key={id} name={itemOf(id).name}>
          {noteOn(id, itemOf(id))}
        </MessageCard>
      ))}
    </div>
  );
}
