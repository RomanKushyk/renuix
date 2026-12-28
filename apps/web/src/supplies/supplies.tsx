import {
  type Op,
  type Supply,
  type WearStatus,
  children,
  nearestDue,
  supplies,
  toFit,
} from '@renuix/core';
import { useLinkProps, useNavigate, useRouter } from '@tanstack/react-router';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { HomeUnchanged, NoRooms } from '../first-home/no-rooms';
import { date, useToday } from '../format';
import { useNextStep } from '../home/next-step';
import { WhenRead, isReadable } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import type { Dict } from '../i18n/messages';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { Filters } from '../parts/filters';
import { GroupHeading } from '../parts/group-heading';
import { Grouping } from '../parts/grouping';
import { ItemRow } from '../parts/item-row';
import { Leaving } from '../parts/leaving';
import { Rows } from '../parts/rows';
import { Select } from '../parts/select';
import { Sheet } from '../parts/sheet';
import { ChangeError, Empty, Waiting } from '../parts/states';
import { ItemPlace } from '../shell/item-place';
import { Screen } from '../shell/screen';
import {
  type By,
  type Group,
  type Hold,
  type Narrowed,
  type Show,
  arrange,
  countsOf,
  holdOf,
  successorOf,
} from './arrange';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The item was opened from its list, so the entry before this one is that list. */
    opened?: true;
  }
}

/** What the address says; what is not written is the default [Web stack]. */
export interface SuppliesSearch {
  readonly show?: Exclude<Show, 'all'>;
  readonly room?: string;
  readonly by?: Exclude<By, 'status'>;
  readonly item?: string;
}
type MyHome = ReturnType<typeof useMyHome>;

interface ListProps {
  readonly by: By;
  readonly home: MyHome;
  readonly search: SuppliesSearch;
  /** The id of the item that is open. */
  readonly open?: string;
}

const ALL = 'all';
const SHOWS: readonly Show[] = ['all', 'overdue', 'in30days', 'noSpare'];
const BYS: readonly By[] = ['status', 'room', 'none'];

const title = () => document.querySelector<HTMLElement>('main h1');

/** Every item of the home by urgency [Supplies and rooms]. */
export function Supplies({ search }: { search: SuppliesSearch }) {
  const t = useT();
  const words = t.supplies;
  const home = useMyHome();
  const { state, reads } = home;
  const today = useToday();
  const navigate = useNavigate();
  const isRead = isReadable(reads);
  const all = useMemo(
    () => (isRead ? supplies(state, state.homeId, today) : []),
    [isRead, state, today],
  );

  const rooms = children(state, state.homeId);
  // One that is deleted, or never was, narrows nothing.
  const room = rooms.find(({ id }) => id === search.room);
  const narrowed: Narrowed = {
    show: search.show ?? 'all',
    room: room?.id,
    by: search.by ?? 'status',
  };
  const { show, by } = narrowed;
  const { open, groups, leaving, card } = useOpenItem(home, all, narrowed, today, search);

  // The controls are at the top of what they change, and the page is not to jump under them.
  const narrow = (next: SuppliesSearch) =>
    void navigate({
      to: '/supplies',
      search: { ...search, room: room?.id, ...next },
      resetScroll: false,
    });
  const clear = () => narrow({ show: undefined, room: undefined });
  /** From the empty card, whose button goes with it. */
  const showAll = () => {
    title()?.focus({ preventScroll: true });
    clear();
  };
  const setShow = (next: Show) => narrow({ show: next === 'all' ? undefined : next });
  const setRoom = (next: string) => narrow({ room: next === ALL ? undefined : next });
  const counts = countsOf(state, all, room?.id, today);

  let list: ReactNode;
  if (groups.length > 0)
    list = (
      <div className="-mb-20 flex flex-col">
        {groups.map((group) => (
          <GroupOfRows
            key={group.key}
            group={group}
            by={by}
            home={home}
            search={search}
            open={open}
            leaving={leaving}
          />
        ))}
      </div>
    );
  else if (show === 'overdue' && !room) {
    const nearest = nearestDue(all);
    list = (
      <Empty
        title={t.empty.nothingDue.title}
        text={
          nearest && (
            <>
              {t.empty.nothingDue.next(nearest.consumable.name)}
              <span className="font-data">{date(nearest.wear.dueOn!)}</span>.
            </>
          )
        }
      >
        <Button variant="secondary" label={t.empty.nothingDue.action} onClick={showAll} />
      </Empty>
    );
  } else
    list = (
      <Empty title={t.empty.noMatch.title} text={t.empty.noMatch.text}>
        <Button variant="secondary" label={t.empty.noMatch.action} onClick={showAll} />
      </Empty>
    );

  return (
    <ItemPlace card={card} isOpen={open !== undefined} hasItems={groups.length > 0}>
      <Screen name={t.nav.supplies}>
        <HomeUnchanged />
        <WhenRead home={home}>
          {rooms.length === 0 && <NoRooms of="supplies" />}
          {/* Its button comes with the form of an item (#91). */}
          {rooms.length > 0 && all.length === 0 && (
            <Empty title={t.empty.nothingYet.title} text={t.empty.nothingYet.text} />
          )}
          {all.length > 0 && (
            <div className="flex flex-col gap-12">
              <Filters
                choices={{
                  name: words.show.name,
                  label: words.show.label,
                  value: show,
                  all: 'all',
                  options: SHOWS.map((value) => ({
                    value,
                    label: words.show[value],
                    count: counts[value],
                  })),
                  onChange: setShow,
                }}
                tags={room ? [{ key: 'room', label: room.name, onRemove: () => setRoom(ALL) }] : []}
                onClear={clear}
                grouping={
                  <Grouping
                    value={by}
                    options={BYS.map((value) => ({ value, label: words.by[value] }))}
                    onChange={(next) => narrow({ by: next === 'status' ? undefined : next })}
                  />
                }
              >
                <Select
                  label={words.room.name}
                  value={room?.id ?? ALL}
                  options={[
                    { value: ALL, label: words.room.all },
                    ...rooms.map(({ id, name }) => ({ value: id, label: name })),
                  ]}
                  onChange={setRoom}
                />
              </Filters>
              {list}
            </div>
          )}
        </WhenRead>
      </Screen>
    </ItemPlace>
  );
}

