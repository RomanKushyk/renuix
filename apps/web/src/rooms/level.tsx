import { type HomeState, type Supply, children, drillDown, isLive, supplies } from '@renuix/core';
import { useLinkProps, useNavigate } from '@tanstack/react-router';
import { Pencil, Plus } from 'lucide-react';
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { useToday } from '../format';
import { useChangeNotes } from '../home/change-notes';
import { WhenRead, isReadable, isRefused } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { GroupHeading } from '../parts/group-heading';
import { Grouping } from '../parts/grouping';
import { Empty, Gone, MessageCard, RowShapes } from '../parts/states';
import { TitleAction } from '../parts/title-action';
import { useOpenForm } from '../shell/forms';
import { ItemPlace } from '../shell/item-place';
import { useMark } from '../shell/landing';
import { Screen } from '../shell/screen';
import { levelsAt } from '../shell/way';
import { type Group, HERE, type LevelBy, arrangeLevel } from '../supplies/arrange';
import { GroupOfRows, Groups, type ListProps, StatusHeading, countOf } from '../supplies/groups';
import { type ListAddress, title, toItem, useOpenItem } from '../supplies/open-item';
import { AddNode, ChangeNode } from './node-form';
import { InOrder, Ordered, useGrip } from './order';
import { PathTo, WayUp } from './path-to';

/** What the address says; what is not written is the default [Web stack]. */
export interface LevelSearch {
  readonly by?: Exclude<LevelBy, 'status'>;
  readonly item?: string;
}

/** In the middle of the 20 between two groups, which are under each. */
const LINES = { top: '-top-[11px]', bottom: 'bottom-[9px]' };

const BYS: readonly LevelBy[] = ['status', 'place', 'none'];

/** The home a level is drawn from. Deleted here, the level gives way to the one above, and until that
 *  one is open it stands as it was; come back to, it has nothing to stand as. */
function useHomeOf(nodeId: string) {
  const home = useMyHome();
  const { state } = home;
  const navigate = useNavigate();
  const deleted = home.deletedHere(state, nodeId);
  const [drawn, setDrawn] = useState({ nodeId, state });
  const isLeaving = deleted !== undefined;
  if (!isLeaving && (drawn.nodeId !== nodeId || drawn.state !== state)) setDrawn({ nodeId, state });

  const goUp = useEffectEvent(() => {
    const { parentId } = deleted!;
    // By place, so that what an undo brings back is in sight. Back does not lead to what is gone.
    void navigate(
      parentId === state.homeId
        ? { to: '/rooms', replace: true }
        : {
            to: '/rooms/$nodeId',
            params: { nodeId: parentId },
            search: { by: 'place' },
            replace: true,
          },
    ).then(() => {
      // Back came from that very page, so to the router the path is the same and the focus is kept.
      if (document.activeElement === document.body) title()?.focus({ preventScroll: true });
    });
  });
  useEffect(() => {
    if (isLeaving) goUp();
  }, [isLeaving, nodeId]);
  if (!isLeaving) return home;
  const wasOpen = drawn.nodeId === nodeId && isLive(drawn.state, nodeId);
  return wasOpen ? { ...home, state: drawn.state } : undefined;
}

/** A room, or a place, a device or a part in it, with everything inside [Supplies and rooms]. */
export function Level({ nodeId, search }: { nodeId: string; search: LevelSearch }) {
  const home = useHomeOf(nodeId);
  return home ? <Open nodeId={nodeId} search={search} home={home} /> : <ToRooms />;
}

