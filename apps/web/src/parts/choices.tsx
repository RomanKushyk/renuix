import { RadioGroup } from 'radix-ui';
import { useId } from 'react';
import { useLanguage } from '../i18n/use-t';
import { Under, describedBy } from './field';

export interface Choice<Value extends string> {
  readonly value: Value;
  readonly label: string;
  /** The label's own language, when that is not the page's. */
  readonly lang?: string;
  /** What a press would show. Zero is shown as 0. */
  readonly count?: number;
}

/** A few choices in sight, one of them always on [Supplies and rooms, The filters]. In a form it is a
 *  field: across the width, with its hint under it [Forms and organising, What Add opens]. */
export function Choices<Value extends string>({
  name,
  value,
  options,
  onChange,
  form = false,
  labelled = false,
  hint,
  'data-show': show,
}: {
  /** What is chosen, for a screen reader. */
  name: string;
  value: Value;
  options: readonly Choice<Value>[];
  onChange: (value: Value) => void;
  form?: boolean;
  /** In a form, whether the name stands over it. */
  labelled?: boolean;
  hint?: string;
  /** Holds a state on the last one, for the specimen. */
  'data-show'?: 'hover' | 'active' | 'focus-visible';
}) {
  const id = useId();
  const digits = new Intl.NumberFormat(useLanguage());
  // Two are halves; more share what is left once each has its word. A word that does not fit beside
  // the other choice takes a line of its own before it is broken.
  const cell = `max-w-full grow justify-center px-8 text-center wrap-break-word ${options.length === 2 ? 'basis-0' : ''}`;
  const items = options.map(({ value, label, lang, count }, i) => (
    <RadioGroup.Item
      key={value}
      value={value}
      lang={lang}
      data-show={i === options.length - 1 ? show : undefined}
      className={`flex min-h-[42px] items-center gap-8 rounded-[10px] py-8 text-body text-muted -outline-offset-5 outline-accent hover:bg-ink/4 focus-visible:outline-2 active:bg-ink/4 data-[state=checked]:bg-ink/13 data-[state=checked]:font-strong data-[state=checked]:text-ink ${form ? cell : 'px-16 text-left wrap-anywhere'}`}
    >
      {label} {count !== undefined && <span className="font-data">{digits.format(count)}</span>}
    </RadioGroup.Item>
  ));
  const row = (
    <RadioGroup.Root
      aria-label={name}
      aria-describedby={describedBy(id, { hint })}
      value={value}
      onValueChange={(next) => onChange(next as Value)}
      className={`flex flex-wrap rounded-[11px] border border-edge ${form ? 'bg-page' : 'w-fit max-w-full bg-card'}`}
    >
      {/* In twos, so four that do not fit take two lines of two and none is left alone. */}
      {form
        ? [items.slice(0, 2), items.slice(2)].map(
            (two, i) =>
              two.length > 0 && (
                <div key={i} className="flex max-w-full grow flex-wrap">
                  {two}
                </div>
              ),
          )
        : items}
    </RadioGroup.Root>
  );
  if (!form) return row;
  return (
    <div className="flex flex-col gap-8">
      {labelled && (
        <span aria-hidden className="text-small text-muted">
          {name}
        </span>
      )}
      {row}
      <Under id={id} hint={hint} />
    </div>
  );
}