/** The item in the address: its card, and its row, which keeps its place until the card is closed. */
function useOpenItem(
  { state, reads }: MyHome,
  all: readonly Supply[],
  narrowed: Narrowed,
  today: string,
  search: SuppliesSearch,
) {
  const router = useRouter();
  const navigate = useNavigate();
  const open = all.find(({ consumable }) => consumable.id === search.item)?.consumable;
  const list = [narrowed.show, narrowed.room, narrowed.by].join(' ');
  const arranged = (hold?: Hold, leaving?: Supply) =>
    arrange(state, all, narrowed, today, hold, leaving);

  const [held, setHeld] = useState<{ item?: string; list?: string; hold?: Hold }>({});
  const [leaving, setLeaving] = useState<{ hold: Hold; row: Supply }>();
  const [successor, setSuccessor] = useState<string>();
  if (isReadable(reads) && (held.item !== open?.id || held.list !== list)) {
    const free = arranged();
    const { hold } = held;
    setSuccessor(held.item);
    if (hold && held.list === list) {
      const next = successorOf(arranged(hold), free, hold);
      const row = all.find(({ consumable }) => consumable.id === hold.id);
      setSuccessor(next);
      // A copy, to be told from the row that already stands in its new place.
      setLeaving(row && next !== hold.id ? { hold, row: { ...row } } : undefined);
    } else setLeaving(undefined);
    setHeld({ item: open?.id, list, hold: open && holdOf(free, open.id) });
  }

  // Closed, the card is still drawn with what it held, or it has no way to leave [Shared parts].
  const [last, setLast] = useState(open);
  if (open && open !== last) setLast(open);

  // Back takes a moment, and a second press meanwhile would go back once more.
  const isClosing = useRef(false);
  useEffect(() => {
    isClosing.current = false;
  }, [open?.id]);
  function close() {
    if (!router.state.location.state.opened)
      return void navigate({
        to: '/supplies',
        search: { ...search, item: undefined },
        replace: true,
        resetScroll: false,
      });
    if (isClosing.current) return;
    isClosing.current = true;
    router.history.back();
  }

  return {
    open: open?.id,
    groups: leaving ? arranged(leaving.hold, leaving.row) : arranged(held.hold),
    leaving: leaving && { row: leaving.row, onGone: () => setLeaving(undefined) },
    // What it holds comes with the item card (#85).
    card: last && (
      <Sheet
        key={last.id}
        holds="item"
        open={open !== undefined}
        title={last.name}
        onClose={close}
        returnTo={() =>
          document.querySelector<HTMLElement>(`main [data-item="${successor}"]`) ?? title()
        }
      >
        {null}
      </Sheet>
    ),
  };
}

