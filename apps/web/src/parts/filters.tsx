import { layout } from '@renuix/theme';
import { ListFilter, X } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { useLanguage, useT } from '../i18n/use-t';
import { Button, CONTROL, ListButton, type Native, native } from './button';
import { type Choice, Choices } from './choices';
import { Icon } from './icon';
import { LinkButton } from './link';
import { Select } from './select';
import { Sheet } from './sheet';
import { useWindowFrom } from './window';

export interface FilterTag {
  readonly key: string;
  readonly label: string;
  readonly onRemove: () => void;
}

/** The line over a list: what it shows, the form of filters, the grouping, and under them what is on
 *  [Item card, The History tab; Supplies and rooms, The filters]. */
export function Filters<Value extends string>({
  choices,
  tags,
  onClear,
  grouping,
  children,
}: {
  /** Supplies' four: in sight from 768, below it a select in the form, with a tag. */
  choices?: {
    /** The name of the row, and of the select. */
    readonly name: string;
    readonly label: string;
    readonly value: Value;
    /** The one that narrows nothing, and so is no tag. */
    readonly all: Value;
    readonly options: readonly Choice<Value>[];
    readonly onChange: (value: Value) => void;
  };
  tags: readonly FilterTag[];
  /** Takes everything off, the choice too. */
  onClear: () => void;
  grouping?: ReactNode;
  /** The form's selects. */
  children: ReactNode;
}) {
  const { filters: t } = useT();
  const digits = new Intl.NumberFormat(useLanguage());
  const isWide = useWindowFrom(layout.wideFrom);
  const [isOpen, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const line = useRef<HTMLUListElement>(null);

  const chosen = choices?.options.find(({ value }) => value === choices.value);
  const shown =
    choices && chosen && !isWide && chosen.value !== choices.all
      ? [
          { key: 'choice', label: chosen.label, onRemove: () => choices.onChange(choices.all) },
          ...tags,
        ]
      : tags;

  // The pressed control goes with what it took off, and focus would fall to the page's top. It moves
  // to the tag that took its place, or the last one, or the button [Web stack].
  const removed = useRef<{ tag: Element; index: number }>(undefined);
  useLayoutEffect(() => {
    if (!removed.current || removed.current.tag.isConnected) return;
    const { index } = removed.current;
    removed.current = undefined;
    // What has taken focus meanwhile keeps it.
    if (document.activeElement !== document.body) return;
    const left = line.current?.querySelectorAll('button') ?? [];
    (left[Math.min(index, left.length - 1)] ?? button.current)?.focus();
  });

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap gap-8">
        {choices && isWide && (
          <Choices
            name={choices.name}
            value={choices.value}
            options={choices.options}
            onChange={choices.onChange}
          />
        )}
        <div className="flex grow flex-wrap gap-8">
          <ListButton
            ref={button}
            icon={<Icon of={ListFilter} size={16} />}
            label={t.name}
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          />
          {grouping && <div className="ml-auto">{grouping}</div>}
        </div>
      </div>
      {shown.length > 0 && (
        <div className="flex flex-wrap items-center gap-8">
          <ul ref={line} className="contents">
            {shown.map(({ key, label, onRemove }, index) => (
              <li key={key} className="max-w-full last:mr-4">
                <Tag
                  label={label}
                  onClick={({ currentTarget }) => {
                    removed.current = { tag: currentTarget, index };
                    onRemove();
                  }}
                />
              </li>
            ))}
          </ul>
          <span className="flex min-h-[44px] items-center">
            <LinkButton
              onClick={() => {
                button.current?.focus();
                onClear();
              }}
            >
              {t.clear}
            </LinkButton>
          </span>
        </div>
      )}
      <Sheet holds="form" open={isOpen} title={t.name} onClose={() => setOpen(false)}>
        <div className="mt-12 flex flex-col gap-16">
          {choices && !isWide && (
            <Select
              label={choices.label}
              value={choices.value}
              options={choices.options.map(({ value, label, count }) => ({
                value,
                label: count === undefined ? label : `${label} · ${digits.format(count)}`,
              }))}
              onChange={choices.onChange}
            />
          )}
          {children}
          <Button label={t.show} onClick={() => setOpen(false)} />
        </div>
      </Sheet>
    </div>
  );
}

/** One filter that is on. A press takes it off. */
export function Tag({ label, ...rest }: Native & { label: string }) {
  const t = useT();
  return (
    <button
      {...native(rest)}
      aria-label={t.filters.remove(label)}
      className={`${CONTROL} min-h-[44px] max-w-full gap-8 rounded-[11px] bg-ink/13 px-12 py-8 text-left text-body font-strong text-ink hover:bg-ink/18`}
    >
      <span className="min-w-0 wrap-anywhere">{label}</span>
      <Icon of={X} size={14} />
    </button>
  );
}
