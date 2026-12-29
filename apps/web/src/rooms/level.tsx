import { type HomeState, children, drillDown, supplies } from '@renuix/core';
import { layout } from '@renuix/theme';
import { createLink, useLinkProps, useNavigate } from '@tanstack/react-router';
import { CornerLeftUp } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { useToday } from '../format';
import { useChangeNotes } from '../home/change-notes';
import { WhenRead, isReadable, isRefused } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { GroupHeading } from '../parts/group-heading';
import { Grouping } from '../parts/grouping';
import { Icon } from '../parts/icon';
import { Path, PathStep } from '../parts/path';
import { Empty, Gone, MessageCard, RowShapes } from '../parts/states';
import { useWindowFrom } from '../parts/window';
import { ItemPlace } from '../shell/item-place';
import { Screen } from '../shell/screen';
import { levelsAt } from '../shell/way';
import { type Group, HERE, type LevelBy, arrangeLevel } from '../supplies/arrange';
import { GroupOfRows, Groups, type ListProps, StatusHeading, countOf } from '../supplies/groups';
import { type ListAddress, toItem, useOpenItem } from '../supplies/open-item';

/** What the address says; what is not written is the default [Web stack]. */
export interface LevelSearch {
  readonly by?: Exclude<LevelBy, 'status'>;
  readonly item?: string;
}

const BYS: readonly LevelBy[] = ['status', 'place', 'none'];
const RouteStep = createLink(PathStep);

/** A room, or a place, a device or a part in it, with everything inside [Supplies and rooms]. */
export function Level({ nodeId, search }: { nodeId: string; search: LevelSearch }) {
  const t = useT();
  const home = useMyHome();
  const { state, reads, offline } = home;
  const levels = isRefused(reads) ? null : levelsAt(state, `/rooms/${nodeId}`);
  if (levels) return <Inside home={home} levels={levels} search={search} />;

  // Its name is on its way, and there is no title until then.
  const isAwaited =
    !reads.nodes.known && !offline && Object.values(reads).every(({ error }) => !error);
  return (
    <ItemPlace card={null} isOpen={false} hasItems={false}>
      {isAwaited ? (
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
}: {
  home: ListProps['home'];
  levels: readonly string[];
  search: LevelSearch;
}) {
  const t = useT();
  const { state, reads } = home;
  const today = useToday();
  const navigate = useNavigate();
  const noteOn = useChangeNotes(home);
  const nodeId = levels.at(-1)!;
  const isRead = isReadable(reads);
  const all = useMemo(
    () => (isRead ? supplies(state, nodeId, today) : []),
    [isRead, state, nodeId, today],
  );
  const places = children(state, nodeId).filter(({ kind }) => kind !== 'consumable');

  // With no items there is no status to group by, and the places could not be reached.
  const by = all.length === 0 ? 'place' : (search.by ?? 'status');
  const address: ListAddress = (item) => ({
    to: '/rooms/$nodeId',
    params: { nodeId },
    search: { ...search, item },
  });
  const { open, groups, leaving, card } = useOpenItem({
    reads,
    all,
    item: search.item,
    list: by,
    arranged: (hold, row) => arrangeLevel(state, nodeId, all, by, hold, row),
    address,
  });
  const list = { home, address, open };

  const headingOf = (group: Group) => {
    if (by === 'none') return undefined;
    if (by === 'status') return <StatusHeading group={group} />;
    if (group.key !== HERE) return <PlaceHeading group={group} {...list} />;
    const name = levels.length === 1 ? t.level.inRoom : t.level.here;
    return <GroupHeading name={name} overdue={group.overdue} {...countOf(group)} />;
  };
  const ownNote = noteOn(nodeId);
  return (
    <ItemPlace card={card} isOpen={open !== undefined} hasItems={all.length > 0}>
      <Screen
        name={state.nodes[nodeId]!.value.name}
        above={levels.length === 1 ? <ToRooms /> : <PathTo levels={levels} state={state} />}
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
              <Groups>
                {groups.map((group) => (
                  <GroupOfRows
                    key={group.key}
                    group={group}
                    heading={headingOf(group)}
                    named={
                      by === 'place' && group.key !== HERE ? wayTo(state, group.key).named : []
                    }
                    isKept={by === 'place' && group.key !== HERE}
                    leaving={leaving}
                    {...list}
                  />
                ))}
              </Groups>
            ) : (
              // Its button comes with the form of an item (#89).
              <Empty title={t.level.empty} text={t.empty.nothingYet.text} />
            )}
          </div>
        </WhenRead>
      </Screen>
    </ItemPlace>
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

function PlaceHeading({ group, home, address, open }: { group: Group } & ListProps) {
  const { state } = home;
  const { itemId, named } = wayTo(state, group.key);
  const names = named.map((id) => state.nodes[id]!.value.name);
  const link = useLinkProps(
    itemId
      ? toItem(address, itemId, open)
      : { to: '/rooms/$nodeId', params: { nodeId: named.at(-1)! } },
  );
  // The row of the open item is what is current, not the heading over it.
  const quiet = { ...link, 'aria-current': undefined };
  return (
    <>
      <GroupHeading
        name={names.at(-1)!}
        way={names.slice(0, -1)}
        link={quiet}
        overdue={group.overdue}
        {...countOf(group)}
      />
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

/** On a phone, where no sidebar has it. "Rooms" is not the page that is open, so it is matched whole. */
function ToRooms() {
  const { rooms } = useT().nav;
  // Not hidden by the stylesheet alone: Back would give focus to a link nobody sees.
  if (useWindowFrom(layout.wideFrom)) return null;
  return (
    <div className="flex min-h-[44px] items-center text-small">
      <RouteStep to="/rooms" activeOptions={{ exact: true }}>
        <Icon of={CornerLeftUp} size={16} />
        {rooms}
      </RouteStep>
    </div>
  );
}

/** The levels over the open one, each opening as it is (R-TREE-3). */
const PathTo = ({ levels, state }: { levels: readonly string[]; state: HomeState }) => (
  <Path
    levels={levels
      .slice(0, -1)
      .map((id) => ({ id, name: state.nodes[id]!.value.name, href: `/rooms/${id}` }))}
    step={({ id }, children: ReactNode) => (
      <RouteStep to="/rooms/$nodeId" params={{ nodeId: id }}>
        {children}
      </RouteStep>
    )}
  />
);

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
