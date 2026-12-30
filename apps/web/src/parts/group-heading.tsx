import { formatItemPath } from '@renuix/core';
import { ChevronRight } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { useLanguage, useT } from '../i18n/use-t';
import { Icon } from './icon';
import { OverdueCount } from './overdue-count';

/** Over the card of a group. That of a room or a place is the link to it
 *  [Supplies and rooms, The grouping]. */
export function GroupHeading({
  name,
  way = [],
  link,
  overdue,
  count,
  children,
  grip,
  'data-show': show,
}: {
  name: string;
  /** The levels that are skipped on the way to it. */
  way?: readonly string[];
  link?: Pick<ComponentProps<'a'>, 'href' | 'onClick'>;
  /** Of the rows under the heading, as the count is. */
  overdue?: number;
  count?: number;
  /** In place of the count, such as what was paid. */
  children?: ReactNode;
  /** Puts it in another place among the others. */
  grip?: ReactNode;
  'data-show'?: 'hover' | 'active' | 'focus-visible';
}) {
  const t = useT();
  const digits = new Intl.NumberFormat(useLanguage());
  const words = overdue ? t.nav.overdue(formatItemPath([...way, name]), overdue) : undefined;
  const names = (
    <>
      {way.map((level, i) => (
        <span
          key={i}
          className="mr-4 inline-flex max-w-full items-center gap-4 font-[400] text-muted"
        >
          {level} <Icon of={ChevronRight} size={12} />
        </span>
      ))}
      {name}
    </>
  );
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-12 px-16">
      <h2
        aria-label={link ? undefined : words}
        className="min-w-0 flex-[1_1_8rem] text-row wrap-anywhere"
      >
        {link ? (
          <a
            {...link}
            data-show={show}
            aria-label={words}
            className="target inline-block max-w-full rounded-[5px] pr-[calc(1rem+4px)] underline-offset-[5px] outline-offset-2 outline-accent press-motion hover:underline focus-visible:outline-2 active:opacity-88"
          >
            {names}
            {/* It takes no width of its own, only the padding, so it never leaves the last word. */}
            <Icon
              of={ChevronRight}
              size={16}
              className="-mr-[calc(1rem+4px)] ml-4 inline align-[-0.175em]"
            />
          </a>
        ) : (
          names
        )}
      </h2>
      <div className="flex min-h-(--text-row--line-height) items-center gap-12 text-body text-muted">
        {/* The circle of "99+" is taller than the line, and does not push it down. */}
        <span className="-my-4 empty:hidden">
          <OverdueCount count={overdue} />
        </span>
        {children ??
          (count === 0
            ? t.noItems
            : count !== undefined && <span className="font-data">{digits.format(count)}</span>)}
        {/* Taller than the line too, and its dots stand over the edge of what is in the card. */}
        {grip && <span className="-my-12 -mr-12">{grip}</span>}
      </div>
    </div>
  );
}
