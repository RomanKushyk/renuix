import { children, nearestDue, supplies } from '@renuix/core';
import { useLinkProps, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { HomeUnchanged, NoRooms } from '../first-home/no-rooms';
import { date, useToday } from '../format';
import { WhenRead, isReadable, isRefused } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { Filters } from '../parts/filters';
import { GroupHeading } from '../parts/group-heading';
import { Grouping } from '../parts/grouping';
import { Select } from '../parts/select';
import { Empty } from '../parts/states';
import { TitleAction } from '../parts/title-action';
import { AddNode } from '../rooms/node-form';
import { useOpenForm } from '../shell/forms';
import { ItemPlace } from '../shell/item-place';
import { Screen } from '../shell/screen';
import { type By, type Group, type Narrowed, type Show, arrange, countsOf } from './arrange';
import { GroupOfRows, Groups, StatusHeading, countOf } from './groups';
import { type ListAddress, title, useOpenItem } from './open-item';

/** What the address says; what is not written is the default [Web stack]. */
export interface SuppliesSearch {
  readonly show?: Exclude<Show, 'all'>;
  readonly room?: string;
  readonly by?: Exclude<By, 'status'>;
  readonly item?: string;
}

const ALL = 'all';
const SHOWS: readonly Show[] = ['all', 'overdue', 'in30days', 'noSpare'];
const BYS: readonly By[] = ['status', 'room', 'none'];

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
  const roomId = rooms.some(({ id }) => id === search.room) ? search.room : undefined;
  const room = rooms.find(({ id }) => id === roomId);
  const narrowed: Narrowed = {
    show: search.show ?? 'all',
    room: room?.id,
    by: search.by ?? 'status',
  };
  const { show, by } = narrowed;
  const listName = [show, room?.id, by].join(' ');
  const address: ListAddress = (item) => ({ to: '/supplies', search: { ...search, item } });
  const { open, groups, leaving, card, isShown } = useOpenItem({
    home,
    all,
    item: search.item,
    list: listName,
    arranged: (hold, row) => arrange(state, all, narrowed, today, hold, row),
    address,
  });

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
  // An opened card draws the list anew, and none of them.
  const counts = useMemo(() => countsOf(state, all, roomId, today), [state, all, roomId, today]);

  const headingOf = (group: Group) => {
    if (by === 'none') return undefined;
    if (by === 'status') return <StatusHeading group={group} />;
    return <RoomHeading group={group} name={state.nodes[group.key]!.value.name} />;
  };
  let list: ReactNode;
  if (groups.length > 0)
    list = (
      <Groups>
        {groups.map((group) => (
          <GroupOfRows
            key={group.key}
            group={group}
            heading={headingOf(group)}
            named={by === 'room' ? [group.key] : []}
            leaving={leaving}
            home={home}
            address={address}
            open={open}
            isCardOpen={isShown}
          />
        ))}
      </Groups>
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

  const openForm = useOpenForm();
  const add = {
    icon: Plus,
    label: t.empty.nothingYet.action,
    onClick: () => openForm(<AddNode place="" />),
  };
  // The empty card has its own, and without a room there is nothing to add to.
  const isEmpty = isRead && all.length === 0;
  const canAdd = reads.nodes.known && !isRefused(reads) && rooms.length > 0 && !isEmpty;

  return (
    <ItemPlace
      card={card}
      isOpen={isShown}
      item={search.item}
      list={listName}
      hasItems={groups.length > 0}
    >
      <Screen name={t.nav.supplies} actions={canAdd && <TitleAction {...add} />}>
        <HomeUnchanged />
        <WhenRead home={home}>
          {rooms.length === 0 && <NoRooms of="supplies" />}
          {rooms.length > 0 && all.length === 0 && (
            <Empty title={t.empty.nothingYet.title} text={t.empty.nothingYet.text}>
              <Button {...add} />
            </Empty>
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

function RoomHeading({ group, name }: { group: Group; name: string }) {
  const link = useLinkProps({ to: '/rooms/$nodeId', params: { nodeId: group.key } });
  return <GroupHeading name={name} link={link} overdue={group.overdue} {...countOf(group)} />;
}
