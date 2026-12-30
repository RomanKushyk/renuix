import { type TreeNode, roomBadge } from '@renuix/core';
import { useLinkProps } from '@tanstack/react-router';
import { Clock } from 'lucide-react';
import type { ReactNode } from 'react';
import { useToday } from '../format';
import { useChangeNotes } from '../home/change-notes';
import { isReadable } from '../home/not-read';
import type { useMyHome } from '../home/use-home';
import { useLanguage, useT } from '../i18n/use-t';
import { Icon } from '../parts/icon';
import { OverdueCount } from '../parts/overdue-count';
import { ROW, ROW_CONTROL } from '../parts/rows';
import { useMark } from '../shell/landing';
import { Ordered, useGrip } from './order';

/** As tall as the two lines beside it, so it grows with the text. */
const SQUARE =
  'size-[calc(var(--text-row--line-height)+var(--text-small--line-height)+4px)] shrink-0 rounded-[8px]';
const CARD = 'rounded-card border border-hairline bg-card';
/** In the middle of the gap, which is 8 in one column and 12 in more; from inside the border. */
const LINES = { top: '-top-[6px]', bottom: '-bottom-[6px]', left: '-left-8', right: '-right-8' };

interface RoomProps {
  readonly room: TreeNode;
  readonly home: ReturnType<typeof useMyHome>;
}

/** A room on Rooms: how much is in it and what of that needs replacing (R-TREE-2). */
export const RoomCard = (props: RoomProps) => (
  <Ordered as="li" id={props.room.id} lines={LINES} className={CARD}>
    <Inside {...props} />
  </Ordered>
);

function Inside({ room, home }: RoomProps) {
  const t = useT();
  const digits = new Intl.NumberFormat(useLanguage());
  const link = useLinkProps({ to: '/rooms/$nodeId', params: { nodeId: room.id } });
  const { lead, grip, note: undone } = useGrip(room.id);
  const note = useChangeNotes(home)(room.id) ?? undone;
  const mark = useMark([room.id]);
  const { items, ...worn } = roomBadge(home.state, room.id, useToday());
  // Without the history no wear is known, but what is in the room is.
  const { overdue, dueSoon } = isReadable(home.reads) ? worn : { overdue: 0, dueSoon: 0 };
  return (
    // The veil lies on the card's colour, not in its place.
    <div ref={lead} {...mark.row} className={`${ROW} h-full rounded-[15px]`}>
      {mark.veil}
      <div className="flex gap-12">
        <FloorPlan />
        <div className="min-w-0 grow">
          <div className="flex justify-between gap-x-12">
            <a
              {...link}
              {...mark.link}
              aria-label={overdue ? t.nav.overdue(room.name, overdue) : undefined}
              className={ROW_CONTROL}
            >
              {room.name}
            </a>
            {/* On the first line of a long name. */}
            <span className="flex h-(--text-row--line-height) items-center">
              <OverdueCount count={overdue} />
            </span>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-12 text-small text-muted">
            <span>{items === 0 ? t.noItems : t.items(items)}</span>
            {dueSoon > 0 && (
              <span className="inline-flex items-center gap-8 font-strong text-due-soon">
                <Icon of={Clock} size={14} />
                <span>
                  {t.wear.status.dueSoon}{' '}
                  <span className="font-data">{digits.format(dueSoon)}</span>
                </span>
              </span>
            )}
          </div>
        </div>
        {grip && <div className="-mr-12 self-center">{grip}</div>}
      </div>
      {note && <div className="mt-12">{note}</div>}
    </div>
  );
}

/** Where a photo would be: an empty room from above, its door standing open. */
const FloorPlan = () => (
  <svg
    aria-hidden
    viewBox="0 0 48 48"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={1.5}
    className={`${SQUARE} bg-ink/4 text-muted inset-ring inset-ring-ink/13`}
  >
    <path strokeWidth={2.5} d="M18 38H10V10H17M31 10H38V38H30" />
    <path d="M17 8.75H31M17 11.25H31" />
    <path opacity={0.7} d="M18 38V26A12 12 0 0 1 30 38" />
  </svg>
);

const NAMES = ['w-[46%]', 'w-[34%]', 'w-[56%]'];

/** Three cards before the first ones arrive. */
export const RoomShapes = () => (
  <RoomCards>
    {NAMES.map((name) => (
      <li key={name} className={`${CARD} p-16`}>
        <div className="flex breathe gap-12">
          <div className={`${SQUARE} bg-hairline`} />
          <div className="grow">
            <div className="flex h-(--text-row--line-height) items-center">
              <div className={`h-16 rounded-[4px] bg-hairline ${name}`} />
            </div>
            <div className="mt-4 flex h-(--text-small--line-height) items-center">
              <div className="h-12 w-[26%] rounded-[4px] bg-hairline" />
            </div>
          </div>
        </div>
      </li>
    ))}
  </RoomCards>
);

/** One in a line on a phone, two from 768, three from 1200. */
export const RoomCards = ({ children }: { children: ReactNode }) => (
  <ul className="grid gap-8 wide:grid-cols-2 wide:gap-12 docked:grid-cols-3">{children}</ul>
);