function Open({
  nodeId,
  search,
  home,
}: {
  nodeId: string;
  search: LevelSearch;
  home: ReturnType<typeof useMyHome>;
}) {
  const t = useT();
  const { state, reads, offline } = home;
  const levels = isRefused(reads) ? null : levelsAt(state, `/rooms/${nodeId}`);
  const isThere = levels !== null;
  const today = useToday();
  const isRead = isReadable(reads) && isThere;
  const all = useMemo(
    () => (isRead ? supplies(state, nodeId, today) : []),
    [isRead, state, nodeId, today],
  );

  // With no items there is no status to group by, and the places could not be reached.
  const by = all.length === 0 ? 'place' : (search.by ?? 'status');
  const address: ListAddress = (item) => ({
    to: '/rooms/$nodeId',
    params: { nodeId },
    search: { ...search, item },
  });
  const { card, isShown, ...rows } = useOpenItem({
    home,
    all,
    item: search.item,
    list: by,
    arranged: (hold, row) => arrangeLevel(state, nodeId, all, by, hold, row),
    address,
  });

  // Its name is on its way, and there is no title until then.
  const isAwaited =
    !reads.nodes.known && !offline && Object.values(reads).every(({ error }) => !error);
  // One place for the card, so it stays while the level behind it arrives.
  return (
    <ItemPlace card={card} isOpen={isShown} item={search.item} list={by} hasItems={all.length > 0}>
      {levels ? (
        <Inside {...{ home, levels, search, all, by, address, ...rows }} isCardOpen={isShown} />
      ) : isAwaited ? (
        <>
          <title>{t.name}</title>
          <ToRooms />
          <WhenRead home={home} shapes={<LevelShapes />}>
            {null}
          </WhenRead>
        </>
      ) : (
        <Screen name={t.place} above={<ToRooms />}>
          <WhenRead home={home} needs="rooms">
            <NoPlace />
          </WhenRead>
        </Screen>
      )}
    </ItemPlace>
  );
}

/** What is in the last of the levels, which are those from the room down to it. */
function Inside({
  home,
  levels,
  search,
  all,
  by,
  address,
  open,
  isCardOpen,
  groups,
  leaving,
}: ListProps &
  Pick<ReturnType<typeof useOpenItem>, 'groups' | 'leaving'> & {
    levels: readonly string[];
    search: LevelSearch;
    all: readonly Supply[];
    by: LevelBy;
  }) {
  const t = useT();
  const { state } = home;
  const navigate = useNavigate();
  const noteOn = useChangeNotes(home);
  const nodeId = levels.at(-1)!;
  const places = children(state, nodeId).filter(({ kind }) => kind !== 'consumable');
  const list = { home, address, open, isCardOpen };

  const headingOf = (group: Group) => {
    if (by === 'none') return undefined;
    if (by === 'status') return <StatusHeading group={group} />;
    if (group.key !== HERE) return <PlaceHeading group={group} {...list} />;
    const name = levels.length === 1 ? t.level.inRoom : t.level.here;
    return <GroupHeading name={name} overdue={group.overdue} {...countOf(group)} />;
  };
  const ownNote = noteOn(nodeId);
  const openForm = useOpenForm();
  const node = state.nodes[nodeId]!.value;
  const add = {
    icon: Plus,
    label: t.add,
    onClick: () => openForm(<AddNode place={nodeId} />),
  };
  const isEmpty = isReadable(home.reads) && groups.length === 0;
  return (
    <Screen
      name={node.name}
      above={levels.length === 1 ? <ToRooms /> : <PathTo levels={levels} state={state} />}
      actions={
        <>
          <TitleAction
            icon={Pencil}
            label={t.item.edit}
            onClick={() => openForm(<ChangeNode node={node} />)}
          />
          {!isEmpty && <TitleAction {...add} />}
        </>
      }
    >
      <WhenRead home={home}>
        <div className="flex flex-col gap-12">
          {ownNote && <MessageCard>{ownNote}</MessageCard>}
          {/* With no heading to stand under. */}
          {by !== 'place' &&
            places.map(({ id }) => <PlaceNotes key={id} home={home} placeId={id} named />)}
          {all.length > 0 && (
            <div className="flex justify-end">
              <Grouping
                value={by}
                options={BYS.map((value) => ({ value, label: t.supplies.by[value] }))}
                onChange={(next) =>
                  // The button is at the top of what it changes, and the page is not to jump.
                  void navigate({
                    to: '/rooms/$nodeId',
                    params: { nodeId },
                    search: { ...search, by: next === 'status' ? undefined : next },
                    resetScroll: false,
                  })
                }
              />
            </div>
          )}
          {groups.length > 0 ? (
            <InOrder home={home} ids={places.map(({ id }) => id)}>
              <Groups>
                {groups.map((group) => {
                  const isPlace = by === 'place' && group.key !== HERE;
                  const rows = (
                    <GroupOfRows
                      key={group.key}
                      group={group}
                      heading={headingOf(group)}
                      named={isPlace ? wayTo(state, group.key).named : []}
                      isKept={isPlace}
                      leaving={leaving}
                      {...list}
                    />
                  );
                  if (!isPlace) return rows;
                  return (
                    <Ordered key={group.key} id={group.key} lines={LINES}>
                      {rows}
                    </Ordered>
                  );
                })}
              </Groups>
            </InOrder>
          ) : (
            <Empty title={t.level.empty} text={t.empty.nothingYet.text}>
              <Button {...add} />
            </Empty>
          )}
        </div>
      </WhenRead>
    </Screen>
  );
}

