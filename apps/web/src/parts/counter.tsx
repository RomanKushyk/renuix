import type { ComponentProps } from 'react';
import { useLanguage } from '../i18n/use-t';

type CardLink = Omit<ComponentProps<'a'>, 'className' | 'children'>;

/** A figure over what it is of, on a card that leads to the list it was made from. */
export function Figure({
  figure,
  more = [],
  caption,
  isOverdue = false,
  ...link
}: CardLink & {
  /** Undefined when there is nothing to work it out from: a dash, which the caption explains. */
  figure: string | undefined;
  /** What is counted apart from it, such as a second currency, a line each. */
  more?: readonly string[];
  caption: string;
  isOverdue?: boolean;
}) {
  return (
    <a
      {...link}
      aria-label={figure === undefined ? caption : `${caption}, ${[figure, ...more].join(' + ')}`}
      className="flex min-w-0 grow flex-col gap-4 rounded-card border border-hairline bg-card p-12 outline-offset-2 outline-accent press-motion hover:bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-card))] focus-visible:outline-2 active:scale-97 active:opacity-88 motion-reduce:active:scale-none"
    >
      <span
        className={`font-data text-kpi wrap-anywhere ${isOverdue ? 'text-overdue' : 'text-ink'}`}
      >
        {figure ?? '—'}
      </span>
      {more.map((sum) => (
        // Right under the figure, with no gap of the card between them.
        <span key={sum} className="-mt-4 font-data text-body wrap-anywhere text-ink">
          {`+ ${sum}`}
        </span>
      ))}
      <span className="text-label text-muted">{caption}</span>
    </a>
  );
}

/** A figure and the list it counts. `overdue` turns it red from 1 up. */
export function Counter({
  count,
  overdue = false,
  ...rest
}: CardLink & {
  count: number;
  caption: string;
  overdue?: boolean;
}) {
  const figure = new Intl.NumberFormat(useLanguage()).format(count);
  return <Figure {...rest} figure={figure} isOverdue={overdue && count > 0} />;
}
