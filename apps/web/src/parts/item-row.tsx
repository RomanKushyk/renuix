import type { ItemPath, Wear } from '@renuix/core';
import { Tooltip } from 'radix-ui';
import { type ComponentProps, type ReactNode, useId, useState } from 'react';
import { date, percent } from '../format';
import { useLanguage, useT } from '../i18n/use-t';
import { PathText } from './path';
import { LINE, ROW, ROW_CONTROL } from './rows';
import { StatusLabel } from './status-label';
import { WearBar } from './wear-bar';

export function ItemRow({
  name,
  path,
  partNumber,
  wear,
  open = false,
  note,
  row,
  veil,
  'data-show': show,
  ...link
}: {
  name: string;
  path: ItemPath;
  partNumber?: string;
  wear: Wear;
  /** Whether this item is the one in the panel. */
  open?: boolean;
  /** A change of this item's that waits, was refused or failed. */
  note?: ReactNode;
  /** What tells its row from the others, and what is laid over it once it has landed there. */
  row?: { readonly 'data-nodes': string };
  veil?: ReactNode;
  'data-show'?: 'hover' | 'active' | 'focus-visible';
} & Pick<ComponentProps<'a'>, 'href' | 'onClick'>) {
  const t = useT();
  const language = useLanguage();
  const labelId = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const { share, dueOn, overdueBy } = wear;
  const labelled =
    overdueBy !== undefined && (hovered || focused || show === 'hover' || show === 'focus-visible');

  return (
    // Radix places a tooltip by its trigger, so the trigger is the date, out of the pointer's reach,
    // and the row opens it. The label lies on the row and lets the pointer through, so over it one is
    // still on the row, and a press opens the item. Radix's own closing is not listened to: it closes
    // on scroll, and Tab can scroll.
    <Tooltip.Provider>
      <Tooltip.Root open={labelled} disableHoverableContent>
        <li
          {...row}
          className={`${ROW} ${open ? 'bg-ink/4' : ''}`}
          data-show={show}
          onPointerEnter={(event) => setHovered(event.pointerType !== 'touch')}
          onPointerLeave={() => setHovered(false)}
        >
          {veil}
          {open && <span className="absolute inset-y-16 left-0 w-4 rounded-r-wear-bar bg-accent" />}
          <div className={LINE}>
            <a
              {...link}
              className={ROW_CONTROL}
              data-show={show}
              aria-current={open || undefined}
              aria-describedby={labelled ? labelId : undefined}
              onFocus={(event) => setFocused(event.target.matches(':focus-visible'))}
              onBlur={() => setFocused(false)}
            >
              {name}
            </a>
            {share !== undefined && (
              <span className="font-data text-row">{percent(language, share)}</span>
            )}
          </div>
          <div className={`${LINE} mt-4 text-small text-muted`}>
            <PathText path={path} />
            {partNumber && <span className="font-data wrap-anywhere">{partNumber}</span>}
          </div>
          <div className="mt-12 empty:hidden">
            <WearBar wear={wear} />
          </div>
          <div className="mt-8 flex flex-wrap items-center justify-between gap-x-12 text-small text-muted">
            <StatusLabel wear={wear} />
            {dueOn === undefined ? (
              <span>{t.wear.setDate}</span>
            ) : (
              <Tooltip.Trigger asChild>
                <span className="pointer-events-none font-data">{t.wear.due(date(dueOn))}</span>
              </Tooltip.Trigger>
            )}
          </div>
          {note && <div className="mt-12">{note}</div>}
          <Tooltip.Portal>
            <Tooltip.Content
              id={labelId}
              side="top"
              align="end"
              sideOffset={4}
              collisionPadding={16}
              onEscapeKeyDown={() => {
                setHovered(false);
                setFocused(false);
              }}
              className="pointer-through z-10 max-w-(--radix-tooltip-content-available-width) rounded-[8px] border border-hairline bg-floating px-12 py-8 text-small font-medium text-ink shadow-floating fade-part"
            >
              {overdueBy !== undefined && t.wear.overdueBy(overdueBy)}
            </Tooltip.Content>
          </Tooltip.Portal>
        </li>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