/** Where the heading of a place leads, past every level that holds one thing (R-TREE-4), and the
 *  levels it names. One that comes down to an item names itself alone. */
function wayTo(state: HomeState, placeId: string) {
  const { levelId, skipped } = drillDown(state, placeId)!;
  return state.nodes[levelId]!.value.kind === 'consumable'
    ? { itemId: levelId, levels: skipped, named: [placeId] }
    : { levels: [...skipped, levelId], named: [...skipped, levelId] };
}

function PlaceHeading({ group, home, address, isCardOpen }: { group: Group } & ListProps) {
  const { state } = home;
  const { itemId, named } = wayTo(state, group.key);
  const names = named.map((id) => state.nodes[id]!.value.name);
  const link = useLinkProps(
    itemId
      ? toItem(address, itemId, isCardOpen)
      : { to: '/rooms/$nodeId', params: { nodeId: named.at(-1)! } },
  );
  // The row of the open item is what is current, not the heading over it.
  const mark = useMark(named);
  // Of the levels it names, the first is the one that stands among the others.
  const { lead, grip, note } = useGrip(group.key);
  const quiet = { ...link, ...mark.link, 'aria-current': undefined };
  return (
    <>
      {/* The veil is a little taller than the line. */}
      <div ref={lead} {...mark.row} className="relative -my-4 rounded-[11px] py-4">
        {mark.veil}
        <GroupHeading
          name={names.at(-1)!}
          way={names.slice(0, -1)}
          link={quiet}
          overdue={group.overdue}
          grip={grip}
          {...countOf(group)}
        />
      </div>
      {note && (
        <div className="pt-8">
          <MessageCard>{note}</MessageCard>
        </div>
      )}
      <PlaceNotes home={home} placeId={group.key} />
    </>
  );
}

/** The changes of a place, and of those skipped on the way from it, that wait or were refused. */
function PlaceNotes({
  home,
  placeId,
  named = false,
}: {
  home: ListProps['home'];
  placeId: string;
  /** Says which place it is even when there is one alone. */
  named?: boolean;
}) {
  const noteOn = useChangeNotes(home);
  const { levels } = wayTo(home.state, placeId);
  return levels.map((id) => {
    const note = noteOn(id);
    const name = named || levels.length > 1 ? home.state.nodes[id]!.value.name : undefined;
    return (
      note && (
        <div key={id} className={named ? '' : 'pt-8'}>
          <MessageCard name={name}>{note}</MessageCard>
        </div>
      )
    );
  });
}

const ToRooms = () => <WayUp to="/rooms">{useT().nav.rooms}</WayUp>;

const NoPlace = () => (
  <Gone what="place" {...useLinkProps({ to: '/rooms', activeOptions: { exact: true } })} />
);

const LevelShapes = () => (
  <>
    <div className="mb-16 flex h-(--text-title--line-height) breathe items-center">
      <div className="h-20 w-[36%] rounded-[4px] bg-hairline" />
    </div>
    <RowShapes />
  </>
);
