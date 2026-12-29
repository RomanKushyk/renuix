import { type TreeNode, children as childrenOf, roomBadge, supplies } from '@renuix/core';
import { useLinkProps, useLocation } from '@tanstack/react-router';
import { DoorOpen, History, House, type LucideIcon, Package, Plus } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { useToday } from '../format';
import { isRefused } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import type { Dict } from '../i18n/messages';
import { useT } from '../i18n/use-t';
import { Icon } from '../parts/icon';
import { Lockup } from '../parts/lockup';
import { OverdueCount } from '../parts/overdue-count';
import { useLate } from '../parts/states';
import { AddNode } from '../rooms/node-form';
import { usePersonId } from '../session';
import { useOpenForm } from './forms';
import { useMark } from './landing';
import { useOldPlace } from './old-place';
import { WithUndo } from './undo';
import { DESTINATIONS, type Destination, levelsAt } from './way';

const LOOKS: Record<Destination, { icon: LucideIcon; name: (t: Dict) => string }> = {
  '/supplies': { icon: Package, name: (t) => t.nav.supplies },
  '/rooms': { icon: DoorOpen, name: (t) => t.nav.rooms },
  '/history': { icon: History, name: (t) => t.nav.history },
  '/home': { icon: House, name: (t) => t.nav.home },
};

/** `page` is the open screen itself, `true` something inside it. */
type Current = 'page' | 'true' | undefined;
const currentAt = (pathname: string, to: Destination): Current =>
  pathname === to ? 'page' : pathname.startsWith(`${to}/`) ? 'true' : undefined;

/** The page around every screen: the sidebar from 768, the tabs below [Navigation and Home]. */
export function Shell({ children }: { children: ReactNode }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { state, reads } = useMyHome();
  const { nodes, replacements, coefficients } = reads;
  // Without the history or the coefficients every wear would be a guess, so nothing is counted.
  const isWearKnown = nodes.known && replacements.known && coefficients.known;
  const day = useToday();
  useOldPlace();
  const overdue = isWearKnown
    ? supplies(state, state.homeId, day).filter(({ wear }) => wear.status === 'overdue').length
    : undefined;

  const levels = levelsAt(state, pathname);
  const rooms = childrenOf(state, state.homeId).filter(({ kind }) => kind === 'room');

  return (
    // What is said and typed here is nobody else's.
    <WithUndo key={usePersonId()}>
      <div className="mx-auto flex min-h-dvh max-w-widest flex-col wide:flex-row wide:gap-20 wide:px-[max(16px,env(safe-area-inset-left),env(safe-area-inset-right))]">
        <Sidebar>
          <ul>
            {DESTINATIONS.map((to) => (
              <DestinationRow
                key={to}
                to={to}
                current={levels ? undefined : currentAt(pathname, to)}
              />
            ))}
          </ul>
          {rooms.length > 0 && (
            <RoomList count={rooms.length}>
              {rooms.map((room) => (
                <RoomRow
                  key={room.id}
                  room={room}
                  overdue={isWearKnown ? roomBadge(state, room.id, day).overdue : undefined}
                  current={
                    levels?.[0] !== room.id ? undefined : levels.length > 1 ? 'true' : 'page'
                  }
                />
              ))}
            </RoomList>
          )}
          {rooms.length === 0 && nodes.known && !isRefused(reads) && <FirstRoom />}
          {!nodes.known && !nodes.error && !reads.homes.error && <RoomShapes />}
        </Sidebar>
        <main className="screen-part min-w-0 grow px-[max(16px,env(safe-area-inset-left),env(safe-area-inset-right))] py-16 wide:px-0">
          {children}
        </main>
        <TabBar>
          {DESTINATIONS.map((to) => (
            <Tab
              key={to}
              to={to}
              current={currentAt(pathname, to)}
              overdue={to === '/supplies' ? overdue : undefined}
            />
          ))}
        </TabBar>
      </div>
    </WithUndo>
  );
}

function Sidebar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky top-16 flex h-[calc(100dvh-32px)] w-[13.5rem] shrink-0 flex-col overflow-y-auto [scrollbar-color:var(--color-muted)_transparent] [scrollbar-width:thin] rounded-card border border-hairline bg-card px-[11px] pt-[15px] max-wide:hidden">
      <div className="mb-20 pl-4">
        <Lockup size="sidebar" />
      </div>
      <nav aria-label={useT().nav.name} className="flex grow flex-col">
        {children}
      </nav>
    </div>
  );
}

/** Its outline is inside it, 3 from the edge: the list that scrolls would cut one outside. */
const ROW =
  'flex min-h-[44px] items-start gap-12 rounded-[11px] p-12 text-body wrap-anywhere -outline-offset-5 outline-accent focus-visible:outline-2';
