import {
  type Consumable,
  type HomeState,
  type Replacement,
  type Wear,
  breadcrumb,
  history,
  lastReplacedOn,
  liveCoefficients,
  spares,
  toFit,
  wear,
} from '@renuix/core';
import { useLinkProps } from '@tanstack/react-router';
import { Check, ChevronDown, ChevronUp, PackageX, Pencil } from 'lucide-react';
import { Collapsible } from 'radix-ui';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { date, factor, percent, shopName } from '../format';
import { useLanguage, useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { HistoryRow } from '../parts/history-row';
import { Icon } from '../parts/icon';
import { Link } from '../parts/link';
import { Sheet } from '../parts/sheet';
import { Gone, NotLoaded } from '../parts/states';
import { StatusLabel } from '../parts/status-label';
import { WearBar } from '../parts/wear-bar';
import { PathTo } from '../rooms/path-to';

/** What there is to show at the address of an item [Item card, States]. */
export type Shown =
  | { readonly kind: 'item'; readonly state: HomeState }
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly error: string }
  | { readonly kind: 'gone' };

/** The forms the card opens. A control is drawn once its form is there (#91). */
export interface Forms {
  readonly onEdit?: () => void;
  /** Of today's replacement. */
  readonly onChange?: (replacement: Replacement) => void;
  readonly onSetDate?: () => void;
  readonly onOpen?: (replacement: Replacement) => void;
}

/** How worn an item is, what to fit, Replaced, and the replacements behind it (R-ITEM-4). */
export function ItemCard({
  itemId,
  shown,
  open,
  today,
  note,
  onReplaced,
  onAgain,
  onClose,
  returnTo,
  ...forms
}: {
  itemId: string;
  shown: Shown;
  open: boolean;
  today: string;
  /** What is said about a change of it. */
  note?: ReactNode;
  /** `onUndone` is called when it was taken back. */
  onReplaced: (name: string, onUndone: () => void) => void;
  /** Reads once more what did not arrive. */
  onAgain?: () => void;
  onClose: () => void;
  returnTo?: () => HTMLElement | null;
} & Forms) {
  const t = useT();
  const sheet = { holds: 'item', open, onClose, returnTo } as const;
  if (shown.kind === 'loading')
    return (
      <Sheet
        {...sheet}
        title={t.item.name}
        shape={<Shape className="my-4 h-[18px] w-[68%]" />}
        above={() => <Shape className="h-12 w-[44%]" />}
      >
        <CardShapes />
      </Sheet>
    );
  if (shown.kind !== 'item')
    return (
      <Sheet {...sheet} title={t.item.name}>
        <div className="mt-12">
          {shown.kind === 'gone' ? (
            <NoItem />
          ) : (
            <NotLoaded error={shown.error} older={false} onStep={() => onAgain?.()} />
          )}
        </div>
      </Sheet>
    );

  const { state } = shown;
  const item = state.nodes[itemId]!.value as Consumable;
  const worn = wear(item, liveCoefficients(state), lastReplacedOn(state, itemId), today);
  const replacements = history(state, itemId);
  // One logged in an earlier time zone may be dated the reader's tomorrow.
  const isToday = replacements[0] !== undefined && replacements[0].date >= today;
  return (
    <Sheet
      {...sheet}
      title={item.name}
      above={(under) => (
        <PathTo levels={breadcrumb(state, itemId)!.slice(1)} state={state} under={under} />
      )}
      foot={
        <Foot
          isToday={isToday}
          onReplaced={(onUndone) => onReplaced(item.name, onUndone)}
          onChange={forms.onChange && (() => forms.onChange!(replacements[0]!))}
        />
      }
    >
      <WearOf worn={worn} note={note} onSetDate={forms.onSetDate} />
      <Facts
        dueOn={worn.dueOn}
        interval={worn.interval}
        fit={toFit(state, itemId)}
        left={spares(state, itemId)}
        shop={item.buyLink}
      />
      {forms.onEdit && (
        <div className="mt-4 grid">
          <Button variant="plain" icon={Pencil} label={t.item.edit} onClick={forms.onEdit} />
        </div>
      )}
      {replacements.length > 0 && <Past replacements={replacements} onOpen={forms.onOpen} />}
    </Sheet>
  );
}

function WearOf({
  worn,
  note,
  onSetDate,
}: { worn: Wear; note: ReactNode } & Pick<Forms, 'onSetDate'>) {
  const t = useT();
  const language = useLanguage();
  return (
    <>
      <div className="mt-12 flex flex-wrap items-end justify-between gap-x-12">
        {worn.share !== undefined && (
          <span className="font-data text-big">{percent(language, worn.share)}</span>
        )}
        <StatusLabel wear={worn} days />
      </div>
      {worn.share !== undefined && (
        <div className="mt-12">
          <WearBar wear={worn} large />
        </div>
      )}
      {note && <div className="mt-12">{note}</div>}
      {worn.share === undefined && (
        <div className="mt-12 grid gap-12">
          <p>{t.item.noData}</p>
          {onSetDate && <Button variant="secondary" label={t.item.setDate} onClick={onSetDate} />}
        </div>
      )}
    </>
  );
}

