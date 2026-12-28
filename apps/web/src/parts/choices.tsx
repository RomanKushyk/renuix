import { RadioGroup } from 'radix-ui';
import { useLanguage } from '../i18n/use-t';

export interface Choice<Value extends string> {
  readonly value: Value;
  readonly label: string;
  /** What a press would show. Zero is shown as 0. */
  readonly count?: number;
}

/** A few choices in sight, one of them always on [Supplies and rooms, The filters]. */
export function Choices<Value extends string>({
  name,
  value,
  options,
  onChange,
  'data-show': show,
}: {
  /** What is chosen, for a screen reader. */
  name: string;
  value: Value;
  options: readonly Choice<Value>[];
  onChange: (value: Value) => void;
  /** Holds a state on the last one, for the specimen. */
  'data-show'?: 'hover' | 'active' | 'focus-visible';
}) {
  const digits = new Intl.NumberFormat(useLanguage());
  return (
    <RadioGroup.Root
      aria-label={name}
      value={value}
      onValueChange={(next) => onChange(next as Value)}
      className="flex w-fit max-w-full flex-wrap rounded-[11px] border border-edge bg-card"
    >
      {options.map(({ value, label, count }, i) => (
        <RadioGroup.Item
          key={value}
          value={value}
          data-show={i === options.length - 1 ? show : undefined}
          className="flex min-h-[42px] items-center gap-8 rounded-[10px] px-16 py-8 text-left text-body wrap-anywhere text-muted -outline-offset-5 outline-accent hover:bg-ink/4 focus-visible:outline-2 active:bg-ink/4 data-[state=checked]:bg-ink/13 data-[state=checked]:font-strong data-[state=checked]:text-ink"
        >
          {label} {count !== undefined && <span className="font-data">{digits.format(count)}</span>}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