interface Leaver {
  readonly row: Supply;
  readonly onGone: () => void;
}

function GroupOfRows({
  group: { key, rows, count, overdue },
  leaving,
  ...list
}: {
  group: Group;
  leaving?: Leaver;
} & ListProps) {
  const { by, home } = list;
  const { status } = useT().wear;
  // The gap under it is its own, and closes with it.
  const section = (
    <section className="pb-20">
      {by !== 'none' && (
        <div className="mb-8">
          {by === 'room' ? (
            <RoomHeading
              id={key}
              name={home.state.nodes[key]!.value.name}
              overdue={overdue}
              count={count}
            />
          ) : (
            <GroupHeading name={status[key as WearStatus]} {...countOf(count)} />
          )}
        </div>
      )}
      <Rows>
        {rows.map((row) =>
          row === leaving?.row && rows.length > 1 ? (
            <Leaving key="leaving" as="li" onGone={leaving.onGone}>
              <ul>
                <SupplyRow supply={row} {...list} open={undefined} />
              </ul>
            </Leaving>
          ) : (
            <SupplyRow key={row.consumable.id} supply={row} {...list} />
          ),
        )}
      </Rows>
    </section>
  );
  // A group of nothing but the row that leaves goes with it.
  return leaving && rows.length === 1 && rows[0] === leaving.row ? (
    <Leaving onGone={leaving.onGone}>{section}</Leaving>
  ) : (
    section
  );
}

/** A group is in sight only with a row in it, so none that belongs there is a 0, not "No items". */
const countOf = (count: number) =>
  count === 0 ? { children: <span className="font-data">0</span> } : { count };

function RoomHeading({
  id,
  name,
  overdue,
  count,
}: {
  id: string;
  name: string;
  overdue: number;
  count: number;
}) {
  const link = useLinkProps({ to: '/rooms/$nodeId', params: { nodeId: id } });
  return <GroupHeading name={name} link={link} overdue={overdue} {...countOf(count)} />;
}

const DONE: Record<Op['op'], keyof Dict['refusal']['undone']> = {
  'home.create': 'created',
  'home.update': 'edited',
  'node.create': 'created',
  'node.update': 'edited',
  'node.move': 'moved',
  'node.delete': 'deleted',
  'node.restore': 'undone',
  'replacement.log': 'replaced',
  'replacement.edit': 'edited',
  'replacement.delete': 'deleted',
  'replacement.restore': 'undone',
  'label.create': 'created',
  'label.point': 'edited',
  'coefficient.create': 'created',
  'coefficient.update': 'edited',
  'coefficient.delete': 'deleted',
  'coefficient.restore': 'undone',
};

function SupplyRow({
  supply: { consumable, path, wear },
  by,
  home,
  search,
  open,
}: { supply: Supply } & ListProps) {
  const { state, said } = home;
  const { id, name } = consumable;
  // Another item takes the entry of the open one, so one Back closes either [Web stack].
  const link = useLinkProps({
    to: '/supplies',
    search: { ...search, item: id },
    state: open ? true : { opened: true },
    replace: open !== undefined,
    resetScroll: false,
  });
  const takeStep = useNextStep(home);
  const unsaved = said(id);
  return (
    <ItemRow
      {...link}
      data-item={id}
      name={name}
      path={path.slice(by === 'room' ? 1 : 0).map((level) => state.nodes[level]!.value.name)}
      partNumber={toFit(state, id).partNumber}
      wear={wear}
      open={open === id}
      note={
        unsaved &&
        ('error' in unsaved ? (
          <ChangeError
            change={DONE[unsaved.op.op]}
            error={unsaved.error}
            onStep={() => takeStep(unsaved)}
          />
        ) : (
          <Waiting />
        ))
      }
    />
  );
}