const FACT = 'flex flex-wrap items-baseline justify-between gap-x-12 py-12';

/** Its value drops under its label once the text leaves it no room, and stays at the right. */
const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className={FACT}>
    <dt className="text-muted">{label}</dt>
    {children}
  </div>
);
const VALUE = 'ml-auto text-right font-medium wrap-anywhere';

/** What is known; what was not entered has no row [Item card, The facts]. */
function Facts({
  dueOn,
  interval,
  fit,
  left,
  shop,
}: {
  dueOn?: string;
  interval: Wear['interval'];
  fit: Replacement['product'];
  left?: number;
  shop?: string;
}) {
  const t = useT();
  const words = t.item;
  const named = [fit.brand, fit.productName].filter(Boolean).join(' ');
  return (
    <dl className="mt-20 divide-y divide-hairline border-y border-hairline">
      {dueOn && (
        <Fact label={words.due}>
          <dd className={`${VALUE} font-data`}>{date(dueOn)}</dd>
        </Fact>
      )}
      {(named || fit.partNumber) && (
        <Fact label={words.toFit}>
          <dd className={`${VALUE} flex-[1_1_9rem]`}>
            {named && <span className="block">{named}</span>}
            {fit.partNumber && <span className="block font-data">{fit.partNumber}</span>}
          </dd>
        </Fact>
      )}
      {left !== undefined && (
        <Fact label={words.spares}>
          {left > 0 ? (
            <dd className={`${VALUE} font-data`}>{words.spareCount(left)}</dd>
          ) : (
            <dd className="ml-auto font-strong">
              <Icon of={PackageX} size={14} className="mr-8 inline align-[-0.125em]" />
              {words.noSpare}
            </dd>
          )}
        </Fact>
      )}
      {shop && (
        <Fact label={words.shop}>
          <dd className={VALUE}>
            {/* Changes not sent yet are kept in the page, so it is not left [Item card]. */}
            <Link href={shop} target="_blank" rel="noreferrer">
              {shopName(shop)}
              <span className="sr-only"> {t.newTab}</span>
            </Link>
          </dd>
        </Fact>
      )}
      <Interval interval={interval} />
    </dl>
  );
}

/** In whole days, and what made it: the base and each coefficient (R-ITEM-4). */
function Interval({ interval: { base, factors, days } }: { interval: Wear['interval'] }) {
  const t = useT();
  const language = useLanguage();
  const [open, setOpen] = useState(false);
  const whole = t.item.days(Math.ceil(days));
  if (factors.length === 0)
    return (
      <Fact label={t.item.interval}>
        <dd className={VALUE}>{whole}</dd>
      </Fact>
    );
  return (
    <Collapsible.Root asChild open={open} onOpenChange={setOpen}>
      <div>
        <Fact label={t.item.interval}>
          <dd className={VALUE}>
            <Collapsible.Trigger className="target inline-flex items-center gap-8 rounded-[5px] outline-offset-4 outline-accent press-motion focus-visible:outline-2 active:opacity-88">
              {whole}
              <Icon of={open ? ChevronUp : ChevronDown} size={16} />
            </Collapsible.Trigger>
          </dd>
        </Fact>
        <Collapsible.Content asChild>
          <dd className="unfold text-small text-muted">
            <ul className="flex flex-col gap-8">
              <Line of={t.item.base}>{t.item.days(base)}</Line>
              {factors.map(({ coefficientId, name, factor: by }) => (
                <Line key={coefficientId} of={name}>
                  <span className="font-data">{factor(language, by)}</span>
                </Line>
              ))}
            </ul>
          </dd>
        </Collapsible.Content>
      </div>
    </Collapsible.Root>
  );
}
const Line = ({ of, children }: { of: string; children: ReactNode }) => (
  <li className="flex flex-wrap justify-between gap-x-12 last:pb-12">
    <span className="wrap-anywhere">{of}</span>
    <span className="ml-auto">{children}</span>
  </li>
);

/** How many replacements are in sight before the rest are asked for (R-REPL-4). */
const LAST = 3;
const ROWS = '-mx-20 divide-y divide-hairline border-b border-hairline [&>li]:px-20';

