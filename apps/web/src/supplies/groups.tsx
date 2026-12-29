import { type Supply, type WearStatus, toFit } from '@renuix/core';
import { useLinkProps } from '@tanstack/react-router';
import { type ReactNode, useMemo } from 'react';
import { useChangeNotes } from '../home/change-notes';
import type { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { GroupHeading } from '../parts/group-heading';
import { ItemRow } from '../parts/item-row';
import { Leaving } from '../parts/leaving';
import { Rows } from '../parts/rows';
import { useMark } from '../shell/landing';
import type { Group } from './arrange';
import { type ListAddress, toItem } from './open-item';

export interface ListProps {
  readonly home: ReturnType<typeof useMyHome>;
  readonly address: ListAddress;
  /** The id of the item that is open, when it is one of the list's. */
  readonly open?: string;
  /** Whether a card is, of whichever item. */
  readonly isCardOpen: boolean;
}

/** The groups of a list, 20 apart. The gap under each is its own, and closes with it. */
export const Groups = ({ children }: { children: ReactNode }) => (
  <div className="-mb-20 flex flex-col">{children}</div>
);

export function GroupOfRows({
  group: { rows },
  heading,
  named = [],
  isKept = false,
  leaving,
  ...list
}: {
  group: Group;
  heading?: ReactNode;
  /** The levels the heading names, which a row under it leaves out of its path. */
  named?: readonly string[];
  /** Whether the heading stands with no row under it. */
  isKept?: boolean;
  leaving?: { readonly row: Supply; readonly onGone: () => void };
} & ListProps) {
  // Nothing but the row that leaves: what it stood on goes with it.
  const isLast = rows.length === 1 && rows[0] === leaving?.row;
  const card = rows.length > 0 && (
    <div className={heading ? 'pt-8' : ''}>
      <Rows>
        {rows.map((row) =>
          row === leaving?.row && !isLast ? (
            <Leaving key="leaving" as="li" onGone={leaving.onGone}>
              <ul>
                <SupplyRow supply={row} named={named} {...list} open={undefined} />
              </ul>
            </Leaving>
          ) : (
            <SupplyRow key={row.consumable.id} supply={row} named={named} {...list} />
          ),
        )}
      </Rows>
    </div>
  );
  const section = (
    <section className="pb-20">
      {heading}
      {isLast && isKept ? <Leaving onGone={leaving!.onGone}>{card}</Leaving> : card}
    </section>
  );
  return isLast && !isKept ? <Leaving onGone={leaving!.onGone}>{section}</Leaving> : section;
}

/** With a row in sight, none that belongs there is a 0, not "No items". */
export const countOf = ({ rows, count }: Group) =>
  rows.length > 0 && count === 0 ? { children: <span className="font-data">0</span> } : { count };

export function StatusHeading({ group }: { group: Group }) {
  const { status } = useT().wear;
  return <GroupHeading name={status[group.key as WearStatus]} {...countOf(group)} />;
}

function SupplyRow({
  supply: { consumable, path, wear },
  named,
  home,
  address,
  open,
  isCardOpen,
}: { supply: Supply; named: readonly string[] } & ListProps) {
  const { state } = home;
  const { id, name } = consumable;
  const link = useLinkProps(toItem(address, id, isCardOpen));
  const noteOn = useChangeNotes(home);
  const mark = useMark([id]);
  // It goes through every replacement of the home, and an opened card draws every row anew.
  const { partNumber } = useMemo(() => toFit(state, id), [state, id]);
  // A held one may have been moved from under its heading.
  const isUnder = named.every((level, i) => path[i] === level);
  return (
    <ItemRow
      {...link}
      {...mark.link}
      row={mark.row}
      veil={mark.veil}
      data-item={id}
      name={name}
      path={path.slice(isUnder ? named.length : 0).map((level) => state.nodes[level]!.value.name)}
      partNumber={partNumber}
      wear={wear}
      open={open === id}
      note={noteOn(id)}
    />
  );
}