const look = (current: Current) =>
  current ? 'bg-ink/13 font-strong text-ink' : 'text-muted hover:bg-ink/4 active:bg-ink/4';

const Row = ({ current, ...link }: ComponentProps<'a'> & { current: Current }) => (
  <a {...link} aria-current={current} className={`${ROW} ${look(current)}`} />
);

function DestinationRow({ to, current }: { to: Destination; current: Current }) {
  const { icon, name } = LOOKS[to];
  const link = useLinkProps({ to });
  return (
    <li>
      <Row {...link} current={current}>
        <span className="flex h-(--text-body--line-height) items-center">
          <Icon of={icon} size={18} />
        </span>
        {name(useT())}
      </Row>
    </li>
  );
}

function RoomRow({
  room: { id, name },
  overdue,
  current,
}: {
  room: TreeNode;
  overdue?: number;
  current: Current;
}) {
  const t = useT();
  const link = useLinkProps({ to: '/rooms/$nodeId', params: { nodeId: id } });
  const mark = useMark([id], true);
  return (
    <li {...mark.row} className="relative rounded-[11px]">
      {mark.veil}
      <Row
        {...link}
        current={current}
        aria-label={overdue ? t.nav.overdue(name, overdue) : undefined}
      >
        <span className="grow">{name}</span>
        <OverdueCount count={overdue} />
      </Row>
    </li>
  );
}

/** In the rooms' place while there are none. */
function FirstRoom() {
  const { addRoom } = useT().thing;
  const openForm = useOpenForm();
  return (
    <>
      <div className={LINE} />
      <button
        type="button"
        onClick={() => openForm(<AddNode />)}
        className={`${ROW} ${look(undefined)} w-full text-left`}
      >
        <span className="flex h-(--text-body--line-height) items-center">
          <Icon of={Plus} size={18} />
        </span>
        {addRoom}
      </button>
    </>
  );
}

const LINE = 'mx-0 my-12 shrink-0 border-t border-hairline';
/** What a row is tall, and the room the undo message needs to lie clear of the last one. */
const ROW_HEIGHT = '(24px + var(--text-body--line-height))';
const CLEAR = 'pb-[max(11px,calc(var(--undo-room,0px)-16px))]';

/** They alone scroll, and are never lower than three of them [Navigation and Home]. */
const RoomList = ({ count, children }: { count: number; children: ReactNode }) => (
  <>
    <div className={LINE} />
    <ul
      data-rooms
      aria-label={useT().nav.rooms}
      className={`grow basis-0 overflow-y-auto overscroll-contain [scrollbar-width:thin] ${CLEAR}`}
      style={{ minHeight: `calc(${Math.min(count, 3)} * ${ROW_HEIGHT} + 11px)` }}
    >
      {children}
    </ul>
  </>
);

/** In the rooms' place while they load, after the quiet second. */
const RoomShapes = () =>
  useLate() && (
    <div aria-hidden className="fade-part">
      <div className={LINE} />
      {['w-[52%]', 'w-[38%]', 'w-[60%]'].map((width) => (
        <div key={width} className="flex h-[44px] items-center px-12">
          <div className={`breathe h-12 rounded-[4px] bg-hairline ${width}`} />
        </div>
      ))}
    </div>
  );

/** As tall as `--tab-bar` in index.css. */
const TabBar = ({ children }: { children: ReactNode }) => (
  <nav
    aria-label={useT().nav.name}
    className="sticky bottom-0 z-10 mt-auto border-t border-hairline bg-page px-[max(8px,env(safe-area-inset-left),env(safe-area-inset-right))] pb-[env(safe-area-inset-bottom)] wide:hidden"
  >
    <ul className="grid grid-cols-4">{children}</ul>
  </nav>
);

function Tab({ to, current, overdue }: { to: Destination; current: Current; overdue?: number }) {
  const t = useT();
  const { icon, name } = LOOKS[to];
  const link = useLinkProps({ to });
  return (
    <li>
      <a
        {...link}
        aria-current={current}
        aria-label={overdue ? t.nav.overdue(name(t), overdue) : undefined}
        className={`flex flex-col items-center gap-4 py-8 text-[min(0.75rem,18px)] leading-[min(1rem,24px)] -outline-offset-5 outline-accent focus-visible:rounded-[11px] focus-visible:outline-2 ${current ? 'font-strong text-ink' : 'text-muted hover:bg-ink/4 active:bg-ink/4'}`}
      >
        <span className="relative">
          <Icon of={icon} size={22} grows={false} />
          <span className="absolute -top-4 left-16">
            <OverdueCount count={overdue} onTab />
          </span>
        </span>
        {name(t)}
      </a>
    </li>
  );
}