function Past({
  replacements,
  onOpen,
}: { replacements: readonly Replacement[] } & Pick<Forms, 'onOpen'>) {
  const t = useT();
  const [all, setAll] = useState(false);
  // The button is gone, so the first row it opened has the focus.
  const first = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    if (all) (first.current?.querySelector('button') ?? first.current)?.focus();
  }, [all]);

  const row = (replacement: Replacement) => (
    <HistoryRow
      key={replacement.id}
      replacement={replacement}
      onOpen={onOpen && (() => onOpen(replacement))}
    />
  );
  const [next, ...rest] = replacements.slice(LAST);
  return (
    <>
      <h3 className="mt-20 -mx-20 border-b border-hairline px-20 pb-8 text-row">
        {t.history.name}
      </h3>
      <ul className={ROWS}>{replacements.slice(0, LAST).map(row)}</ul>
      {next && !all && (
        <button
          type="button"
          className="target mt-12 inline-flex items-center gap-8 rounded-[5px] text-left font-strong outline-offset-2 outline-accent press-motion hover:underline hover:underline-offset-[5px] focus-visible:outline-2 active:opacity-88"
          onClick={() => setAll(true)}
        >
          {t.history.all(replacements.length)}
          <Icon of={ChevronDown} size={16} />
        </button>
      )}
      {next && all && (
        <div className="unfold">
          <ul className={ROWS}>
            <HistoryRow
              key={next.id}
              ref={first}
              replacement={next}
              onOpen={onOpen && (() => onOpen(next))}
            />
            {rest.map(row)}
          </ul>
        </div>
      )}
    </>
  );
}

/** Replaced, or what was done today in its place, so a second press cannot log it twice. */
function Foot({
  isToday,
  onReplaced,
  onChange,
}: {
  isToday: boolean;
  onReplaced: (onUndone: () => void) => void;
  onChange?: () => void;
}) {
  const words = useT().item;
  const button = useRef<HTMLButtonElement>(null);
  const said = useRef<HTMLSpanElement>(null);
  // One takes the other's place, and the focus with it. After an undo it comes back from the message.
  const isHeld = useRef(false);
  const isUndone = useRef(false);
  const was = useRef(isToday);
  useLayoutEffect(() => {
    if (was.current === isToday) return;
    was.current = isToday;
    const isLost = isHeld.current && document.activeElement === document.body;
    if (isLost || (isUndone.current && !isToday))
      (button.current ?? said.current)?.focus({ preventScroll: true });
    isUndone.current = false;
  }, [isToday]);

  return (
    <div
      onFocus={() => {
        isHeld.current = true;
      }}
      onBlur={() => {
        isHeld.current = false;
      }}
    >
      {isToday ? (
        <div
          key="today"
          className="fade-part flex min-h-48 flex-wrap items-center justify-between gap-x-12 gap-y-8"
        >
          <span className="flex items-center gap-12">
            <Icon of={Check} size={18} />
            <span
              ref={said}
              tabIndex={-1}
              className="rounded-[5px] outline-offset-2 outline-accent focus-visible:outline-2"
            >
              {words.replacedToday}
            </span>
          </span>
          {onChange && (
            <Button
              ref={button}
              variant="secondary"
              icon={Pencil}
              label={words.change}
              onClick={onChange}
            />
          )}
        </div>
      ) : (
        <div key="replaced" className="fade-part grid">
          <Button
            ref={button}
            icon={Check}
            label={words.replaced}
            onClick={() =>
              onReplaced(() => {
                isUndone.current = true;
              })
            }
          />
        </div>
      )}
    </div>
  );
}

const NoItem = () => (
  <Gone what="item" {...useLinkProps({ to: '/supplies', activeOptions: { exact: true } })} />
);

const Shape = ({ className }: { className: string }) => (
  <span aria-hidden className={`block breathe rounded-[4px] bg-hairline ${className}`} />
);

/** The percentage, the bar and four facts before they arrive. */
const CardShapes = () => (
  <>
    <p className="sr-only">{useT().loading}</p>
    <div aria-hidden className="breathe">
      <div className="mt-12 flex h-(--text-big--line-height) items-center justify-between">
        <div className="h-24 w-[25%] rounded-[4px] bg-hairline" />
        <div className="h-12 w-[35%] rounded-[4px] bg-hairline" />
      </div>
      <div className="mt-12 h-8 rounded-wear-bar bg-hairline" />
      <div className="mt-20 divide-y divide-hairline border-t border-hairline">
        {['w-[40%]', 'w-[55%]', 'w-[30%]', 'w-[45%]'].map((width) => (
          <div
            key={width}
            className="flex h-[calc(24px+var(--text-body--line-height))] items-center justify-between"
          >
            <div className="h-12 w-[22%] rounded-[4px] bg-hairline" />
            <div className={`h-12 rounded-[4px] bg-hairline ${width}`} />
          </div>
        ))}
      </div>
    </div>
  </>
);
